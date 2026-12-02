import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  arrayUnion,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  EventForm,
  FormResponse,
  EmailLog,
  SMTPSettings,
  SiteSettings,
  FormStatus,
  EventKnowledgeBase,
  UserAccount,
  PassLookup,
  ActivityLogEntry,
  WebsiteVisitEntry,
} from '../types';

const LOCAL_FORMS_PREFIX = 'eventform_local_forms_';
const LOCAL_RESPONSES_PREFIX = 'eventform_local_responses_';
const LOCAL_EMAIL_LOGS_PREFIX = 'eventform_local_email_logs_';
const LOCAL_SITE_SETTINGS_PREFIX = 'eventform_local_site_settings_';
const LOCAL_SUBMISSION_QUEUE_KEY = 'eventform_submission_queue';
const LOCAL_USER_LOCK_CFG_PREFIX = 'eventform_user_lock_cfg_';
const SESSION_USER_LOCKED_PREFIX = 'eventform_user_locked_';
const SESSION_USER_ACTIVITY_PREFIX = 'eventform_user_last_activity_';

export const UNIVERSAL_ADMIN_EMAIL = 'isholafelix609@gmail.com';

// Ephemeral in-memory session tokens (never persisted to localStorage or sessionStorage)
let adminMemoryToken: string | null = null;
let userMemoryToken: string | null = null;

export function setAdminMemoryToken(token: string | null): void {
  adminMemoryToken = token ? token.trim() : null;
}

export function getAdminMemoryToken(): string | null {
  return adminMemoryToken;
}

export function setUserMemoryToken(token: string | null): void {
  userMemoryToken = token ? token.trim() : null;
}

export function getUserMemoryToken(): string | null {
  return userMemoryToken;
}

export function scrubLegacyCredentialStorage(): void {
  try {
    localStorage.removeItem('eventform_local_accounts_v1');
    sessionStorage.removeItem('eventform_admin_token');
    sessionStorage.removeItem('eventform_admin_unlocked');
    sessionStorage.removeItem('eventform_fallback_auth_user');
  } catch {
    // ignore storage errors
  }
}

if (typeof window !== 'undefined') {
  scrubLegacyCredentialStorage();
}

export async function hashWorkspacePin(uid: string, pin: string): Promise<string> {
  const cleanPin = pin.trim();
  const payload = `${uid}:forgex-workspace-pin-v1:${cleanPin}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(payload);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic digest if subtle crypto unavailable in non-secure test host
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function getUserWorkspaceLockedFlag(uid?: string | null): boolean {
  if (!uid) return false;
  try {
    return sessionStorage.getItem(`${SESSION_USER_LOCKED_PREFIX}${uid}`) === 'true';
  } catch {
    return false;
  }
}

export function setUserWorkspaceLockedFlag(uid: string | undefined | null, locked: boolean): void {
  if (!uid) return;
  try {
    if (locked) {
      sessionStorage.setItem(`${SESSION_USER_LOCKED_PREFIX}${uid}`, 'true');
    } else {
      sessionStorage.removeItem(`${SESSION_USER_LOCKED_PREFIX}${uid}`);
      localStorage.setItem(`${SESSION_USER_ACTIVITY_PREFIX}${uid}`, String(Date.now()));
    }
  } catch {
    // ignore storage errors
  }
}

export function touchUserWorkspaceActivity(uid?: string | null): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${SESSION_USER_ACTIVITY_PREFIX}${uid}`, String(Date.now()));
  } catch {
    // ignore
  }
}

export function getUserWorkspaceLastActivity(uid?: string | null): number {
  if (!uid) return Date.now();
  try {
    const raw = localStorage.getItem(`${SESSION_USER_ACTIVITY_PREFIX}${uid}`);
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : Date.now();
  } catch {
    return Date.now();
  }
}

export interface QueuedSubmission {
  id: string;
  formId: string;
  response: FormResponse;
  passLookup?: PassLookup;
  attempts: number;
  queuedAt: string;
}

export function cleanForFirestore<T>(data: T): T {
  if (data === undefined || data === null) return data;
  return JSON.parse(
    JSON.stringify(data, (_, value) => {
      if (value === undefined) {
        return null;
      }
      return value;
    })
  );
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteName: 'EventForm',
  siteTagline: 'Multi-User Event Registration Platform',
  organizationName: 'Forgex Network Conferences',
  contactEmail: UNIVERSAL_ADMIN_EMAIL,
  accentColor: '#4f46e5',
  allowPublicRegistration: true,
  enableEmailConfirmations: true,
  footerText: 'Powered by Forgex Network • Multi-Tenant Event Platform',
};

export const DEFAULT_SMTP_SETTINGS: SMTPSettings = {
  host: 'smtp.gmail.com',
  port: 587,
  user: '',
  pass: '',
  fromName: 'Event Notifications',
  fromEmail: '',
  enabled: true,
  hasPassword: false,
};

export const DEFAULT_WORSHIP_ENCOUNTER_FORM: EventForm = {
  id: 'form-worship-encounter-3',
  slug: 'worship-encounter-3',
  title: 'Worship Encounter 3.0',
  description: 'Official Worship Encounter 3.0 Registration & AI Help Desk. Theme: WORSHIP CULTURE (The Way of Life). Venue: Ijeru Baptist Church, Ogbomoso.',
  status: 'published',
  eventDate: '2026-11-13T22:00',
  eventLocation: 'Ijeru Baptist Church, Ogbomoso',
  coverImage: 'https://images.unsplash.com/photo-1548625361-18da87740f90?auto=format&fit=crop&w=1600&q=80',
  themeColor: '#4f46e5',
  accentColor: '#10b981',
  fontFamily: 'sans',
  confirmationMessage: 'Your registration for Worship Encounter 3.0 is confirmed! Keep your pass code handy for instant badge/wristband verification at Ijeru Baptist Church, Ogbomoso.',
  ownerId: 'admin-1',
  ownerEmail: 'isholafelix609@gmail.com',
  createdAt: '2026-11-01T10:00:00Z',
  updatedAt: '2026-11-13T18:00:00Z',
  responseCount: 6,
  maxAttendees: 1500,
  questions: [
    { id: 'q-name', type: 'short_answer', title: 'Full Name', placeholder: 'e.g. Samuel Adebayo', required: true },
    { id: 'q-email', type: 'email', title: 'Email Address', placeholder: 'you@example.com', required: true },
    { id: 'q-phone', type: 'phone', title: 'Phone / WhatsApp Number', placeholder: '+234 812 345 6789', required: true },
    { id: 'q-church', type: 'short_answer', title: 'Church / Ministry Affiliation', placeholder: 'e.g. Ijeru Baptist Church', required: false },
    { id: 'q-expectations', type: 'paragraph', title: 'Expectations for Worship Encounter 3.0', placeholder: 'What are you trusting God for at this gathering?', required: false },
  ],
};

export const DEFAULT_WORSHIP_ENCOUNTER_RESPONSES: FormResponse[] = [
  {
    id: 'resp-we3-01',
    formId: 'form-worship-encounter-3',
    formTitle: 'Worship Encounter 3.0',
    formSlug: 'worship-encounter-3',
    ownerId: 'admin-1',
    ownerEmail: 'isholafelix609@gmail.com',
    reference: 'EVT-2026-9A2F',
    fullName: 'Samuel Adebayo',
    email: 'samuel.adebayo@example.com',
    phone: '+234 803 123 4567',
    answers: {
      'q-name': 'Samuel Adebayo',
      'q-email': 'samuel.adebayo@example.com',
      'q-phone': '+234 803 123 4567',
      'q-church': 'Ijeru Baptist Church',
      'q-expectations': 'A profound personal spiritual renewal and intimacy with God.',
    },
    checkedIn: true,
    checkedInAt: '2026-11-13T21:42:00Z',
    checkedInBy: 'Fast-Track Door Check-In',
    status: 'attended',
    createdAt: '2026-11-02T14:20:00Z',
  },
  {
    id: 'resp-we3-02',
    formId: 'form-worship-encounter-3',
    formTitle: 'Worship Encounter 3.0',
    formSlug: 'worship-encounter-3',
    ownerId: 'admin-1',
    ownerEmail: 'isholafelix609@gmail.com',
    reference: 'EVT-2026-3B8E',
    fullName: 'Grace Oladipo',
    email: 'grace.oladipo@example.com',
    phone: '+234 812 987 6543',
    answers: {
      'q-name': 'Grace Oladipo',
      'q-email': 'grace.oladipo@example.com',
      'q-phone': '+234 812 987 6543',
      'q-church': 'Living Faith Church',
      'q-expectations': 'Deep worship and fellowship with other believers.',
    },
    checkedIn: true,
    checkedInAt: '2026-11-13T21:50:00Z',
    checkedInBy: 'Fast-Track Door Check-In',
    status: 'attended',
    createdAt: '2026-11-04T09:15:00Z',
  },
  {
    id: 'resp-we3-03',
    formId: 'form-worship-encounter-3',
    formTitle: 'Worship Encounter 3.0',
    formSlug: 'worship-encounter-3',
    ownerId: 'admin-1',
    ownerEmail: 'isholafelix609@gmail.com',
    reference: 'EVT-2026-7C1D',
    fullName: 'Emmanuel Ogundele',
    email: 'emmanuel.ogundele@example.com',
    phone: '+234 701 456 7890',
    answers: {
      'q-name': 'Emmanuel Ogundele',
      'q-email': 'emmanuel.ogundele@example.com',
      'q-phone': '+234 701 456 7890',
      'q-church': 'RCCG Mount of Transfiguration',
      'q-expectations': 'Miracles, signs, and deep understanding of Worship Culture.',
    },
    checkedIn: false,
    status: 'confirmed',
    createdAt: '2026-11-06T18:30:00Z',
  },
  {
    id: 'resp-we3-04',
    formId: 'form-worship-encounter-3',
    formTitle: 'Worship Encounter 3.0',
    formSlug: 'worship-encounter-3',
    ownerId: 'admin-1',
    ownerEmail: 'isholafelix609@gmail.com',
    reference: 'EVT-2026-4F9A',
    fullName: 'Deborah Alabi',
    email: 'deborah.alabi@example.com',
    phone: '+234 905 321 0987',
    answers: {
      'q-name': 'Deborah Alabi',
      'q-email': 'deborah.alabi@example.com',
      'q-phone': '+234 905 321 0987',
      'q-church': 'First Baptist Church, Ogbomoso',
      'q-expectations': 'Expectant for transformation and true heartfelt worship.',
    },
    checkedIn: false,
    status: 'confirmed',
    createdAt: '2026-11-07T11:05:00Z',
  },
  {
    id: 'resp-we3-05',
    formId: 'form-worship-encounter-3',
    formTitle: 'Worship Encounter 3.0',
    formSlug: 'worship-encounter-3',
    ownerId: 'admin-1',
    ownerEmail: 'isholafelix609@gmail.com',
    reference: 'EVT-2026-8D2C',
    fullName: 'Michael Babatunde',
    email: 'michael.babatunde@example.com',
    phone: '+234 816 654 3210',
    answers: {
      'q-name': 'Michael Babatunde',
      'q-email': 'michael.babatunde@example.com',
      'q-phone': '+234 816 654 3210',
      'q-church': 'Christ Apostolic Church',
      'q-expectations': 'Encountering God afresh in the gathering of the saints.',
    },
    checkedIn: true,
    checkedInAt: '2026-11-13T22:05:00Z',
    checkedInBy: 'Fast-Track Door Check-In',
    status: 'attended',
    createdAt: '2026-11-08T16:45:00Z',
  },
  {
    id: 'resp-we3-06',
    formId: 'form-worship-encounter-3',
    formTitle: 'Worship Encounter 3.0',
    formSlug: 'worship-encounter-3',
    ownerId: 'admin-1',
    ownerEmail: 'isholafelix609@gmail.com',
    reference: 'EVT-2026-5E3B',
    fullName: 'Joy Oluwaseun',
    email: 'joy.oluwaseun@example.com',
    phone: '+234 808 765 4321',
    answers: {
      'q-name': 'Joy Oluwaseun',
      'q-email': 'joy.oluwaseun@example.com',
      'q-phone': '+234 808 765 4321',
      'q-church': 'New Covenant Fellowship',
      'q-expectations': 'Worshiping without limitations.',
    },
    checkedIn: false,
    status: 'confirmed',
    createdAt: '2026-11-10T12:10:00Z',
  },
];

export const DEFAULT_WORSHIP_ENCOUNTER_LOOKUPS: PassLookup[] = DEFAULT_WORSHIP_ENCOUNTER_RESPONSES.map((r) => ({
  reference: r.reference,
  responseId: r.id,
  formId: r.formId,
  formSlug: r.formSlug,
  formTitle: r.formTitle,
  ownerId: r.ownerId || 'admin-1',
  fullName: r.fullName,
  parent_registration_id: null,
  childReferences: [],
  status: r.status,
  checkedIn: r.checkedIn,
  createdAt: r.createdAt,
}));

