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
import {
  User,
  onAuthStateChanged,
  deleteUser,
  signOut,
  setPersistence,
  browserLocalPersistence,
  signInWithEmailAndPassword,
} from 'firebase/auth';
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
  GlobalNotification,
  GlobalNotificationType,
  AdminUserCredentialsBundle,
  AdminVaultEntry,
  ArchivedFormItem,
  ArchivedUserItem,
  AccountAppeal,
  VolunteerForm,
  VolunteerRegistration,
  VolunteerProductSettings,
  VolunteerEmailLog,
  ShortLink,
  ShortLinkCategory,
} from '../types';

export const ACCOUNT_NOT_FOUND_MESSAGE =
  'Account not found. Your account is no longer available. Please contact the administrator for assistance.';
export const REACTIVATION_REQUIRED_MESSAGE =
  'Your account was restored from the Universal Admin Archive and requires secure reactivation before accessing your workspace.';

export function emitAccountTerminatedEvent(detail: {
  reason: 'deleted' | 'requires_reactivation' | 'suspended';
  message: string;
  email?: string;
}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('ef-account-terminated', { detail }));
}

const LOCAL_FORMS_PREFIX = 'eventform_local_forms_';
const LOCAL_RESPONSES_PREFIX = 'eventform_local_responses_';
const LOCAL_EMAIL_LOGS_PREFIX = 'eventform_local_email_logs_';
const LOCAL_SITE_SETTINGS_PREFIX = 'eventform_local_site_settings_';
const LOCAL_SUBMISSION_QUEUE_KEY = 'eventform_submission_queue';
const LOCAL_USER_LOCK_CFG_PREFIX = 'eventform_user_lock_cfg_';
const SESSION_USER_LOCKED_PREFIX = 'eventform_user_locked_';
const SESSION_USER_ACTIVITY_PREFIX = 'eventform_user_last_activity_';
const LOCAL_GLOBAL_NOTIFICATIONS_KEY = 'eventform_global_notifications_v1';
const LOCAL_READ_NOTIFS_PREFIX = 'eventform_read_notifs_';
const LOCAL_TOMBSTONES_KEY = 'eventform_deleted_tombstones_v1';
const LOCAL_VOLUNTEER_FORMS_PREFIX = 'ef_volunteer_forms_';
const PUBLIC_VOLUNTEER_CACHE_PREFIX = 'ef_pub_vform_';
const LOCAL_VOLUNTEER_REGS_PREFIX = 'ef_volunteer_regs_';
const LOCAL_VOLUNTEER_SETTINGS_PREFIX = 'ef_volunteer_settings_';
const LOCAL_SHORT_LINKS_PREFIX = 'ef_short_links_v1_';
const SESSION_ADMIN_TOKEN_KEY = 'ef_admin_session_token';
const SESSION_USER_TOKEN_KEY = 'ef_user_session_token';