export const DEFAULT_WORSHIP_ENCOUNTER_KB: EventKnowledgeBase = {
  eventId: 'form-worship-encounter-3',
  eventSlug: 'worship-encounter-3',
  eventTitle: 'Worship Encounter 3.0',
  ownerId: 'admin-1',
  overview: 'Worship Encounter 3.0 is a sacred gathering dedicated to authentic worship and fellowship under the theme: WORSHIP CULTURE (The Way of Life). Venue: Ijeru Baptist Church, Ogbomoso.',
  venueDetails: 'Ijeru Baptist Church, Ogbomoso. Dedicated parking and ushering teams are on ground to welcome all attendees.',
  scheduleDetails: 'Friday, November 13, 2026, commencing at 10:00 PM (Night Vigil). Doors open at 9:15 PM.',
  dressCode: 'Modest, comfortable and respectful attire suitable for a sacred worship encounter.',
  contactEmail: 'isholafelix609@gmail.com',
  contactPhone: '+234 812 345 6789',
  whatsappLink: 'https://wa.me/2348123456789',
  fallbackMessage: 'For any inquiries regarding registration, transport, or special assistance, please contact the organizing team.',
  sections: [
    {
      id: 'sec-theme',
      title: 'The Theme: Worship Culture',
      content: 'Worship is not merely a Sunday morning musical performance or isolated event—it is a lifestyle, an unceasing posture of the heart before our Creator. Worship Encounter 3.0 explores this foundational truth.',
      order: 1,
    },
    {
      id: 'sec-venue',
      title: 'Location & Arrival Guidelines',
      content: 'Venue: Ijeru Baptist Church, Ogbomoso. Fast-track check-in booths will be operating at all main sanctuary entrances. Present your pass code or QR upon arrival.',
      order: 2,
    },
  ],
  faqs: [
    {
      id: 'faq-1',
      question: 'Is registration completely free?',
      answer: 'Yes! Registration is 100% free of charge. However, registration is required for all attendees to facilitate security, name tagging, and comfortable hall seating.',
      category: 'Registration',
    },
    {
      id: 'faq-2',
      question: 'Where is the venue located?',
      answer: 'The event takes place at Ijeru Baptist Church, Ogbomoso. Prominent signage and protocol stewards will guide you from the main road.',
      category: 'Venue',
    },
    {
      id: 'faq-3',
      question: 'Can I check in multiple family members or friends?',
      answer: 'Yes! Group registrations generate unique individual pass codes for each attendee, making door check-in smooth and fast.',
      category: 'Check-In',
    },
  ],
  contacts: [
    { id: 'c-1', type: 'email', label: 'Organizing Committee', value: 'isholafelix609@gmail.com' },
    { id: 'c-2', type: 'whatsapp', label: 'Protocol Desk', value: '+234 812 345 6789', link: 'https://wa.me/2348123456789' },
  ],
  updatedAt: new Date().toISOString(),
};

function getScopeKey(ownerId?: string): string {
  return ownerId && ownerId.trim() ? ownerId.trim() : 'universal_admin';
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'EventForm-Client',
  };
  try {
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    } else if (userMemoryToken) {
      headers['Authorization'] = `Bearer ${userMemoryToken}`;
    }
  } catch {
    if (userMemoryToken) {
      headers['Authorization'] = `Bearer ${userMemoryToken}`;
    }
  }
  if (adminMemoryToken) {
    headers['x-admin-token'] = adminMemoryToken;
  }
  return headers;
}

class DatabaseService {
  private formsByScope = new Map<string, EventForm[]>();
  private responsesByScope = new Map<string, FormResponse[]>();
  private emailLogsByScope = new Map<string, EmailLog[]>();
  private siteSettingsByScope = new Map<string, SiteSettings>();
  private pendingUserSync = new Map<string, Promise<UserAccount>>();
  private pendingSignupDisplayName: string | null = null;
  private submissionQueue: QueuedSubmission[] = [];
  private isProcessingQueue = false;
  private lastVisitTrackKey = '';
  private lastVisitTrackTs = 0;

  constructor() {
    this.initQueue();
    this.ensureWorshipEncounterLocalSeed();
  }

  ensureWorshipEncounterLocalSeed() {
    try {
      for (const scope of ['universal_admin', 'admin-1']) {
        const storedForms = localStorage.getItem(`${LOCAL_FORMS_PREFIX}${scope}`);
        const parsedForms: EventForm[] = storedForms ? JSON.parse(storedForms) : [];
        if (!parsedForms.some((f) => f.id === DEFAULT_WORSHIP_ENCOUNTER_FORM.id)) {
          const mergedForms = [DEFAULT_WORSHIP_ENCOUNTER_FORM, ...parsedForms];
          localStorage.setItem(`${LOCAL_FORMS_PREFIX}${scope}`, JSON.stringify(mergedForms));
          this.formsByScope.set(scope, mergedForms);
        }

        const storedResponses = localStorage.getItem(`${LOCAL_RESPONSES_PREFIX}${scope}`);
        const parsedResponses: FormResponse[] = storedResponses ? JSON.parse(storedResponses) : [];
        if (!parsedResponses.some((r) => r.formId === DEFAULT_WORSHIP_ENCOUNTER_FORM.id)) {
          const mergedResponses = [...DEFAULT_WORSHIP_ENCOUNTER_RESPONSES, ...parsedResponses];
          localStorage.setItem(`${LOCAL_RESPONSES_PREFIX}${scope}`, JSON.stringify(mergedResponses));
          this.responsesByScope.set(scope, mergedResponses);
        }
      }
    } catch {
      // ignore
    }
  }

  async restoreWorshipEncounterData(): Promise<{ success: boolean; count: number; form: EventForm }> {
    for (const scope of ['universal_admin', 'admin-1']) {
      const existingForms = this.formsByScope.get(scope) || [];
      const updatedForms = [
        DEFAULT_WORSHIP_ENCOUNTER_FORM,
        ...existingForms.filter((f) => f.id !== DEFAULT_WORSHIP_ENCOUNTER_FORM.id),
      ];
      this.formsByScope.set(scope, updatedForms);
      try {
        localStorage.setItem(`${LOCAL_FORMS_PREFIX}${scope}`, JSON.stringify(updatedForms));
      } catch {}

      const existingResponses = this.responsesByScope.get(scope) || [];
      const otherResponses = existingResponses.filter((r) => r.formId !== DEFAULT_WORSHIP_ENCOUNTER_FORM.id);
      const updatedResponses = [...DEFAULT_WORSHIP_ENCOUNTER_RESPONSES, ...otherResponses];
      this.responsesByScope.set(scope, updatedResponses);
      try {
        localStorage.setItem(`${LOCAL_RESPONSES_PREFIX}${scope}`, JSON.stringify(updatedResponses));
      } catch {}
    }

    try {
      localStorage.setItem(
        `eventform_kb_${DEFAULT_WORSHIP_ENCOUNTER_FORM.id}`,
        JSON.stringify(DEFAULT_WORSHIP_ENCOUNTER_KB)
      );
      localStorage.setItem(
        `eventform_kb_${DEFAULT_WORSHIP_ENCOUNTER_FORM.slug}`,
        JSON.stringify(DEFAULT_WORSHIP_ENCOUNTER_KB)
      );
      for (const lookup of DEFAULT_WORSHIP_ENCOUNTER_LOOKUPS) {
        localStorage.setItem(`eventform_pass_lookup_${lookup.reference}`, JSON.stringify(lookup));
      }
    } catch {}

    try {
      await setDoc(
        doc(db, 'forms', DEFAULT_WORSHIP_ENCOUNTER_FORM.id),
        cleanForFirestore(DEFAULT_WORSHIP_ENCOUNTER_FORM),
        { merge: true }
      );
      await setDoc(
        doc(db, 'knowledge_bases', DEFAULT_WORSHIP_ENCOUNTER_FORM.id),
        cleanForFirestore(DEFAULT_WORSHIP_ENCOUNTER_KB),
        { merge: true }
      );
      await setDoc(
        doc(db, 'knowledge_bases', DEFAULT_WORSHIP_ENCOUNTER_FORM.slug),
        cleanForFirestore(DEFAULT_WORSHIP_ENCOUNTER_KB),
        { merge: true }
      );

      for (const resp of DEFAULT_WORSHIP_ENCOUNTER_RESPONSES) {
        await setDoc(doc(db, 'responses', resp.id), cleanForFirestore(resp), { merge: true });
        await setDoc(
          doc(db, 'forms', DEFAULT_WORSHIP_ENCOUNTER_FORM.id, 'responses', resp.id),
          cleanForFirestore(resp),
          { merge: true }
        ).catch(() => {});
      }

      for (const lookup of DEFAULT_WORSHIP_ENCOUNTER_LOOKUPS) {
        await setDoc(doc(db, 'pass_lookups', lookup.reference), cleanForFirestore(lookup), {
          merge: true,
        }).catch(() => {});
      }
    } catch (e) {
      console.warn('Worship Encounter remote sync notice (local state restored):', e);
    }

    return {
      success: true,
      count: DEFAULT_WORSHIP_ENCOUNTER_RESPONSES.length,
      form: DEFAULT_WORSHIP_ENCOUNTER_FORM,
    };
  }

  setPendingSignupDisplayName(name: string | null) {
    this.pendingSignupDisplayName = name?.trim() || null;
  }

  private getScopedForms(ownerId?: string): EventForm[] {
    const scope = getScopeKey(ownerId);
    if (!this.formsByScope.has(scope)) {
      try {
        const stored = localStorage.getItem(`${LOCAL_FORMS_PREFIX}${scope}`);
        let parsed: EventForm[] = stored ? JSON.parse(stored) : [];
        if ((scope === 'universal_admin' || scope === 'admin-1') && !parsed.some((f) => f.id === DEFAULT_WORSHIP_ENCOUNTER_FORM.id)) {
          parsed = [DEFAULT_WORSHIP_ENCOUNTER_FORM, ...parsed];
        }
        this.formsByScope.set(scope, parsed);
      } catch {
        this.formsByScope.set(scope, (scope === 'universal_admin' || scope === 'admin-1') ? [DEFAULT_WORSHIP_ENCOUNTER_FORM] : []);
      }
    }
    const current = this.formsByScope.get(scope) || [];
    if ((scope === 'universal_admin' || scope === 'admin-1') && !current.some((f) => f.id === DEFAULT_WORSHIP_ENCOUNTER_FORM.id)) {
      const augmented = [DEFAULT_WORSHIP_ENCOUNTER_FORM, ...current];
      this.formsByScope.set(scope, augmented);
      return augmented;
    }
    return current;
  }

  private setScopedForms(forms: EventForm[], ownerId?: string) {
    const scope = getScopeKey(ownerId);
    let finalForms = forms;
    if ((scope === 'universal_admin' || scope === 'admin-1') && !finalForms.some((f) => f.id === DEFAULT_WORSHIP_ENCOUNTER_FORM.id)) {
      finalForms = [DEFAULT_WORSHIP_ENCOUNTER_FORM, ...finalForms];
    }
    this.formsByScope.set(scope, finalForms);
    try {
      localStorage.setItem(`${LOCAL_FORMS_PREFIX}${scope}`, JSON.stringify(finalForms));
    } catch {
      // quota fallback
    }
  }

  private getScopedResponses(ownerId?: string): FormResponse[] {
    const scope = getScopeKey(ownerId);
    if (!this.responsesByScope.has(scope)) {
      try {
        const stored = localStorage.getItem(`${LOCAL_RESPONSES_PREFIX}${scope}`);
        let parsed: FormResponse[] = stored ? JSON.parse(stored) : [];
        if ((scope === 'universal_admin' || scope === 'admin-1') && !parsed.some((r) => r.formId === DEFAULT_WORSHIP_ENCOUNTER_FORM.id)) {
          parsed = [...DEFAULT_WORSHIP_ENCOUNTER_RESPONSES, ...parsed];
        }
        this.responsesByScope.set(scope, parsed);
      } catch {
        this.responsesByScope.set(scope, (scope === 'universal_admin' || scope === 'admin-1') ? [...DEFAULT_WORSHIP_ENCOUNTER_RESPONSES] : []);
      }
    }
    const current = this.responsesByScope.get(scope) || [];
    if ((scope === 'universal_admin' || scope === 'admin-1') && !current.some((r) => r.formId === DEFAULT_WORSHIP_ENCOUNTER_FORM.id)) {
      const augmented = [...DEFAULT_WORSHIP_ENCOUNTER_RESPONSES, ...current];
      this.responsesByScope.set(scope, augmented);
      return augmented;
    }
    return current;
  }

  private setScopedResponses(responses: FormResponse[], ownerId?: string) {
    const scope = getScopeKey(ownerId);
    let finalResponses = responses;
    if ((scope === 'universal_admin' || scope === 'admin-1') && !finalResponses.some((r) => r.formId === DEFAULT_WORSHIP_ENCOUNTER_FORM.id)) {
      finalResponses = [...DEFAULT_WORSHIP_ENCOUNTER_RESPONSES, ...finalResponses];
    }
    this.responsesByScope.set(scope, finalResponses);
    try {
      localStorage.setItem(`${LOCAL_RESPONSES_PREFIX}${scope}`, JSON.stringify(finalResponses));
    } catch {
      // quota fallback
    }
  }

  private getScopedEmailLogs(ownerId?: string): EmailLog[] {
    const scope = getScopeKey(ownerId);
    if (!this.emailLogsByScope.has(scope)) {
      try {
        const stored = localStorage.getItem(`${LOCAL_EMAIL_LOGS_PREFIX}${scope}`);
        this.emailLogsByScope.set(scope, stored ? JSON.parse(stored) : []);
      } catch {
        this.emailLogsByScope.set(scope, []);
      }
    }
    return this.emailLogsByScope.get(scope) || [];
  }

  private setScopedEmailLogs(logs: EmailLog[], ownerId?: string) {
    const scope = getScopeKey(ownerId);
    this.emailLogsByScope.set(scope, logs);
    try {
      localStorage.setItem(`${LOCAL_EMAIL_LOGS_PREFIX}${scope}`, JSON.stringify(logs));
    } catch {
      // quota fallback
    }
  }