export function formatShortUrl(code: string): string {
  const clean = String(code || '').trim();
  if (!clean) return '';
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/s/${encodeURIComponent(clean)}`;
  }
  return `/s/${encodeURIComponent(clean)}`;
}

export function normalizeShortTargetUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('#')) return `/${trimmed}`;
  if (trimmed.startsWith('/#')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.hash &&
        (parsed.hash.startsWith('#f=') ||
          parsed.hash.startsWith('#v=') ||
          parsed.hash.startsWith('#helpdesk=') ||
          parsed.hash === '#portal' ||
          parsed.hash.startsWith('#portal?'))
      ) {
        return `/${parsed.hash}`;
      }
      return parsed.toString();
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

export const UNIVERSAL_ADMIN_EMAIL = 'isholafelix609@gmail.com';

// Tab-scoped session tokens (preserved across page reloads inside the current browser tab, scrubbed on logout/lock)
let adminMemoryToken: string | null = null;
let userMemoryToken: string | null = null;
// Vault token is strictly in-memory only (never saved to localStorage/sessionStorage)
let vaultMemoryToken: string | null = null;

export function setAdminMemoryToken(token: string | null): void {
  adminMemoryToken = token ? token.trim() : null;
  if (!adminMemoryToken) {
    vaultMemoryToken = null;
  }
  try {
    if (adminMemoryToken) {
      sessionStorage.setItem(SESSION_ADMIN_TOKEN_KEY, adminMemoryToken);
      localStorage.setItem(SESSION_ADMIN_TOKEN_KEY, adminMemoryToken);
    } else {
      sessionStorage.removeItem(SESSION_ADMIN_TOKEN_KEY);
      localStorage.removeItem(SESSION_ADMIN_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getAdminMemoryToken(): string | null {
  if (!adminMemoryToken && typeof window !== 'undefined') {
    try {
      const stored =
        sessionStorage.getItem(SESSION_ADMIN_TOKEN_KEY) ||
        localStorage.getItem(SESSION_ADMIN_TOKEN_KEY);
      if (stored && stored.trim()) {
        adminMemoryToken = stored.trim();
        sessionStorage.setItem(SESSION_ADMIN_TOKEN_KEY, adminMemoryToken);
      }
    } catch {
      // ignore storage errors
    }
  }
  return adminMemoryToken;
}

export function setUserMemoryToken(token: string | null): void {
  userMemoryToken = token ? token.trim() : null;
  try {
    if (userMemoryToken) {
      sessionStorage.setItem(SESSION_USER_TOKEN_KEY, userMemoryToken);
    } else {
      sessionStorage.removeItem(SESSION_USER_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getUserMemoryToken(): string | null {
  if (!userMemoryToken && typeof window !== 'undefined') {
    try {
      const stored = sessionStorage.getItem(SESSION_USER_TOKEN_KEY);
      if (stored && stored.trim()) {
        userMemoryToken = stored.trim();
      }
    } catch {
      // ignore storage errors
    }
  }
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
  accentColor: '#A3E635',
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

export const REAL_WORSHIP_ENCOUNTER_FORM_ID = 'form-1793969365917';
export const REAL_WORSHIP_ENCOUNTER_SLUG = 'event-5917';

const FAKE_SEED_FORM_IDS = new Set(['form-worship-encounter-3']);
const FAKE_SEED_RESPONSE_IDS = new Set([
  'resp-we3-01',
  'resp-we3-02',
  'resp-we3-03',
  'resp-we3-04',
  'resp-we3-05',
  'resp-we3-06',
]);
const FAKE_SEED_PASS_REFS = [
  'EVT-2026-9A2F',
  'EVT-2026-3B8E',
  'EVT-2026-7C1D',
  'EVT-2026-4F9A',
  'EVT-2026-8D2C',
  'EVT-2026-5E3B',
];

function isPermissionDeniedError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === 'permission-denied' || msg.includes('permission-denied') || msg.includes('insufficient permissions');
}

function getScopeKey(ownerId?: string): string {
  return ownerId && ownerId.trim() ? ownerId.trim() : 'universal_admin';
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'EventForm-Client',
  };
  try {
    const activeUserTok = getUserMemoryToken();
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
        headers['X-Firebase-Id-Token'] = token;
      }
    } else if (activeUserTok) {
      headers['Authorization'] = `Bearer ${activeUserTok}`;
    }
  } catch {
    const activeUserTok = getUserMemoryToken();
    if (activeUserTok) {
      headers['Authorization'] = `Bearer ${activeUserTok}`;
    }
  }
  const activeAdminTok = getAdminMemoryToken();
  if (activeAdminTok) {
    headers['x-admin-token'] = activeAdminTok;
  }
  return headers;
}

export async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'EventForm-Client',
  };
  const activeAdminTok = getAdminMemoryToken();
  if (activeAdminTok) {
    headers['x-admin-token'] = activeAdminTok;
  }
  try {
    if (
      auth.currentUser &&
      auth.currentUser.email?.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase()
    ) {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
        headers['X-Firebase-Id-Token'] = token;
      }
    }
  } catch {
    // ignore Firebase token read errors; x-admin-token + HttpOnly cookie remain authoritative
  }
  return headers;
}

export async function parseApiJson<T = any>(res: Response): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`Server returned an empty error response (HTTP ${res.status}).`);
    }
    return {} as T;
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const cleanSnippet = trimmed.startsWith('<')
      ? `Unexpected HTML response from server (HTTP ${res.status}). Please refresh and try again.`
      : trimmed.slice(0, 220);
    throw new Error(cleanSnippet);
  }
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
  private authRefreshListeners = new Set<() => void>();
  private globalNotifListeners = new Set<() => void>();
  private notificationReadsListeners = new Set<string>();
  private readNotifCallbacks = new Map<string, Set<(readIds: Set<string>) => void>>();
  private responsesPermissionDenied = false;
  private permissionDeniedListeners = new Set<(denied: boolean) => void>();
  private deletedFormIds = new Set<string>();
  private deletedResponseIds = new Set<string>();
  private deletedUserKeys = new Set<string>();
  private lastTombstoneSyncTs = 0;
  private bulkEnsureShortLinksInFlight = new Map<string, Promise<ShortLink[]>>();

  constructor() {
    this.loadTombstones();
    this.initQueue();
    this.scrubFakeSeedWorshipData();
    if (typeof window !== 'undefined') {
      try {
        onAuthStateChanged(auth, () => {
          this.setResponsesPermissionDenied(false);
          this.notifyAuthRefreshed();
        });
      } catch {
        // ignore if auth unavailable
      }
    }
  }

  private loadTombstones() {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(LOCAL_TOMBSTONES_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.formIds)) {
        parsed.formIds.forEach((id: any) => typeof id === 'string' && this.deletedFormIds.add(id));
      }
      if (Array.isArray(parsed?.responseIds)) {
        parsed.responseIds.forEach((id: any) => typeof id === 'string' && this.deletedResponseIds.add(id));
      }
      if (Array.isArray(parsed?.userKeys)) {
        parsed.userKeys.forEach((id: any) => typeof id === 'string' && this.deletedUserKeys.add(id));
      }
    } catch {
      // ignore storage errors
    }
  }

  private persistTombstones() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        LOCAL_TOMBSTONES_KEY,
        JSON.stringify({
          formIds: Array.from(this.deletedFormIds).slice(-1500),
          responseIds: Array.from(this.deletedResponseIds).slice(-3000),
          userKeys: Array.from(this.deletedUserKeys).slice(-500),
        })
      );
    } catch {
      // ignore quota errors
    }
  }

  private pruneAllLocalCachesByTombstones() {
    if (typeof window === 'undefined') return;
    // Purge in-memory scopes
    for (const [scope, list] of this.formsByScope.entries()) {
      const next = list.filter((f) => f?.id && !this.deletedFormIds.has(f.id));
      this.formsByScope.set(scope, next);
    }
    for (const [scope, list] of this.responsesByScope.entries()) {
      const next = list.filter(
        (r) => r?.id && !this.deletedResponseIds.has(r.id) && !(r.formId && this.deletedFormIds.has(r.formId))
      );
      this.responsesByScope.set(scope, next);
    }
    // Purge all localStorage form/response scope keys across current session
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith(LOCAL_FORMS_PREFIX) || k.startsWith(LOCAL_RESPONSES_PREFIX))) {
          keys.push(k);
        }
      }
      for (const key of keys) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) continue;
        if (key.startsWith(LOCAL_FORMS_PREFIX)) {
          const filtered = arr.filter((f: any) => f?.id && !this.deletedFormIds.has(f.id));
          if (filtered.length !== arr.length) {
            localStorage.setItem(key, JSON.stringify(filtered));
          }
        } else if (key.startsWith(LOCAL_RESPONSES_PREFIX)) {
          const filtered = arr.filter(
            (r: any) => r?.id && !this.deletedResponseIds.has(r.id) && !(r.formId && this.deletedFormIds.has(r.formId))
          );
          if (filtered.length !== arr.length) {
            localStorage.setItem(key, JSON.stringify(filtered));
          }
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  private recordTombstones(input: { formIds?: string[]; responseIds?: string[]; userKeys?: string[] }) {
    let added = false;
    if (Array.isArray(input.formIds)) {
      for (const id of input.formIds) {
        if (id && !this.deletedFormIds.has(id)) {
          this.deletedFormIds.add(id);
          added = true;
        }
      }
    }
    if (Array.isArray(input.responseIds)) {
      for (const id of input.responseIds) {
        if (id && !this.deletedResponseIds.has(id)) {
          this.deletedResponseIds.add(id);
          added = true;
        }
      }
    }
    if (Array.isArray(input.userKeys)) {
      for (const key of input.userKeys) {
        if (key && !this.deletedUserKeys.has(key)) {
          this.deletedUserKeys.add(key);
          added = true;
        }
      }
    }
    if (added) {
      this.persistTombstones();
    }
    this.pruneAllLocalCachesByTombstones();
  }

  private clearTombstones(input: { formIds?: string[]; responseIds?: string[]; userKeys?: string[] }) {
    let changed = false;
    if (Array.isArray(input.formIds)) {
      for (const id of input.formIds) {
        if (id && this.deletedFormIds.delete(id)) changed = true;
      }
    }
    if (Array.isArray(input.responseIds)) {
      for (const id of input.responseIds) {
        if (id && this.deletedResponseIds.delete(id)) changed = true;
      }
    }
    if (Array.isArray(input.userKeys)) {
      for (const key of input.userKeys) {
        if (key && this.deletedUserKeys.delete(key)) changed = true;
      }
    }
    if (changed) {
      this.persistTombstones();
    }
  }

  private replaceTombstones(input: { formIds?: string[]; responseIds?: string[]; userKeys?: string[] }) {
    if (Array.isArray(input.formIds)) {
      this.deletedFormIds = new Set(input.formIds.filter((id) => typeof id === 'string' && id));
    }
    if (Array.isArray(input.responseIds)) {
      this.deletedResponseIds = new Set(input.responseIds.filter((id) => typeof id === 'string' && id));
    }
    if (Array.isArray(input.userKeys)) {
      this.deletedUserKeys = new Set(input.userKeys.filter((k) => typeof k === 'string' && k));
    }
    this.persistTombstones();
    this.pruneAllLocalCachesByTombstones();
  }

  async syncTombstonesFromServer(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastTombstoneSyncTs < 2500) return;
    try {
      const headers = await getAuthHeaders();
      if (!headers['Authorization'] && !headers['x-admin-token']) return;
      this.lastTombstoneSyncTs = now;
      const res = await fetch('/api/workspace/tombstones', { headers, credentials: 'include' });
      if (!res.ok) return;
      const data = await res.json();
      this.replaceTombstones({
        formIds: Array.isArray(data?.deletedFormIds) ? data.deletedFormIds : [],
        responseIds: Array.isArray(data?.deletedResponseIds) ? data.deletedResponseIds : [],
        userKeys: Array.isArray(data?.deletedUserIds) ? data.deletedUserIds : [],
      });
    } catch {
      // non-blocking
    }
  }

  getResponsesPermissionDenied(): boolean {
    return this.responsesPermissionDenied;
  }

  private setResponsesPermissionDenied(denied: boolean) {
    if (this.responsesPermissionDenied !== denied) {
      this.responsesPermissionDenied = denied;
      this.permissionDeniedListeners.forEach((cb) => {
        try {
          cb(denied);
        } catch {
          // ignore
        }
      });
    }
  }

  subscribeResponsesPermissionDenied(cb: (denied: boolean) => void): () => void {
    this.permissionDeniedListeners.add(cb);
    cb(this.responsesPermissionDenied);
    return () => {
      this.permissionDeniedListeners.delete(cb);
    };
  }

  notifyAuthRefreshed(): void {
    this.authRefreshListeners.forEach((cb) => {
      try {
        cb();
      } catch {
        // ignore
      }
    });
  }

  scrubFakeSeedWorshipData() {
    try {
      for (const scope of ['universal_admin', 'admin-1']) {
        const storedForms = localStorage.getItem(`${LOCAL_FORMS_PREFIX}${scope}`);
        if (storedForms) {
          const parsedForms: EventForm[] = JSON.parse(storedForms);
          const cleanedForms = parsedForms.filter((f) => f && !FAKE_SEED_FORM_IDS.has(f.id));
          if (cleanedForms.length !== parsedForms.length) {
            localStorage.setItem(`${LOCAL_FORMS_PREFIX}${scope}`, JSON.stringify(cleanedForms));
          }
          this.formsByScope.set(scope, cleanedForms);
        }

        const storedResponses = localStorage.getItem(`${LOCAL_RESPONSES_PREFIX}${scope}`);
        if (storedResponses) {
          const parsedResponses: FormResponse[] = JSON.parse(storedResponses);
          const cleanedResponses = parsedResponses.filter(
            (r) => r && !FAKE_SEED_RESPONSE_IDS.has(r.id) && !FAKE_SEED_FORM_IDS.has(r.formId)
          );
          if (cleanedResponses.length !== parsedResponses.length) {
            localStorage.setItem(`${LOCAL_RESPONSES_PREFIX}${scope}`, JSON.stringify(cleanedResponses));
          }
          this.responsesByScope.set(scope, cleanedResponses);
        }
      }

      localStorage.removeItem('eventform_kb_form-worship-encounter-3');
      localStorage.removeItem('eventform_kb_worship-encounter-3');
      for (const fakeRef of FAKE_SEED_PASS_REFS) {
        localStorage.removeItem(`eventform_pass_lookup_${fakeRef}`);
      }
    } catch {
      // ignore storage cleanup errors
    }
  }

  async restoreWorshipEncounterData(): Promise<{
    success: boolean;
    count: number;
    form: EventForm | null;
    permissionDenied?: boolean;
  }> {
    this.scrubFakeSeedWorshipData();

    let realForm: EventForm | null = null;
    try {
      const bySlug = await this.getFormBySlug(REAL_WORSHIP_ENCOUNTER_SLUG);
      if (bySlug && !FAKE_SEED_FORM_IDS.has(bySlug.id)) {
        realForm = bySlug;
      }
    } catch {
      // continue to direct ID lookup
    }

    if (!realForm) {
      try {
        const snap = await getDoc(doc(db, 'forms', REAL_WORSHIP_ENCOUNTER_FORM_ID));
        if (snap.exists()) {
          realForm = snap.data() as EventForm;
        }
      } catch {
        // ignore
      }
    }

    const allForms = await this.getForms(undefined);
    if (!realForm) {
      realForm =
        allForms.find(
          (f) =>
            f.id === REAL_WORSHIP_ENCOUNTER_FORM_ID ||
            f.slug === REAL_WORSHIP_ENCOUNTER_SLUG ||
            (f.title.toLowerCase().includes('worship') && !FAKE_SEED_FORM_IDS.has(f.id))
        ) || null;
    }

    if (realForm) {
      const currentForms = this.getScopedForms(undefined).filter((f) => !FAKE_SEED_FORM_IDS.has(f.id));
      const mergedForms = [realForm, ...currentForms.filter((f) => f.id !== realForm!.id)];
      this.setScopedForms(mergedForms, undefined);
      await this.getKnowledgeBase(realForm.id).catch(() => null);
    }

    const targetFormId = realForm?.id || REAL_WORSHIP_ENCOUNTER_FORM_ID;
    const realResponses = await this.getResponses(targetFormId, undefined);
    this.notifyAuthRefreshed();

    return {
      success: Boolean(realForm),
      count: realResponses.length,
      form: realForm,
      permissionDenied: this.responsesPermissionDenied,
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
        const parsed: EventForm[] = stored ? JSON.parse(stored) : [];
        const cleaned = parsed.filter((f) => f && !FAKE_SEED_FORM_IDS.has(f.id));
        this.formsByScope.set(scope, cleaned);
      } catch {
        this.formsByScope.set(scope, []);
      }
    }
    return this.formsByScope.get(scope) || [];
  }

  private setScopedForms(forms: EventForm[], ownerId?: string) {
    const scope = getScopeKey(ownerId);
    const cleaned = forms.filter((f) => f && !FAKE_SEED_FORM_IDS.has(f.id));
    this.formsByScope.set(scope, cleaned);
    try {
      localStorage.setItem(`${LOCAL_FORMS_PREFIX}${scope}`, JSON.stringify(cleaned));
    } catch {
      // quota fallback
    }
  }

  private getScopedResponses(ownerId?: string): FormResponse[] {
    const scope = getScopeKey(ownerId);
    if (!this.responsesByScope.has(scope)) {
      try {
        const stored = localStorage.getItem(`${LOCAL_RESPONSES_PREFIX}${scope}`);
        const parsed: FormResponse[] = stored ? JSON.parse(stored) : [];
        const cleaned = parsed.filter(
          (r) => r && !FAKE_SEED_RESPONSE_IDS.has(r.id) && !FAKE_SEED_FORM_IDS.has(r.formId)
        );
        this.responsesByScope.set(scope, cleaned);
      } catch {
        this.responsesByScope.set(scope, []);
      }
    }
    return this.responsesByScope.get(scope) || [];
  }

  private setScopedResponses(responses: FormResponse[], ownerId?: string) {
    const scope = getScopeKey(ownerId);
    const cleaned = responses.filter(
      (r) => r && !FAKE_SEED_RESPONSE_IDS.has(r.id) && !FAKE_SEED_FORM_IDS.has(r.formId)
    );
    this.responsesByScope.set(scope, cleaned);
    try {
      localStorage.setItem(`${LOCAL_RESPONSES_PREFIX}${scope}`, JSON.stringify(cleaned));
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
    if (typeof window !== 'undefined') {
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (
            k &&
            (k.startsWith(LOCAL_VOLUNTEER_FORMS_PREFIX) ||
              k.startsWith(LOCAL_VOLUNTEER_REGS_PREFIX) ||
              k.startsWith(LOCAL_VOLUNTEER_SETTINGS_PREFIX))
          ) {
            localStorage.removeItem(k);
          }
        }
      } catch {
        // ignore storage errors
      }
    }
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
    options?: {
      displayName?: string;
      organizationName?: string;
      provider?: 'google' | 'email';
      isLoginEvent?: boolean;
      lockEnabled?: boolean;
      syncCredential?: string;
    }
  ): Promise<UserAccount | null> {
    const headers = await getAuthHeaders();
    const providers = Array.isArray((user as any)?.providerData)
      ? (user as any).providerData.map((p: any) => p?.providerId || '')
      : [];
    const inferredProvider: 'google' | 'email' =
      options?.provider ||
      (providers.some((p: string) => p.includes('google')) ? 'google' : 'email');

    let res: Response;
    try {
      res = await fetch('/api/auth/sync', {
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
          ...(options?.syncCredential ? { syncCredential: options.syncCredential } : {}),
        }),
      });
    } catch {
      throw Object.assign(
        new Error('Unable to verify your account status with the server right now. Please try again.'),
        { code: 'auth/server-verification-failed' }
      );
    }

    const data = await res.json().catch(() => ({}));
    if (res.status === 403 && (data?.accountDeleted || data?.code === 'auth/account-deleted')) {
      setUserMemoryToken(null);
      this.clearClientSessionCaches();
      if (user?.uid || user?.email) {
        this.recordTombstones({
          userKeys: [
            ...(user?.uid ? [String(user.uid)] : []),
            ...(user?.email ? [`email:${String(user.email).toLowerCase()}`] : []),
          ],
        });
      }
      const msg = data?.message || ACCOUNT_NOT_FOUND_MESSAGE;
      emitAccountTerminatedEvent({
        reason: 'deleted',
        message: msg,
        email: user.email || undefined,
      });
      throw Object.assign(new Error(msg), { code: 'auth/account-deleted' });
    }
    if (res.status === 403 && (data?.requiresReactivation || data?.code === 'auth/requires-reactivation')) {
      setUserMemoryToken(null);
      this.clearClientSessionCaches();
      const msg = data?.message || REACTIVATION_REQUIRED_MESSAGE;
      emitAccountTerminatedEvent({
        reason: 'requires_reactivation',
        message: msg,
        email: data?.email || user.email || undefined,
      });
      throw Object.assign(new Error(msg), {
        code: 'auth/requires-reactivation',
        email: data?.email || user.email || '',
      });
    }
    if (!res.ok || !data?.user) {
      throw Object.assign(
        new Error(data?.message || data?.error || 'Unable to verify your account with the server.'),
        { code: data?.code || 'auth/server-verification-failed', status: res.status }
      );
    }

    // Account is verified active on server: clear any stale local tombstone for this user if previously restored
    if (user?.uid || user?.email || data.user?.uid || data.user?.email) {
      this.clearTombstones({
        userKeys: [
          ...(user?.uid ? [String(user.uid)] : []),
          ...(data.user?.uid ? [String(data.user.uid)] : []),
          ...(user?.email ? [`email:${String(user.email).toLowerCase()}`] : []),
          ...(data.user?.email ? [`email:${String(data.user.email).toLowerCase()}`] : []),
        ],
      });
    }
    if (data?.userToken && !auth.currentUser) {
      setUserMemoryToken(data.userToken);
    }
    return data.user as UserAccount;
  }

  async syncWorkspaceSnapshot(ownerId?: string): Promise<void> {
    try {
      const headers = await getAuthHeaders();
      if (!headers['Authorization'] && !headers['x-admin-token']) return;
      await this.syncTombstonesFromServer(false);
      const forms = this.getScopedForms(ownerId).filter((f) => f?.id && !this.deletedFormIds.has(f.id));
      const responses = this.getScopedResponses(ownerId).filter(
        (r) => r?.id && !this.deletedResponseIds.has(r.id) && !(r.formId && this.deletedFormIds.has(r.formId))
      );
      if (forms.length === 0 && responses.length === 0) return;

      const res = await fetch('/api/workspace/sync-snapshot', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ forms, responses }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.deletedFormIds || data?.deletedResponseIds) {
          this.recordTombstones({
            formIds: Array.isArray(data.deletedFormIds) ? data.deletedFormIds : [],
            responseIds: Array.isArray(data.deletedResponseIds) ? data.deletedResponseIds : [],
          });
        }
      }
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
    options?: { provider?: 'google' | 'email'; isLoginEvent?: boolean; syncCredential?: string }
  ): Promise<UserAccount> {
    const effectiveOverride = displayNameOverride?.trim() || this.pendingSignupDisplayName || undefined;
    if (effectiveOverride && effectiveOverride === this.pendingSignupDisplayName) {
      this.pendingSignupDisplayName = null;
    }

    const inFlight = this.pendingUserSync.get(firebaseUser.uid);
    if (inFlight) {
      if (!displayNameOverride?.trim() && !options?.isLoginEvent && !options?.syncCredential) {
        return inFlight;
      }
      await inFlight.catch(() => {});
    }

    const runSync = async (): Promise<UserAccount> => {
      const providers = Array.isArray(firebaseUser?.providerData)
        ? firebaseUser.providerData.map((p: any) => p?.providerId || '')
        : [];
      const hasGoogle = providers.some((p: string) => p.includes('google')) || options?.provider === 'google';
      const hasEmailPass = providers.some((p: string) => p.includes('password')) || options?.provider === 'email';
      const authProvider: 'google' | 'email' | 'google+email' =
        hasGoogle && hasEmailPass ? 'google+email' : hasGoogle ? 'google' : 'email';
      const hasPassword = Boolean(hasEmailPass || firebaseUser?.hasPassword);
      const credentialLabel =
        authProvider === 'google+email'
          ? 'Google OAuth + Encrypted Password'
          : authProvider === 'google'
          ? 'Google OAuth 2.0 Verified'
          : 'Encrypted Password';

      // Check authoritative server status FIRST before trusting any cached Firestore tombstone
      const serverSynced = await this.syncAuthUserToServer(firebaseUser, {
        displayName: effectiveOverride,
        provider: hasGoogle ? 'google' : 'email',
        isLoginEvent: options?.isLoginEvent,
        syncCredential: options?.syncCredential,
      });
      if (!serverSynced) {
        throw Object.assign(new Error('Account verification could not be completed.'), {
          code: 'auth/server-verification-failed',
        });
      }
      const emailVerified =
        serverSynced?.emailVerificationOverriddenByAdmin
          ? Boolean(serverSynced.emailVerified)
          : Boolean(serverSynced?.emailVerified ?? true);

      const ref = doc(db, 'users', firebaseUser.uid);
      const now = new Date().toISOString();
      let existing: UserAccount | null = null;

      if (auth.currentUser && auth.currentUser.uid === firebaseUser.uid) {
        try {
          const [snap, delSnap] = await Promise.all([
            getDoc(ref),
            getDoc(doc(db, 'deleted_accounts', firebaseUser.uid)).catch(() => null),
          ]);
          if (snap.exists()) {
            existing = snap.data() as UserAccount;
          }
          if (delSnap && delSnap.exists()) {
            const delData = delSnap.data() as { deletedAt?: string };
            const deletedAtMs = new Date(delData?.deletedAt || 0).getTime() || 0;
            const fbCreatedMs = firebaseUser?.metadata?.creationTime
              ? new Date(firebaseUser.metadata.creationTime).getTime()
              : 0;
            const activeSinceMs = Math.max(
              fbCreatedMs,
              new Date((serverSynced as any)?.restoredFromArchiveAt || 0).getTime() || 0,
              new Date((serverSynced as any)?.reactivatedAt || 0).getTime() || 0,
              existing?.status === 'active'
                ? Math.max(
                    new Date(existing?.updatedAt || 0).getTime() || 0,
                    new Date((existing as any)?.restoredFromArchiveAt || 0).getTime() || 0
                  )
                : 0
            );
            const isSuperseded =
              (serverSynced.status as string) !== 'deleted' &&
              (activeSinceMs >= deletedAtMs || deletedAtMs === 0 || Boolean((serverSynced as any)?.restoredFromArchiveAt));
            if (isSuperseded) {
              // Stale deleted_accounts marker leftover from prior deletion/restore — ignore and clean up best-effort
              await deleteDoc(doc(db, 'deleted_accounts', firebaseUser.uid)).catch(() => {});
            } else {
              setUserMemoryToken(null);
              this.clearClientSessionCaches();
              emitAccountTerminatedEvent({
                reason: 'deleted',
                message: ACCOUNT_NOT_FOUND_MESSAGE,
                email: firebaseUser.email || undefined,
              });
              throw Object.assign(new Error(ACCOUNT_NOT_FOUND_MESSAGE), { code: 'auth/account-deleted' });
            }
          }
        } catch (delErr: any) {
          if (delErr?.code === 'auth/account-deleted') throw delErr;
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
          emailVerified: serverSynced?.emailVerificationOverriddenByAdmin
            ? Boolean(serverSynced.emailVerified)
            : Boolean(existing.emailVerified || emailVerified || true),
          hasPassword: Boolean(existing.hasPassword || hasPassword || serverSynced?.hasPassword),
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
              ...(typeof serverSynced?.smtpConfigured === 'boolean'
                ? {
                    smtpConfigured: serverSynced.smtpConfigured,
                    smtpEmail: serverSynced.smtpConfigured ? (serverSynced.smtpEmail || '') : '',
                  }
                : {}),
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
        emailVerified: serverSynced?.emailVerificationOverriddenByAdmin
          ? Boolean(serverSynced.emailVerified)
          : Boolean(serverSynced?.emailVerified ?? true),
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

  subscribeUserProfile(
    uid: string,
    callback: (profile: UserAccount | null) => void,
    onAccountTerminated?: (info: { reason: 'deleted' | 'requires_reactivation'; message: string; email?: string }) => void
  ): () => void {
    if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return () => {};
    const unsubs: Array<() => void> = [];
    try {
      unsubs.push(
        onSnapshot(
          doc(db, 'users', uid),
          (snap) => {
            if (snap.exists()) {
              const remote = snap.data() as UserAccount;
              if (remote.requiresReactivation) {
                onAccountTerminated?.({
                  reason: 'requires_reactivation',
                  message: REACTIVATION_REQUIRED_MESSAGE,
                  email: remote.email,
                });
                callback(null);
                return;
              }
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
        )
      );
      unsubs.push(
        onSnapshot(
          doc(db, 'deleted_accounts', uid),
          async (delSnap) => {
            if (!delSnap.exists()) return;
            const data = delSnap.data() as { email?: string; deletedAt?: string };
            const deletedAtMs = new Date(data?.deletedAt || 0).getTime() || 0;
            const fbCreatedMs = auth.currentUser?.metadata?.creationTime
              ? new Date(auth.currentUser.metadata.creationTime).getTime()
              : 0;
            // Confirm against authoritative server session before logging any user out so stale markers never misfire
            try {
              const headers = await getAuthHeaders();
              const res = await fetch('/api/auth/session', { headers, credentials: 'include' });
              const sessionData = await res.json().catch(() => null);
              if (sessionData?.accountDeleted) {
                onAccountTerminated?.({
                  reason: 'deleted',
                  message: sessionData?.message || ACCOUNT_NOT_FOUND_MESSAGE,
                  email: data?.email,
                });
              } else if (res.ok && sessionData?.authenticated) {
                // Stale deleted_accounts doc still present while server confirms user is active
                if (fbCreatedMs >= deletedAtMs || deletedAtMs === 0) {
                  await deleteDoc(doc(db, 'deleted_accounts', uid)).catch(() => {});
                }
              }
            } catch {
              // On transient network failure, never terminate an active session prematurely
            }
          },
          () => {}
        )
      );
      return () => {
        unsubs.forEach((u) => {
          try {
            u();
          } catch {
            // ignore
          }
        });
      };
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

    // 1. Authoritative Universal Admin backend snapshot
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/overview', { headers, credentials: 'include' });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      const err: any = new Error(data?.error || data?.message || 'Unable to load Universal Admin overview.');
      err.status = res.status;
      throw err;
    }

    iamAvailable = Boolean(data?.iamAvailable);
    this.replaceTombstones({
      formIds: Array.isArray(data?.deletedFormIds) ? data.deletedFormIds : [],
      responseIds: Array.isArray(data?.deletedResponseIds) ? data.deletedResponseIds : [],
      userKeys: Array.isArray(data?.deletedUserIds) ? data.deletedUserIds : [],
    });

    if (Array.isArray(data?.users)) {
      data.users.forEach((u: UserAccount) => {
        const key = (u.email || u.uid || '').toLowerCase();
        if (key && !this.deletedUserKeys.has(u.uid) && !this.deletedUserKeys.has(`email:${key}`)) {
          userMap.set(key, u);
        }
      });
    }
    if (Array.isArray(data?.forms)) {
      data.forms.forEach((f: EventForm) => {
        if (f?.id && !FAKE_SEED_FORM_IDS.has(f.id) && !this.deletedFormIds.has(f.id)) {
          formMap.set(f.id, f);
        }
      });
    }
    if (Array.isArray(data?.responses)) {
      data.responses.forEach((r: FormResponse) => {
        if (
          r?.id &&
          !FAKE_SEED_RESPONSE_IDS.has(r.id) &&
          !FAKE_SEED_FORM_IDS.has(r.formId) &&
          !this.deletedResponseIds.has(r.id) &&
          !this.deletedFormIds.has(r.formId)
        ) {
          responseMap.set(r.id, r);
        }
      });
    }
    if (Array.isArray(data?.activities)) {
      activities = data.activities;
    }
    if (Array.isArray(data?.visits)) {
      visits = data.visits;
    }

    // 2. Optionally enrich from Firestore ONLY when signed in to Firebase Auth as Universal Administrator
    const isUniversalFirebaseSession =
      auth.currentUser?.email?.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase();
    if (isUniversalFirebaseSession) {
      try {
        const [usersSnap, smtpSnap] = await Promise.all([
          getDocs(collection(db, 'users')),
          getDocs(collection(db, 'smtp_configs')).catch(() => null),
        ]);

        const smtpDocsByUid = new Map<string, { configured: boolean; user: string; updatedAt?: string }>();
        if (smtpSnap) {
          smtpSnap.docs.forEach((sd) => {
            const sdata = sd.data() as Record<string, any>;
            const active = Boolean(sdata.enabled !== false && sdata.user && (sdata.hasPassword || sdata.passEncrypted));
            smtpDocsByUid.set(sd.id, {
              configured: active,
              user: active ? String(sdata.user || '') : '',
              updatedAt: typeof sdata.updatedAt === 'string' ? sdata.updatedAt : undefined,
            });
          });
        }

        usersSnap.docs.forEach((d) => {
          const udata = d.data() as UserAccount;
          const uid = udata.uid || d.id;
          const key = (udata.email || uid).toLowerCase();
          if (this.deletedUserKeys.has(uid) || this.deletedUserKeys.has(`email:${key}`)) {
            return;
          }
          const prev = userMap.get(key);
          const prevMs = prev?.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
          const dataMs = udata.updatedAt ? new Date(udata.updatedAt).getTime() : 0;
          const smtpDoc = smtpDocsByUid.get(uid) || smtpDocsByUid.get(d.id);
          const smtpMs = smtpDoc?.updatedAt ? new Date(smtpDoc.updatedAt).getTime() : 0;

          let resolvedSmtpConfigured: boolean;
          let resolvedSmtpEmail: string;

          if (prev) {
            if (smtpDoc && smtpMs > prevMs) {
              resolvedSmtpConfigured = smtpDoc.configured;
              resolvedSmtpEmail = smtpDoc.user;
            } else if (dataMs > prevMs && typeof udata.smtpConfigured === 'boolean') {
              resolvedSmtpConfigured = udata.smtpConfigured;
              resolvedSmtpEmail = udata.smtpConfigured ? udata.smtpEmail || '' : '';
            } else {
              resolvedSmtpConfigured = Boolean(prev.smtpConfigured);
              resolvedSmtpEmail = prev.smtpConfigured ? prev.smtpEmail || '' : '';
            }
          } else {
            if (smtpDoc && smtpMs >= dataMs) {
              resolvedSmtpConfigured = smtpDoc.configured;
              resolvedSmtpEmail = smtpDoc.user;
            } else {
              resolvedSmtpConfigured = Boolean(udata.smtpConfigured);
              resolvedSmtpEmail = udata.smtpConfigured ? udata.smtpEmail || '' : '';
            }
          }

          const resolvedVerified = prev?.emailVerificationOverriddenByAdmin
            ? Boolean(prev.emailVerified)
            : Boolean(prev?.emailVerified ?? udata.emailVerified ?? true);

          userMap.set(key, {
            ...prev,
            ...udata,
            uid,
            email: udata.email || uid,
            displayName: udata.displayName || prev?.displayName || 'Workspace User',
            status: udata.status || prev?.status || 'active',
            authProvider: prev?.authProvider || udata.authProvider || 'email',
            emailVerified: resolvedVerified,
            emailVerificationOverriddenByAdmin: prev?.emailVerificationOverriddenByAdmin,
            hasPassword: Boolean(prev?.hasPassword || udata.hasPassword),
            credentialLabel: prev?.credentialLabel || udata.credentialLabel,
            smtpConfigured: resolvedSmtpConfigured,
            smtpEmail: resolvedSmtpEmail,
            loginCount: Math.max(Number(prev?.loginCount || 0), Number(udata.loginCount || 0)),
            createdAt: udata.createdAt || prev?.createdAt || new Date().toISOString(),
            updatedAt:
              dataMs > prevMs ? udata.updatedAt : prev?.updatedAt || udata.updatedAt || new Date().toISOString(),
          });
        });

        // Clean up any stale deleted_accounts docs for users who are currently active
        try {
          const delAccountsSnap = await getDocs(collection(db, 'deleted_accounts')).catch(() => null);
          if (delAccountsSnap) {
            await Promise.allSettled(
              delAccountsSnap.docs.map(async (dd) => {
                const delUid = dd.id;
                const delData = dd.data() as { email?: string; deletedAt?: string };
                const delEmail = (delData?.email || '').trim().toLowerCase();
                if (this.deletedUserKeys.has(delUid) || (delEmail && this.deletedUserKeys.has(`email:${delEmail}`))) {
                  return;
                }
                const activeMatch = Array.from(userMap.values()).find(
                  (u) => u.uid === delUid || (delEmail && u.email?.toLowerCase() === delEmail)
                );
                if (activeMatch && activeMatch.status !== 'suspended') {
                  await deleteDoc(doc(db, 'deleted_accounts', delUid)).catch(() => {});
                }
              })
            );
          }
        } catch {
          // ignore cleanup failure
        }
      } catch {
        // ignore if Firestore rules or IAM reject client listing
      }
    }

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
        credentialLabel: 'Server Passcode (App Lock)',
        createdAt: new Date().toISOString(),
      });
    }

    const allResponses = Array.from(responseMap.values())
      .filter((r) => r?.id && !this.deletedResponseIds.has(r.id) && !this.deletedFormIds.has(r.formId))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    const liveCountsByForm = new Map<string, number>();
    allResponses.forEach((r) => {
      if (r.formId) liveCountsByForm.set(r.formId, (liveCountsByForm.get(r.formId) || 0) + 1);
    });

    const allForms = Array.from(formMap.values())
      .filter((f) => f?.id && !this.deletedFormIds.has(f.id))
      .map((f) => ({ ...f, responseCount: liveCountsByForm.get(f.id) ?? 0 }))
      .sort(
        (a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime()
      );

    allForms.forEach((f) => {
      const email = (f.ownerEmail || UNIVERSAL_ADMIN_EMAIL).toLowerCase();
      if (
        !userMap.has(email) &&
        !(f.ownerId && this.deletedUserKeys.has(f.ownerId)) &&
        !this.deletedUserKeys.has(`email:${email}`)
      ) {
        userMap.set(email, {
          uid: f.ownerId || `user-${email}`,
          email: f.ownerEmail || UNIVERSAL_ADMIN_EMAIL,
          displayName: (f.ownerEmail || UNIVERSAL_ADMIN_EMAIL).split('@')[0],
          status: 'active',
          role: email === UNIVERSAL_ADMIN_EMAIL.toLowerCase() ? 'universal_admin' : 'user',
          authProvider: 'email',
          emailVerified: true,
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

  subscribeAdminOverview(onUpdate: () => void): () => void {
    const unsubs: Array<() => void> = [];
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const trigger = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        onUpdate();
      }, 1200);
    };

    try {
      if (auth.currentUser?.email?.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase()) {
        unsubs.push(onSnapshot(collection(db, 'users'), () => trigger(), () => {}));
        unsubs.push(onSnapshot(collection(db, 'smtp_configs'), () => trigger(), () => {}));
        unsubs.push(onSnapshot(collection(db, 'forms'), () => trigger(), () => {}));
        unsubs.push(onSnapshot(collection(db, 'responses'), () => trigger(), () => {}));
      }
    } catch {
      // Non-blocking fallback to interval sync below
    }

    const pollTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        onUpdate();
      }
    }, 12000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        trigger();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(pollTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      unsubs.forEach((u) => u());
    };
  }

  async getAllUsers(): Promise<UserAccount[]> {
    const overview = await this.getAdminOverview();
    return overview.users;
  }

  async updateUserStatus(uid: string, status: 'active' | 'suspended'): Promise<void> {
    try {
      const headers = await getAdminAuthHeaders();
      await fetch(`/api/admin/users/${encodeURIComponent(uid)}/status`, {
        method: 'POST',
        headers,
        credentials: 'include',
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

  async submitSuspensionAppeal(params: {
    email: string;
    message: string;
    name?: string;
  }): Promise<{ success: boolean; message: string; appealId?: string }> {
    const res = await fetch('/api/support/appeal', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'EventForm-Client',
      },
      credentials: 'include',
      body: JSON.stringify(params),
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.message || data?.error || 'Failed to submit appeal.');
    }
    return data;
  }

  async getAdminAppeals(): Promise<AccountAppeal[]> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/appeals', { headers, credentials: 'include' });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || data?.message || 'Failed to load support appeals.');
    }
    return Array.isArray(data?.appeals) ? data.appeals : [];
  }

  async resolveAdminAppeal(
    appealId: string,
    action: 'activate' | 'reviewed' | 'resolved',
    notes?: string
  ): Promise<{ success: boolean; appeal: AccountAppeal; userActivated: boolean }> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`/api/admin/appeals/${encodeURIComponent(appealId)}/action`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({ action, notes }),
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || data?.message || 'Failed to process appeal action.');
    }
    return data;
  }

  async getAdminFirebaseStatus(): Promise<{
    connected: boolean;
    email: string;
    uid: string | null;
    connectedAt: string | null;
  }> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/firebase-status', { headers, credentials: 'include' });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.message || data?.error || 'Failed to read Admin Firebase connection status.');
    }
    return {
      connected: Boolean(data?.connected),
      email: String(data?.email || UNIVERSAL_ADMIN_EMAIL),
      uid: data?.uid ? String(data.uid) : null,
      connectedAt: data?.connectedAt ? String(data.connectedAt) : null,
    };
  }

  async connectAdminFirebase(password: string): Promise<{
    connected: boolean;
    email: string;
    uid: string | null;
    connectedAt: string | null;
    message: string;
  }> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/firebase-connect', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ email: UNIVERSAL_ADMIN_EMAIL, password }),
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.message || data?.error || 'Failed to connect Admin Firebase account.');
    }
    // Also sign into client Firebase Auth with persistent local storage so Firestore SDK stays connected
    try {
      await setPersistence(auth, browserLocalPersistence);
      await signInWithEmailAndPassword(auth, UNIVERSAL_ADMIN_EMAIL, password);
    } catch {
      // Server-side encrypted refresh token remains active even if client Firebase auth skips
    }
    return {
      connected: Boolean(data?.connected),
      email: String(data?.email || UNIVERSAL_ADMIN_EMAIL),
      uid: data?.uid ? String(data.uid) : null,
      connectedAt: data?.connectedAt ? String(data.connectedAt) : null,
      message: String(data?.message || 'Admin Firebase database connected.'),
    };
  }

  async disconnectAdminFirebase(): Promise<void> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/firebase-disconnect', {
      method: 'POST',
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.message || 'Failed to disconnect Admin Firebase connection.');
    }
  }

  async deleteUserAccountWorkspace(user: UserAccount): Promise<void> {
    const cleanEmail = (user.email || '').trim().toLowerCase();

    // 1. Archive user + forms + responses + SMTP snapshot atomically on the server and revoke auth/sessions
    const headers = await getAdminAuthHeaders();
    const qs = cleanEmail ? `?email=${encodeURIComponent(cleanEmail)}` : '';
    const res = await fetch(`/api/admin/users/${encodeURIComponent(user.uid)}${qs}`, {
      method: 'DELETE',
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || data?.message || 'Failed to delete and archive user account.');
    }
    if (data?.deletedFormIds || data?.deletedResponseIds || data?.deletedUserIds) {
      this.recordTombstones({
        formIds: Array.isArray(data.deletedFormIds) ? data.deletedFormIds : [],
        responseIds: Array.isArray(data.deletedResponseIds) ? data.deletedResponseIds : [],
        userKeys: Array.isArray(data.deletedUserIds) ? data.deletedUserIds : [],
      });
    }

    // 2. Gather and delete Firestore workspace records directly (without re-calling per-form archive endpoint)
    const allForms = await this.getForms();
    const userForms = allForms.filter(
      (f) => f.ownerId === user.uid || (cleanEmail && f.ownerEmail?.toLowerCase() === cleanEmail)
    );
    const allResponses = await this.getResponses();
    const userFormIds = new Set(userForms.map((f) => f.id));
    const userResponses = allResponses.filter(
      (r) =>
        userFormIds.has(r.formId) ||
        r.ownerId === user.uid ||
        (cleanEmail && r.ownerEmail?.toLowerCase() === cleanEmail)
    );

    this.recordTombstones({
      userKeys: [user.uid, ...(cleanEmail ? [`email:${cleanEmail}`] : [])],
      formIds: userForms.map((f) => f.id),
      responseIds: userResponses.map((r) => r.id),
    });

    if (auth.currentUser) {
      await setDoc(
        doc(db, 'deleted_accounts', user.uid),
        cleanForFirestore({
          uid: user.uid,
          email: cleanEmail || undefined,
          deletedAt: new Date().toISOString(),
          deletionSource: 'universal_admin',
          deletedBy: auth.currentUser.email || UNIVERSAL_ADMIN_EMAIL,
        })
      ).catch(() => {});

      await Promise.allSettled(
        userResponses.map(async (r) => {
          await deleteDoc(doc(db, 'responses', r.id)).catch(() => {});
          if (r.formId) {
            await deleteDoc(doc(db, 'forms', r.formId, 'responses', r.id)).catch(() => {});
          }
          if (r.reference) {
            await deleteDoc(doc(db, 'pass_lookups', r.reference.toUpperCase())).catch(() => {});
          }
        })
      );

      await Promise.allSettled(
        userForms.map((f) => deleteDoc(doc(db, 'forms', f.id)).catch(() => {}))
      );

      const allLogs = await this.getEmailLogs();
      const userLogs = allLogs.filter((l) => l.ownerId === user.uid);
      await Promise.allSettled(
        userLogs.map((log) => deleteDoc(doc(db, 'email_logs', log.id)).catch(() => {}))
      );

      await deleteDoc(doc(db, 'smtp_configs', user.uid)).catch(() => {});
      await deleteDoc(doc(db, 'settings', `site_${user.uid}`)).catch(() => {});
      await deleteDoc(doc(db, 'users', user.uid)).catch(() => {});
    }

    try {
      localStorage.removeItem(`${LOCAL_FORMS_PREFIX}${user.uid}`);
      localStorage.removeItem(`${LOCAL_RESPONSES_PREFIX}${user.uid}`);
      localStorage.removeItem(`${LOCAL_EMAIL_LOGS_PREFIX}${user.uid}`);
      localStorage.removeItem(`${LOCAL_SITE_SETTINGS_PREFIX}${user.uid}`);
    } catch {
      // ignore storage cleanup errors
    }
  }

  async deleteOwnAccount(params: { uid: string; email: string; confirmEmail: string }): Promise<void> {
    const uid = String(params.uid || '').trim();
    const email = String(params.email || '').trim().toLowerCase();
    const confirmEmail = String(params.confirmEmail || '').trim().toLowerCase();

    if (!uid || uid === 'admin-1' || email === UNIVERSAL_ADMIN_EMAIL.toLowerCase()) {
      throw new Error('The Universal Administrator account cannot be deleted.');
    }
    if (!confirmEmail || (email && confirmEmail !== email)) {
      throw new Error('Typed email does not match your account email address.');
    }

    const userForms = await this.getForms(uid).catch(() => []);
    const userResponses = await this.getResponses(undefined, uid).catch(() => []);

    // 1. Delete user Firestore workspace docs while Firebase session token is active (before writing deleted_accounts tombstone)
    if (auth.currentUser && auth.currentUser.uid === uid) {
      await Promise.allSettled(
        userResponses.map(async (r) => {
          await deleteDoc(doc(db, 'responses', r.id)).catch(() => {});
          if (r.formId) {
            await deleteDoc(doc(db, 'forms', r.formId, 'responses', r.id)).catch(() => {});
          }
          if (r.reference) {
            await deleteDoc(doc(db, 'pass_lookups', r.reference.toUpperCase())).catch(() => {});
          }
        })
      );
      await Promise.allSettled(
        userForms.map((f) => deleteDoc(doc(db, 'forms', f.id)).catch(() => {}))
      );

      try {
        const logsSnap = await getDocs(query(collection(db, 'email_logs'), where('ownerId', '==', uid)));
        for (const lDoc of logsSnap.docs) {
          await deleteDoc(lDoc.ref).catch(() => {});
        }
      } catch {
        // ignore
      }

      try {
        const kbSnap = await getDocs(query(collection(db, 'knowledge_bases'), where('ownerId', '==', uid)));
        for (const kDoc of kbSnap.docs) {
          await deleteDoc(kDoc.ref).catch(() => {});
        }
      } catch {
        // ignore
      }

      try {
        const ticketsSnap = await getDocs(query(collection(db, 'platform_support_tickets'), where('ownerId', '==', uid)));
        for (const tDoc of ticketsSnap.docs) {
          await deleteDoc(tDoc.ref).catch(() => {});
        }
      } catch {
        // ignore
      }

      try {
        const readsSnap = await getDocs(collection(db, 'users', uid, 'notification_reads'));
        for (const rDoc of readsSnap.docs) {
          await deleteDoc(rDoc.ref).catch(() => {});
        }
      } catch {
        // ignore
      }

      await deleteDoc(doc(db, 'smtp_configs', uid)).catch(() => {});
      await deleteDoc(doc(db, 'settings', `site_${uid}`)).catch(() => {});
      await deleteDoc(doc(db, 'users', uid)).catch(() => {});
      await setDoc(
        doc(db, 'deleted_accounts', uid),
        cleanForFirestore({
          uid,
          email: email || undefined,
          deletedAt: new Date().toISOString(),
          deletionSource: 'account_owner',
          deletedBy: email || uid,
        })
      ).catch(() => {});
    }

    // 2. Archive and permanently delete auth/session/workspace on the server (syncs with Universal Admin immediately)
    const headers = await getAuthHeaders();
    const res = await fetch('/api/auth/account', {
      method: 'DELETE',
      headers,
      credentials: 'include',
      body: JSON.stringify({ confirmEmail }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.success === false) {
      throw new Error(payload?.error || payload?.message || 'Failed to delete your account.');
    }

    this.recordTombstones({
      userKeys: [uid, ...(email ? [`email:${email}`] : [])],
      formIds: userForms.map((f) => f.id),
      responseIds: userResponses.map((r) => r.id),
    });

    // 3. Delete Firebase Auth record completely so user can reopen account with same email
    if (auth.currentUser && auth.currentUser.uid === uid) {
      try {
        const idTok = await auth.currentUser.getIdToken().catch(() => '');
        if (idTok) {
          await fetch('https://identitytoolkit.googleapis.com/v1/accounts:delete?key=AIzaSyCPsRijct-rJ50OyDYrfb0xLi-uaEp1lSs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: idTok }),
          }).catch(() => null);
        }
      } catch {
        // ignore
      }
      await deleteUser(auth.currentUser).catch(() => {});
      await signOut(auth).catch(() => {});
    }

    // 4. Scrub local & session caches
    this.clearClientSessionCaches();
    try {
      localStorage.removeItem(`${LOCAL_FORMS_PREFIX}${uid}`);
      localStorage.removeItem(`${LOCAL_RESPONSES_PREFIX}${uid}`);
      localStorage.removeItem(`${LOCAL_EMAIL_LOGS_PREFIX}${uid}`);
      localStorage.removeItem(`${LOCAL_SITE_SETTINGS_PREFIX}${uid}`);
      localStorage.removeItem(`${LOCAL_USER_LOCK_CFG_PREFIX}${uid}`);
      localStorage.removeItem(`${LOCAL_READ_NOTIFS_PREFIX}${uid}`);
      localStorage.removeItem('ef_session_hint');
      sessionStorage.removeItem(`${SESSION_USER_LOCKED_PREFIX}${uid}`);
      sessionStorage.removeItem(`${SESSION_USER_ACTIVITY_PREFIX}${uid}`);
      sessionStorage.removeItem('eventform_editing_form_id');
    } catch {
      // ignore storage cleanup errors
    }
    setUserMemoryToken(null);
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
    if (ownerId && !auth.currentUser) {
      return () => {};
    }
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
    const upsertNewest = (f: EventForm | undefined) => {
      if (!f?.id || FAKE_SEED_FORM_IDS.has(f.id) || this.deletedFormIds.has(f.id)) return;
      const normalizedCover = this.normalizePersistentMediaUrl(f.coverImage);
      const candidate: EventForm = normalizedCover
        ? { ...f, coverImage: normalizedCover }
        : f;
      const existing = mergedMap.get(candidate.id);
      if (!existing) {
        mergedMap.set(candidate.id, candidate);
        return;
      }
      const nextTs = new Date(candidate.updatedAt || candidate.createdAt || 0).getTime() || 0;
      const prevTs = new Date(existing.updatedAt || existing.createdAt || 0).getTime() || 0;
      if (nextTs > prevTs || (nextTs === prevTs && Boolean(candidate.coverImage) && !existing.coverImage)) {
        mergedMap.set(candidate.id, candidate);
      }
    };

    await this.syncTombstonesFromServer(false);
    let serverOverviewSucceeded = false;

    // In Universal Admin scope (!ownerId), merge cross-tenant server forms too
    if (!ownerId && getAdminMemoryToken()) {
      try {
        const headers = await getAdminAuthHeaders();
        const res = await fetch('/api/admin/overview', { headers, credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          serverOverviewSucceeded = true;
          this.replaceTombstones({
            formIds: Array.isArray(data?.deletedFormIds) ? data.deletedFormIds : [],
            responseIds: Array.isArray(data?.deletedResponseIds) ? data.deletedResponseIds : [],
            userKeys: Array.isArray(data?.deletedUserIds) ? data.deletedUserIds : [],
          });
          if (Array.isArray(data?.forms)) {
            data.forms.forEach((f: EventForm) => upsertNewest(f));
          }
        }
      } catch {
        // non-blocking
      }
    }

    let fullQuerySucceeded = false;

    if (ownerId) {
      if (auth.currentUser) {
        try {
          const q = query(collection(db, 'forms'), where('ownerId', '==', ownerId));
          const snap = await getDocs(q);
          snap.docs.forEach((d) => {
            upsertNewest(d.data() as EventForm);
          });
          fullQuerySucceeded = true;
        } catch (err) {
          console.warn('Scoped owner forms query notice:', err);
        }
      }
    } else {
      if (auth.currentUser) {
        try {
          const snap = await getDocs(collection(db, 'forms'));
          snap.docs.forEach((d) => {
            upsertNewest(d.data() as EventForm);
          });
          fullQuerySucceeded = true;
        } catch (err) {
          console.warn('Unfiltered forms query fell back to published query:', err);
        }
      }

      if (!fullQuerySucceeded) {
        // Fetch published forms cleanly under public firestore.rules without tripping unfiltered permission checks
        try {
          const pubQ = query(collection(db, 'forms'), where('status', '==', 'published'));
          const pubSnap = await getDocs(pubQ);
          pubSnap.docs.forEach((d) => {
            upsertNewest(d.data() as EventForm);
          });
        } catch (err) {
          console.warn('Published forms query notice:', err);
        }

        // Explicitly verify real Worship Encounter 2026 (event-5917) is included if not deleted
        if (!mergedMap.has(REAL_WORSHIP_ENCOUNTER_FORM_ID) && !this.deletedFormIds.has(REAL_WORSHIP_ENCOUNTER_FORM_ID)) {
          try {
            const weSnap = await getDoc(doc(db, 'forms', REAL_WORSHIP_ENCOUNTER_FORM_ID));
            if (weSnap.exists()) {
              upsertNewest(weSnap.data() as EventForm);
            }
          } catch {
            // ignore
          }
        }
      }
    }

    // Merge local cached forms by newest timestamp (unless authoritative server omitted deleted ones already pruned)
    if (!serverOverviewSucceeded) {
      this.getScopedForms(ownerId).forEach((f) => upsertNewest(f));
    } else {
      this.getScopedForms(ownerId).forEach((f) => {
        if (f?.id && mergedMap.has(f.id)) {
          upsertNewest(f);
        }
      });
    }

    const sorted = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
    );
    this.setScopedForms(sorted, ownerId);
    return this.getScopedForms(ownerId);
  }

  getCachedForm(slugOrId: string, ownerId?: string): EventForm | null {
    if (!slugOrId || FAKE_SEED_FORM_IDS.has(slugOrId) || this.deletedFormIds.has(slugOrId)) return null;
    const scoped = this.getScopedForms(ownerId);
    const hit = scoped.find((f) => (f.id === slugOrId || f.slug === slugOrId) && !this.deletedFormIds.has(f.id));
    if (hit) return hit;

    // For public links, check any cached scope if same session previewing
    if (!ownerId) {
      for (const list of this.formsByScope.values()) {
        const found = list.find((f) => (f.id === slugOrId || f.slug === slugOrId) && !this.deletedFormIds.has(f.id));
        if (found) return found;
      }
    }
    return null;
  }

  async getFormBySlug(slugOrId: string, ownerId?: string): Promise<EventForm | null> {
    if (!slugOrId || FAKE_SEED_FORM_IDS.has(slugOrId) || this.deletedFormIds.has(slugOrId)) return null;
    const cached = this.getCachedForm(slugOrId, ownerId);

    const cacheForm = (found: EventForm): EventForm => {
      try {
        const list = this.getScopedForms(ownerId);
        const idx = list.findIndex((f) => f.id === found.id);
        const next = idx >= 0 ? list.map((f, i) => (i === idx ? found : f)) : [found, ...list];
        this.setScopedForms(next, ownerId);
      } catch {
        // ignore cache write issues
      }
      return found;
    };

    // Check authoritative public backend endpoint first/in parallel so archived or deleted forms are never served via stale cache
    let serverArchivedOrDeleted = false;
    const serverPublicPromise = fetch(`/api/public/forms/${encodeURIComponent(slugOrId)}`, {
      credentials: 'include',
    })
      .then(async (res) => {
        if (res.status === 404 || res.status === 410) {
          const data = await res.json().catch(() => null);
          if (data?.archived) {
            serverArchivedOrDeleted = true;
            this.recordTombstones({
              formIds: [slugOrId, ...(cached?.id ? [cached.id] : [])],
            });
          }
          return null;
        }
        if (!res.ok) return null;
        const data = await res.json().catch(() => null);
        const f = data?.form as EventForm | undefined;
        if (!f) return null;
        if (ownerId && f.ownerId !== ownerId) return null;
        return f;
      })
      .catch(() => null);

    // Run direct document read & public published slug query in parallel for fast loading
    const directReadPromise = getDoc(doc(db, 'forms', slugOrId))
      .then((snap) => {
        if (!snap.exists()) return null;
        const fetched = snap.data() as EventForm;
        if (fetched.status === 'archived' && !ownerId) return null;
        return !ownerId || fetched.ownerId === ownerId ? fetched : null;
      })
      .catch(() => null);

    const pubSlugPromise = getDocs(
      query(
        collection(db, 'forms'),
        where('slug', '==', slugOrId),
        where('status', '==', 'published')
      )
    )
      .then((snap) => (!snap.empty ? (snap.docs[0].data() as EventForm) : null))
      .catch(() => null);

    const parallelLookup = Promise.all([serverPublicPromise, directReadPromise, pubSlugPromise]).then(
      ([byServer, byId, bySlug]) => {
        if (serverArchivedOrDeleted) return null;
        const candidates = [byServer, byId, bySlug].filter((item): item is EventForm =>
          Boolean(item?.id && !this.deletedFormIds.has(item.id))
        );
        if (candidates.length === 0) return null;
        candidates.sort((a, b) => {
          const tsB = new Date(b.updatedAt || b.createdAt || 0).getTime() || 0;
          const tsA = new Date(a.updatedAt || a.createdAt || 0).getTime() || 0;
          if (tsB !== tsA) return tsB - tsA;
          return (b.coverImage ? 1 : 0) - (a.coverImage ? 1 : 0);
        });
        const best = candidates[0];
        const normalizedCover = this.normalizePersistentMediaUrl(best.coverImage);
        return normalizedCover ? { ...best, coverImage: normalizedCover } : best;
      }
    );

    // If a cached copy exists, cap waiting on slow/offline networks at 4.5s
    const primaryResult = cached
      ? await Promise.race<EventForm | null>([
          parallelLookup,
          new Promise<EventForm | null>((resolve) => setTimeout(() => resolve(null), 4500)),
        ])
      : await parallelLookup;

    if (serverArchivedOrDeleted || this.deletedFormIds.has(slugOrId)) {
      return null;
    }

    if (primaryResult) {
      if (this.deletedFormIds.has(primaryResult.id)) return null;
      return cacheForm(primaryResult);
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
          const found = ownerSnap.docs[0].data() as EventForm;
          if (found && !this.deletedFormIds.has(found.id) && found.status !== 'archived') {
            return cacheForm(found);
          }
        }
      } catch {
        // continue
      }
    }

    // 4. Universal Admin fallback across all forms
    if (!ownerId && !auth.currentUser) {
      try {
        const adminForms = await this.getForms();
        const found = adminForms.find((f) => (f.slug === slugOrId || f.id === slugOrId) && !this.deletedFormIds.has(f.id));
        if (found) return cacheForm(found);
      } catch {
        // ignore
      }
    }

    if (cached && this.deletedFormIds.has(cached.id)) return null;
    return cached;
  }

  async saveForm(form: EventForm): Promise<EventForm> {
    const ownerId = form.ownerId || auth.currentUser?.uid || 'admin-1';
    const ownerEmail = form.ownerEmail || auth.currentUser?.email || UNIVERSAL_ADMIN_EMAIL;
    const isAdminScope = !auth.currentUser && Boolean(getAdminMemoryToken());

    let resolvedCoverImage = this.normalizePersistentMediaUrl(form.coverImage);
    if (resolvedCoverImage && resolvedCoverImage.startsWith('data:image/')) {
      resolvedCoverImage = await this.uploadMediaDataUrl(
        resolvedCoverImage,
        {
          resourceType: 'form_cover',
          resourceId: form.id,
          ownerId,
        },
        isAdminScope
      );
    }

    let updatedForm: EventForm = {
      ...form,
      coverImage: resolvedCoverImage || undefined,
      themeColor: form.themeColor || '#A3E635',
      accentColor: form.accentColor || '#A3E635',
      ownerId,
      ownerEmail,
      updatedAt: new Date().toISOString(),
    };
    if (!updatedForm.coverImage) {
      delete updatedForm.coverImage;
    }

    const syncLocalCaches = (target: EventForm) => {
      const currentList = [...this.getScopedForms(ownerId)];
      const idx = currentList.findIndex((f) => f.id === target.id);
      if (idx >= 0) currentList[idx] = target;
      else currentList.unshift(target);
      this.setScopedForms(currentList, ownerId);

      if (this.formsByScope.has('universal_admin')) {
        const adminList = [...this.getScopedForms(undefined)];
        const aIdx = adminList.findIndex((f) => f.id === target.id);
        if (aIdx >= 0) adminList[aIdx] = target;
        else adminList.unshift(target);
        this.setScopedForms(adminList, undefined);
      }
    };

    syncLocalCaches(updatedForm);

    const cleaned = cleanForFirestore(updatedForm);
    // Persist on backend & obtain authoritative persistent media URL + auto short links
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/workspace/forms', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ form: cleaned }),
      });
      if (res.status === 403) {
        const payload = await res.json().catch(() => null);
        if (payload?.accountDeleted || payload?.code === 'auth/account-deleted') {
          emitAccountTerminatedEvent({
            reason: 'deleted',
            message: payload?.message || ACCOUNT_NOT_FOUND_MESSAGE,
          });
        }
      } else if (res.ok) {
        const data = await parseApiJson<{
          success?: boolean;
          form?: EventForm;
          shortLink?: ShortLink;
          helpdeskShortLink?: ShortLink;
          whatsappShortLink?: ShortLink;
        }>(res).catch(() => null);
        if (data?.form?.id) {
          updatedForm = data.form;
          syncLocalCaches(updatedForm);
        }
        const scopeKeys = Array.from(new Set(['all', 'self', ownerId]));
        for (const sl of [data?.shortLink, data?.helpdeskShortLink, data?.whatsappShortLink]) {
          if (sl?.code) {
            scopeKeys.forEach((sk) => this.upsertLocalShortLink(sk, sl));
          }
        }
      }
    } catch {
      // Fall through to Firestore & local cache
    }

    const firestorePayload = cleanForFirestore(updatedForm);
    try {
      await setDoc(doc(db, 'forms', updatedForm.id), firestorePayload);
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
    let formSnapshot = this.getCachedForm(formId, ownerId);
    if (!formSnapshot && auth.currentUser) {
      try {
        const fSnap = await getDoc(doc(db, 'forms', formId));
        if (fSnap.exists()) {
          formSnapshot = fSnap.data() as EventForm;
        }
      } catch {
        // non-blocking
      }
    }

    const cachedResp = [
      ...this.getScopedResponses(ownerId),
      ...this.getScopedResponses(undefined),
    ].filter((r) => r.formId === formId);

    const responseTargets = new Map<string, FormResponse>();
    cachedResp.forEach((r) => {
      if (r?.id) responseTargets.set(r.id, r);
    });

    if (deleteResponsesToo && auth.currentUser) {
      try {
        const respQ = ownerId
          ? query(collection(db, 'responses'), where('formId', '==', formId), where('ownerId', '==', ownerId))
          : query(collection(db, 'responses'), where('formId', '==', formId));
        const snap = await getDocs(respQ);
        snap.docs.forEach((d) => {
          const data = d.data() as FormResponse;
          if (data?.id || d.id) {
            responseTargets.set(data.id || d.id, { ...data, id: data.id || d.id });
          }
        });
      } catch {
        // non-blocking
      }
    }

    const deletedRespIds = deleteResponsesToo ? Array.from(responseTargets.keys()) : [];
    const responseSnapshots = Array.from(responseTargets.values());

    try {
      const headers = await getAuthHeaders();
      const delRes = await fetch(`/api/workspace/forms/${encodeURIComponent(formId)}?deleteResponses=${deleteResponsesToo}`, {
        method: 'DELETE',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          responseIds: deletedRespIds,
          formSnapshot: formSnapshot ? cleanForFirestore(formSnapshot) : undefined,
          responseSnapshots: responseSnapshots.map((r) => cleanForFirestore(r)),
        }),
      });
      if (delRes.status === 403) {
        const payload = await delRes.json().catch(() => null);
        if (payload?.accountDeleted || payload?.code === 'auth/account-deleted') {
          emitAccountTerminatedEvent({
            reason: 'deleted',
            message: payload?.message || ACCOUNT_NOT_FOUND_MESSAGE,
          });
          return false;
        }
      }
    } catch {
      // non-blocking
    }

    this.recordTombstones({
      formIds: [formId],
      responseIds: deletedRespIds,
    });

    if (deleteResponsesToo) {
      await Promise.allSettled(
        responseSnapshots.map(async (r) => {
          await deleteDoc(doc(db, 'responses', r.id)).catch(() => {});
          await deleteDoc(doc(db, 'forms', formId, 'responses', r.id)).catch(() => {});
          if (r.reference) {
            await deleteDoc(doc(db, 'pass_lookups', r.reference.toUpperCase())).catch(() => {});
          }
        })
      );
    }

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
    let hadPermissionError = false;
    let topLevelSucceeded = false;
    let serverOverviewSucceeded = false;
    await this.syncTombstonesFromServer(false);

    const addResponse = (r: FormResponse) => {
      if (
        r?.id &&
        !FAKE_SEED_RESPONSE_IDS.has(r.id) &&
        !FAKE_SEED_FORM_IDS.has(r.formId) &&
        !this.deletedResponseIds.has(r.id) &&
        !this.deletedFormIds.has(r.formId)
      ) {
        mergedMap.set(r.id, r);
      }
    };

    if (!ownerId && getAdminMemoryToken()) {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/admin/overview', { headers, credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          serverOverviewSucceeded = true;
          this.recordTombstones({
            formIds: Array.isArray(data?.deletedFormIds) ? data.deletedFormIds : [],
            responseIds: Array.isArray(data?.deletedResponseIds) ? data.deletedResponseIds : [],
            userKeys: Array.isArray(data?.deletedUserIds) ? data.deletedUserIds : [],
          });
          if (Array.isArray(data?.responses)) {
            data.responses.forEach((r: FormResponse) => addResponse(r));
          }
        }
      } catch {
        // non-blocking
      }
    }

    // 1. Top-level responses collection (only query when Firebase Auth is signed in)
    if (auth.currentUser) {
      try {
        const q = ownerId
          ? query(collection(db, 'responses'), where('ownerId', '==', ownerId))
          : formId && formId !== 'all'
          ? query(collection(db, 'responses'), where('formId', '==', formId))
          : collection(db, 'responses');
        const snap = await getDocs(q);
        snap.docs.forEach((d) => addResponse(d.data() as FormResponse));
        topLevelSucceeded = true;
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          hadPermissionError = true;
        } else {
          console.warn('Top-level responses query notice:', err);
        }
      }
    } else if (!ownerId) {
      hadPermissionError = true;
    }

    // 2. Subcollection forms/{formId}/responses (when authorized or top-level succeeded)
    if (topLevelSucceeded || auth.currentUser) {
      const targetSubFormIds =
        formId && formId !== 'all'
          ? [formId]
          : Array.from(
              new Set([
                ...this.getScopedForms(ownerId).map((f) => f.id),
                REAL_WORSHIP_ENCOUNTER_FORM_ID,
              ])
            )
              .filter((id) => !this.deletedFormIds.has(id))
              .slice(0, 20);

      await Promise.all(
        targetSubFormIds.map(async (fid) => {
          try {
            const subRef = collection(db, 'forms', fid, 'responses');
            const subQ = ownerId ? query(subRef, where('ownerId', '==', ownerId)) : subRef;
            const subSnap = await getDocs(subQ);
            subSnap.docs.forEach((d) => addResponse(d.data() as FormResponse));
          } catch (subErr) {
            if (isPermissionDeniedError(subErr) && !topLevelSucceeded) {
              hadPermissionError = true;
            }
          }
        })
      );
    }

    if (!ownerId) {
      this.setResponsesPermissionDenied(hadPermissionError);
    }

    const existingCached = this.getScopedResponses(ownerId);
    if (formId && formId !== 'all') {
      // Merge existing cached items from OTHER forms so we don't wipe the full cache
      const otherFormsResponses = existingCached.filter(
        (r) =>
          r.formId !== formId &&
          !this.deletedResponseIds.has(r.id) &&
          !this.deletedFormIds.has(r.formId)
      );
      if (!serverOverviewSucceeded) {
        existingCached
          .filter((r) => r.formId === formId)
          .forEach((r) => {
            if (r?.id && !mergedMap.has(r.id)) addResponse(r);
          });
      }
      const combined = [...Array.from(mergedMap.values()), ...otherFormsResponses].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      this.setScopedResponses(combined, ownerId);
      return combined.filter((r) => r.formId === formId);
    }

    if (!serverOverviewSucceeded) {
      existingCached.forEach((r) => {
        if (r?.id && !mergedMap.has(r.id)) addResponse(r);
      });
    }
    const sorted = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    this.setScopedResponses(sorted, ownerId);
    return sorted;
  }

  async deleteResponse(
    responseId: string,
    ownerId?: string,
    extraContext?: { parentReference?: string }
  ): Promise<boolean> {
    const target =
      this.getScopedResponses(ownerId).find((r) => r.id === responseId) ||
      this.getScopedResponses(undefined).find((r) => r.id === responseId) ||
      null;

    this.recordTombstones({ responseIds: [responseId] });

    try {
      const headers = await getAuthHeaders();
      if (headers['Authorization'] || headers['x-admin-token']) {
        await fetch(`/api/workspace/responses/${encodeURIComponent(responseId)}`, {
          method: 'DELETE',
          headers,
          credentials: 'include',
        });
      } else if (extraContext?.parentReference) {
        await fetch(`/api/public/responses/${encodeURIComponent(responseId)}/delete`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'EventForm-Client',
          },
          body: JSON.stringify({ parentReference: extraContext.parentReference }),
        });
      }
    } catch {
      // non-blocking
    }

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
    const cachedList = [
      ...this.getScopedResponses(ownerId),
      ...this.getScopedResponses(undefined),
    ].filter((r) => r.formId === formId);
    const targetMap = new Map<string, FormResponse>();
    cachedList.forEach((r) => r?.id && targetMap.set(r.id, r));

    if (auth.currentUser) {
      try {
        const q = ownerId
          ? query(collection(db, 'responses'), where('formId', '==', formId), where('ownerId', '==', ownerId))
          : query(collection(db, 'responses'), where('formId', '==', formId));
        const snap = await getDocs(q);
        snap.docs.forEach((d) => {
          const data = d.data() as FormResponse;
          targetMap.set(data.id || d.id, { ...data, id: data.id || d.id });
        });
      } catch {
        // non-blocking
      }
    }

    const toDelete = Array.from(targetMap.values());
    const responseIds = toDelete.map((r) => r.id);
    this.recordTombstones({ responseIds });

    try {
      const headers = await getAuthHeaders();
      if (headers['Authorization'] || headers['x-admin-token']) {
        await fetch('/api/workspace/responses/bulk-delete', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ formId, responseIds, ownerId }),
        });
      }
    } catch {
      // non-blocking
    }

    await Promise.allSettled(
      toDelete.map(async (r) => {
        await deleteDoc(doc(db, 'responses', r.id)).catch(() => {});
        await deleteDoc(doc(db, 'forms', formId, 'responses', r.id)).catch(() => {});
        if (r.reference) {
          await deleteDoc(doc(db, 'pass_lookups', r.reference.toUpperCase())).catch(() => {});
        }
      })
    );
    return toDelete.length;
  }

  async clearAllResponses(ownerId?: string): Promise<number> {
    const all = await this.getResponses(undefined, ownerId);
    const responseIds = all.map((r) => r.id);
    this.recordTombstones({ responseIds });
    this.setScopedResponses([], ownerId);

    try {
      const headers = await getAuthHeaders();
      if (headers['Authorization'] || headers['x-admin-token']) {
        await fetch('/api/workspace/responses/bulk-delete', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ deleteAll: true, responseIds, ownerId }),
        });
      }
    } catch {
      // non-blocking
    }

    await Promise.allSettled(
      all.map(async (r) => {
        await deleteDoc(doc(db, 'responses', r.id)).catch(() => {});
        if (r.formId) {
          await deleteDoc(doc(db, 'forms', r.formId, 'responses', r.id)).catch(() => {});
        }
        if (r.reference) {
          await deleteDoc(doc(db, 'pass_lookups', r.reference.toUpperCase())).catch(() => {});
        }
      })
    );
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

    // Verify & mirror registration to encrypted server store (blocks archived/deleted forms & terminated callers)
    try {
      const headers = await getAuthHeaders();
      const serverRes = await fetch('/api/public/responses', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ response: cleanForFirestore(newResponse) }),
      });
      if (serverRes.status === 410 || serverRes.status === 403) {
        const errPayload = await serverRes.json().catch(() => null);
        if (errPayload?.accountDeleted || errPayload?.code === 'auth/account-deleted') {
          emitAccountTerminatedEvent({
            reason: 'deleted',
            message: errPayload?.message || ACCOUNT_NOT_FOUND_MESSAGE,
          });
        }
        throw new Error(errPayload?.error || errPayload?.message || 'This registration form is no longer accepting submissions.');
      }
    } catch (err: any) {
      if (err instanceof Error && (err.message.includes('no longer accepting') || err.message.includes('archived') || err.message.includes('Account not found'))) {
        throw err;
      }
      // Network offline fallback continues below
    }

    scopedCached.unshift(newResponse);
    this.setScopedResponses(scopedCached, ownerId);

    this.enqueueSubmission({
      id: newResponse.id,
      formId: form.id,
      response: newResponse,
      passLookup,
      attempts: 0,
      queuedAt: createdAt,
    });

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
  // EMAIL LOGS (SCOPED BY OWNER — MERGED WITH VERIFIED SERVER AUDIT LOGS)
  // =========================================================================

  async getEmailLogs(ownerId?: string): Promise<EmailLog[]> {
    const merged = new Map<string, EmailLog>();
    const rankStatus = (status?: string) => {
      const s = String(status || '').toUpperCase();
      if (s === 'SENT' || s === 'PARTIALLY SENT') return 4;
      if (s === 'FAILED') return 3;
      if (s === 'PROCESSING') return 2;
      if (s === 'PENDING' || s === 'QUEUED') return 1;
      return 0;
    };
    const mergeLog = (incoming: EmailLog) => {
      if (!incoming?.id) return;
      if (ownerId && ownerId !== 'admin-1' && incoming.ownerId && incoming.ownerId !== ownerId) {
        return;
      }
      const prev = merged.get(incoming.id);
      if (!prev) {
        merged.set(incoming.id, incoming);
        return;
      }
      const prevMs = new Date(prev.updatedAt || prev.sentAt || prev.timestamp || 0).getTime();
      const nextMs = new Date(incoming.updatedAt || incoming.sentAt || incoming.timestamp || 0).getTime();
      if (nextMs > prevMs || (nextMs === prevMs && rankStatus(incoming.status) >= rankStatus(prev.status))) {
        merged.set(incoming.id, { ...prev, ...incoming });
      }
    };

    try {
      const headers = await getAuthHeaders();
      const url = ownerId
        ? `/api/email-logs?ownerId=${encodeURIComponent(ownerId)}`
        : '/api/email-logs';
      const res = await fetch(url, { headers, credentials: 'include' });
      if (res.ok) {
        const data = await parseApiJson(res);
        if (Array.isArray(data?.logs)) {
          data.logs.forEach((l: EmailLog) => mergeLog(l));
        }
      }
    } catch {
      // fall back to Firestore + local cache
    }

    try {
      if (auth.currentUser) {
        const snap = ownerId
          ? await getDocs(query(collection(db, 'email_logs'), where('ownerId', '==', ownerId)))
          : await getDocs(collection(db, 'email_logs'));
        snap.docs.forEach((d) => mergeLog(d.data() as EmailLog));
      }
    } catch {
      // ignore if Firestore blocked or offline
    }

    this.getScopedEmailLogs(ownerId).forEach((l) => mergeLog(l));

    const list = Array.from(merged.values()).sort(
      (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
    );
    this.setScopedEmailLogs(list, ownerId);
    return list;
  }

  async addEmailLog(
    log: Omit<EmailLog, 'id' | 'timestamp'> & { id?: string; timestamp?: string },
    ownerId?: string
  ): Promise<EmailLog> {
    const effectiveOwnerId = log.ownerId || ownerId || auth.currentUser?.uid || 'admin-1';
    const newLog: EmailLog = {
      ...log,
      ownerId: effectiveOwnerId,
      id: log.id || `log-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: log.timestamp || new Date().toISOString(),
    };
    const existing = this.getScopedEmailLogs(ownerId).filter((l) => l.id !== newLog.id);
    this.setScopedEmailLogs([newLog, ...existing], ownerId);

    getAuthHeaders()
      .then((headers) =>
        fetch('/api/email-logs', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ log: cleanForFirestore(newLog) }),
        })
      )
      .catch(() => {});

    try {
      if (auth.currentUser) {
        await setDoc(doc(db, 'email_logs', newLog.id), cleanForFirestore(newLog), { merge: true });
      }
    } catch (e) {
      console.warn('Firestore email log write:', e);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('eventform:email-logs-updated'));
    }

    return newLog;
  }

  async retryFailedEmails(options?: {
    logId?: string;
    queueId?: string;
    logIds?: string[];
    retryAllFailed?: boolean;
    ownerId?: string;
  }): Promise<{ success: boolean; retriedCount: number; succeededCount: number; failedCount: number; results?: any[] }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/email/retry', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(options || {}),
    });
    const data = await parseApiJson(res);
    if (!res.ok) {
      throw new Error(data?.error || 'Failed to retry email delivery.');
    }
    await this.getEmailLogs(options?.ownerId).catch(() => []);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('eventform:email-logs-updated'));
    }
    return data;
  }

  async dismissFailedNotifications(options?: {
    logId?: string;
    queueId?: string;
    logIds?: string[];
    dismissAllFailed?: boolean;
    ownerId?: string;
  }): Promise<{ success: boolean; dismissedCount: number }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/email/dismiss', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(options || {}),
    });
    const data = await parseApiJson(res);
    if (!res.ok) {
      throw new Error(data?.error || 'Failed to dismiss notifications.');
    }
    const current = this.getScopedEmailLogs(options?.ownerId);
    if (options?.dismissAllFailed) {
      this.setScopedEmailLogs(
        current.filter((l) => String(l.status || '').toUpperCase() !== 'FAILED'),
        options?.ownerId
      );
    } else if (options?.logId) {
      this.setScopedEmailLogs(
        current.filter((l) => l.id !== options.logId),
        options?.ownerId
      );
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('eventform:email-logs-updated'));
    }
    return data;
  }

  async clearEmailLogs(ownerId?: string): Promise<void> {
    const all = await this.getEmailLogs(ownerId);
    this.setScopedEmailLogs([], ownerId);

    try {
      const headers = await getAuthHeaders();
      const targetOwnerId = ownerId || auth.currentUser?.uid || 'admin-1';
      await fetch(`/api/email-logs?ownerId=${encodeURIComponent(targetOwnerId)}`, {
        method: 'DELETE',
        headers,
        credentials: 'include',
      });
    } catch {
      // ignore
    }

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
        credentials: 'include',
      });
      if (res.ok) {
        const data = await parseApiJson(res);
        if (data?.config) {
          const serverHasPassword = Boolean(data.config.hasPassword);
          if (!serverHasPassword && auth.currentUser) {
            try {
              const snap = await getDoc(doc(db, 'smtp_configs', targetOwnerId));
              if (snap.exists()) {
                const fsData = snap.data() as Record<string, any>;
                if (fsData?.hasPassword && !fsData?.passEncrypted) {
                  await updateDoc(
                    doc(db, 'users', targetOwnerId),
                    cleanForFirestore({
                      smtpConfigured: false,
                      smtpEmail: '',
                      updatedAt: new Date().toISOString(),
                    })
                  ).catch(() => {});
                }
              }
            } catch {
              // ignore diagnostic fallback
            }
          }
          return {
            host: data.config.host || 'smtp.gmail.com',
            port: Number(data.config.port) || 587,
            user: data.config.user || '',
            pass: '', // Never populated in client state from server
            fromName: data.config.fromName || 'Event Notifications',
            fromEmail: data.config.fromEmail || data.config.user || '',
            enabled: data.config.enabled ?? true,
            hasPassword: serverHasPassword,
            updatedAt: data.config.updatedAt,
          };
        }
      }
    } catch (e) {
      console.warn('Could not load SMTP config from backend:', e);
    }

    return { ...DEFAULT_SMTP_SETTINGS };
  }

  async saveSMTPSettings(
    settings: SMTPSettings,
    ownerId?: string
  ): Promise<SMTPSettings & { firestorePersisted?: boolean }> {
    const targetOwnerId = ownerId || auth.currentUser?.uid || 'admin-1';
    const headers = await getAuthHeaders();
    const isGmailHost = /gmail\.com|googlemail\.com/i.test(settings.host || '');
    const normalizedPass =
      typeof settings.pass === 'string'
        ? isGmailHost
          ? settings.pass.trim().replace(/\s+/g, '')
          : settings.pass.trim()
        : '';

    const res = await fetch('/api/smtp/save', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        ownerId: targetOwnerId,
        host: (settings.host || 'smtp.gmail.com').trim(),
        port: Number(settings.port) || 587,
        user: (settings.user || '').trim(),
        pass: normalizedPass,
        fromName: (settings.fromName || 'Event Notifications').trim(),
        fromEmail: (settings.fromEmail || settings.user || '').trim(),
        enabled: settings.enabled,
      }),
    });

    const data = await parseApiJson(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || data?.message || 'Failed to save encrypted SMTP settings.');
    }

    const now = data?.config?.updatedAt || new Date().toISOString();
    const isConfigured = Boolean(
      data?.configured ?? (data.config.enabled !== false && data.config.user && data.config.hasPassword)
    );
    let firestorePersisted = Boolean(data?.firestorePersisted);

    // If server could not write to Firestore directly (e.g. Starter Tier without forwarded token),
    // write the FULL valid document (including encrypted passEncrypted ciphertext) via Firebase Client SDK.
    // Never write smtp_configs without passEncrypted.
    if (auth.currentUser) {
      const tasks: Promise<any>[] = [
        updateDoc(
          doc(db, 'users', targetOwnerId),
          cleanForFirestore({
            smtpConfigured: isConfigured,
            smtpEmail: isConfigured ? data.config.user : '',
            updatedAt: now,
          })
        ).catch(() => {}),
      ];

      if (!firestorePersisted && typeof data?.passEncrypted === 'string' && data.passEncrypted) {
        tasks.push(
          setDoc(
            doc(db, 'smtp_configs', targetOwnerId),
            cleanForFirestore({
              ownerId: targetOwnerId,
              host: data.config.host,
              port: data.config.port,
              user: data.config.user,
              passEncrypted: data.passEncrypted,
              fromName: data.config.fromName,
              fromEmail: data.config.fromEmail,
              enabled: data.config.enabled,
              hasPassword: Boolean(data.config.hasPassword),
              updatedAt: now,
            }),
            { merge: true }
          )
            .then(() => {
              firestorePersisted = true;
            })
            .catch(() => {})
        );
      }

      await Promise.allSettled(tasks);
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
      updatedAt: now,
      firestorePersisted,
    };
  }

  async removeSMTPSettings(ownerId?: string): Promise<SMTPSettings> {
    const targetOwnerId = ownerId || auth.currentUser?.uid || 'admin-1';
    const headers = await getAuthHeaders();

    const res = await fetch(`/api/smtp/config?ownerId=${encodeURIComponent(targetOwnerId)}`, {
      method: 'DELETE',
      headers,
      credentials: 'include',
    });

    const data = await parseApiJson(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || data?.message || 'Failed to remove SMTP configuration.');
    }

    const now = new Date().toISOString();
    if (auth.currentUser) {
      await Promise.allSettled([
        deleteDoc(doc(db, 'smtp_configs', targetOwnerId)),
        updateDoc(
          doc(db, 'users', targetOwnerId),
          cleanForFirestore({
            smtpConfigured: false,
            smtpEmail: '',
            updatedAt: now,
          })
        ),
      ]);
    }

    return { ...DEFAULT_SMTP_SETTINGS, updatedAt: now };
  }

  async testSMTPConnection(
    settings: SMTPSettings,
    recipientEmail: string,
    ownerId?: string
  ): Promise<{ success: boolean; message?: string; error?: string }> {
    const targetOwnerId = ownerId || auth.currentUser?.uid || 'admin-1';
    const headers = await getAuthHeaders();
    const isGmailHost = /gmail\.com|googlemail\.com/i.test(settings.host || '');
    const normalizedPass =
      typeof settings.pass === 'string'
        ? isGmailHost
          ? settings.pass.trim().replace(/\s+/g, '')
          : settings.pass.trim()
        : '';

    const res = await fetch('/api/smtp/test', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        ownerId: targetOwnerId,
        host: (settings.host || 'smtp.gmail.com').trim(),
        port: Number(settings.port) || 587,
        user: (settings.user || '').trim(),
        pass: normalizedPass,
        fromName: (settings.fromName || 'Event Notifications').trim(),
        fromEmail: (settings.fromEmail || settings.user || '').trim(),
        to: recipientEmail,
        sendTestEmail: true,
      }),
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || data?.message || 'SMTP test failed.');
    }
    return data;
  }

  // =========================================================================
  // ACCOUNT PASSWORD & UNIVERSAL ADMIN CREDENTIAL VAULT HELPERS
  // =========================================================================

  async getCurrentAccountPassword(): Promise<{
    hasPassword: boolean;
    password: string | null;
    authProvider: string;
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/auth/password', {
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.message || data?.error || 'Unable to load account credential details.');
    }
    return {
      hasPassword: Boolean(data.hasPassword),
      password: typeof data.password === 'string' ? data.password : null,
      authProvider: String(data.authProvider || 'email'),
    };
  }

  async changeCurrentAccountPassword(
    currentPassword: string,
    newPassword: string
  ): Promise<{ success: boolean; message?: string }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.message || data?.error || 'Unable to update account password.');
    }
    if (data.userToken) {
      setUserMemoryToken(data.userToken);
    }
    return data;
  }

  async getAdminGatewayPasscode(): Promise<{ hasPasscode: boolean; currentPasscode: string | null }> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/passcode', {
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.message || data?.error || 'Unable to retrieve gateway passcode.');
    }
    return {
      hasPasscode: Boolean(data.hasPasscode),
      currentPasscode: typeof data.currentPasscode === 'string' ? data.currentPasscode : null,
    };
  }

  async getUserCredentialsForAdmin(
    uid: string,
    email?: string
  ): Promise<AdminUserCredentialsBundle> {
    const headers = await getAdminAuthHeaders();
    const qs = email ? `?email=${encodeURIComponent(email)}` : '';
    const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/credentials${qs}`, {
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success) {
      const err: any = new Error(data?.message || data?.error || 'Unable to inspect user credentials.');
      err.status = res.status;
      throw err;
    }
    return data as AdminUserCredentialsBundle;
  }

  async setUserVerificationByAdmin(
    uid: string,
    emailVerified: boolean,
    email?: string,
    displayName?: string
  ): Promise<{ success: boolean; uid: string; emailVerified: boolean; message?: string }> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/verify`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ emailVerified, email, displayName }),
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.message || data?.error || 'Unable to update verification status.');
    }
    if (auth.currentUser) {
      await setDoc(
        doc(db, 'users', data.uid || uid),
        cleanForFirestore({ emailVerified, updatedAt: new Date().toISOString() }),
        { merge: true }
      ).catch(() => {});
    }
    return data;
  }

  async setUserPasswordByAdmin(
    uid: string,
    newPassword: string,
    email?: string
  ): Promise<{ success: boolean; password: string; message?: string }> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/password`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ newPassword, email }),
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success) {
      throw new Error(data?.message || data?.error || 'Unable to update user password.');
    }
    return data;
  }

  isAdminVaultUnlocked(): boolean {
    return Boolean(vaultMemoryToken);
  }

  lockAdminVault(): void {
    vaultMemoryToken = null;
  }

  async unlockAdminVault(passcode: string): Promise<{ success: boolean; expiresInSeconds?: number }> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/vault/unlock', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ passcode }),
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success || !data?.vaultToken) {
      vaultMemoryToken = null;
      const err: any = new Error(data?.message || data?.error || 'Incorrect Vault passcode.');
      err.status = res.status;
      throw err;
    }
    vaultMemoryToken = String(data.vaultToken).trim();
    return {
      success: true,
      expiresInSeconds: typeof data.expiresInSeconds === 'number' ? data.expiresInSeconds : 1800,
    };
  }

  async getAdminVaultEntries(): Promise<AdminVaultEntry[]> {
    const headers = await getAdminAuthHeaders();
    if (vaultMemoryToken) {
      headers['x-vault-token'] = vaultMemoryToken;
    }
    const res = await fetch('/api/admin/vault/entries', {
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success) {
      if (res.status === 401 || data?.vaultLocked) {
        vaultMemoryToken = null;
      }
      const err: any = new Error(data?.message || data?.error || 'Unable to load Credential Vault entries.');
      err.status = res.status;
      err.vaultLocked = Boolean(res.status === 401 || data?.vaultLocked);
      throw err;
    }
    return Array.isArray(data.entries) ? (data.entries as AdminVaultEntry[]) : [];
  }

  // =========================================================================
  // REAL-TIME SUBSCRIPTIONS (SCOPED BY OWNER OR GLOBAL)
  // =========================================================================

  subscribeForms(callback: (forms: EventForm[]) => void, ownerId?: string): () => void {
    callback(this.getScopedForms(ownerId));

    let activeUnsubs: Array<() => void> = [];
    let isDisposed = false;

    const cleanupSnapshots = () => {
      activeUnsubs.forEach((u) => {
        try {
          u();
        } catch {
          // ignore
        }
      });
      activeUnsubs = [];
    };

    const mergeAndEmit = (incomingForms: EventForm[]) => {
      if (isDisposed) return;
      const mergedMap = new Map<string, EventForm>();
      incomingForms.forEach((f) => {
        if (f?.id && !FAKE_SEED_FORM_IDS.has(f.id) && !this.deletedFormIds.has(f.id)) {
          mergedMap.set(f.id, f);
        }
      });
      this.getScopedForms(ownerId).forEach((f) => {
        if (f?.id && !FAKE_SEED_FORM_IDS.has(f.id) && !this.deletedFormIds.has(f.id) && !mergedMap.has(f.id)) {
          mergedMap.set(f.id, f);
        }
      });
      const sorted = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
      );
      this.setScopedForms(sorted, ownerId);
      callback(sorted);
    };

    const attach = () => {
      cleanupSnapshots();
      if (isDisposed) return;

      // Always hydrate via getForms (covers /api/admin/overview + explicit real event-5917 check)
      this.getForms(ownerId)
        .then((list) => {
          if (!isDisposed) callback(list);
        })
        .catch(() => {});

      if (ownerId && !auth.currentUser) {
        return;
      }

      try {
        const useUnfiltered = !ownerId && Boolean(auth.currentUser);
        const primaryQ = ownerId
          ? query(collection(db, 'forms'), where('ownerId', '==', ownerId))
          : useUnfiltered
          ? collection(db, 'forms')
          : query(collection(db, 'forms'), where('status', '==', 'published'));

        const unsubPrimary = onSnapshot(
          primaryQ,
          (snap) => {
            const list = snap.docs.map((d) => d.data() as EventForm);
            mergeAndEmit(list);
          },
          (err) => {
            console.warn('Real-time forms listener notice:', err);
            if (useUnfiltered && isPermissionDeniedError(err)) {
              const pubQ = query(collection(db, 'forms'), where('status', '==', 'published'));
              const unsubPub = onSnapshot(
                pubQ,
                (pubSnap) => {
                  mergeAndEmit(pubSnap.docs.map((d) => d.data() as EventForm));
                },
                () => {
                  if (!isDisposed) callback(this.getScopedForms(ownerId));
                }
              );
              activeUnsubs.push(unsubPub);
            } else if (!isDisposed) {
              callback(this.getScopedForms(ownerId));
            }
          }
        );
        activeUnsubs.push(unsubPrimary);
      } catch {
        // ignore listener setup error
      }
    };

    attach();
    this.authRefreshListeners.add(attach);

    return () => {
      isDisposed = true;
      this.authRefreshListeners.delete(attach);
      cleanupSnapshots();
    };
  }

  subscribeResponses(
    callback: (responses: FormResponse[]) => void,
    formId?: string,
    ownerId?: string
  ): () => void {
    const filterFn = (items: FormResponse[]) =>
      formId && formId !== 'all' ? items.filter((r) => r.formId === formId) : items;
    callback(filterFn(this.getScopedResponses(ownerId)));

    let activeUnsubs: Array<() => void> = [];
    let isDisposed = false;

    const cleanupSnapshots = () => {
      activeUnsubs.forEach((u) => {
        try {
          u();
        } catch {
          // ignore
        }
      });
      activeUnsubs = [];
    };

    const mergeAndEmit = (incoming: FormResponse[]) => {
      if (isDisposed) return;
      const mergedMap = new Map<string, FormResponse>();
      const addValid = (r: FormResponse) => {
        if (
          r?.id &&
          !FAKE_SEED_RESPONSE_IDS.has(r.id) &&
          !FAKE_SEED_FORM_IDS.has(r.formId) &&
          !this.deletedResponseIds.has(r.id) &&
          !this.deletedFormIds.has(r.formId)
        ) {
          mergedMap.set(r.id, r);
        }
      };
      this.getScopedResponses(ownerId).forEach(addValid);
      incoming.forEach(addValid);
      const sorted = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      this.setScopedResponses(sorted, ownerId);
      callback(filterFn(sorted));
    };

    const attach = () => {
      cleanupSnapshots();
      if (isDisposed) return;

      this.getResponses(formId, ownerId)
        .then((list) => {
          if (!isDisposed) callback(list);
        })
        .catch(() => {});

      if (!auth.currentUser) {
        return;
      }

      try {
        const q = ownerId
          ? query(collection(db, 'responses'), where('ownerId', '==', ownerId))
          : formId && formId !== 'all'
          ? query(collection(db, 'responses'), where('formId', '==', formId))
          : collection(db, 'responses');

        const unsubTop = onSnapshot(
          q,
          (snap) => {
            if (!ownerId) this.setResponsesPermissionDenied(false);
            mergeAndEmit(snap.docs.map((d) => d.data() as FormResponse));
          },
          (err) => {
            console.warn('Real-time responses listener notice:', err);
            if (!ownerId && isPermissionDeniedError(err)) {
              this.setResponsesPermissionDenied(true);
            }
            if (!isDisposed) {
              callback(filterFn(this.getScopedResponses(ownerId)));
            }
          }
        );
        activeUnsubs.push(unsubTop);

        if (auth.currentUser) {
          const subFormIds =
            formId && formId !== 'all'
              ? [formId]
              : Array.from(
                  new Set([
                    ...this.getScopedForms(ownerId).map((f) => f.id),
                    REAL_WORSHIP_ENCOUNTER_FORM_ID,
                  ])
                ).slice(0, 12);

          subFormIds.forEach((fid) => {
            const subRef = collection(db, 'forms', fid, 'responses');
            const subQ = ownerId ? query(subRef, where('ownerId', '==', ownerId)) : subRef;
            const unsubSub = onSnapshot(
              subQ,
              (snap) => {
                if (!ownerId) this.setResponsesPermissionDenied(false);
                mergeAndEmit(snap.docs.map((d) => d.data() as FormResponse));
              },
              () => {
                // ignore individual subcollection error
              }
            );
            activeUnsubs.push(unsubSub);
          });
        }
      } catch {
        // ignore listener setup error
      }
    };

    attach();
    this.authRefreshListeners.add(attach);

    return () => {
      isDisposed = true;
      this.authRefreshListeners.delete(attach);
      cleanupSnapshots();
    };
  }

  subscribeEmailLogs(callback: (logs: EmailLog[]) => void, ownerId?: string): () => void {
    callback(this.getScopedEmailLogs(ownerId));
    let isDisposed = false;
    let activeUnsub: (() => void) | null = null;

    const cleanupSnapshot = () => {
      if (activeUnsub) {
        try {
          activeUnsub();
        } catch {
          // ignore
        }
        activeUnsub = null;
      }
    };

    const refreshLogs = async () => {
      if (isDisposed) return;
      try {
        const fresh = await this.getEmailLogs(ownerId);
        if (!isDisposed) callback(fresh);
      } catch {
        // non-blocking
      }
    };

    void refreshLogs();

    const mergeLogs = (incoming: EmailLog[]) => {
      const merged = new Map<string, EmailLog>();
      const rankStatus = (status?: string) => {
        const s = String(status || '').toUpperCase();
        if (s === 'SENT' || s === 'PARTIALLY SENT') return 4;
        if (s === 'FAILED') return 3;
        if (s === 'PROCESSING') return 2;
        if (s === 'PENDING' || s === 'QUEUED') return 1;
        return 0;
      };
      const addOne = (log: EmailLog) => {
        if (!log?.id) return;
        if (ownerId && ownerId !== 'admin-1' && log.ownerId && log.ownerId !== ownerId) {
          return;
        }
        const prev = merged.get(log.id);
        if (!prev) {
          merged.set(log.id, log);
          return;
        }
        const prevMs = new Date(prev.updatedAt || prev.sentAt || prev.timestamp || 0).getTime();
        const nextMs = new Date(log.updatedAt || log.sentAt || log.timestamp || 0).getTime();
        if (nextMs > prevMs || (nextMs === prevMs && rankStatus(log.status) >= rankStatus(prev.status))) {
          merged.set(log.id, { ...prev, ...log });
        }
      };

      this.getScopedEmailLogs(ownerId).forEach(addOne);
      incoming.forEach(addOne);

      const list = Array.from(merged.values()).sort(
        (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
      );
      this.setScopedEmailLogs(list, ownerId);
      if (!isDisposed) callback(list);
    };

    const attach = () => {
      cleanupSnapshot();
      if (isDisposed || !auth.currentUser) return;
      try {
        const q = ownerId
          ? query(collection(db, 'email_logs'), where('ownerId', '==', ownerId))
          : collection(db, 'email_logs');
        activeUnsub = onSnapshot(
          q,
          (snap) => {
            mergeLogs(snap.docs.map((d) => d.data() as EmailLog));
            void refreshLogs();
          },
          () => {
            void refreshLogs();
          }
        );
      } catch {
        // ignore listener setup errors
      }
    };

    attach();
    this.authRefreshListeners.add(attach);

    const pollTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refreshLogs();
      }
    }, 3000);

    const handleLogEvent = () => {
      void refreshLogs();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('eventform:email-logs-updated', handleLogEvent);
    }

    return () => {
      isDisposed = true;
      clearInterval(pollTimer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('eventform:email-logs-updated', handleLogEvent);
      }
      this.authRefreshListeners.delete(attach);
      cleanupSnapshot();
    };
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

  // =========================================================================
  // GLOBAL PLATFORM NOTIFICATIONS & PER-USER READ STATUS
  // =========================================================================

  private getCachedGlobalNotifications(): GlobalNotification[] {
    try {
      const raw = localStorage.getItem(LOCAL_GLOBAL_NOTIFICATIONS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private setCachedGlobalNotifications(list: GlobalNotification[]): void {
    try {
      localStorage.setItem(LOCAL_GLOBAL_NOTIFICATIONS_KEY, JSON.stringify(list));
    } catch {
      // ignore storage quota errors
    }
  }

  private getCachedReadNotifIds(uid: string): Set<string> {
    if (!uid) return new Set();
    try {
      const raw = localStorage.getItem(`${LOCAL_READ_NOTIFS_PREFIX}${uid}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  }

  private setCachedReadNotifIds(uid: string, ids: Set<string>): void {
    if (!uid) return;
    try {
      localStorage.setItem(`${LOCAL_READ_NOTIFS_PREFIX}${uid}`, JSON.stringify(Array.from(ids)));
    } catch {
      // ignore storage quota errors
    }
  }

  private emitGlobalNotifRefresh(): void {
    this.globalNotifListeners.forEach((cb) => {
      try {
        cb();
      } catch {
        // ignore
      }
    });
  }

  private emitReadIdsForUid(uid: string, readIds: Set<string>): void {
    const callbacks = this.readNotifCallbacks.get(uid);
    if (!callbacks) return;
    callbacks.forEach((cb) => {
      try {
        cb(new Set(readIds));
      } catch {
        // ignore
      }
    });
  }

  async getGlobalNotifications(includeDrafts: boolean = false): Promise<GlobalNotification[]> {
    const map = new Map<string, GlobalNotification>();

    // 1. Seed with cached notifications when filtering or offline
    const cached = this.getCachedGlobalNotifications();
    cached.forEach((n) => {
      if (n && n.id) map.set(n.id, n);
    });

    // 2. Fetch authoritative notifications from backend with timeout protection
    try {
      const headers = await getAuthHeaders();
      const endpoint = includeDrafts ? '/api/admin/notifications' : '/api/notifications';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(endpoint, { headers, credentials: 'include', signal: controller.signal });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.notifications)) {
            // When server responds cleanly, treat it as authoritative to reflect edits/deletes
            map.clear();
            data.notifications.forEach((n: GlobalNotification) => {
              if (n && n.id) map.set(n.id, n);
            });
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Fall back to Firestore & local cache
    }

    // 3. Merge Firestore global_notifications
    try {
      const q = includeDrafts
        ? collection(db, 'global_notifications')
        : query(collection(db, 'global_notifications'), where('published', '==', true));
      const snap = await getDocs(q);
      snap.docs.forEach((d) => {
        const data = d.data() as GlobalNotification;
        if (data && (data.id || d.id)) {
          const id = data.id || d.id;
          const prev = map.get(id);
          const prevTime = prev ? new Date(prev.updatedAt || prev.createdAt || 0).getTime() : 0;
          const nextTime = new Date(data.updatedAt || data.createdAt || 0).getTime();
          if (!prev || nextTime >= prevTime) {
            map.set(id, { ...data, id });
          }
        }
      });
    } catch {
      // Firestore may deny drafts for non-admin or when signed in with server HMAC token only
    }

    const fullSorted = Array.from(map.values()).sort(
      (a, b) =>
        new Date(b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.updatedAt || a.createdAt || 0).getTime()
    );
    this.setCachedGlobalNotifications(fullSorted);

    return fullSorted.filter((n) => includeDrafts || n.published === true);
  }

  subscribeGlobalNotifications(
    callback: (notifications: GlobalNotification[]) => void,
    includeDrafts: boolean = false
  ): () => void {
    let isDisposed = false;
    let unsubFirestore: (() => void) | null = null;

    const refresh = () => {
      this.getGlobalNotifications(includeDrafts)
        .then((list) => {
          if (!isDisposed) callback(list);
        })
        .catch(() => {});
    };

    const cached = this.getCachedGlobalNotifications().filter((n) => includeDrafts || n.published === true);
    if (cached.length > 0) {
      callback(cached);
    }

    refresh();

    const attachFirestore = () => {
      if (unsubFirestore) {
        try {
          unsubFirestore();
        } catch {
          // ignore
        }
        unsubFirestore = null;
      }
      if (isDisposed) return;
      try {
        const q = includeDrafts
          ? collection(db, 'global_notifications')
          : query(collection(db, 'global_notifications'), where('published', '==', true));
        unsubFirestore = onSnapshot(
          q,
          () => {
            refresh();
          },
          () => {
            // Fall back silently to periodic server polling
          }
        );
      } catch {
        // ignore listener setup errors
      }
    };

    attachFirestore();
    this.globalNotifListeners.add(refresh);
    this.authRefreshListeners.add(attachFirestore);
    const pollTimer = setInterval(refresh, 45_000);

    return () => {
      isDisposed = true;
      clearInterval(pollTimer);
      this.globalNotifListeners.delete(refresh);
      this.authRefreshListeners.delete(attachFirestore);
      if (unsubFirestore) {
        try {
          unsubFirestore();
        } catch {
          // ignore
        }
      }
    };
  }

  async saveGlobalNotification(input: {
    id?: string;
    title: string;
    message: string;
    type: GlobalNotificationType;
    published: boolean;
    createdAt?: string;
    createdBy?: string;
  }): Promise<GlobalNotification> {
    const cleanTitle = input.title.trim().slice(0, 200);
    const cleanMessage = input.message.trim().slice(0, 2000);
    if (!cleanTitle || !cleanMessage) {
      throw new Error('Notification title and message are required.');
    }

    const headers = await getAdminAuthHeaders();
    const isEdit = Boolean(input.id);
    const endpoint = isEdit
      ? `/api/admin/notifications/${encodeURIComponent(input.id!)}`
      : '/api/admin/notifications';

    const res = await fetch(endpoint, {
      method: isEdit ? 'PUT' : 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        id: input.id,
        title: cleanTitle,
        message: cleanMessage,
        type: input.type,
        published: Boolean(input.published),
        createdAt: input.createdAt,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.notification) {
      throw new Error(data?.error || 'Universal administrator authorization is required to manage notifications.');
    }

    const saved = data.notification as GlobalNotification;

    if (auth.currentUser) {
      await setDoc(doc(db, 'global_notifications', saved.id), cleanForFirestore(saved)).catch(() => {});
    }

    const prev = this.getCachedGlobalNotifications().filter((n) => n.id !== saved.id);
    this.setCachedGlobalNotifications([saved, ...prev]);
    this.emitGlobalNotifRefresh();
    return saved;
  }

  async deleteGlobalNotification(id: string): Promise<void> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`/api/admin/notifications/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers,
      credentials: 'include',
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error || 'Universal administrator authorization is required to delete notifications.');
    }

    if (auth.currentUser) {
      await deleteDoc(doc(db, 'global_notifications', id)).catch(() => {});
    }

    const remaining = this.getCachedGlobalNotifications().filter((n) => n.id !== id);
    this.setCachedGlobalNotifications(remaining);
    this.emitGlobalNotifRefresh();
  }

  async getUserReadNotificationIds(uid: string): Promise<Set<string>> {
    if (!uid) return new Set();
    const merged = this.getCachedReadNotifIds(uid);

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/notifications', { headers, credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.readIds)) {
          data.readIds.forEach((id: string) => {
            if (typeof id === 'string') merged.add(id);
          });
        }
      }
    } catch {
      // continue to Firestore fallback
    }

    if (auth.currentUser && auth.currentUser.uid === uid) {
      try {
        const snap = await getDocs(collection(db, 'users', uid, 'notification_reads'));
        snap.docs.forEach((d) => {
          const data = d.data();
          merged.add(data?.notificationId || d.id);
        });
      } catch {
        // ignore Firestore read error
      }
    }

    this.setCachedReadNotifIds(uid, merged);
    return merged;
  }

  subscribeUserNotificationReads(
    uid: string,
    callback: (readIds: Set<string>) => void
  ): () => void {
    if (!uid) {
      callback(new Set());
      return () => {};
    }

    let isDisposed = false;
    let unsubFirestore: (() => void) | null = null;

    if (!this.readNotifCallbacks.has(uid)) {
      this.readNotifCallbacks.set(uid, new Set());
    }
    this.readNotifCallbacks.get(uid)!.add(callback);

    callback(this.getCachedReadNotifIds(uid));

    const refresh = () => {
      this.getUserReadNotificationIds(uid)
        .then((ids) => {
          if (!isDisposed) callback(ids);
        })
        .catch(() => {});
    };

    refresh();

    const attachFirestore = () => {
      if (unsubFirestore) {
        try {
          unsubFirestore();
        } catch {
          // ignore
        }
        unsubFirestore = null;
      }
      if (isDisposed) return;
      if (auth.currentUser && auth.currentUser.uid === uid) {
        try {
          unsubFirestore = onSnapshot(
            collection(db, 'users', uid, 'notification_reads'),
            (snap) => {
              const set = this.getCachedReadNotifIds(uid);
              snap.docs.forEach((d) => {
                const data = d.data();
                set.add(data?.notificationId || d.id);
              });
              this.setCachedReadNotifIds(uid, set);
              if (!isDisposed) callback(new Set(set));
            },
            () => {
              // ignore snapshot errors
            }
          );
        } catch {
          // ignore
        }
      }
    };

    attachFirestore();
    this.authRefreshListeners.add(attachFirestore);

    return () => {
      isDisposed = true;
      this.readNotifCallbacks.get(uid)?.delete(callback);
      this.authRefreshListeners.delete(attachFirestore);
      if (unsubFirestore) {
        try {
          unsubFirestore();
        } catch {
          // ignore
        }
      }
    };
  }

  async markGlobalNotificationRead(uid: string, notificationId: string): Promise<void> {
    if (!uid || !notificationId) return;
    const now = new Date().toISOString();
    const updated = this.getCachedReadNotifIds(uid);
    updated.add(notificationId);
    this.setCachedReadNotifIds(uid, updated);
    this.emitReadIdsForUid(uid, updated);

    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
        method: 'POST',
        headers,
        credentials: 'include',
      });
    } catch {
      // non-blocking
    }

    if (auth.currentUser && auth.currentUser.uid === uid) {
      await setDoc(
        doc(db, 'users', uid, 'notification_reads', notificationId),
        cleanForFirestore({ notificationId, userId: uid, readAt: now })
      ).catch(() => {});
    }
  }

  async markAllGlobalNotificationsRead(uid: string, notificationIds: string[]): Promise<void> {
    if (!uid || notificationIds.length === 0) return;
    const now = new Date().toISOString();
    const updated = this.getCachedReadNotifIds(uid);
    notificationIds.forEach((id) => updated.add(id));
    this.setCachedReadNotifIds(uid, updated);
    this.emitReadIdsForUid(uid, updated);

    try {
      const headers = await getAuthHeaders();
      await fetch('/api/notifications/read-all', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ ids: notificationIds }),
      });
    } catch {
      // non-blocking
    }

    if (auth.currentUser && auth.currentUser.uid === uid) {
      await Promise.all(
        notificationIds.map((id) =>
          setDoc(
            doc(db, 'users', uid, 'notification_reads', id),
            cleanForFirestore({ notificationId: id, userId: uid, readAt: now })
          ).catch(() => {})
        )
      );
    }
  }

  // =========================================================================
  // UNIVERSAL ADMIN ARCHIVE MANAGEMENT
  // =========================================================================

  async getAdminArchive(): Promise<{
    archivedUsers: ArchivedUserItem[];
    archivedForms: ArchivedFormItem[];
    deletedUserIds: string[];
    deletedFormIds: string[];
  }> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch('/api/admin/archive', {
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || 'Unable to load Universal Admin Archive.');
    }
    return {
      archivedUsers: Array.isArray(data?.archivedUsers) ? data.archivedUsers : [],
      archivedForms: Array.isArray(data?.archivedForms) ? data.archivedForms : [],
      deletedUserIds: Array.isArray(data?.deletedUserIds) ? data.deletedUserIds : [],
      deletedFormIds: Array.isArray(data?.deletedFormIds) ? data.deletedFormIds : [],
    };
  }

  async restoreArchivedUser(uid: string): Promise<{
    restoredUser: UserAccount;
    restoredFormsCount: number;
    restoredResponsesCount: number;
    restoredForms: EventForm[];
    restoredResponses: FormResponse[];
  }> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`/api/admin/archive/users/${encodeURIComponent(uid)}/restore`, {
      method: 'POST',
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || !data?.success || !data?.user) {
      throw new Error(data?.error || 'Failed to restore archived user.');
    }

    const restoredUser = data.user as UserAccount;
    const restoredForms: EventForm[] = Array.isArray(data.restoredForms) ? data.restoredForms : [];
    const restoredResponses: FormResponse[] = Array.isArray(data.restoredResponses) ? data.restoredResponses : [];
    const cleanEmail = (restoredUser.email || '').trim().toLowerCase();

    this.clearTombstones({
      userKeys: [restoredUser.uid, uid, ...(cleanEmail ? [`email:${cleanEmail}`] : [])],
      formIds: restoredForms.map((f) => f.id),
      responseIds: restoredResponses.map((r) => r.id),
    });

    if (auth.currentUser) {
      await deleteDoc(doc(db, 'deleted_accounts', restoredUser.uid)).catch(() => {});
      await deleteDoc(doc(db, 'deleted_accounts', uid)).catch(() => {});
      await setDoc(doc(db, 'users', restoredUser.uid), cleanForFirestore(restoredUser), { merge: true }).catch(() => {});
      await Promise.allSettled(
        restoredForms.map((f) => setDoc(doc(db, 'forms', f.id), cleanForFirestore(f), { merge: true }).catch(() => {}))
      );
      await Promise.allSettled(
        restoredResponses.map((r) => setDoc(doc(db, 'responses', r.id), cleanForFirestore(r), { merge: true }).catch(() => {}))
      );
    }

    this.notifyAuthRefreshed();
    return {
      restoredUser,
      restoredFormsCount: Number(data.restoredFormsCount || restoredForms.length),
      restoredResponsesCount: Number(data.restoredResponsesCount || restoredResponses.length),
      restoredForms,
      restoredResponses,
    };
  }

  async permanentlyDeleteArchivedUser(uid: string): Promise<void> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`/api/admin/archive/users/${encodeURIComponent(uid)}`, {
      method: 'DELETE',
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || 'Failed to permanently delete archived user.');
    }
    this.recordTombstones({
      userKeys: [uid],
    });
  }

  async restoreArchivedForm(formId: string): Promise<{
    form: EventForm;
    restoredResponsesCount: number;
  }> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`/api/admin/archive/forms/${encodeURIComponent(formId)}/restore`, {
      method: 'POST',
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || !data?.success || !data?.form) {
      throw new Error(data?.error || 'Failed to restore archived form.');
    }

    const restoredForm = data.form as EventForm;
    const restoredResponses: FormResponse[] = Array.isArray(data.restoredResponses) ? data.restoredResponses : [];

    this.clearTombstones({
      formIds: [restoredForm.id, formId],
      responseIds: restoredResponses.map((r) => r.id),
    });

    if (auth.currentUser) {
      await setDoc(doc(db, 'forms', restoredForm.id), cleanForFirestore(restoredForm), { merge: true }).catch(() => {});
      await Promise.allSettled(
        restoredResponses.map(async (r) => {
          await setDoc(doc(db, 'responses', r.id), cleanForFirestore(r), { merge: true }).catch(() => {});
          await setDoc(doc(db, 'forms', restoredForm.id, 'responses', r.id), cleanForFirestore(r), { merge: true }).catch(() => {});
        })
      );
    }

    this.notifyAuthRefreshed();
    return {
      form: restoredForm,
      restoredResponsesCount: Number(data.restoredResponsesCount || restoredResponses.length),
    };
  }

  async permanentlyDeleteArchivedForm(formId: string): Promise<void> {
    const headers = await getAdminAuthHeaders();
    const res = await fetch(`/api/admin/archive/forms/${encodeURIComponent(formId)}`, {
      method: 'DELETE',
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<any>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || 'Failed to permanently delete archived form.');
    }
    this.recordTombstones({
      formIds: [formId],
    });
  }

  // =========================================================================
  // INDEPENDENT VOLUNTEER REGISTRATION PRODUCT SERVICE
  // Strictly isolated from Event Forms, Attendees, Tickets, QR Passes & Event Emails
  // =========================================================================

  sanitizeVolunteerHttpUrl(raw?: string): string {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      // invalid URL
    }
    return '';
  }

  sanitizeVolunteerCsvCell(value: unknown): string {
    const raw =
      value === null || value === undefined
        ? ''
        : Array.isArray(value)
        ? value.join('; ')
        : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);
    const trimmed = raw.replace(/\r?\n/g, ' ');
    const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
    return `"${neutralized.replace(/"/g, '""')}"`;
  }

  exportVolunteerRegistrationsCsv(rows: VolunteerRegistration[], filename = 'volunteer-registrations.csv'): void {
    const dynamicKeys = new Set<string>();
    rows.forEach((r) => {
      Object.keys(r.answers || {}).forEach((k) => dynamicKeys.add(k));
    });
    const extraCols = Array.from(dynamicKeys);
    const headers = [
      'Registration ID',
      'Full Name',
      'Email',
      'Phone',
      'Category / Team',
      'Volunteer Form',
      'Form Slug',
      'Owner Email',
      'Confirmation Email Status',
      'Registered At',
      ...extraCols,
    ];
    const lines = [
      headers.map((h) => this.sanitizeVolunteerCsvCell(h)).join(','),
      ...rows.map((r) => {
        const base = [
          r.id,
          r.fullName,
          r.email,
          r.phone || '',
          r.category,
          r.formTitle,
          r.formSlug,
          r.ownerEmail || '',
          r.confirmationEmailStatus || 'SKIPPED',
          r.createdAt,
        ];
        const extras = extraCols.map((k) => r.answers?.[k] ?? '');
        return [...base, ...extras].map((c) => this.sanitizeVolunteerCsvCell(c)).join(',');
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  exportVolunteerRegistrationsJson(rows: VolunteerRegistration[], filename = 'volunteer-registrations.json'): void {
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  getCachedPublicVolunteerForm(slugOrId: string): VolunteerForm | null {
    const clean = String(slugOrId || '').trim().toLowerCase();
    if (!clean) return null;
    try {
      const raw = sessionStorage.getItem(`${PUBLIC_VOLUNTEER_CACHE_PREFIX}${clean}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as VolunteerForm;
      return parsed?.id ? parsed : null;
    } catch {
      return null;
    }
  }

  private cachePublicVolunteerForm(form: VolunteerForm | null | undefined): void {
    if (!form?.id) return;
    try {
      const serialized = JSON.stringify(form);
      sessionStorage.setItem(`${PUBLIC_VOLUNTEER_CACHE_PREFIX}${form.id.toLowerCase()}`, serialized);
      if (form.slug) {
        sessionStorage.setItem(`${PUBLIC_VOLUNTEER_CACHE_PREFIX}${form.slug.toLowerCase()}`, serialized);
      }
    } catch {
      // ignore storage quota errors
    }
  }

  async getVolunteerForms(options?: { ownerId?: string; isUniversalAdmin?: boolean }): Promise<VolunteerForm[]> {
    const ownerId = options?.ownerId?.trim();
    const isUniversalAdmin = Boolean(options?.isUniversalAdmin);
    const scope = getScopeKey(isUniversalAdmin ? ownerId || undefined : ownerId || auth.currentUser?.uid);
    const mergedMap = new Map<string, VolunteerForm>();

    const upsertNewest = (f: VolunteerForm | undefined) => {
      if (!f?.id) return;
      const existing = mergedMap.get(f.id);
      if (!existing) {
        mergedMap.set(f.id, f);
        return;
      }
      const nextTs = new Date(f.updatedAt || f.createdAt || 0).getTime() || 0;
      const prevTs = new Date(existing.updatedAt || existing.createdAt || 0).getTime() || 0;
      if (nextTs >= prevTs) {
        mergedMap.set(f.id, f);
      }
    };

    // 1. Server API (authoritative multi-tenant volunteer store + Firestore REST merge)
    try {
      const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
      const qs = isUniversalAdmin && ownerId ? `?ownerId=${encodeURIComponent(ownerId)}` : '';
      const res = await fetch(`/api/volunteers/forms${qs}`, {
        headers,
        credentials: 'include',
      });
      if (res.ok) {
        const data = await parseApiJson<{ forms?: VolunteerForm[] }>(res);
        (data?.forms || []).forEach((f) => upsertNewest(f));
      }
    } catch {
      // Fall back to Firestore / local cache
    }

    // 2. Direct Firestore read when signed into Firebase (keep newest updatedAt, bounded wait)
    if (auth.currentUser) {
      try {
        const fsPromise =
          !isUniversalAdmin && (ownerId || auth.currentUser.uid)
            ? getDocs(
                query(collection(db, 'volunteer_forms'), where('ownerId', '==', ownerId || auth.currentUser.uid))
              )
            : isUniversalAdmin && ownerId
            ? getDocs(query(collection(db, 'volunteer_forms'), where('ownerId', '==', ownerId)))
            : getDocs(collection(db, 'volunteer_forms'));
        const snap = await Promise.race([
          fsPromise,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
        ]);
        if (snap) {
          snap.docs.forEach((d) => {
            const f = { ...(d.data() as VolunteerForm), id: d.id };
            upsertNewest(f);
          });
        }
      } catch (err) {
        if (!isPermissionDeniedError(err)) {
          console.warn('Firestore volunteer_forms read notice:', err);
        }
      }
    }

    let list = Array.from(mergedMap.values());
    if (list.length === 0) {
      try {
        const cachedRaw = localStorage.getItem(`${LOCAL_VOLUNTEER_FORMS_PREFIX}${scope}`);
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw);
          if (Array.isArray(parsed)) list = parsed;
        }
      } catch {
        // ignore
      }
    } else {
      try {
        localStorage.setItem(`${LOCAL_VOLUNTEER_FORMS_PREFIX}${scope}`, JSON.stringify(list));
      } catch {
        // ignore quota errors
      }
      list.forEach((f) => this.cachePublicVolunteerForm(f));
    }

    return list.sort(
      (a, b) =>
        new Date(b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.updatedAt || a.createdAt || 0).getTime()
    );
  }

  async getPublicVolunteerForm(slugOrId: string): Promise<{ form: VolunteerForm | null; error?: string }> {
    const clean = String(slugOrId || '').trim();
    if (!clean) {
      return { form: null, error: 'Volunteer form link is invalid.' };
    }

    // 1. Authoritative public backend endpoint (avoid blocking unauthenticated visitors on token roundtrips)
    let authoritativeError: string | undefined;
    try {
      let headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (auth.currentUser || userMemoryToken || adminMemoryToken) {
        headers = await Promise.race([
          getAuthHeaders(),
          new Promise<Record<string, string>>((resolve) =>
            setTimeout(() => resolve({ 'Content-Type': 'application/json' }), 600)
          ),
        ]);
      }

      const controller = new AbortController();
      const abortTimer = setTimeout(() => controller.abort(), 3800);
      try {
        const res = await fetch(`/api/public/volunteer-forms/${encodeURIComponent(clean)}`, {
          headers,
          credentials: 'include',
          signal: controller.signal,
        });
        const data = await parseApiJson<{ success?: boolean; form?: VolunteerForm; error?: string }>(res);
        if (res.ok && data?.form) {
          this.cachePublicVolunteerForm(data.form);
          return { form: data.form };
        }
        if (res.status === 403) {
          return { form: null, error: data?.error || 'Volunteer registration is currently paused platform-wide.' };
        }
        if (res.status === 404 && data?.error) {
          authoritativeError = data.error;
        }
      } finally {
        clearTimeout(abortTimer);
      }
    } catch {
      // Fallback to bounded Firestore read / cache
    }

    // 2. Direct Firestore public fallback in parallel with strict 2.2s timeout so offline clients never stall
    try {
      const directPromise = getDoc(doc(db, 'volunteer_forms', clean))
        .then((snap) => {
          if (!snap.exists()) return null;
          const f = { ...(snap.data() as VolunteerForm), id: snap.id };
          if (f.status === 'published' || auth.currentUser?.uid === f.ownerId) return f;
          return null;
        })
        .catch(() => null);

      const slugPromise = getDocs(
        query(
          collection(db, 'volunteer_forms'),
          where('slug', '==', clean.toLowerCase()),
          where('status', '==', 'published')
        )
      )
        .then((slugSnap) => {
          if (slugSnap.empty) return null;
          const d = slugSnap.docs[0];
          return { ...(d.data() as VolunteerForm), id: d.id };
        })
        .catch(() => null);

      const fsForm = await Promise.race([
        Promise.all([directPromise, slugPromise]).then(([directRes, slugRes]) => directRes || slugRes),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2200)),
      ]);

      if (fsForm) {
        this.cachePublicVolunteerForm(fsForm);
        return { form: fsForm };
      }
    } catch {
      // ignore
    }

    const cached = this.getCachedPublicVolunteerForm(clean);
    if (cached && (cached.status === 'published' || auth.currentUser?.uid === cached.ownerId)) {
      return { form: cached };
    }

    return { form: null, error: authoritativeError || 'Volunteer registration form not found.' };
  }

  async saveVolunteerForm(
    form: Partial<VolunteerForm>,
    isUniversalAdmin = false
  ): Promise<VolunteerForm> {
    let resolvedHeaderImage = this.normalizePersistentMediaUrl(form.headerImage);
    if (resolvedHeaderImage && resolvedHeaderImage.startsWith('data:image/')) {
      resolvedHeaderImage = await this.uploadMediaDataUrl(
        resolvedHeaderImage,
        {
          resourceType: 'volunteer_header',
          resourceId: form.id,
          ownerId: form.ownerId,
        },
        isUniversalAdmin
      );
    }
    const payloadForm: Partial<VolunteerForm> = {
      ...form,
      headerImage: resolvedHeaderImage || undefined,
    };

    const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
    const res = await fetch('/api/volunteers/forms', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ form: payloadForm }),
    });
    const data = await parseApiJson<{
      success?: boolean;
      form?: VolunteerForm;
      shortLink?: ShortLink;
      whatsappShortLink?: ShortLink;
      error?: string;
    }>(res);
    if (!res.ok || !data?.form) {
      throw new Error(data?.error || 'Unable to save volunteer registration form.');
    }

    const saved = data.form;

    const scopeKeys = Array.from(new Set(['all', 'self', saved.ownerId || '', isUniversalAdmin ? 'all' : 'self'].filter(Boolean)));
    for (const sl of [data.shortLink, data.whatsappShortLink]) {
      if (sl?.code) {
        scopeKeys.forEach((sk) => this.upsertLocalShortLink(sk, sl));
      }
    }

    // Immediately sync public session cache & local storage caches so page refreshes reflect edits right away
    this.cachePublicVolunteerForm(saved);
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(LOCAL_VOLUNTEER_FORMS_PREFIX)) continue;
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const exists = parsed.some((item: VolunteerForm) => item?.id === saved.id);
          const updated = exists
            ? parsed.map((item: VolunteerForm) => (item?.id === saved.id ? saved : item))
            : [saved, ...parsed];
          localStorage.setItem(k, JSON.stringify(updated));
        }
      }
    } catch {
      // ignore local storage sync failure
    }

    if (auth.currentUser) {
      try {
        await setDoc(doc(db, 'volunteer_forms', saved.id), cleanForFirestore(saved));
      } catch (err) {
        if (!isUniversalAdmin && !userMemoryToken && !adminMemoryToken) {
          handleFirestoreError(err, OperationType.WRITE, `volunteer_forms/${saved.id}`);
        }
      }
    }

    return saved;
  }

  async deleteVolunteerForm(
    formId: string,
    deleteRegistrations = true,
    isUniversalAdmin = false
  ): Promise<{ deletedRegistrationsCount: number }> {
    const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
    const res = await fetch(
      `/api/volunteers/forms/${encodeURIComponent(formId)}?deleteRegistrations=${deleteRegistrations ? 'true' : 'false'}`,
      {
        method: 'DELETE',
        headers,
        credentials: 'include',
      }
    );
    const data = await parseApiJson<{
      success?: boolean;
      deletedRegistrationsCount?: number;
      error?: string;
    }>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || 'Failed to delete volunteer form.');
    }

    if (auth.currentUser) {
      await deleteDoc(doc(db, 'volunteer_forms', formId)).catch(() => {});
    }

    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(LOCAL_VOLUNTEER_FORMS_PREFIX)) {
          localStorage.removeItem(k);
        }
      }
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(PUBLIC_VOLUNTEER_CACHE_PREFIX)) {
          sessionStorage.removeItem(k);
        }
      }
    } catch {
      // ignore
    }

    return { deletedRegistrationsCount: Number(data?.deletedRegistrationsCount || 0) };
  }

  async submitVolunteerRegistration(payload: {
    formId: string;
    fullName: string;
    email: string;
    phone?: string;
    category: string;
    answers: Record<string, any>;
  }): Promise<{
    registration: VolunteerRegistration;
    whatsappLink: string;
    whatsappShortCode?: string;
    emailDelivery?: { status: 'SENT' | 'FAILED' | 'SKIPPED'; error?: string; provider?: string };
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/public/volunteer-registrations', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    const data = await parseApiJson<{
      success?: boolean;
      registration?: VolunteerRegistration;
      whatsappLink?: string;
      whatsappShortCode?: string;
      emailDelivery?: { status: 'SENT' | 'FAILED' | 'SKIPPED'; error?: string; provider?: string };
      error?: string;
    }>(res);

    if (!res.ok || !data?.success || !data?.registration) {
      throw new Error(data?.error || 'Could not complete volunteer registration.');
    }

    const registration = data.registration;
    // Mirror to Firestore client SDK quietly so public Firestore collection matches server store even without Admin IAM
    try {
      await setDoc(doc(db, 'volunteer_registrations', registration.id), cleanForFirestore(registration));
    } catch {
      // Server store + REST sync already recorded registration
    }

    return {
      registration,
      whatsappLink: this.sanitizeVolunteerHttpUrl(data.whatsappLink || registration.whatsappLinkShown),
      whatsappShortCode: data.whatsappShortCode,
      emailDelivery: data.emailDelivery,
    };
  }

  async getVolunteerRegistrations(
    filters?: {
      ownerId?: string;
      formId?: string;
      category?: string;
      dateFrom?: string;
      dateTo?: string;
      q?: string;
    },
    isUniversalAdmin = false
  ): Promise<VolunteerRegistration[]> {
    const params = new URLSearchParams();
    if (filters?.ownerId) params.set('ownerId', filters.ownerId);
    if (filters?.formId) params.set('formId', filters.formId);
    if (filters?.category) params.set('category', filters.category);
    if (filters?.dateFrom) params.set('dateFrom', filters.dateFrom);
    if (filters?.dateTo) params.set('dateTo', filters.dateTo);
    if (filters?.q) params.set('q', filters.q);
    const qs = params.toString() ? `?${params.toString()}` : '';

    const mergedMap = new Map<string, VolunteerRegistration>();
    try {
      const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
      const res = await fetch(`/api/volunteers/registrations${qs}`, {
        headers,
        credentials: 'include',
      });
      if (res.ok) {
        const data = await parseApiJson<{ registrations?: VolunteerRegistration[] }>(res);
        (data?.registrations || []).forEach((r) => {
          if (r?.id) mergedMap.set(r.id, r);
        });
      }
    } catch {
      // Fallback below
    }

    if (mergedMap.size === 0 && auth.currentUser) {
      try {
        const uidFilter = isUniversalAdmin ? filters?.ownerId : filters?.ownerId || auth.currentUser.uid;
        const snap = uidFilter
          ? await getDocs(query(collection(db, 'volunteer_registrations'), where('ownerId', '==', uidFilter)))
          : isUniversalAdmin
          ? await getDocs(collection(db, 'volunteer_registrations'))
          : null;
        snap?.docs.forEach((d) => {
          const r = { ...(d.data() as VolunteerRegistration), id: d.id };
          if (r?.id) mergedMap.set(r.id, r);
        });
      } catch (err) {
        if (!isPermissionDeniedError(err)) {
          console.warn('Firestore volunteer_registrations read notice:', err);
        }
      }
    }

    const fromTs = filters?.dateFrom ? new Date(filters.dateFrom).getTime() : NaN;
    const toTs = filters?.dateTo ? new Date(`${filters.dateTo}T23:59:59.999Z`).getTime() : NaN;
    const qLower = (filters?.q || '').trim().toLowerCase();
    const catLower = (filters?.category || '').trim().toLowerCase();

    return Array.from(mergedMap.values())
      .filter((r) => {
        if (filters?.ownerId && r.ownerId !== filters.ownerId) return false;
        if (filters?.formId && r.formId !== filters.formId) return false;
        if (catLower && String(r.category || '').toLowerCase() !== catLower) return false;
        if (Number.isFinite(fromTs) || Number.isFinite(toTs)) {
          const ts = new Date(r.createdAt || 0).getTime();
          if (Number.isFinite(fromTs) && ts < fromTs) return false;
          if (Number.isFinite(toTs) && ts > toTs) return false;
        }
        if (qLower) {
          const hay = [r.fullName, r.email, r.phone, r.category, r.formTitle, r.ownerEmail, JSON.stringify(r.answers || {})]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(qLower)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }

  async deleteVolunteerRegistration(registrationId: string, isUniversalAdmin = false): Promise<void> {
    const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
    const res = await fetch(`/api/volunteers/registrations/${encodeURIComponent(registrationId)}`, {
      method: 'DELETE',
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<{ success?: boolean; error?: string }>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || 'Failed to delete volunteer registration.');
    }
    if (auth.currentUser) {
      await deleteDoc(doc(db, 'volunteer_registrations', registrationId)).catch(() => {});
    }
  }

  async getVolunteerSettings(options?: {
    scope?: 'global' | 'owner';
    ownerId?: string;
    isUniversalAdmin?: boolean;
  }): Promise<{ globalSettings: VolunteerProductSettings; settings: VolunteerProductSettings }> {
    const params = new URLSearchParams();
    if (options?.scope) params.set('scope', options.scope);
    if (options?.ownerId) params.set('ownerId', options.ownerId);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const headers = options?.isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
    const res = await fetch(`/api/volunteers/settings${qs}`, {
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<{
      success?: boolean;
      globalSettings?: VolunteerProductSettings;
      settings?: VolunteerProductSettings;
      error?: string;
    }>(res);
    if (!res.ok || !data?.settings || !data?.globalSettings) {
      throw new Error(data?.error || 'Unable to load Volunteer Registration settings.');
    }
    return {
      globalSettings: data.globalSettings,
      settings: data.settings,
    };
  }

  async saveVolunteerSettings(
    settings: Partial<VolunteerProductSettings> & { scope?: 'global' | 'owner' },
    isUniversalAdmin = false
  ): Promise<VolunteerProductSettings> {
    const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
    const res = await fetch('/api/volunteers/settings', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ settings }),
    });
    const data = await parseApiJson<{
      success?: boolean;
      settings?: VolunteerProductSettings;
      error?: string;
    }>(res);
    if (!res.ok || !data?.settings) {
      throw new Error(data?.error || 'Failed to save Volunteer Registration settings.');
    }
    if (auth.currentUser) {
      await setDoc(doc(db, 'volunteer_settings', data.settings.id), cleanForFirestore(data.settings)).catch(() => {});
    }
    return data.settings;
  }

  async getVolunteerEmailLogs(ownerId?: string, isUniversalAdmin = false): Promise<VolunteerEmailLog[]> {
    const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
    const qs = isUniversalAdmin && ownerId ? `?ownerId=${encodeURIComponent(ownerId)}` : '';
    const res = await fetch(`/api/volunteers/email-logs${qs}`, {
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<{
      success?: boolean;
      logs?: VolunteerEmailLog[];
      error?: string;
    }>(res);
    if (!res.ok) {
      throw new Error(data?.error || 'Unable to load volunteer email logs.');
    }
    return Array.isArray(data?.logs) ? data.logs : [];
  }

  // =========================================================================
  // SHORT LINKS & URL SHORTENER
  // =========================================================================

  private readLocalShortLinks(scopeKey: string): ShortLink[] {
    try {
      const raw = localStorage.getItem(`${LOCAL_SHORT_LINKS_PREFIX}${scopeKey}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeLocalShortLinks(scopeKey: string, links: ShortLink[]): void {
    try {
      localStorage.setItem(`${LOCAL_SHORT_LINKS_PREFIX}${scopeKey}`, JSON.stringify(links.slice(0, 500)));
    } catch {
      // ignore storage quota
    }
  }

  private upsertLocalShortLink(scopeKey: string, link: ShortLink): void {
    const existing = this.readLocalShortLinks(scopeKey).filter((item) => item.code !== link.code);
    this.writeLocalShortLinks(scopeKey, [link, ...existing]);
  }

  async getShortLinks(ownerId?: string, isUniversalAdmin = false): Promise<ShortLink[]> {
    const effectiveScope = isUniversalAdmin ? (ownerId ? `owner_${ownerId}` : 'all') : ownerId || 'self';
    const mergedMap = new Map<string, ShortLink>();

    const upsertNewest = (item: ShortLink) => {
      if (!item || !item.code) return;
      const existing = mergedMap.get(item.code);
      if (!existing) {
        mergedMap.set(item.code, item);
        return;
      }
      const existingTs = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
      const nextTs = new Date(item.updatedAt || item.createdAt || 0).getTime();
      const clicks = Math.max(Number(existing.clicks) || 0, Number(item.clicks) || 0);
      mergedMap.set(item.code, nextTs >= existingTs ? { ...item, clicks } : { ...existing, clicks });
    };

    for (const cached of this.readLocalShortLinks(effectiveScope)) {
      upsertNewest(cached);
    }

    try {
      const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
      const qs = isUniversalAdmin && ownerId ? `?ownerId=${encodeURIComponent(ownerId)}` : '';
      const res = await fetch(`/api/short-links${qs}`, {
        headers,
        credentials: 'include',
      });
      const data = await parseApiJson<{ success?: boolean; links?: ShortLink[]; error?: string }>(res);
      if (res.ok && Array.isArray(data?.links)) {
        data.links.forEach(upsertNewest);
      }
    } catch {
      // Fall through to Firestore / local cache
    }

    if (auth.currentUser) {
      try {
        const uidFilter = isUniversalAdmin ? ownerId : ownerId || auth.currentUser.uid;
        const snap = uidFilter
          ? await getDocs(query(collection(db, 'short_links'), where('ownerId', '==', uidFilter)))
          : isUniversalAdmin
          ? await getDocs(collection(db, 'short_links'))
          : null;
        snap?.docs.forEach((d) => {
          const item = { ...(d.data() as ShortLink), id: d.id, code: d.id };
          if (item.targetUrl) upsertNewest(item);
        });
      } catch (err) {
        if (!isPermissionDeniedError(err)) {
          console.warn('Firestore short_links read notice:', err);
        }
      }
    }

    const sorted = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
    this.writeLocalShortLinks(effectiveScope, sorted);
    return sorted;
  }

  async getOrCreateShortLink(
    params: {
      targetUrl: string;
      title?: string;
      category?: ShortLinkCategory;
      resourceId?: string;
      customCode?: string;
      forceNew?: boolean;
      ownerId?: string;
    },
    isUniversalAdmin = false
  ): Promise<ShortLink> {
    const normalizedTarget = normalizeShortTargetUrl(params.targetUrl);
    if (!normalizedTarget) {
      throw new Error('Please provide a valid URL to shorten.');
    }

    const scopeKey = isUniversalAdmin
      ? params.ownerId
        ? `owner_${params.ownerId}`
        : 'all'
      : params.ownerId || auth.currentUser?.uid || 'self';

    if (!params.customCode && !params.forceNew) {
      const cached = this.readLocalShortLinks(scopeKey).find(
        (item) =>
          item &&
          item.active !== false &&
          normalizeShortTargetUrl(item.targetUrl) === normalizedTarget &&
          (!params.ownerId || item.ownerId === params.ownerId)
      );
      if (cached) {
        return cached;
      }
    }

    const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
    const res = await fetch('/api/short-links', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        targetUrl: normalizedTarget,
        title: params.title,
        category: params.category,
        resourceId: params.resourceId,
        customCode: params.customCode,
        forceNew: Boolean(params.forceNew),
        ownerId: params.ownerId,
      }),
    });
    const data = await parseApiJson<{ success?: boolean; shortLink?: ShortLink; error?: string }>(res);
    if (!res.ok || !data?.shortLink) {
      throw new Error(data?.error || 'Failed to generate short link.');
    }

    if (auth.currentUser) {
      await setDoc(doc(db, 'short_links', data.shortLink.code), cleanForFirestore(data.shortLink)).catch(() => {});
    }
    this.upsertLocalShortLink(scopeKey, data.shortLink);
    return data.shortLink;
  }

  async createChildShortLink(params: {
    formSlug: string;
    parentRef: string;
    formTitle?: string;
  }): Promise<ShortLink> {
    const cacheKey = `child_${params.formSlug}_${params.parentRef}`;
    const cached = this.readLocalShortLinks('child').find((item) => item.resourceId === cacheKey);
    if (cached) return cached;

    const res = await fetch('/api/public/short-links/child', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await parseApiJson<{ success?: boolean; shortLink?: ShortLink; error?: string }>(res);
    if (!res.ok || !data?.shortLink) {
      throw new Error(data?.error || 'Failed to generate short registration link.');
    }
    this.upsertLocalShortLink('child', { ...data.shortLink, resourceId: cacheKey });
    return data.shortLink;
  }

  async updateShortLink(
    code: string,
    patch: { title?: string; targetUrl?: string; category?: ShortLinkCategory; active?: boolean },
    isUniversalAdmin = false
  ): Promise<ShortLink> {
    const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
    const res = await fetch(`/api/short-links/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      headers,
      credentials: 'include',
      body: JSON.stringify(patch),
    });
    const data = await parseApiJson<{ success?: boolean; shortLink?: ShortLink; error?: string }>(res);
    if (!res.ok || !data?.shortLink) {
      throw new Error(data?.error || 'Failed to update short link.');
    }
    if (auth.currentUser) {
      await setDoc(doc(db, 'short_links', data.shortLink.code), cleanForFirestore(data.shortLink)).catch(() => {});
    }
    const scopeKey = isUniversalAdmin ? 'all' : auth.currentUser?.uid || 'self';
    this.upsertLocalShortLink(scopeKey, data.shortLink);
    return data.shortLink;
  }

  async deleteShortLink(code: string, isUniversalAdmin = false): Promise<void> {
    const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
    const res = await fetch(`/api/short-links/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      headers,
      credentials: 'include',
    });
    const data = await parseApiJson<{ success?: boolean; error?: string }>(res);
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || 'Failed to delete short link.');
    }
    if (auth.currentUser) {
      await deleteDoc(doc(db, 'short_links', code)).catch(() => {});
    }
    for (const scopeKey of ['all', 'self', auth.currentUser?.uid || '']) {
      if (!scopeKey) continue;
      const list = this.readLocalShortLinks(scopeKey).filter((item) => item.code !== code);
      this.writeLocalShortLinks(scopeKey, list);
    }
  }

  async bulkGenerateShortLinks(isUniversalAdmin = false): Promise<{ createdCount: number; links: ShortLink[] }> {
    const items: Array<{
      targetUrl: string;
      title: string;
      category: ShortLinkCategory;
      resourceId?: string;
      ownerId?: string;
    }> = [];

    try {
      const forms = await this.getForms(isUniversalAdmin ? undefined : auth.currentUser?.uid);
      for (const f of forms) {
        if (!f?.id) continue;
        const slug = f.slug || f.id;
        items.push({
          targetUrl: `/#f=${slug}`,
          title: `Event Form: ${f.title || slug}`,
          category: 'event_form',
          resourceId: f.id,
          ownerId: f.ownerId,
        });
        items.push({
          targetUrl: `/#helpdesk=${slug}`,
          title: `Help Desk: ${f.title || slug}`,
          category: 'helpdesk',
          resourceId: f.id,
          ownerId: f.ownerId,
        });
      }
    } catch {
      // continue with available resources
    }

    const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
    const res = await fetch('/api/short-links/bulk-sync', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ items }),
    });
    const data = await parseApiJson<{
      success?: boolean;
      createdCount?: number;
      links?: ShortLink[];
      error?: string;
    }>(res);
    if (!res.ok || !Array.isArray(data?.links)) {
      throw new Error(data?.error || 'Failed to generate short links.');
    }

    const scopeKey = isUniversalAdmin ? 'all' : auth.currentUser?.uid || 'self';
    this.writeLocalShortLinks(scopeKey, data.links);

    if (auth.currentUser && Number(data.createdCount) > 0) {
      await Promise.allSettled(
        data.links
          .slice(0, 40)
          .map((item) => setDoc(doc(db, 'short_links', item.code), cleanForFirestore(item)))
      );
    }

    return {
      createdCount: Number(data.createdCount) || 0,
      links: data.links,
    };
  }

  async resolveShortLink(code: string): Promise<{
    code: string;
    targetUrl: string;
    title: string;
    category: ShortLinkCategory;
    active: boolean;
  } | null> {
    const clean = String(code || '').trim();
    if (!clean) return null;

    try {
      const res = await fetch(`/api/public/short-links/${encodeURIComponent(clean)}`);
      if (res.ok) {
        const data = await parseApiJson<{
          success?: boolean;
          shortLink?: {
            code: string;
            targetUrl: string;
            title: string;
            category: ShortLinkCategory;
            active: boolean;
          };
        }>(res);
        if (data?.shortLink?.targetUrl) {
          return data.shortLink;
        }
      }
    } catch {
      // Fallback to direct Firestore get below
    }

    try {
      const snap = await getDoc(doc(db, 'short_links', clean));
      if (snap.exists()) {
        const d = snap.data() as ShortLink;
        if (d.active !== false && d.targetUrl) {
          return {
            code: d.code || snap.id,
            targetUrl: d.targetUrl,
            title: d.title || 'Short Link',
            category: d.category || 'custom',
            active: d.active,
          };
        }
      }
    } catch (err) {
      if (!isPermissionDeniedError(err)) {
        handleFirestoreError(err, OperationType.GET, `short_links/${clean}`);
      }
    }

    return null;
  }

  normalizePersistentMediaUrl(raw?: string | null): string {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (/^\/api\/media\/[a-zA-Z0-9_-]+$/i.test(trimmed)) return trimmed;
    const domainMatch = trimmed.match(/^https?:\/\/[^/]+(\/api\/media\/[a-zA-Z0-9_-]+)$/i);
    if (domainMatch) return domainMatch[1];
    return trimmed;
  }

  async uploadMediaDataUrl(
    dataUrl: string,
    meta?: {
      resourceType?: 'form_cover' | 'volunteer_header' | 'general';
      resourceId?: string;
      ownerId?: string;
    },
    isUniversalAdmin = false
  ): Promise<string> {
    const normalized = this.normalizePersistentMediaUrl(dataUrl);
    if (!normalized) return '';
    if (!normalized.startsWith('data:image/')) {
      return normalized;
    }

    try {
      const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
      const res = await fetch('/api/media/upload', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          dataUrl: normalized,
          resourceType: meta?.resourceType || 'general',
          resourceId: meta?.resourceId,
          ownerId: meta?.ownerId,
        }),
      });
      const data = await parseApiJson<{
        success?: boolean;
        id?: string;
        url?: string;
        asset?: Record<string, any>;
      }>(res);
      if (res.ok && data?.url) {
        if (auth.currentUser && data?.id && data?.asset) {
          await setDoc(doc(db, 'media_assets', data.id), cleanForFirestore(data.asset)).catch(() => {});
        }
        return data.url;
      }
    } catch {
      // Preserve data URL locally if network/server unreachable
    }
    return normalized;
  }

  async ensureFormShortLinks(
    params: {
      eventForms?: Array<{
        id: string;
        slug: string;
        title?: string;
        ownerId?: string;
        whatsappLink?: string;
      }>;
      volunteerForms?: Array<{
        id: string;
        slug: string;
        title?: string;
        ownerId?: string;
        whatsappLink?: string;
      }>;
      includeHelpdesk?: boolean;
      existingLinks?: ShortLink[];
    },
    isUniversalAdmin = false
  ): Promise<ShortLink[]> {
    const existing = params.existingLinks || (await this.getShortLinks(undefined, isUniversalAdmin).catch(() => []));
    const existingTargets = new Set(
      existing
        .filter((item) => item && item.active !== false)
        .map((item) => normalizeShortTargetUrl(item.targetUrl))
    );

    const missingItems: Array<{
      targetUrl: string;
      title: string;
      category: ShortLinkCategory;
      resourceId?: string;
      ownerId?: string;
    }> = [];

    const queueTarget = (item: {
      targetUrl: string;
      title: string;
      category: ShortLinkCategory;
      resourceId?: string;
      ownerId?: string;
    }) => {
      const norm = normalizeShortTargetUrl(item.targetUrl);
      if (!norm || existingTargets.has(norm)) return;
      existingTargets.add(norm);
      missingItems.push({ ...item, targetUrl: norm });
    };

    for (const f of params.eventForms || []) {
      if (!f?.slug && !f?.id) continue;
      const slug = f.slug || f.id;
      queueTarget({
        targetUrl: `/#f=${slug}`,
        title: `Event Form: ${f.title || slug}`,
        category: 'event_form',
        resourceId: f.id,
        ownerId: f.ownerId,
      });
      if (params.includeHelpdesk) {
        queueTarget({
          targetUrl: `/#helpdesk=${slug}`,
          title: `Help Desk: ${f.title || slug}`,
          category: 'helpdesk',
          resourceId: f.id,
          ownerId: f.ownerId,
        });
      }
      if (f.whatsappLink && /^https?:\/\//i.test(f.whatsappLink.trim())) {
        queueTarget({
          targetUrl: f.whatsappLink.trim(),
          title: `WhatsApp Group: ${f.title || slug}`,
          category: 'whatsapp',
          resourceId: f.id,
          ownerId: f.ownerId,
        });
      }
    }

    for (const vf of params.volunteerForms || []) {
      if (!vf?.slug && !vf?.id) continue;
      const slug = vf.slug || vf.id;
      queueTarget({
        targetUrl: `/#v=${slug}`,
        title: `Volunteer: ${vf.title || slug}`,
        category: 'volunteer_form',
        resourceId: vf.id,
        ownerId: vf.ownerId,
      });
      if (vf.whatsappLink && /^https?:\/\//i.test(vf.whatsappLink.trim())) {
        queueTarget({
          targetUrl: vf.whatsappLink.trim(),
          title: `WhatsApp Group: ${vf.title || slug}`,
          category: 'whatsapp',
          resourceId: vf.id,
          ownerId: vf.ownerId,
        });
      }
    }

    if (missingItems.length === 0) {
      return existing;
    }

    const dedupeKey = `${isUniversalAdmin ? 'admin' : auth.currentUser?.uid || 'self'}:${missingItems
      .map((i) => i.targetUrl)
      .sort()
      .join('|')}`;
    const inFlight = this.bulkEnsureShortLinksInFlight.get(dedupeKey);
    if (inFlight) {
      return inFlight;
    }

    const promise = (async () => {
      try {
        const headers = isUniversalAdmin ? await getAdminAuthHeaders() : await getAuthHeaders();
        const res = await fetch('/api/short-links/bulk-sync', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ items: missingItems }),
        });
        const data = await parseApiJson<{
          success?: boolean;
          links?: ShortLink[];
        }>(res);
        if (res.ok && Array.isArray(data?.links)) {
          const scopeKey = isUniversalAdmin ? 'all' : auth.currentUser?.uid || 'self';
          this.writeLocalShortLinks(scopeKey, data.links);
          if (scopeKey !== 'self') {
            this.writeLocalShortLinks('self', data.links);
          }
          if (auth.currentUser) {
            await Promise.allSettled(
              data.links
                .slice(0, 40)
                .map((item) => setDoc(doc(db, 'short_links', item.code), cleanForFirestore(item)))
            );
          }
          return data.links;
        }
      } catch {
        // fallback cleanly to existing links
      } finally {
        this.bulkEnsureShortLinksInFlight.delete(dedupeKey);
      }
      return existing;
    })();

    this.bulkEnsureShortLinksInFlight.set(dedupeKey, promise);
    return promise;
  }
}

export const dbService = new DatabaseService();