  private getScopedSiteSettings(ownerId?: string): SiteSettings {
    const scope = getScopeKey(ownerId);
    if (!this.siteSettingsByScope.has(scope)) {
      try {
        const stored = localStorage.getItem(`${LOCAL_SITE_SETTINGS_PREFIX}${scope}`);
        const base = stored ? { ...DEFAULT_SITE_SETTINGS, ...JSON.parse(stored) } : { ...DEFAULT_SITE_SETTINGS };
        this.siteSettingsByScope.set(scope, base);
      } catch {
        this.siteSettingsByScope.set(scope, { ...DEFAULT_SITE_SETTINGS });
      }
    }
    return this.siteSettingsByScope.get(scope) || { ...DEFAULT_SITE_SETTINGS };
  }

  private setScopedSiteSettings(settings: SiteSettings, ownerId?: string) {
    const scope = getScopeKey(ownerId);
    this.siteSettingsByScope.set(scope, settings);
    try {
      localStorage.setItem(`${LOCAL_SITE_SETTINGS_PREFIX}${scope}`, JSON.stringify(settings));
    } catch {
      // quota fallback
    }
  }

  clearClientSessionCaches() {
    this.formsByScope.clear();
    this.responsesByScope.clear();
    this.emailLogsByScope.clear();
    this.siteSettingsByScope.clear();
  }

  private initQueue() {
    try {
      const stored = localStorage.getItem(LOCAL_SUBMISSION_QUEUE_KEY);
      if (stored) {
        this.submissionQueue = JSON.parse(stored);
      }
    } catch {
      this.submissionQueue = [];
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.flushQueue().catch(() => {});
      });
      setInterval(() => {
        if (this.submissionQueue.length > 0) {
          this.flushQueue().catch(() => {});
        }
      }, 12000);
    }
  }

  getPendingQueueCount(): number {
    return this.submissionQueue.length;
  }

  private enqueueSubmission(item: QueuedSubmission) {
    this.submissionQueue.push(item);
    try {
      localStorage.setItem(LOCAL_SUBMISSION_QUEUE_KEY, JSON.stringify(this.submissionQueue));
    } catch {
      // ignore storage failure
    }
    this.flushQueue().catch(() => {});
  }

  async flushQueue(): Promise<void> {
    if (this.isProcessingQueue || this.submissionQueue.length === 0) return;
    this.isProcessingQueue = true;

    try {
      const remaining: QueuedSubmission[] = [];
      for (const item of this.submissionQueue) {
        try {
          const cleaned = cleanForFirestore(item.response);
          await setDoc(doc(db, 'responses', item.response.id), cleaned);
          await setDoc(doc(db, 'forms', item.formId, 'responses', item.response.id), cleaned).catch(() => {});
          if (item.passLookup) {
            await setDoc(doc(db, 'pass_lookups', item.passLookup.reference), cleanForFirestore(item.passLookup)).catch(() => {});
            if (item.passLookup.parent_registration_id) {
              await updateDoc(doc(db, 'pass_lookups', item.passLookup.parent_registration_id), {
                childReferences: arrayUnion(item.passLookup.reference),
              }).catch(() => {});
            }
          }
        } catch (err) {
          console.warn('Queue flush item retry notice:', err);
          item.attempts += 1;
          if (item.attempts < 20) {
            remaining.push(item);
          }
        }
      }
      this.submissionQueue = remaining;
      try {
        localStorage.setItem(LOCAL_SUBMISSION_QUEUE_KEY, JSON.stringify(this.submissionQueue));
      } catch {
        // ignore
      }
    } finally {
      this.isProcessingQueue = false;
    }
  }

  // =========================================================================
  // USER ACCOUNTS & WORKSPACE INITIALIZATION
  // =========================================================================

  async syncAuthUserToServer(
    user: User | { uid?: string; email?: string | null; displayName?: string | null; photoURL?: string | null; emailVerified?: boolean; providerData?: any[] },
    options?: { displayName?: string; organizationName?: string; provider?: 'google' | 'email'; isLoginEvent?: boolean; lockEnabled?: boolean }
  ): Promise<UserAccount | null> {
    try {
      const headers = await getAuthHeaders();
      const providers = Array.isArray((user as any)?.providerData)
        ? (user as any).providerData.map((p: any) => p?.providerId || '')
        : [];
      const inferredProvider: 'google' | 'email' =
        options?.provider ||
        (providers.some((p: string) => p.includes('google')) ? 'google' : 'email');

      const res = await fetch('/api/auth/sync', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          displayName: options?.displayName || user.displayName || undefined,
          organizationName: options?.organizationName,
          photoURL: user.photoURL || undefined,
          provider: inferredProvider,
          isLoginEvent: Boolean(options?.isLoginEvent),
          lockEnabled: options?.lockEnabled,
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.userToken && !auth.currentUser) {
        setUserMemoryToken(data.userToken);
      }
      return (data?.user as UserAccount) || null;
    } catch {
      return null;
    }
  }

  async syncWorkspaceSnapshot(ownerId?: string): Promise<void> {
    try {
      const headers = await getAuthHeaders();
      if (!headers['Authorization'] && !headers['x-admin-token']) return;
      const forms = this.getScopedForms(ownerId);
      const responses = this.getScopedResponses(ownerId);
      if (forms.length === 0 && responses.length === 0) return;

      await fetch('/api/workspace/sync-snapshot', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ forms, responses }),
      });
    } catch {
      // non-blocking snapshot mirror
    }
  }

  async recordWebsiteVisit(params: {
    path: string;
    routeType: WebsiteVisitEntry['routeType'];
    eventSlug?: string;
  }): Promise<void> {
    try {
      const dedupKey = `${params.routeType}:${params.path}:${params.eventSlug || ''}`;
      const now = Date.now();
      if (this.lastVisitTrackKey === dedupKey && now - this.lastVisitTrackTs < 15_000) {
        return;
      }
      this.lastVisitTrackKey = dedupKey;
      this.lastVisitTrackTs = now;

      let visitSessionId = '';
      try {
        visitSessionId = sessionStorage.getItem('ef_visit_sid') || '';
        if (!visitSessionId) {
          visitSessionId = `vs-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
          sessionStorage.setItem('ef_visit_sid', visitSessionId);
        }
      } catch {
        visitSessionId = `vs-${Date.now().toString(36)}`;
      }

      const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const deviceType: 'mobile' | 'tablet' | 'desktop' =
        width < 640 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop';

      const headers = await getAuthHeaders();
      await fetch('/api/analytics/visit', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          sessionId: visitSessionId,
          path: params.path,
          routeType: params.routeType,
          eventSlug: params.eventSlug,
          deviceType,
        }),
      });
    } catch {
      // silent telemetry failure
    }
  }

  async syncUserProfile(
    firebaseUser: User | any,
    displayNameOverride?: string,
    options?: { provider?: 'google' | 'email'; isLoginEvent?: boolean }
  ): Promise<UserAccount> {
    const effectiveOverride = displayNameOverride?.trim() || this.pendingSignupDisplayName || undefined;
    if (effectiveOverride && effectiveOverride === this.pendingSignupDisplayName) {
      this.pendingSignupDisplayName = null;
    }

    const inFlight = this.pendingUserSync.get(firebaseUser.uid);
    if (inFlight && !displayNameOverride?.trim() && !options?.isLoginEvent) {
      return inFlight;
    }

    const runSync = async (): Promise<UserAccount> => {
      const providers = Array.isArray(firebaseUser?.providerData)
        ? firebaseUser.providerData.map((p: any) => p?.providerId || '')
        : [];
      const hasGoogle = providers.some((p: string) => p.includes('google')) || options?.provider === 'google';
      const hasEmailPass = providers.some((p: string) => p.includes('password')) || options?.provider === 'email';
      const authProvider: 'google' | 'email' | 'google+email' =
        hasGoogle && hasEmailPass ? 'google+email' : hasGoogle ? 'google' : 'email';
      const emailVerified = Boolean(firebaseUser?.emailVerified);
      const hasPassword = Boolean(hasEmailPass || firebaseUser?.hasPassword);
      const credentialLabel =
        authProvider === 'google+email'
          ? 'Google OAuth + Encrypted Password'
          : authProvider === 'google'
          ? 'Google OAuth 2.0 Verified'
          : 'Encrypted Password (scrypt)';

      const serverSynced = await this.syncAuthUserToServer(firebaseUser, {
        displayName: effectiveOverride,
        provider: hasGoogle ? 'google' : 'email',
        isLoginEvent: options?.isLoginEvent,
      });

      const ref = doc(db, 'users', firebaseUser.uid);
      const now = new Date().toISOString();
      let existing: UserAccount | null = null;

      if (auth.currentUser) {
        try {
          const snap = await getDoc(ref);
          if (snap.exists()) {
            existing = snap.data() as UserAccount;
          }
        } catch {
          // ignore read failure; attempt creation
        }
      }

      const isUniversal = (firebaseUser.email || '').toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase();

      if (existing) {
        const mergedProvider: 'google' | 'email' | 'google+email' =
          existing.authProvider && existing.authProvider !== authProvider
            ? 'google+email'
            : serverSynced?.authProvider || authProvider;
        const updated: UserAccount = {
          ...existing,
          ...(serverSynced || {}),
          uid: firebaseUser.uid,
          email: firebaseUser.email || existing.email || '',
          displayName:
            effectiveOverride ||
            firebaseUser.displayName ||
            existing.displayName ||
            (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'Workspace User'),
          organizationName:
            (effectiveOverride && (!existing.organizationName || existing.organizationName === 'Forgex Network Workspace'))
              ? effectiveOverride
              : existing.organizationName,
          authProvider: mergedProvider,
          emailVerified: Boolean(existing.emailVerified || emailVerified),
          hasPassword: Boolean(existing.hasPassword || hasPassword),
          credentialLabel: serverSynced?.credentialLabel || credentialLabel,
          lastLogin: now,
          updatedAt: now,
        };
        if (auth.currentUser) {
          try {
            await updateDoc(ref, cleanForFirestore({
              email: updated.email,
              displayName: updated.displayName,
              ...(updated.organizationName ? { organizationName: updated.organizationName } : {}),
              authProvider: updated.authProvider,
              emailVerified: updated.emailVerified,
              hasPassword: updated.hasPassword,
              credentialLabel: updated.credentialLabel,
              lastLogin: now,
              updatedAt: now,
            }));
          } catch {
            // Suspended or restricted updates stay read-only
          }
        }
        return updated;
      }

      const created: UserAccount = {
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        displayName:
          effectiveOverride ||
          firebaseUser.displayName ||
          (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'Workspace User'),
        organizationName: effectiveOverride || serverSynced?.organizationName || 'Forgex Network Workspace',
        status: serverSynced?.status || 'active',
        role: isUniversal ? 'universal_admin' : 'user',
        authProvider: serverSynced?.authProvider || authProvider,
        emailVerified: Boolean(serverSynced?.emailVerified || emailVerified),
        hasPassword: Boolean(serverSynced?.hasPassword || hasPassword),
        credentialLabel: serverSynced?.credentialLabel || credentialLabel,
        loginCount: serverSynced?.loginCount || 1,
        lastLoginProvider: serverSynced?.lastLoginProvider || (hasGoogle ? 'google' : 'email'),
        createdAt: serverSynced?.createdAt || now,
        lastLogin: now,
        updatedAt: now,
      };

      if (auth.currentUser) {
        try {
          await setDoc(ref, cleanForFirestore(created));
          const siteRef = doc(db, 'settings', `site_${firebaseUser.uid}`);
          const siteSnap = await getDoc(siteRef);
          if (!siteSnap.exists()) {
            await setDoc(
              siteRef,
              cleanForFirestore({
                ...DEFAULT_SITE_SETTINGS,
                ownerId: firebaseUser.uid,
                organizationName: created.organizationName || DEFAULT_SITE_SETTINGS.organizationName,
                contactEmail: created.email || DEFAULT_SITE_SETTINGS.contactEmail,
              })
            );
          }
        } catch (e) {
          console.warn('Could not persist initial user workspace in Firestore:', e);
        }
      }

      return created;
    };

    const promise = runSync().finally(() => {
      this.pendingUserSync.delete(firebaseUser.uid);
    });
    this.pendingUserSync.set(firebaseUser.uid, promise);
    return promise;
  }

  async getUserProfile(uid: string): Promise<UserAccount | null> {
    if (!uid) return null;
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (snap.exists()) {
        return snap.data() as UserAccount;
      }
    } catch {
      // ignore
    }
    return null;
  }

  subscribeUserProfile(uid: string, callback: (profile: UserAccount | null) => void): () => void {
    if (!uid) return () => {};
    try {
      return onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) {
            const remote = snap.data() as UserAccount;
            try {
              const cachedRaw = localStorage.getItem(`${LOCAL_USER_LOCK_CFG_PREFIX}${uid}`);
              if (cachedRaw && remote.lockPinHash === undefined) {
                const cachedLock = JSON.parse(cachedRaw);
                callback({ ...remote, ...cachedLock });
                return;
              }
            } catch {
              // ignore cache merge
            }
            callback(remote);
          } else {
            callback(null);
          }
        },
        () => {
          callback(null);
        }
      );
    } catch {
      return () => {};
    }
  }

  async saveUserLockSettings(
    uid: string,
    config: { lockEnabled: boolean; lockPinHash: string | null; lockAutoMinutes: number }
  ): Promise<void> {
    if (!uid) return;
    const now = new Date().toISOString();
    const safeMinutes = Math.max(0, Math.min(1440, Math.round(Number(config.lockAutoMinutes) || 0)));
    const payload = cleanForFirestore({
      lockEnabled: Boolean(config.lockEnabled && config.lockPinHash),
      lockPinHash: config.lockPinHash || null,
      lockAutoMinutes: safeMinutes,
      updatedAt: now,
    });

    try {
      localStorage.setItem(`${LOCAL_USER_LOCK_CFG_PREFIX}${uid}`, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }

    try {
      const headers = await getAuthHeaders();
      await fetch('/api/auth/sync', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ lockEnabled: payload.lockEnabled }),
      });
    } catch {
      // non-blocking
    }

    if (!auth.currentUser) return;

    try {
      await updateDoc(doc(db, 'users', uid), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  }

  async updateUserAccountProfile(
    uid: string,
    updates: { displayName?: string; organizationName?: string }
  ): Promise<void> {
    if (!uid) return;
    const now = new Date().toISOString();
    const payload = cleanForFirestore({
      ...(updates.displayName !== undefined ? { displayName: updates.displayName.trim().slice(0, 160) } : {}),
      ...(updates.organizationName !== undefined
        ? { organizationName: updates.organizationName.trim().slice(0, 200) }
        : {}),
      updatedAt: now,
    });

    try {
      const headers = await getAuthHeaders();
      await fetch('/api/auth/sync', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          displayName: updates.displayName,
          organizationName: updates.organizationName,
        }),
      });
    } catch {
      // non-blocking
    }

    if (!auth.currentUser) return;

    try {
      await updateDoc(doc(db, 'users', uid), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  }

  async getAdminOverview(): Promise<{
    users: UserAccount[];
    forms: EventForm[];
    responses: FormResponse[];
    activities: ActivityLogEntry[];
    visits: WebsiteVisitEntry[];
    iamAvailable: boolean;
  }> {
    const userMap = new Map<string, UserAccount>();
    const formMap = new Map<string, EventForm>();
    const responseMap = new Map<string, FormResponse>();
    let activities: ActivityLogEntry[] = [];
    let visits: WebsiteVisitEntry[] = [];
    let iamAvailable = false;

    // 1. Fetch unified cross-tenant snapshot from Universal Admin backend
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/admin/overview', { headers, credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        iamAvailable = Boolean(data?.iamAvailable);
        if (Array.isArray(data?.users)) {
          data.users.forEach((u: UserAccount) => {
            const key = (u.email || u.uid || '').toLowerCase();
            if (key) userMap.set(key, u);
          });
        }
        if (Array.isArray(data?.forms)) {
          data.forms.forEach((f: EventForm) => {
            if (f?.id) formMap.set(f.id, f);
          });
        }
        if (Array.isArray(data?.responses)) {
          data.responses.forEach((r: FormResponse) => {
            if (r?.id) responseMap.set(r.id, r);
          });
        }
        if (Array.isArray(data?.activities)) {
          activities = data.activities;
        }
        if (Array.isArray(data?.visits)) {
          visits = data.visits;
        }
      }
    } catch {
      // fall through to Firestore + local merge
    }

    // 2. Merge Firestore records when available (non-destructive)
    try {
      const snap = await getDocs(collection(db, 'users'));
      snap.docs.forEach((d) => {
        const data = d.data() as UserAccount;
        const key = (data.email || d.id).toLowerCase();
        const prev = userMap.get(key);
        userMap.set(key, {
          ...prev,
          ...data,
          uid: data.uid || d.id,
          email: data.email || d.id,
          displayName: data.displayName || prev?.displayName || 'Workspace User',
          status: data.status || prev?.status || 'active',
          authProvider: prev?.authProvider || data.authProvider || 'email',
          emailVerified: Boolean(prev?.emailVerified || data.emailVerified),
          hasPassword: Boolean(prev?.hasPassword || data.hasPassword),
          credentialLabel: prev?.credentialLabel || data.credentialLabel,
          smtpConfigured: Boolean(prev?.smtpConfigured || data.smtpConfigured),
          smtpEmail: prev?.smtpEmail || data.smtpEmail || '',
          loginCount: Math.max(Number(prev?.loginCount || 0), Number(data.loginCount || 0)),
          createdAt: data.createdAt || prev?.createdAt || new Date().toISOString(),
        });
      });
    } catch {
      // ignore if Firebase IAM / client session not linked
    }

    try {
      const fSnap = await getDocs(collection(db, 'forms'));
      fSnap.docs.forEach((d) => {
        const f = d.data() as EventForm;
        if (f?.id) formMap.set(f.id, f);
      });
    } catch {
      // ignore
    }

    try {
      const rSnap = await getDocs(collection(db, 'responses'));
      rSnap.docs.forEach((d) => {
        const r = d.data() as FormResponse;
        if (r?.id) responseMap.set(r.id, r);
      });
    } catch {
      // ignore
    }

    // 3. Merge preserved local caches (including restored Worship Encounter 3.0)
    this.getScopedForms(undefined).forEach((f) => {
      if (f?.id && !formMap.has(f.id)) {
        formMap.set(f.id, f);
      }
    });
    this.getScopedResponses(undefined).forEach((r) => {
      if (r?.id && !responseMap.has(r.id)) {
        responseMap.set(r.id, r);
      }
    });

    // Ensure Universal Admin account metadata appears cleanly
    if (!userMap.has(UNIVERSAL_ADMIN_EMAIL.toLowerCase())) {
      userMap.set(UNIVERSAL_ADMIN_EMAIL.toLowerCase(), {
        uid: 'admin-1',
        email: UNIVERSAL_ADMIN_EMAIL,
        displayName: 'Universal Administrator',
        organizationName: 'Forgex Network Master',
        status: 'active',
        role: 'universal_admin',
        authProvider: 'google+email',
        emailVerified: true,
        hasPassword: true,
        credentialLabel: 'Server Passcode (scrypt) + Google OAuth',
        createdAt: new Date().toISOString(),
      });
    }

    const allForms = Array.from(formMap.values()).sort(
      (a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime()
    );
    const allResponses = Array.from(responseMap.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );

    allForms.forEach((f) => {
      const email = (f.ownerEmail || UNIVERSAL_ADMIN_EMAIL).toLowerCase();
      if (!userMap.has(email)) {
        userMap.set(email, {
          uid: f.ownerId || `user-${email}`,
          email: f.ownerEmail || UNIVERSAL_ADMIN_EMAIL,
          displayName: (f.ownerEmail || UNIVERSAL_ADMIN_EMAIL).split('@')[0],
          status: 'active',
          role: email === UNIVERSAL_ADMIN_EMAIL.toLowerCase() ? 'universal_admin' : 'user',
          authProvider: 'email',
          emailVerified: false,
          hasPassword: true,
          credentialLabel: 'Creator Workspace Account',
          createdAt: f.createdAt || new Date().toISOString(),
        });
      }
    });

    this.setScopedForms(allForms, undefined);
    this.setScopedResponses(allResponses, undefined);

    return {
      users: Array.from(userMap.values()),
      forms: allForms,
      responses: allResponses,
      activities,
      visits,
      iamAvailable,
    };
  }

  async getAllUsers(): Promise<UserAccount[]> {
    const overview = await this.getAdminOverview();
    return overview.users;
  }

  async updateUserStatus(uid: string, status: 'active' | 'suspended'): Promise<void> {
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/admin/users/${encodeURIComponent(uid)}/status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status }),
      });
    } catch {
      // proceed with client SDK
    }

    try {
      await setDoc(
        doc(db, 'users', uid),
        cleanForFirestore({ status, updatedAt: new Date().toISOString() }),
        { merge: true }
      );
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `users/${uid}`);
    }
  }

  async deleteUserAccountWorkspace(user: UserAccount): Promise<void> {
    // 1. Delete via server API (clears SMTP vault + Auth + Firestore if IAM permits)
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/admin/users/${encodeURIComponent(user.uid)}`, {
        method: 'DELETE',
        headers,
      });
    } catch {
      // continue with client SDK cleanup
    }

    // 2. Delete user forms, responses, and settings via client SDK
    const allForms = await this.getForms();
    const userForms = allForms.filter(
      (f) => f.ownerId === user.uid || (user.email && f.ownerEmail?.toLowerCase() === user.email.toLowerCase())
    );
    for (const f of userForms) {
      await this.deleteForm(f.id, true);
    }

    const allLogs = await this.getEmailLogs();
    const userLogs = allLogs.filter((l) => l.ownerId === user.uid);
    for (const log of userLogs) {
      await deleteDoc(doc(db, 'email_logs', log.id)).catch(() => {});
    }

    await deleteDoc(doc(db, 'settings', `site_${user.uid}`)).catch(() => {});
    await deleteDoc(doc(db, 'users', user.uid)).catch(() => {});
  }

  // =========================================================================
  // INCREMENTAL SAFE OWNERSHIP MIGRATION (NON-DESTRUCTIVE)
  // =========================================================================

  async runOwnershipMigration(
    defaultOwnerId: string = 'admin-1',
    defaultOwnerEmail: string = UNIVERSAL_ADMIN_EMAIL
  ): Promise<{ formsUpdated: number; responsesUpdated: number; lookupsCreated: number }> {
    let formsUpdated = 0;
    let responsesUpdated = 0;
    let lookupsCreated = 0;

    const formsSnap = await getDocs(collection(db, 'forms'));
    const formOwnerMap = new Map<string, { ownerId: string; ownerEmail: string; slug: string; title: string }>();

    for (const fDoc of formsSnap.docs) {
      const f = fDoc.data() as EventForm;
      const effectiveOwnerId = f.ownerId || defaultOwnerId;
      const effectiveOwnerEmail = f.ownerEmail || defaultOwnerEmail;
      formOwnerMap.set(fDoc.id, {
        ownerId: effectiveOwnerId,
        ownerEmail: effectiveOwnerEmail,
        slug: f.slug,
        title: f.title,
      });

      if (!f.ownerId || !f.ownerEmail) {
        await updateDoc(doc(db, 'forms', fDoc.id), {
          ownerId: effectiveOwnerId,
          ownerEmail: effectiveOwnerEmail,
        });
        formsUpdated++;
      }
    }

    const respSnap = await getDocs(collection(db, 'responses'));
    for (const rDoc of respSnap.docs) {
      const r = rDoc.data() as FormResponse;
      const parentInfo = formOwnerMap.get(r.formId);
      const effectiveOwnerId = r.ownerId || parentInfo?.ownerId || defaultOwnerId;
      const effectiveOwnerEmail = r.ownerEmail || parentInfo?.ownerEmail || defaultOwnerEmail;

      if (!r.ownerId) {
        await updateDoc(doc(db, 'responses', rDoc.id), {
          ownerId: effectiveOwnerId,
          ownerEmail: effectiveOwnerEmail,
        });
        responsesUpdated++;
      }

      if (r.reference) {
        const lookupRef = doc(db, 'pass_lookups', r.reference.toUpperCase());
        const existingLookup = await getDoc(lookupRef).catch(() => null);
        if (!existingLookup || !existingLookup.exists()) {
          const lookup: PassLookup = {
            reference: r.reference.toUpperCase(),
            responseId: r.id,
            formId: r.formId,
            formSlug: r.formSlug || parentInfo?.slug || '',
            formTitle: r.formTitle || parentInfo?.title || '',
            ownerId: effectiveOwnerId,
            fullName: r.fullName || 'Attendee',
            parent_registration_id: r.parent_registration_id || null,
            childReferences: [],
            status: r.status || 'confirmed',
            checkedIn: Boolean(r.checkedIn),
            createdAt: r.createdAt || new Date().toISOString(),
          };
          await setDoc(lookupRef, cleanForFirestore(lookup)).catch(() => {});
          lookupsCreated++;
        }
      }
    }

    return { formsUpdated, responsesUpdated, lookupsCreated };
  }

  // =========================================================================
  // SITE SETTINGS (SCOPED BY WORKSPACE OR GLOBAL)
  // =========================================================================

  async getSiteSettings(ownerId?: string): Promise<SiteSettings> {
    const docId = ownerId ? `site_${ownerId}` : 'site';
    try {
      const siteSnap = await getDoc(doc(db, 'settings', docId));
      if (siteSnap.exists()) {
        const raw = siteSnap.data() as SiteSettings;
        const merged = ownerId
          ? {
              ...DEFAULT_SITE_SETTINGS,
              ...raw,
              siteName: DEFAULT_SITE_SETTINGS.siteName,
              siteTagline: DEFAULT_SITE_SETTINGS.siteTagline,
              footerText: DEFAULT_SITE_SETTINGS.footerText,
            }
          : { ...DEFAULT_SITE_SETTINGS, ...raw };
        this.setScopedSiteSettings(merged, ownerId);
        return merged;
      }
    } catch {
      // fall back to local cache
    }
    const cached = this.getScopedSiteSettings(ownerId);
    return ownerId
      ? {
          ...cached,
          siteName: DEFAULT_SITE_SETTINGS.siteName,
          siteTagline: DEFAULT_SITE_SETTINGS.siteTagline,
          footerText: DEFAULT_SITE_SETTINGS.footerText,
        }
      : cached;
  }

  async saveSiteSettings(settings: SiteSettings, ownerId?: string): Promise<SiteSettings> {
    const payload: SiteSettings = ownerId
      ? {
          ...settings,
          ownerId,
          siteName: DEFAULT_SITE_SETTINGS.siteName,
          siteTagline: DEFAULT_SITE_SETTINGS.siteTagline,
          footerText: DEFAULT_SITE_SETTINGS.footerText,
        }
      : { ...settings };
    this.setScopedSiteSettings(payload, ownerId);

    const docId = ownerId ? `site_${ownerId}` : 'site';
    const docRef = doc(db, 'settings', docId);
    try {
      if (ownerId) {
        const snap = await getDoc(docRef).catch(() => null);
        if (snap && snap.exists()) {
          await updateDoc(
            docRef,
            cleanForFirestore({
              ownerId,
              organizationName: payload.organizationName,
              contactEmail: payload.contactEmail,
              accentColor: payload.accentColor,
              allowPublicRegistration: payload.allowPublicRegistration,
              enableEmailConfirmations: payload.enableEmailConfirmations,
            })
          );
        } else {
          await setDoc(docRef, cleanForFirestore(payload));
        }
      } else {
        await setDoc(docRef, cleanForFirestore(payload));
      }
    } catch (e) {
      console.warn('Firestore saveSiteSettings sync:', e);
    }
    return payload;
  }

  subscribeSiteSettings(callback: (settings: SiteSettings) => void, ownerId?: string): () => void {
    const initial = this.getScopedSiteSettings(ownerId);
    callback(
      ownerId
        ? {
            ...initial,
            siteName: DEFAULT_SITE_SETTINGS.siteName,
            siteTagline: DEFAULT_SITE_SETTINGS.siteTagline,
            footerText: DEFAULT_SITE_SETTINGS.footerText,
          }
        : initial
    );
    const docId = ownerId ? `site_${ownerId}` : 'site';
    try {
      return onSnapshot(
        doc(db, 'settings', docId),
        (snap) => {
          if (snap.exists()) {
            const raw = snap.data() as SiteSettings;
            const data = ownerId
              ? {
                  ...DEFAULT_SITE_SETTINGS,
                  ...raw,
                  siteName: DEFAULT_SITE_SETTINGS.siteName,
                  siteTagline: DEFAULT_SITE_SETTINGS.siteTagline,
                  footerText: DEFAULT_SITE_SETTINGS.footerText,
                }
              : { ...DEFAULT_SITE_SETTINGS, ...raw };
            this.setScopedSiteSettings(data, ownerId);
            callback(data);
          }
        },
        () => {
          const fallback = this.getScopedSiteSettings(ownerId);
          callback(
            ownerId
              ? {
                  ...fallback,
                  siteName: DEFAULT_SITE_SETTINGS.siteName,
                  siteTagline: DEFAULT_SITE_SETTINGS.siteTagline,
                  footerText: DEFAULT_SITE_SETTINGS.footerText,
                }
              : fallback
          );
        }
      );
    } catch {
      return () => {};
    }
  }

  // =========================================================================
  // FORMS (SCOPED BY OWNER OR ALL FOR UNIVERSAL ADMIN)
  // =========================================================================

  async seedRemoteIfEmpty(ownerId?: string) {
    await this.getForms(ownerId);
  }

  async getForms(ownerId?: string): Promise<EventForm[]> {
    const mergedMap = new Map<string, EventForm>();

    // In Universal Admin scope (!ownerId), merge cross-tenant server forms too
    if (!ownerId && adminMemoryToken) {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/admin/overview', { headers, credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.forms)) {
            data.forms.forEach((f: EventForm) => {
              if (f?.id) mergedMap.set(f.id, f);
            });
          }
        }
      } catch {
        // non-blocking
      }
    }

    try {
      const q = ownerId
        ? query(collection(db, 'forms'), where('ownerId', '==', ownerId))
        : collection(db, 'forms');
      const snap = await getDocs(q);
      snap.docs.forEach((d) => {
        const f = d.data() as EventForm;
        if (f?.id) mergedMap.set(f.id, f);
      });
      this.getScopedForms(ownerId).forEach((f) => {
        if (f?.id && !mergedMap.has(f.id)) mergedMap.set(f.id, f);
      });
      const sorted = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
      );
      this.setScopedForms(sorted, ownerId);
      return this.getScopedForms(ownerId);
    } catch (err) {
      console.warn('Using persistent local forms cache due to:', err);
      this.getScopedForms(ownerId).forEach((f) => {
        if (f?.id && !mergedMap.has(f.id)) mergedMap.set(f.id, f);
      });
      const fallbackList = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
      );
      if (fallbackList.length > 0) this.setScopedForms(fallbackList, ownerId);
      return this.getScopedForms(ownerId);
    }
  }

  getCachedForm(slugOrId: string, ownerId?: string): EventForm | null {
    if (!slugOrId) return null;
    const scoped = this.getScopedForms(ownerId);
    const hit = scoped.find((f) => f.id === slugOrId || f.slug === slugOrId);
    if (hit) return hit;

    if (slugOrId === DEFAULT_WORSHIP_ENCOUNTER_FORM.id || slugOrId === DEFAULT_WORSHIP_ENCOUNTER_FORM.slug) {
      return DEFAULT_WORSHIP_ENCOUNTER_FORM;
    }

    // For public links, check any cached scope if same session previewing
    if (!ownerId) {
      for (const list of this.formsByScope.values()) {
        const found = list.find((f) => f.id === slugOrId || f.slug === slugOrId);
        if (found) return found;
      }
    }
    return null;
  }

  async getFormBySlug(slugOrId: string, ownerId?: string): Promise<EventForm | null> {
    if (!slugOrId) return null;
    const cached = this.getCachedForm(slugOrId, ownerId);

    // 1. Direct document ID read (works for public published docs AND owner's drafts)
    try {
      const docSnap = await getDoc(doc(db, 'forms', slugOrId));
      if (docSnap.exists()) {
        const fetched = docSnap.data() as EventForm;
        if (!ownerId || fetched.ownerId === ownerId) {
          return fetched;
        }
      }
    } catch {
      // continue to query
    }

    // 2. Public query by slug where status == 'published' (strict rules compatible)
    try {
      const pubQ = query(
        collection(db, 'forms'),
        where('slug', '==', slugOrId),
        where('status', '==', 'published')
      );
      const pubSnap = await getDocs(pubQ);
      if (!pubSnap.empty) {
        return pubSnap.docs[0].data() as EventForm;
      }
    } catch {
      // continue
    }

    // 3. Authenticated owner query by slug (covers drafts/closed forms in FormBuilder)
    const activeUid = ownerId || auth.currentUser?.uid;
    if (activeUid) {
      try {
        const ownerQ = query(
          collection(db, 'forms'),
          where('slug', '==', slugOrId),
          where('ownerId', '==', activeUid)
        );
        const ownerSnap = await getDocs(ownerQ);
        if (!ownerSnap.empty) {
          return ownerSnap.docs[0].data() as EventForm;
        }
      } catch {
        // continue
      }
    }

    // 4. Universal Admin fallback across all forms
    if (!ownerId && !auth.currentUser) {
      try {
        const adminForms = await this.getForms();
        const found = adminForms.find((f) => f.slug === slugOrId || f.id === slugOrId);
        if (found) return found;
      } catch {
        // ignore
      }
    }

    if (slugOrId === DEFAULT_WORSHIP_ENCOUNTER_FORM.id || slugOrId === DEFAULT_WORSHIP_ENCOUNTER_FORM.slug) {
      return DEFAULT_WORSHIP_ENCOUNTER_FORM;
    }

    return cached;
  }

  async saveForm(form: EventForm): Promise<EventForm> {
    const ownerId = form.ownerId || auth.currentUser?.uid || 'admin-1';
    const ownerEmail = form.ownerEmail || auth.currentUser?.email || UNIVERSAL_ADMIN_EMAIL;
    const updatedForm: EventForm = {
      ...form,
      ownerId,
      ownerEmail,
      updatedAt: new Date().toISOString(),
    };

    const currentList = [...this.getScopedForms(ownerId)];
    const idx = currentList.findIndex((f) => f.id === updatedForm.id);
    if (idx >= 0) currentList[idx] = updatedForm;
    else currentList.unshift(updatedForm);
    this.setScopedForms(currentList, ownerId);

    if (this.formsByScope.has('universal_admin')) {
      const adminList = [...this.getScopedForms(undefined)];
      const aIdx = adminList.findIndex((f) => f.id === updatedForm.id);
      if (aIdx >= 0) adminList[aIdx] = updatedForm;
      else adminList.unshift(updatedForm);
      this.setScopedForms(adminList, undefined);
    }

    const cleaned = cleanForFirestore(updatedForm);
    // Mirror to encrypted server cross-tenant store so Universal Admin always sees every user's forms
    getAuthHeaders()
      .then((headers) =>
        fetch('/api/workspace/forms', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ form: cleaned }),
        })
      )
      .catch(() => {});

    try {
      await setDoc(doc(db, 'forms', updatedForm.id), cleaned);
    } catch (err) {
      if (!userMemoryToken && !adminMemoryToken) {
        console.error('Firestore saveForm failed:', err);
        throw err;
      }
      console.warn('Firestore saveForm mirror notice (saved to server & local cache):', err);
    }

    return updatedForm;
  }

  async deleteForm(formId: string, deleteResponsesToo: boolean = true, ownerId?: string): Promise<boolean> {
    const scopeList = this.getScopedForms(ownerId).filter((f) => f.id !== formId);
    this.setScopedForms(scopeList, ownerId);

    if (deleteResponsesToo) {
      const currentResp = this.getScopedResponses(ownerId);
      const toDelete = currentResp.filter((r) => r.formId === formId);
      this.setScopedResponses(
        currentResp.filter((r) => r.formId !== formId),
        ownerId
      );

      for (const r of toDelete) {
        deleteDoc(doc(db, 'responses', r.id)).catch(() => {});
        deleteDoc(doc(db, 'forms', formId, 'responses', r.id)).catch(() => {});
        if (r.reference) {
          deleteDoc(doc(db, 'pass_lookups', r.reference.toUpperCase())).catch(() => {});
        }
      }
    }

    getAuthHeaders()
      .then((headers) =>
        fetch(`/api/workspace/forms/${encodeURIComponent(formId)}?deleteResponses=${deleteResponsesToo}`, {
          method: 'DELETE',
          headers,
          credentials: 'include',
        })
      )
      .catch(() => {});

    try {
      await deleteDoc(doc(db, 'forms', formId));
      return true;
    } catch (err) {
      console.warn('Firestore deleteForm notice:', err);
      return true;
    }
  }

  async updateFormStatus(formId: string, status: FormStatus, ownerId?: string): Promise<EventForm | null> {
    const list = [...this.getScopedForms(ownerId)];
    let target = list.find((item) => item.id === formId);
    if (!target) {
      const fetched = await this.getFormBySlug(formId, ownerId);
      if (fetched) target = fetched;
    }
    if (!target) return null;

    target.status = status;
    target.updatedAt = new Date().toISOString();
    this.setScopedForms(list, ownerId);

    try {
      await updateDoc(doc(db, 'forms', formId), {
        status,
        updatedAt: target.updatedAt,
      });
    } catch (e) {
      console.warn('Firestore updateFormStatus sync notice:', e);
    }
    return target;
  }

  async unpublishForm(formId: string, ownerId?: string): Promise<EventForm | null> {
    return this.updateFormStatus(formId, 'draft', ownerId);
  }

  async publishForm(formId: string, ownerId?: string): Promise<EventForm | null> {
    return this.updateFormStatus(formId, 'published', ownerId);
  }

  async duplicateForm(formId: string, ownerId?: string): Promise<EventForm | null> {
    const original =
      this.getScopedForms(ownerId).find((f) => f.id === formId) ||
      (await this.getFormBySlug(formId, ownerId));
    if (!original) return null;

    const newId = `form-${Date.now()}`;
    const newSlug = `${original.slug}-copy-${Math.floor(Math.random() * 900 + 100)}`;
    const duplicated: EventForm = {
      ...original,
      id: newId,
      slug: newSlug,
      title: `${original.title} (Copy)`,
      status: 'draft',
      ownerId: ownerId || original.ownerId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      responseCount: 0,
    };

    return await this.saveForm(duplicated);
  }

  // =========================================================================
  // RESPONSES & NON-PII PASS LOOKUPS
  // =========================================================================

  async getResponses(formId?: string, ownerId?: string): Promise<FormResponse[]> {
    const mergedMap = new Map<string, FormResponse>();

    if (!ownerId && adminMemoryToken) {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/admin/overview', { headers, credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.responses)) {
            data.responses.forEach((r: FormResponse) => {
              if (r?.id) mergedMap.set(r.id, r);
            });
          }
        }
      } catch {
        // non-blocking
      }
    }

    try {
      const q = ownerId
        ? query(collection(db, 'responses'), where('ownerId', '==', ownerId))
        : formId && formId !== 'all'
        ? query(collection(db, 'responses'), where('formId', '==', formId))
        : collection(db, 'responses');
      const snap = await getDocs(q);
      snap.docs.forEach((d) => {
        const r = d.data() as FormResponse;
        if (r?.id) mergedMap.set(r.id, r);
      });
      this.getScopedResponses(ownerId).forEach((r) => {
        if (r?.id && !mergedMap.has(r.id)) mergedMap.set(r.id, r);
      });
      const sorted = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      if (!formId || formId === 'all') {
        this.setScopedResponses(sorted, ownerId);
      }
      const scoped = this.getScopedResponses(ownerId);
      return formId && formId !== 'all' ? scoped.filter((r) => r.formId === formId) : scoped;
    } catch (err) {
      console.warn('Using local responses cache due to:', err);
      this.getScopedResponses(ownerId).forEach((r) => {
        if (r?.id && !mergedMap.has(r.id)) mergedMap.set(r.id, r);
      });
      const cached = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      if ((!formId || formId === 'all') && cached.length > 0) {
        this.setScopedResponses(cached, ownerId);
      }
      return formId && formId !== 'all' ? cached.filter((r) => r.formId === formId) : cached;
    }
  }

  async deleteResponse(responseId: string, ownerId?: string): Promise<boolean> {
    const current = this.getScopedResponses(ownerId);
    const target = current.find((r) => r.id === responseId);
    this.setScopedResponses(
      current.filter((r) => r.id !== responseId),
      ownerId
    );

    try {
      await deleteDoc(doc(db, 'responses', responseId));
      if (target?.formId) {
        await deleteDoc(doc(db, 'forms', target.formId, 'responses', responseId)).catch(() => {});
      }
      if (target?.reference) {
        await deleteDoc(doc(db, 'pass_lookups', target.reference.toUpperCase())).catch(() => {});
      }
      return true;
    } catch (err) {
      console.warn('Firestore deleteResponse notice:', err);
      return true;
    }
  }

  async deleteResponsesForForm(formId: string, ownerId?: string): Promise<number> {
    const current = this.getScopedResponses(ownerId);
    const toDelete = current.filter((r) => r.formId === formId);
    this.setScopedResponses(
      current.filter((r) => r.formId !== formId),
      ownerId
    );

    for (const r of toDelete) {
      deleteDoc(doc(db, 'responses', r.id)).catch(() => {});
      deleteDoc(doc(db, 'forms', formId, 'responses', r.id)).catch(() => {});
      if (r.reference) {
        deleteDoc(doc(db, 'pass_lookups', r.reference.toUpperCase())).catch(() => {});
      }
    }
    return toDelete.length;
  }

  async clearAllResponses(ownerId?: string): Promise<number> {
    const all = await this.getResponses(undefined, ownerId);
    this.setScopedResponses([], ownerId);
    for (const r of all) {
      deleteDoc(doc(db, 'responses', r.id)).catch(() => {});
      if (r.formId) {
        deleteDoc(doc(db, 'forms', r.formId, 'responses', r.id)).catch(() => {});
      }
      if (r.reference) {
        deleteDoc(doc(db, 'pass_lookups', r.reference.toUpperCase())).catch(() => {});
      }
    }
    return all.length;
  }

  async getResponseById(responseId: string, ownerId?: string): Promise<FormResponse | null> {
    try {
      const snap = await getDoc(doc(db, 'responses', responseId));
      if (snap.exists()) {
        return snap.data() as FormResponse;
      }
    } catch {
      // fallback
    }
    const cached = this.getScopedResponses(ownerId);
    return cached.find((r) => r.id === responseId) || null;
  }

  async getPassLookupByReference(reference: string): Promise<PassLookup | null> {
    const cleanRef = reference.trim().toUpperCase();
    if (!cleanRef) return null;
    try {
      const snap = await getDoc(doc(db, 'pass_lookups', cleanRef));
      if (snap.exists()) {
        return snap.data() as PassLookup;
      }
    } catch {
      // fallback to authenticated query if signed in
    }

    // Default Worship Encounter 3.0 Pass Lookups Fallback
    const defaultHit = DEFAULT_WORSHIP_ENCOUNTER_LOOKUPS.find((l) => l.reference === cleanRef);
    if (defaultHit) return defaultHit;

    if (auth.currentUser) {
      try {
        const q = query(
          collection(db, 'responses'),
          where('ownerId', '==', auth.currentUser.uid),
          where('reference', '==', cleanRef)
        );
        const snap = await getDocs(q);
        if (!snap.empty) {
          const r = snap.docs[0].data() as FormResponse;
          return {
            reference: r.reference,
            responseId: r.id,
            formId: r.formId,
            formSlug: r.formSlug,
            formTitle: r.formTitle,
            ownerId: r.ownerId || 'admin-1',
            fullName: r.fullName,
            parent_registration_id: r.parent_registration_id || null,
            childReferences: [],
            status: r.status,
            checkedIn: r.checkedIn,
            createdAt: r.createdAt,
          };
        }
      } catch {
        // ignore
      }
    }

    return null;
  }

  async getChildPassesByParent(parentLookup: PassLookup): Promise<FormResponse[]> {
    const results: FormResponse[] = [];
    const childRefs = Array.isArray(parentLookup.childReferences) ? parentLookup.childReferences : [];
    for (const ref of childRefs) {
      const child = await this.getPassLookupByReference(ref);
      if (child) {
        results.push({
          id: child.responseId,
          formId: child.formId,
          formTitle: child.formTitle,
          formSlug: child.formSlug,
          ownerId: child.ownerId,
          reference: child.reference,
          fullName: child.fullName,
          email: '',
          answers: {},
          checkedIn: child.checkedIn,
          status: child.status,
          parent_registration_id: child.parent_registration_id || parentLookup.reference,
          createdAt: child.createdAt,
        });
      }
    }
    return results;
  }

  async getResponseByReference(reference: string, ownerId?: string): Promise<FormResponse | null> {
    const cleanRef = reference.trim().toUpperCase();
    if (!cleanRef) return null;

    // 1. Check non-PII pass_lookups first (safe for unauthenticated PublicForm & Portal)
    const lookup = await this.getPassLookupByReference(cleanRef);
    if (lookup) {
      return {
        id: lookup.responseId,
        formId: lookup.formId,
        formTitle: lookup.formTitle,
        formSlug: lookup.formSlug,
        ownerId: lookup.ownerId,
        reference: lookup.reference,
        fullName: lookup.fullName,
        email: '',
        answers: {},
        checkedIn: lookup.checkedIn,
        status: lookup.status,
        parent_registration_id: lookup.parent_registration_id || undefined,
        createdAt: lookup.createdAt,
      };
    }

    // 2. Check authenticated / local cache
    const cached = this.getScopedResponses(ownerId);
    const localMatch = cached.find((r) => r.reference.toUpperCase() === cleanRef);
    if (localMatch) return localMatch;

    if (auth.currentUser || !ownerId) {
      const responses = await this.getResponses(undefined, ownerId);
      return responses.find((r) => r.reference.toUpperCase() === cleanRef) || null;
    }

    return null;
  }

  async updateResponseParent(
    responseId: string,
    parentReference: string | null,
    syncChurch: boolean = false,
    ownerId?: string
  ): Promise<FormResponse | null> {
    const list = this.getScopedResponses(ownerId);
    const resp = list.find((r) => r.id === responseId) || (await this.getResponseById(responseId, ownerId));
    if (!resp) return null;

    if (parentReference && parentReference.trim()) {
      const cleanRef = parentReference.trim().toUpperCase();
      resp.parent_registration_id = cleanRef;
      if (!resp.answers) resp.answers = {};
      resp.answers['parent_registration_id'] = cleanRef;
      resp.answers['Main Registrant Parent'] = cleanRef;
      resp.answers['Registration Type'] = 'Child / Dependent';

      if (syncChurch) {
        const parentResp = list.find(
          (p) => p.reference.toUpperCase() === cleanRef || p.id === cleanRef
        );
        if (parentResp) {
          const parentChurch =
            parentResp.answers?.['Church / Ministry'] ||
            parentResp.answers?.['church'] ||
            Object.entries(parentResp.answers || {}).find(
              ([k, v]) => typeof v === 'string' && (k.toLowerCase().includes('church') || k.toLowerCase().includes('ministry'))
            )?.[1];
          if (parentChurch) {
            resp.answers['Church / Ministry'] = parentChurch;
          }
        }
      }
    } else {
      delete resp.parent_registration_id;
      if (resp.answers) {
        delete resp.answers['parent_registration_id'];
        delete resp.answers['Main Registrant Parent'];
        if (resp.answers['Registration Type'] === 'Child / Dependent') {
          delete resp.answers['Registration Type'];
        }
      }
    }

    this.setScopedResponses(list, ownerId);
    try {
      await updateDoc(doc(db, 'responses', responseId), {
        parent_registration_id: resp.parent_registration_id || null,
        answers: cleanForFirestore(resp.answers || {}),
      });
      if (resp.reference) {
        await updateDoc(doc(db, 'pass_lookups', resp.reference.toUpperCase()), {
          parent_registration_id: resp.parent_registration_id || null,
        }).catch(() => {});
        if (resp.parent_registration_id) {
          await updateDoc(doc(db, 'pass_lookups', resp.parent_registration_id), {
            childReferences: arrayUnion(resp.reference.toUpperCase()),
          }).catch(() => {});
        }
      }
    } catch (e) {
      console.warn('Firestore updateResponseParent sync:', e);
    }
    return resp;
  }

  async batchUpdateResponsesParent(
    responseIds: string[],
    parentReference: string | null,
    syncChurch: boolean = false,
    ownerId?: string
  ): Promise<void> {
    for (const id of responseIds) {
      await this.updateResponseParent(id, parentReference, syncChurch, ownerId);
    }
  }

  async submitResponse(
    form: EventForm,
    answers: Record<string, any>,
    options?: { agentId?: string; agentName?: string; parent_registration_id?: string }
  ): Promise<{ response: FormResponse; isDuplicate: boolean }> {
    const ownerId = form.ownerId || 'admin-1';
    const ownerEmail = form.ownerEmail || UNIVERSAL_ADMIN_EMAIL;

    const emailQ = form.questions.find(
      (q) => q.type === 'email' || q.title.toLowerCase().includes('email')
    );
    const nameQ = form.questions.find(
      (q) => q.title.toLowerCase().includes('name') || (q.type === 'short_answer' && !q.title.toLowerCase().includes('phone'))
    );
    const phoneQ = form.questions.find(
      (q) => q.type === 'phone' || q.title.toLowerCase().includes('phone')
    );

    const emailField = Object.entries(answers).find(
      ([, v]) => typeof v === 'string' && v.includes('@') && v.includes('.')
    );
    const email = String(
      (emailQ && answers[emailQ.id]) ||
        (emailField ? emailField[1] : '') ||
        answers['q-email'] ||
        answers['qc-email'] ||
        answers['yr-email'] ||
        ''
    )
      .trim()
      .toLowerCase();

    const nameField = Object.entries(answers).find(
      ([k, v]) => k.toLowerCase().includes('name') && typeof v === 'string'
    );
    const rawName = String(
      (nameQ && answers[nameQ.id]) ||
        (nameField ? nameField[1] : '') ||
        answers['q-name'] ||
        answers['qc-name'] ||
        answers['yr-name'] ||
        ''
    ).trim();

    const fullName =
      rawName ||
      ((Object.entries(answers).find(
        ([, v]) =>
          typeof v === 'string' &&
          v.length > 2 &&
          !v.includes('@') &&
          !v.startsWith('+') &&
          !/^\d+$/.test(v) &&
          v !== 'Yes' &&
          v !== 'No'
      )?.[1] as string) ||
        'Attendee');

    const phoneField = Object.entries(answers).find(
      ([k, v]) => k.toLowerCase().includes('phone') && typeof v === 'string'
    );
    const phone = String(
      (phoneQ && answers[phoneQ.id]) || (phoneField ? phoneField[1] : '') || answers['q-phone'] || ''
    ).trim();

    const rawParent =
      options?.parent_registration_id ||
      answers['parent_registration_id'] ||
      answers['parent_code'] ||
      answers['Main Registrant Parent'] ||
      undefined;
    const parentRegistrationId = rawParent ? String(rawParent).trim().toUpperCase() : undefined;

    // Duplicate check within owner's local cache only (never scans other users' PII)
    const scopedCached = this.getScopedResponses(ownerId);
    const existing = scopedCached.find(
      (r) => r.formId === form.id && r.email.toLowerCase() === email && email !== ''
    );
    if (existing && !options?.agentId && !parentRegistrationId) {
      return { response: existing, isDuplicate: true };
    }

    const randomHex = Math.random().toString(36).substring(2, 6).toUpperCase();
    const reference = `EVT-2026-${randomHex}`;
    const createdAt = new Date().toISOString();

    const newResponse: FormResponse = {
      id: `resp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      formId: form.id,
      formTitle: form.title,
      formSlug: form.slug,
      ownerId,
      ownerEmail,
      reference,
      fullName: fullName || 'Attendee',
      email: email || 'registrant@example.com',
      phone,
      answers,
      checkedIn: false,
      status: 'confirmed',
      agentId: options?.agentId,
      agentName: options?.agentName,
      parent_registration_id: parentRegistrationId,
      createdAt,
    };

    const passLookup: PassLookup = {
      reference,
      responseId: newResponse.id,
      formId: form.id,
      formSlug: form.slug,
      formTitle: form.title,
      ownerId,
      fullName: newResponse.fullName,
      parent_registration_id: parentRegistrationId || null,
      childReferences: [],
      status: 'confirmed',
      checkedIn: false,
      createdAt,
    };

    scopedCached.unshift(newResponse);
    this.setScopedResponses(scopedCached, ownerId);

    // Mirror registration to encrypted server store so Universal Admin tracks every public & agent submission
    getAuthHeaders()
      .then((headers) =>
        fetch('/api/public/responses', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ response: cleanForFirestore(newResponse) }),
        })
      )
      .catch(() => {});

    this.enqueueSubmission({
      id: newResponse.id,
      formId: form.id,
      response: newResponse,
      passLookup,
      attempts: 0,
      queuedAt: createdAt,
    });

    const settings = this.getScopedSiteSettings(ownerId);
    if (settings.enableEmailConfirmations && email && auth.currentUser) {
      this.addEmailLog(
        {
          ownerId,
          subject: `Your Registration & Digital Pass for ${form.title} (${reference})`,
          recipientsCount: 1,
          formId: form.id,
          formTitle: form.title,
          status: 'sent',
          recipientType: 'form_specific',
          sender: settings.contactEmail || ownerEmail,
        },
        ownerId
      ).catch(() => {});
    }

    return { response: newResponse, isDuplicate: false };
  }

  async checkInAttendee(responseId: string, officerName: string, ownerId?: string): Promise<FormResponse | null> {
    const list = this.getScopedResponses(ownerId);
    const resp = list.find((r) => r.id === responseId) || (await this.getResponseById(responseId, ownerId));
    if (!resp) return null;

    resp.checkedIn = true;
    resp.checkedInAt = new Date().toISOString();
    resp.checkedInBy = officerName;
    resp.status = 'attended';

    this.setScopedResponses(list, ownerId);

    getAuthHeaders()
      .then((headers) =>
        fetch(`/api/workspace/responses/${encodeURIComponent(responseId)}/status`, {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({
            checkedIn: true,
            checkedInAt: resp.checkedInAt,
            checkedInBy: officerName,
            status: 'attended',
          }),
        })
      )
      .catch(() => {});

    try {
      await updateDoc(doc(db, 'responses', responseId), {
        checkedIn: true,
        checkedInAt: resp.checkedInAt,
        checkedInBy: officerName,
        status: 'attended',
      });
      if (resp.reference) {
        await updateDoc(doc(db, 'pass_lookups', resp.reference.toUpperCase()), {
          checkedIn: true,
          status: 'attended',
        }).catch(() => {});
      }
    } catch (err) {
      console.warn('Firestore checkIn sync:', err);
    }

    return resp;
  }

  async updateResponseStatus(
    responseId: string,
    status: FormResponse['status'],
    ownerId?: string
  ): Promise<void> {
    const list = this.getScopedResponses(ownerId);
    const resp = list.find((r) => r.id === responseId) || (await this.getResponseById(responseId, ownerId));
    if (resp) {
      resp.status = status;
      if (status === 'attended') {
        resp.checkedIn = true;
        resp.checkedInAt = new Date().toISOString();
      } else if (status === 'confirmed') {
        resp.checkedIn = false;
        resp.checkedInAt = undefined;
      }
      this.setScopedResponses(list, ownerId);

      getAuthHeaders()
        .then((headers) =>
          fetch(`/api/workspace/responses/${encodeURIComponent(responseId)}/status`, {
            method: 'POST',
            headers,
            credentials: 'include',
            body: JSON.stringify({
              status,
              checkedIn: resp.checkedIn,
              checkedInAt: resp.checkedInAt || undefined,
            }),
          })
        )
        .catch(() => {});

      try {
        await updateDoc(doc(db, 'responses', responseId), {
          status,
          checkedIn: resp.checkedIn,
          checkedInAt: resp.checkedInAt || null,
        });
        if (resp.reference) {
          await updateDoc(doc(db, 'pass_lookups', resp.reference.toUpperCase()), {
            status,
            checkedIn: resp.checkedIn,
          }).catch(() => {});
        }
      } catch (e) {
        console.warn('Firestore updateResponseStatus sync:', e);
      }
    }
  }

  // =========================================================================
  // EMAIL LOGS (SCOPED BY OWNER)
  // =========================================================================

  async getEmailLogs(ownerId?: string): Promise<EmailLog[]> {
    try {
      const q = ownerId
        ? query(collection(db, 'email_logs'), where('ownerId', '==', ownerId))
        : collection(db, 'email_logs');
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => d.data() as EmailLog);
      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      this.setScopedEmailLogs(list, ownerId);
      return list;
    } catch {
      return this.getScopedEmailLogs(ownerId);
    }
  }

  async addEmailLog(log: Omit<EmailLog, 'id' | 'timestamp'>, ownerId?: string): Promise<EmailLog> {
    const effectiveOwnerId = log.ownerId || ownerId || auth.currentUser?.uid || 'admin-1';
    const newLog: EmailLog = {
      ...log,
      ownerId: effectiveOwnerId,
      id: `log-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toISOString(),
    };
    const logs = [newLog, ...this.getScopedEmailLogs(ownerId)];
    this.setScopedEmailLogs(logs, ownerId);

    try {
      await setDoc(doc(db, 'email_logs', newLog.id), cleanForFirestore(newLog));
    } catch (e) {
      console.warn('Firestore email log write:', e);
    }
    return newLog;
  }

  async clearEmailLogs(ownerId?: string): Promise<void> {
    const all = await this.getEmailLogs(ownerId);
    this.setScopedEmailLogs([], ownerId);

    for (const l of all) {
      deleteDoc(doc(db, 'email_logs', l.id)).catch(() => {});
    }
  }

  // =========================================================================
  // ENCRYPTED PER-OWNER SMTP CONFIGURATION (SERVER-SIDE ONLY SECRETS)
  // =========================================================================

  async getSMTPSettings(ownerId?: string): Promise<SMTPSettings> {
    const targetOwnerId = ownerId || auth.currentUser?.uid || 'admin-1';
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/smtp/config?ownerId=${encodeURIComponent(targetOwnerId)}`, {
        headers,
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.config) {
          return {
            host: data.config.host || 'smtp.gmail.com',
            port: Number(data.config.port) || 587,
            user: data.config.user || '',
            pass: '', // Never populated in client state from server
            fromName: data.config.fromName || 'Event Notifications',
            fromEmail: data.config.fromEmail || data.config.user || '',
            enabled: data.config.enabled ?? true,
            hasPassword: Boolean(data.config.hasPassword),
          };
        }
      }
    } catch (e) {
      console.warn('Could not load SMTP config from backend:', e);
    }

    return { ...DEFAULT_SMTP_SETTINGS };
  }

  async saveSMTPSettings(settings: SMTPSettings, ownerId?: string): Promise<SMTPSettings> {
    const targetOwnerId = ownerId || auth.currentUser?.uid || 'admin-1';
    const headers = await getAuthHeaders();
    const res = await fetch('/api/smtp/save', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ownerId: targetOwnerId,
        host: settings.host,
        port: settings.port,
        user: settings.user,
        pass: settings.pass,
        fromName: settings.fromName,
        fromEmail: settings.fromEmail,
        enabled: settings.enabled,
      }),
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data?.error || 'Failed to save encrypted SMTP settings.');
    }

    // Store non-secret metadata mirror in Firestore smtp_configs/{ownerId} if caller is signed in to Firebase Auth
    if (auth.currentUser) {
      await setDoc(
        doc(db, 'smtp_configs', targetOwnerId),
        cleanForFirestore({
          ownerId: targetOwnerId,
          host: data.config.host,
          port: data.config.port,
          user: data.config.user,
          fromName: data.config.fromName,
          fromEmail: data.config.fromEmail,
          enabled: data.config.enabled,
          hasPassword: Boolean(data.config.hasPassword),
          updatedAt: new Date().toISOString(),
        }),
        { merge: true }
      ).catch(() => {});
    }

    return {
      host: data.config.host,
      port: data.config.port,
      user: data.config.user,
      pass: '',
      fromName: data.config.fromName,
      fromEmail: data.config.fromEmail,
      enabled: data.config.enabled,
      hasPassword: Boolean(data.config.hasPassword),
    };
  }

  async testSMTPConnection(
    settings: SMTPSettings,
    recipientEmail: string,
    ownerId?: string
  ): Promise<{ success: boolean; message?: string; error?: string }> {
    const targetOwnerId = ownerId || auth.currentUser?.uid || 'admin-1';
    const headers = await getAuthHeaders();
    const res = await fetch('/api/smtp/test', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ownerId: targetOwnerId,
        host: settings.host,
        port: settings.port,
        user: settings.user,
        pass: settings.pass,
        fromName: settings.fromName,
        fromEmail: settings.fromEmail,
        to: recipientEmail,
        sendTestEmail: true,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data?.error || 'SMTP test failed.');
    }
    return data;
  }

  // =========================================================================
  // REAL-TIME SUBSCRIPTIONS (SCOPED BY OWNER OR GLOBAL)
  // =========================================================================

  subscribeForms(callback: (forms: EventForm[]) => void, ownerId?: string): () => void {
    callback(this.getScopedForms(ownerId));

    try {
      const q = ownerId
        ? query(collection(db, 'forms'), where('ownerId', '==', ownerId))
        : collection(db, 'forms');
      return onSnapshot(
        q,
        (snap) => {
          const forms = snap.docs.map((d) => d.data() as EventForm);
          forms.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
          this.setScopedForms(forms, ownerId);
          callback(this.getScopedForms(ownerId));
        },
        (err) => {
          console.warn('Real-time forms listener notice:', err);
          callback(this.getScopedForms(ownerId));
        }
      );
    } catch {
      return () => {};
    }
  }

  subscribeResponses(
    callback: (responses: FormResponse[]) => void,
    formId?: string,
    ownerId?: string
  ): () => void {
    const filterFn = (items: FormResponse[]) =>
      formId && formId !== 'all' ? items.filter((r) => r.formId === formId) : items;
    callback(filterFn(this.getScopedResponses(ownerId)));

    try {
      const q = ownerId
        ? query(collection(db, 'responses'), where('ownerId', '==', ownerId))
        : collection(db, 'responses');
      return onSnapshot(
        q,
        (snap) => {
          const list = snap.docs.map((d) => d.data() as FormResponse);
          list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          this.setScopedResponses(list, ownerId);
          callback(filterFn(this.getScopedResponses(ownerId)));
        },
        (err) => {
          console.warn('Real-time responses listener notice:', err);
          callback(filterFn(this.getScopedResponses(ownerId)));
        }
      );
    } catch {
      return () => {};
    }
  }

  subscribeEmailLogs(callback: (logs: EmailLog[]) => void, ownerId?: string): () => void {
    callback(this.getScopedEmailLogs(ownerId));
    try {
      const q = ownerId
        ? query(collection(db, 'email_logs'), where('ownerId', '==', ownerId))
        : collection(db, 'email_logs');
      return onSnapshot(
        q,
        (snap) => {
          const list = snap.docs.map((d) => d.data() as EmailLog);
          list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
          this.setScopedEmailLogs(list, ownerId);
          callback(list);
        },
        () => {
          callback(this.getScopedEmailLogs(ownerId));
        }
      );
    } catch {
      return () => {};
    }
  }

  // =========================================================================
  // BACKUP & RESTORE
  // =========================================================================

  async exportFullBackup(ownerId?: string): Promise<string> {
    const [forms, responses, emailLogs, siteSettings] = await Promise.all([
      this.getForms(ownerId),
      this.getResponses(undefined, ownerId),
      this.getEmailLogs(ownerId),
      this.getSiteSettings(ownerId),
    ]);

    const backupPayload = {
      version: '2.1',
      scope: ownerId || 'universal_admin',
      exportedAt: new Date().toISOString(),
      siteSettings,
      forms,
      responses,
      emailLogs,
    };

    return JSON.stringify(backupPayload, null, 2);
  }

  async restoreFromBackup(
    jsonString: string,
    ownerId?: string
  ): Promise<{ success: boolean; formsCount: number; responsesCount: number; message: string }> {
    try {
      const parsed = JSON.parse(jsonString);
      if (!parsed || (!parsed.forms && !parsed.responses)) {
        return { success: false, formsCount: 0, responsesCount: 0, message: 'Invalid backup format' };
      }

      if (Array.isArray(parsed.forms) && parsed.forms.length > 0) {
        const scopedForms = parsed.forms.map((f: EventForm) =>
          ownerId ? { ...f, ownerId } : f
        );
        this.setScopedForms(scopedForms, ownerId);
        for (const f of scopedForms) {
          await setDoc(doc(db, 'forms', f.id), cleanForFirestore(f)).catch(() => {});
        }
      }

      if (Array.isArray(parsed.responses) && parsed.responses.length > 0) {
        const scopedResponses = parsed.responses.map((r: FormResponse) =>
          ownerId ? { ...r, ownerId } : r
        );
        this.setScopedResponses(scopedResponses, ownerId);
        for (const r of scopedResponses) {
          await setDoc(doc(db, 'responses', r.id), cleanForFirestore(r)).catch(() => {});
          if (r.reference) {
            await setDoc(
              doc(db, 'pass_lookups', r.reference.toUpperCase()),
              cleanForFirestore({
                reference: r.reference.toUpperCase(),
                responseId: r.id,
                formId: r.formId,
                formSlug: r.formSlug || '',
                formTitle: r.formTitle || '',
                ownerId: r.ownerId || ownerId || 'admin-1',
                fullName: r.fullName || 'Attendee',
                parent_registration_id: r.parent_registration_id || null,
                childReferences: [],
                status: r.status || 'confirmed',
                checkedIn: Boolean(r.checkedIn),
                createdAt: r.createdAt || new Date().toISOString(),
              })
            ).catch(() => {});
          }
        }
      }

      if (parsed.siteSettings) {
        await this.saveSiteSettings(parsed.siteSettings, ownerId);
      }

      return {
        success: true,
        formsCount: parsed.forms?.length || 0,
        responsesCount: parsed.responses?.length || 0,
        message: 'Event backup restored successfully.',
      };
    } catch {
      return {
        success: false,
        formsCount: 0,
        responsesCount: 0,
        message: 'Unable to restore backup. Please ensure you selected a valid backup file.',
      };
    }
  }

  // =========================================================================
  // KNOWLEDGE BASE & HELP DESK
  // =========================================================================

  async getKnowledgeBase(eventIdOrSlug: string): Promise<EventKnowledgeBase | null> {
    if (!eventIdOrSlug) return null;

    let kb: EventKnowledgeBase | null = null;
    const form = await this.getFormBySlug(eventIdOrSlug);
    const formId = form?.id || eventIdOrSlug;
    const formSlug = form?.slug || eventIdOrSlug;
    const keysToCheck = Array.from(new Set([eventIdOrSlug, formId, formSlug])).filter(Boolean);

    for (const key of keysToCheck) {
      try {
        const stored = localStorage.getItem(`eventform_kb_${key}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && (parsed.faqs?.length || parsed.sections?.length || parsed.overview)) {
            kb = parsed;
            break;
          } else if (!kb) {
            kb = parsed;
          }
        }
      } catch {
        // ignore
      }
    }

    for (const key of keysToCheck) {
      try {
        const docSnap = await getDoc(doc(db, 'knowledge_bases', key));
        if (docSnap.exists()) {
          const remoteKb = docSnap.data() as EventKnowledgeBase;
          if (remoteKb) {
            if (remoteKb.faqs?.length || remoteKb.sections?.length || remoteKb.overview) {
              kb = remoteKb;
              break;
            } else if (!kb) {
              kb = remoteKb;
            }
          }
        }
      } catch {
        // ignore
      }
    }

    if (!kb && form) {
      kb = {
        eventId: form.id,
        eventSlug: form.slug,
        eventTitle: form.title,
        ownerId: form.ownerId,
        overview: form.description || '',
        venueDetails: form.eventLocation || '',
        scheduleDetails: '',
        dressCode: '',
        contactPhone: '',
        contactEmail: form.ownerEmail || '',
        whatsappLink: '',
        socialLink: '',
        fallbackMessage: 'For further assistance, please contact the organizers.',
        fallbackLink: '',
        sections: [],
        faqs: [],
        contacts: [],
        updatedAt: new Date().toISOString(),
      };
      if (auth.currentUser) {
        await this.saveKnowledgeBase(kb).catch(() => {});
      }
    }

    if (kb) {
      if (!kb.sections) kb.sections = [];
      if (!kb.contacts) kb.contacts = [];
      if (!kb.faqs) kb.faqs = [];
      if (form) {
        kb.eventId = form.id;
        kb.eventSlug = form.slug;
        kb.eventTitle = form.title;
        if (!kb.ownerId) kb.ownerId = form.ownerId;
      }
      try {
        localStorage.setItem(`eventform_kb_${kb.eventId}`, JSON.stringify(kb));
        if (kb.eventSlug) {
          localStorage.setItem(`eventform_kb_${kb.eventSlug}`, JSON.stringify(kb));
        }
      } catch {
        // ignore
      }
    }

    return kb;
  }

  async saveKnowledgeBase(kb: EventKnowledgeBase): Promise<EventKnowledgeBase> {
    const form = await this.getFormBySlug(kb.eventId);
    const updatedKb: EventKnowledgeBase = {
      ...kb,
      eventSlug: kb.eventSlug || form?.slug || kb.eventSlug,
      eventTitle: kb.eventTitle || form?.title || kb.eventTitle,
      ownerId: kb.ownerId || form?.ownerId || auth.currentUser?.uid || 'admin-1',
      updatedAt: new Date().toISOString(),
    };

    try {
      localStorage.setItem(`eventform_kb_${updatedKb.eventId}`, JSON.stringify(updatedKb));
      if (updatedKb.eventSlug) {
        localStorage.setItem(`eventform_kb_${updatedKb.eventSlug}`, JSON.stringify(updatedKb));
      }
    } catch {
      // ignore
    }

    try {
      const cleaned = cleanForFirestore(updatedKb);
      await setDoc(doc(db, 'knowledge_bases', updatedKb.eventId), cleaned);
      if (updatedKb.eventSlug && updatedKb.eventSlug !== updatedKb.eventId) {
        await setDoc(doc(db, 'knowledge_bases', updatedKb.eventSlug), cleaned);
      }
    } catch (e) {
      console.warn('Firestore saveKnowledgeBase warning:', e);
    }

    return updatedKb;
  }

  async deleteKnowledgeBase(eventIdOrSlug: string): Promise<void> {
    try {
      localStorage.removeItem(`eventform_kb_${eventIdOrSlug}`);
      await deleteDoc(doc(db, 'knowledge_bases', eventIdOrSlug)).catch(() => {});
    } catch {
      // ignore
    }
  }

  async clearKnowledgeBaseContents(eventId: string): Promise<void> {
    try {
      const kb = await this.getKnowledgeBase(eventId);
      if (kb) {
        await this.saveKnowledgeBase({ ...kb, faqs: [], sections: [] });
      }
    } catch (e) {
      console.error('Failed to clear KB contents:', e);
    }
  }

  async recordHelpDeskInteraction(
    eventId: string,
    isNewUser: boolean = false,
    question: string = '',
    answer: string = ''
  ): Promise<{ uniqueUsers: number; responsesDelivered: number }> {
    const key = `helpdesk_stats_${eventId}`;
    let stats = { uniqueUsers: 0, responsesDelivered: 0 };
    try {
      const stored = localStorage.getItem(key);
      if (stored) stats = JSON.parse(stored);

      stats.responsesDelivered += 1;
      if (isNewUser) stats.uniqueUsers += 1;
      localStorage.setItem(key, JSON.stringify(stats));

      if (question && answer) {
        const parentForm = await this.getFormBySlug(eventId).catch(() => null);
        const ownerId = parentForm?.ownerId || 'admin-1';
        const interaction = {
          id: `int-${Date.now()}`,
          ownerId,
          question,
          answer,
          timestamp: new Date().toISOString(),
        };
        const intKey = `eventform_interactions_${eventId}`;
        const existingInts = JSON.parse(localStorage.getItem(intKey) || '[]');
        existingInts.unshift(interaction);
        localStorage.setItem(intKey, JSON.stringify(existingInts));

        setDoc(doc(db, 'helpdesk_analytics', eventId), { ...stats, ownerId }, { merge: true }).catch(() => {});
        setDoc(doc(db, 'helpdesk_analytics', eventId, 'interactions', interaction.id), interaction).catch(() => {});
      }
    } catch {
      // ignore
    }
    return stats;
  }

  async getHelpDeskStats(eventId: string): Promise<{ uniqueUsers: number; responsesDelivered: number }> {
    const key = `helpdesk_stats_${eventId}`;
    let stats = { uniqueUsers: 0, responsesDelivered: 0 };
    try {
      const docSnap = await getDoc(doc(db, 'helpdesk_analytics', eventId));
      if (docSnap.exists()) {
        stats = docSnap.data() as any;
        localStorage.setItem(key, JSON.stringify(stats));
      } else {
        const stored = localStorage.getItem(key);
        if (stored) stats = JSON.parse(stored);
      }
    } catch {
      try {
        const stored = localStorage.getItem(key);
        if (stored) stats = JSON.parse(stored);
      } catch {
        // ignore
      }
    }
    return stats;
  }

  async getHelpDeskInteractions(eventId: string, ownerId?: string): Promise<any[]> {
    let list: any[] = [];
    try {
      const stored = localStorage.getItem(`eventform_interactions_${eventId}`);
      if (stored) list = JSON.parse(stored);
    } catch {
      // ignore
    }

    try {
      const colRef = collection(db, 'helpdesk_analytics', eventId, 'interactions');
      const q = ownerId ? query(colRef, where('ownerId', '==', ownerId)) : colRef;
      const snap = await getDocs(q);
      const remote = snap.docs.map((d) => d.data());
      if (remote.length > 0) {
        const map = new Map();
        [...remote, ...list].forEach((item) => {
          if (item && item.id) map.set(item.id, item);
        });
        list = Array.from(map.values());
      }
    } catch {
      // ignore
    }

    return list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  async saveSupportRequest(request: { eventId: string; name: string; email: string; query: string }): Promise<any> {
    const id = `sup-${Date.now()}`;
    const parentForm = await this.getFormBySlug(request.eventId).catch(() => null);
    const ownerId = parentForm?.ownerId || 'admin-1';
    const reqData = {
      ...request,
      id,
      ownerId,
      status: 'pending',
      timestamp: new Date().toISOString(),
    };
    try {
      const key = `eventform_support_requests_${request.eventId}`;
      const existing = JSON.parse(localStorage.getItem(key) || '[]');
      existing.unshift(reqData);
      localStorage.setItem(key, JSON.stringify(existing));
    } catch {
      // ignore
    }

    try {
      await setDoc(doc(db, 'forms', request.eventId, 'support_requests', id), reqData);
    } catch {
      // ignore
    }

    return reqData;
  }

  async getSupportRequests(eventId: string, ownerId?: string): Promise<any[]> {
    let list: any[] = [];
    try {
      const stored = localStorage.getItem(`eventform_support_requests_${eventId}`);
      if (stored) list = JSON.parse(stored);
    } catch {
      // ignore
    }

    try {
      const colRef = collection(db, 'forms', eventId, 'support_requests');
      const q = ownerId ? query(colRef, where('ownerId', '==', ownerId)) : colRef;
      const snap = await getDocs(q);
      const remote = snap.docs.map((d) => d.data());
      if (remote.length > 0) {
        const map = new Map();
        [...remote, ...list].forEach((item) => {
          if (item && item.id) map.set(item.id, item);
        });
        list = Array.from(map.values());
      }
    } catch {
      // ignore
    }

    return list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  async updateSupportRequestStatus(eventId: string, id: string, status: 'pending' | 'replied'): Promise<void> {
    try {
      const key = `eventform_support_requests_${eventId}`;
      const existing = JSON.parse(localStorage.getItem(key) || '[]');
      const updated = existing.map((r: any) => (r.id === id ? { ...r, status } : r));
      localStorage.setItem(key, JSON.stringify(updated));
    } catch {
      // ignore
    }

    try {
      await updateDoc(doc(db, 'forms', eventId, 'support_requests', id), { status });
    } catch {
      // ignore
    }
  }

  async getPlatformSupportTickets(ownerId?: string): Promise<any[]> {
    let list: any[] = [];
    try {
      const stored = localStorage.getItem('eventform_platform_support_tickets');
      if (stored) list = JSON.parse(stored);
    } catch {
      // ignore
    }

    try {
      const colRef = collection(db, 'platform_support_tickets');
      const q = ownerId ? query(colRef, where('ownerId', '==', ownerId)) : colRef;
      const snap = await getDocs(q);
      const remote = snap.docs.map((d) => d.data());
      if (remote.length > 0) {
        const map = new Map();
        [...remote, ...list].forEach((item) => {
          if (item && item.id) map.set(item.id, item);
        });
        list = Array.from(map.values());
      }
    } catch {
      // ignore
    }

    return list.sort((a, b) => new Date(b.createdAt || b.timestamp || 0).getTime() - new Date(a.createdAt || a.timestamp || 0).getTime());
  }

  async savePlatformSupportTicket(ticket: any): Promise<void> {
    try {
      const stored = localStorage.getItem('eventform_platform_support_tickets');
      const list = stored ? JSON.parse(stored) : [];
      const index = list.findIndex((t: any) => t.id === ticket.id);
      if (index >= 0) {
        list[index] = ticket;
      } else {
        list.unshift(ticket);
      }
      localStorage.setItem('eventform_platform_support_tickets', JSON.stringify(list));
    } catch {
      // ignore
    }

    try {
      await setDoc(doc(db, 'platform_support_tickets', ticket.id), ticket, { merge: true });
    } catch {
      // ignore
    }
  }

  async getPlatformUpdates(): Promise<any[]> {
    const defaultUpdates: any[] = [
      {
        id: 'update-1',
        title: 'EventForm 2026 Platform Release',
        version: 'v2.6.0',
        date: '2026-12-01',
        description: 'Support & issue resolution desk, isolated event workspaces, outgoing email confirmations, and interactive walkthrough video guides.',
        type: 'major',
      },
      {
        id: 'update-2',
        title: 'Enhanced QR Pass Verification & Attendee Portal',
        version: 'v2.5.4',
        date: '2026-11-20',
        description: 'Self-service attendee pass lookup with EVT-2026 verification codes and live door check-in analytics.',
        type: 'feature',
      },
    ];

    const isRedactedInternalUpdate = (u: any) => {
      const text = `${u?.title || ''} ${u?.description || ''} ${u?.summary || ''}`;
      return /universal\s*admin|smtp\s*vault|admin\s*management\s*console|isholafelix/i.test(text);
    };

    let list: any[] = [...defaultUpdates];
    try {
      const stored = localStorage.getItem('eventform_platform_updates');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const cleaned = parsed.filter((u) => u && !isRedactedInternalUpdate(u));
          if (cleaned.length > 0) {
            list = cleaned;
          } else {
            localStorage.setItem('eventform_platform_updates', JSON.stringify(defaultUpdates));
          }
        }
      }
    } catch {
      // ignore
    }

    try {
      const snap = await getDocs(collection(db, 'platform_updates'));
      const remote = snap.docs.map((d) => d.data()).filter((u) => u && !isRedactedInternalUpdate(u));
      if (remote.length > 0) {
        const map = new Map();
        [...remote, ...list].forEach((item) => {
          if (item && item.id) map.set(item.id, item);
        });
        list = Array.from(map.values());
      }
    } catch {
      // ignore
    }

    return list.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
  }

  async savePlatformUpdate(update: any): Promise<void> {
    try {
      const stored = localStorage.getItem('eventform_platform_updates');
      const list = stored ? JSON.parse(stored) : [];
      const index = list.findIndex((u: any) => u.id === update.id);
      if (index >= 0) {
        list[index] = update;
      } else {
        list.unshift(update);
      }
      localStorage.setItem('eventform_platform_updates', JSON.stringify(list));
    } catch {
      // ignore
    }

    try {
      await setDoc(doc(db, 'platform_updates', update.id), update, { merge: true });
    } catch {
      // ignore
    }
  }
}

export const dbService = new DatabaseService();
