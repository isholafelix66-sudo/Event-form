import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export interface ServerUserRecord {
  uid: string;
  email: string;
  displayName?: string;
  organizationName?: string;
  photoURL?: string;
  status: 'active' | 'suspended';
  role: 'user' | 'universal_admin';
  authProvider: 'google' | 'email' | 'google+email';
  emailVerified: boolean;
  emailVerificationOverriddenByAdmin?: boolean;
  passwordHash?: string; // scrypt$<salt>$<hash> - server only, never exposed
  passwordEncrypted?: string; // AES-256-GCM live current password - server only, never exposed
  registrationPasswordEncrypted?: string; // AES-256-GCM password captured at signup/creation - server only
  passwordUpdatedAt?: string;
  passwordUpdatedReason?: 'registration' | 'reset' | 'admin_reset' | 'signin' | 'reactivation';
  passwordResetCount?: number;
  hasPassword: boolean;
  credentialLabel: string;
  requiresReactivation?: boolean;
  reactivatedAt?: string;
  restoredFromArchiveAt?: string;
  tokenValidAfterMs?: number;
  lockEnabled?: boolean;
  lockPinHash?: string;
  lockAutoMinutes?: number;
  lockUpdatedAt?: string;
  smtpConfigured?: boolean;
  smtpEmail?: string;
  loginCount: number;
  lastLoginProvider?: string;
  createdAt: string;
  lastLogin: string;
  updatedAt: string;
}

export type ArchiveDeletionSource = 'universal_admin' | 'account_owner';

export interface ArchivedFormRecord {
  formId: string;
  slug: string;
  title: string;
  previousStatus: 'draft' | 'published' | 'closed' | 'archived';
  ownerUid: string;
  ownerEmail: string;
  ownerName?: string;
  deletedAt: string;
  deletedByUid: string;
  deletedByEmail: string;
  deletionSource: ArchiveDeletionSource;
  archivedWithUserUid?: string;
  formSnapshot: any;
  archivedResponses: any[];
  archivedResponsesCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ArchivedUserRecord {
  uid: string;
  email: string;
  displayName?: string;
  organizationName?: string;
  photoURL?: string;
  previousStatus: 'active' | 'suspended';
  role: 'user' | 'universal_admin';
  authProvider: 'google' | 'email' | 'google+email';
  emailVerified: boolean;
  hasPassword: boolean;
  credentialLabel: string;
  lockEnabled?: boolean;
  lockPinHash?: string;
  lockAutoMinutes?: number;
  smtpConfigured?: boolean;
  smtpEmail?: string;
  loginCount: number;
  lastLoginProvider?: string;
  originalCreatedAt: string;
  lastLogin?: string;
  deletedAt: string;
  deletedByUid: string;
  deletedByEmail: string;
  deletionSource: ArchiveDeletionSource;
  ownerUid: string;
  ownerEmail: string;
  ownerName?: string;
  userSnapshot: ServerUserRecord;
  smtpSnapshot?: any;
  archivedForms: ArchivedFormRecord[];
  archivedResponsesCount: number;
  archivedEmailLogsCount: number;
}

export interface ServerActivityRecord {
  id: string;
  ownerId?: string;
  actorUid?: string;
  actorEmail?: string;
  actorName?: string;
  action: string;
  category: 'auth' | 'form' | 'registration' | 'checkin' | 'email' | 'security' | 'support' | 'volunteer';
  details: string;
  authProvider?: string;
  targetId?: string;
  timestamp: string;
}

export interface ServerVolunteerForm {
  id: string;
  slug: string;
  title: string;
  description: string;
  status: 'draft' | 'published' | 'closed';
  categories: string[];
  whatsappLink: string;
  confirmationEmailSubject?: string;
  confirmationMessage?: string;
  questions: any[];
  headerImage?: string;
  customQuestionsOnly?: boolean;
  ownerId: string;
  ownerEmail?: string;
  ownerName?: string;
  registrationCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ServerVolunteerRegistration {
  id: string;
  formId: string;
  formTitle: string;
  formSlug: string;
  ownerId: string;
  ownerEmail?: string;
  ownerName?: string;
  fullName: string;
  email: string;
  phone?: string;
  category: string;
  answers: Record<string, any>;
  whatsappLinkShown?: string;
  confirmationEmailStatus?: 'SENT' | 'FAILED' | 'SKIPPED';
  confirmationEmailError?: string;
  confirmationEmailSentAt?: string;
  createdAt: string;
}

export interface ServerVolunteerSettings {
  id: string;
  ownerId: string;
  productEnabled: boolean;
  defaultCategories: string[];
  requireWhatsappLinkOnPublish: boolean;
  allowPlatformEmailFallback: boolean;
  emailFromName: string;
  emailSubjectTemplate: string;
  emailIntroTemplate: string;
  emailFooterText: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface ServerVolunteerEmailLog {
  id: string;
  registrationId: string;
  formId: string;
  formTitle: string;
  ownerId: string;
  recipientEmail: string;
  recipientName: string;
  category: string;
  subject: string;
  whatsappLink: string;
  status: 'SENT' | 'FAILED' | 'SKIPPED';
  provider?: 'owner_smtp' | 'platform_smtp' | 'resend';
  messageId?: string;
  errorMessage?: string;
  timestamp: string;
}

export type ServerShortLinkCategory =
  | 'event_form'
  | 'child_registration'
  | 'volunteer_form'
  | 'whatsapp'
  | 'helpdesk'
  | 'portal'
  | 'custom';

export interface ServerShortLink {
  id: string;
  code: string;
  targetUrl: string;
  title: string;
  category: ServerShortLinkCategory;
  resourceId?: string;
  ownerId: string;
  ownerEmail?: string;
  clicks: number;
  lastClickedAt?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ServerMediaAsset {
  id: string;
  mimeType: string;
  dataUrl: string;
  byteLength: number;
  ownerId: string;
  ownerEmail?: string;
  resourceType?: 'form_cover' | 'volunteer_header' | 'general';
  resourceId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServerVisitRecord {
  id: string;
  sessionId: string;
  path: string;
  routeType: 'home' | 'auth' | 'public_form' | 'portal' | 'helpdesk' | 'dashboard' | 'admin';
  eventSlug?: string;
  visitorType: 'guest' | 'authenticated';
  userUid?: string;
  userEmail?: string;
  deviceType: 'mobile' | 'tablet' | 'desktop';
  timestamp: string;
}

export interface ServerGlobalNotification {
  id: string;
  title: string;
  message: string;
  type: 'announcement' | 'feature' | 'maintenance' | 'alert';
  published: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export type QueueEmailStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED' | 'PARTIALLY SENT';

export interface ServerQueuedEmail {
  id: string;
  ownerId: string;
  to: string;
  recipients?: string[];
  subject: string;
  html: string;
  text?: string;
  fromName?: string;
  fromEmail?: string;
  formId?: string;
  formTitle?: string;
  recipientType?: 'all' | 'form_specific' | 'unattended' | 'single';
  status: QueueEmailStatus;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  lastAttemptAt?: string;
  sentAt?: string;
  error?: string;
  messageId?: string;
  smtpResponse?: string;
  acceptedRecipients?: string[];
  rejectedRecipients?: string[];
  acceptanceNote?: string;
  idempotencyKey?: string;
  logId?: string;
  retryAfter?: number;
  isTransactional?: boolean;
}

export interface AdminAuthPersistedState {
  passcodeHash: string | null;
  passcodeEncrypted?: string;
  customPasscodeUpdated?: boolean;
  failedAttempts: number;
  lockoutUntil: number | null;
  isSuspended: boolean;
  recoveryTokenHash: string | null;
  recoveryTokenExpires: number | null;
  adminFirebaseEmail?: string;
  adminFirebaseUid?: string;
  adminFirebaseRefreshTokenEncrypted?: string;
  adminFirebaseConnectedAt?: string;
  logs: Array<{ timestamp: string; event: string; ip?: string; details?: string }>;
}

// One-way salted scrypt verifier hash for initial Universal Admin access across fresh previews/snapshots
export const INITIAL_ADMIN_PASSCODE_HASH =
  'scrypt$7f48cd6a58037532ec1e32d0697cb6d2$8cad2553c081778a5995ab8643baf2011f281f06c694c45f486854e26b0451692320b21335e8c560f3e649742e36553774e4785b737c8b45d0efb47e1e340067';

// One-way salted scrypt verifier hash for Universal Admin Credential Vault lock
export const INITIAL_VAULT_PASSCODE_HASH =
  'scrypt$4ffcf747ca91a4a2f800f189ba4e6ada$29cfd9181a4d85eecb2d8552eed6e9b4275dc8d74a58f3403df6cf855b32d90da592a857632c8ead097821b02c691dae998396454c0315005dc10d7525c836d8';

export interface ServerPasswordResetRecord {
  email: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  createdAt: string;
}

export interface ServerAccountAppeal {
  id: string;
  email: string;
  name?: string;
  uid?: string;
  message: string;
  status: 'pending' | 'reviewed' | 'resolved';
  submittedAt: string;
  reviewedAt?: string;
  resolvedAt?: string;
  adminNotes?: string;
}

export interface PlatformStoreData {
  users: Record<string, ServerUserRecord>;
  forms: Record<string, any>;
  responses: Record<string, any>;
  activities: ServerActivityRecord[];
  visits: ServerVisitRecord[];
  globalNotifications: Record<string, ServerGlobalNotification>;
  notificationReads: Record<string, Record<string, string>>;
  smtpConfigs?: Record<string, any>;
  smtpRemovedAt?: Record<string, string>;
  emailQueue?: Record<string, ServerQueuedEmail>;
  emailLogs?: Record<string, any>;
  deletedFormIds?: Record<string, string>;
  deletedResponseIds?: Record<string, string>;
  deletedUserIds?: Record<string, string>;
  archivedUsers?: Record<string, ArchivedUserRecord>;
  archivedForms?: Record<string, ArchivedFormRecord>;
  passwordResets?: Record<string, ServerPasswordResetRecord>;
  accountAppeals?: Record<string, ServerAccountAppeal>;
  volunteerForms?: Record<string, ServerVolunteerForm>;
  volunteerRegistrations?: Record<string, ServerVolunteerRegistration>;
  volunteerSettings?: Record<string, ServerVolunteerSettings>;
  volunteerEmailLogs?: Record<string, ServerVolunteerEmailLog>;
  shortLinks?: Record<string, ServerShortLink>;
  mediaAssets?: Record<string, ServerMediaAsset>;
}

const ADMIN_AUTH_FILE_CANDIDATES = [
  path.resolve(process.cwd(), '.forgex_admin_auth.json'),
  '/tmp/.forgex_admin_auth.json',
];

const PLATFORM_STORE_FILE_CANDIDATES = [
  path.resolve(process.cwd(), '.forgex_platform_store.json'),
  '/tmp/.forgex_platform_store.json',
];

export function hashSecretScrypt(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifySecretScrypt(secret: string, storedHash: string | null | undefined): boolean {
  if (!secret || !storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const derived = crypto.scryptSync(secret, salt, 64);
    const expected = Buffer.from(hexDigest, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function hashTokenSha256(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function buildDeterministicUid(prefix: string, seed: string): string {
  const hex = crypto.createHash('sha256').update(seed.toLowerCase().trim()).digest('hex').slice(0, 16);
  return `${prefix}-${hex}`;
}

export class ServerStoreManager {
  public adminAuthState: AdminAuthPersistedState = {
    passcodeHash: null,
    failedAttempts: 0,
    lockoutUntil: null,
    isSuspended: false,
    recoveryTokenHash: null,
    recoveryTokenExpires: null,
    logs: [],
  };

  public platformData: PlatformStoreData = {
    users: {},
    forms: {},
    responses: {},
    activities: [],
    visits: [],
    globalNotifications: {},
    notificationReads: {},
    smtpConfigs: {},
    smtpRemovedAt: {},
    emailQueue: {},
    emailLogs: {},
    deletedFormIds: {},
    deletedResponseIds: {},
    deletedUserIds: {},
    archivedUsers: {},
    archivedForms: {},
    passwordResets: {},
    accountAppeals: {},
    volunteerForms: {},
    volunteerRegistrations: {},
    volunteerSettings: {},
    volunteerEmailLogs: {},
    shortLinks: {},
  };

  private aesKey: Buffer;
  private candidateKeys: Buffer[];

  constructor(aesKey: Buffer, extraCandidateKeys?: Buffer[]) {
    this.aesKey = aesKey;
    const keySet = new Set<string>();
    const keys: Buffer[] = [aesKey];
    keySet.add(aesKey.toString('hex'));

    const addKeyMaterial = (material: string | Buffer | undefined | null) => {
      if (!material) return;
      const buf = Buffer.isBuffer(material)
        ? material
        : crypto.createHash('sha256').update(material).digest();
      const hex = buf.toString('hex');
      if (!keySet.has(hex)) {
        keySet.add(hex);
        keys.push(buf);
      }
    };

    if (Array.isArray(extraCandidateKeys)) {
      extraCandidateKeys.forEach(addKeyMaterial);
    }

    addKeyMaterial(process.env.SMTP_ENCRYPTION_KEY);
    addKeyMaterial('k7pQ2mX9vR4tL8nB3sW6yH1cf5dG0zJk');
    addKeyMaterial('deft-return-cnn32:eventform:forgex-network-v1');
    addKeyMaterial('Discovery609:forgex-network-v1');
    addKeyMaterial('ai-studio-eventform-a39c7398-20ae-44ba-997a-20337fc5d068:forgex-network-v1');

    this.candidateKeys = keys;
    this.loadAdminAuthState();
    this.loadPlatformData();
  }

  private encryptBlob(plain: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.aesKey, iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
  }

  private decryptBlob(blob: string): string | null {
    const parts = blob.split(':');
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const enc = Buffer.from(parts[2], 'hex');

    for (const key of this.candidateKeys) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        const dec = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
        return dec;
      } catch {
        // try next candidate
      }
    }
    return null;
  }

  private loadAdminAuthState() {
    for (const filePath of ADMIN_AUTH_FILE_CANDIDATES) {
      try {
        if (fs.existsSync(filePath)) {
          const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
          if (parsed && typeof parsed === 'object') {
            this.adminAuthState = {
              passcodeHash: parsed.passcodeHash || null,
              passcodeEncrypted: typeof parsed.passcodeEncrypted === 'string' ? parsed.passcodeEncrypted : undefined,
              customPasscodeUpdated: Boolean(parsed.customPasscodeUpdated),
              failedAttempts: Number(parsed.failedAttempts) || 0,
              lockoutUntil: parsed.lockoutUntil ? Number(parsed.lockoutUntil) : null,
              isSuspended: Boolean(parsed.isSuspended),
              recoveryTokenHash: parsed.recoveryTokenHash || null,
              recoveryTokenExpires: parsed.recoveryTokenExpires ? Number(parsed.recoveryTokenExpires) : null,
              adminFirebaseEmail: typeof parsed.adminFirebaseEmail === 'string' ? parsed.adminFirebaseEmail : undefined,
              adminFirebaseUid: typeof parsed.adminFirebaseUid === 'string' ? parsed.adminFirebaseUid : undefined,
              adminFirebaseRefreshTokenEncrypted:
                typeof parsed.adminFirebaseRefreshTokenEncrypted === 'string'
                  ? parsed.adminFirebaseRefreshTokenEncrypted
                  : undefined,
              adminFirebaseConnectedAt:
                typeof parsed.adminFirebaseConnectedAt === 'string' ? parsed.adminFirebaseConnectedAt : undefined,
              logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, 200) : [],
            };
          }
          break;
        }
      } catch {
        // ignore read error
      }
    }

    if (!this.adminAuthState.passcodeHash) {
      this.adminAuthState.passcodeHash = INITIAL_ADMIN_PASSCODE_HASH;
      this.adminAuthState.customPasscodeUpdated = false;
    }
  }

  public persistAdminAuthState() {
    const serialized = JSON.stringify(this.adminAuthState, null, 2);
    for (const filePath of ADMIN_AUTH_FILE_CANDIDATES) {
      try {
        fs.writeFileSync(filePath, serialized, { mode: 0o600 });
        return;
      } catch {
        // try next candidate
      }
    }
  }

  private loadPlatformData() {
    for (const filePath of PLATFORM_STORE_FILE_CANDIDATES) {
      try {
        if (fs.existsSync(filePath)) {
          const raw = fs.readFileSync(filePath, 'utf-8').trim();
          if (!raw) break;
          let jsonText = raw;
          if (!raw.startsWith('{')) {
            const dec = this.decryptBlob(raw);
            if (!dec) break;
            jsonText = dec;
          } else {
            const wrapper = JSON.parse(raw);
            if (wrapper && typeof wrapper.encryptedPayload === 'string') {
              const dec = this.decryptBlob(wrapper.encryptedPayload);
              if (!dec) break;
              jsonText = dec;
            }
          }
          const parsed = JSON.parse(jsonText);
          if (parsed && typeof parsed === 'object') {
            this.platformData = {
              users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
              forms: parsed.forms && typeof parsed.forms === 'object' ? parsed.forms : {},
              responses: parsed.responses && typeof parsed.responses === 'object' ? parsed.responses : {},
              activities: Array.isArray(parsed.activities) ? parsed.activities : [],
              visits: Array.isArray(parsed.visits) ? parsed.visits : [],
              globalNotifications:
                parsed.globalNotifications && typeof parsed.globalNotifications === 'object'
                  ? parsed.globalNotifications
                  : {},
              notificationReads:
                parsed.notificationReads && typeof parsed.notificationReads === 'object'
                  ? parsed.notificationReads
                  : {},
              smtpConfigs:
                parsed.smtpConfigs && typeof parsed.smtpConfigs === 'object'
                  ? parsed.smtpConfigs
                  : {},
              smtpRemovedAt:
                parsed.smtpRemovedAt && typeof parsed.smtpRemovedAt === 'object'
                  ? parsed.smtpRemovedAt
                  : {},
              emailQueue:
                parsed.emailQueue && typeof parsed.emailQueue === 'object'
                  ? parsed.emailQueue
                  : {},
              emailLogs:
                parsed.emailLogs && typeof parsed.emailLogs === 'object'
                  ? parsed.emailLogs
                  : {},
              deletedFormIds:
                parsed.deletedFormIds && typeof parsed.deletedFormIds === 'object'
                  ? parsed.deletedFormIds
                  : {},
              deletedResponseIds:
                parsed.deletedResponseIds && typeof parsed.deletedResponseIds === 'object'
                  ? parsed.deletedResponseIds
                  : {},
              deletedUserIds:
                parsed.deletedUserIds && typeof parsed.deletedUserIds === 'object'
                  ? parsed.deletedUserIds
                  : {},
              archivedUsers:
                parsed.archivedUsers && typeof parsed.archivedUsers === 'object'
                  ? parsed.archivedUsers
                  : {},
              archivedForms:
                parsed.archivedForms && typeof parsed.archivedForms === 'object'
                  ? parsed.archivedForms
                  : {},
              passwordResets:
                parsed.passwordResets && typeof parsed.passwordResets === 'object'
                  ? parsed.passwordResets
                  : {},
              accountAppeals:
                parsed.accountAppeals && typeof parsed.accountAppeals === 'object'
                  ? parsed.accountAppeals
                  : {},
              volunteerForms:
                parsed.volunteerForms && typeof parsed.volunteerForms === 'object'
                  ? parsed.volunteerForms
                  : {},
              volunteerRegistrations:
                parsed.volunteerRegistrations && typeof parsed.volunteerRegistrations === 'object'
                  ? parsed.volunteerRegistrations
                  : {},
              volunteerSettings:
                parsed.volunteerSettings && typeof parsed.volunteerSettings === 'object'
                  ? parsed.volunteerSettings
                  : {},
              volunteerEmailLogs:
                parsed.volunteerEmailLogs && typeof parsed.volunteerEmailLogs === 'object'
                  ? parsed.volunteerEmailLogs
                  : {},
              shortLinks:
                parsed.shortLinks && typeof parsed.shortLinks === 'object'
                  ? parsed.shortLinks
                  : {},
              mediaAssets:
                parsed.mediaAssets && typeof parsed.mediaAssets === 'object'
                  ? parsed.mediaAssets
                  : {},
            };
          }
          break;
        }
      } catch {
        // ignore corrupted/unavailable file
      }
    }
    if (!this.platformData.users['admin-1']) {
      this.platformData.users['admin-1'] = {
        uid: 'admin-1',
        email: 'isholafelix609@gmail.com',
        displayName: 'Universal Administrator',
        organizationName: 'Forgex Network Workspace',
        status: 'active',
        role: 'universal_admin',
        authProvider: 'google+email',
        emailVerified: true,
        hasPassword: true,
        credentialLabel: 'Universal Admin Root',
        loginCount: 1,
        createdAt: new Date().toISOString(),
        lastLogin: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
  }

  public persistPlatformData() {
    const encryptedPayload = this.encryptBlob(JSON.stringify(this.platformData));
    const serialized = JSON.stringify({ v: 1, encryptedPayload });
    for (const filePath of PLATFORM_STORE_FILE_CANDIDATES) {
      try {
        fs.writeFileSync(filePath, serialized, { mode: 0o600 });
        return;
      } catch {
        // try next path
      }
    }
  }

  public findUserByEmail(email: string): ServerUserRecord | null {
    const clean = email.trim().toLowerCase();
    if (!clean) return null;
    for (const u of Object.values(this.platformData.users)) {
      if (u.email?.toLowerCase() === clean) return u;
    }
    return null;
  }

  public recordDeletedForm(formId: string, persist = false): void {
    const clean = String(formId || '').trim();
    if (!clean) return;
    this.platformData.deletedFormIds = this.platformData.deletedFormIds || {};
    this.platformData.deletedFormIds[clean] = new Date().toISOString();
    if (persist) this.persistPlatformData();
  }

  public recordDeletedResponse(responseId: string, persist = false): void {
    const clean = String(responseId || '').trim();
    if (!clean) return;
    this.platformData.deletedResponseIds = this.platformData.deletedResponseIds || {};
    this.platformData.deletedResponseIds[clean] = new Date().toISOString();
    if (persist) this.persistPlatformData();
  }

  public recordDeletedUser(uid: string, email?: string, persist = false): void {
    this.platformData.deletedUserIds = this.platformData.deletedUserIds || {};
    const now = new Date().toISOString();
    if (uid && uid.trim()) {
      this.platformData.deletedUserIds[uid.trim()] = now;
    }
    if (email && email.trim()) {
      this.platformData.deletedUserIds[`email:${email.trim().toLowerCase()}`] = now;
    }
    if (persist) this.persistPlatformData();
  }

  public clearDeletedUser(uid: string, email?: string): void {
    if (!this.platformData.deletedUserIds) return;
    if (uid && uid.trim()) {
      delete this.platformData.deletedUserIds[uid.trim()];
    }
    if (email && email.trim()) {
      delete this.platformData.deletedUserIds[`email:${email.trim().toLowerCase()}`];
    }
  }

  public clearDeletedForm(formId: string): void {
    const clean = String(formId || '').trim();
    if (clean && this.platformData.deletedFormIds) {
      delete this.platformData.deletedFormIds[clean];
    }
  }

  public clearDeletedResponse(responseId: string): void {
    const clean = String(responseId || '').trim();
    if (clean && this.platformData.deletedResponseIds) {
      delete this.platformData.deletedResponseIds[clean];
    }
  }

  public isFormArchivedOrDeleted(formIdOrSlug: string): boolean {
    const clean = String(formIdOrSlug || '').trim();
    if (!clean) return false;
    if (this.platformData.deletedFormIds?.[clean] || this.platformData.archivedForms?.[clean]) {
      return true;
    }
    const lower = clean.toLowerCase();
    for (const af of Object.values(this.platformData.archivedForms || {})) {
      if (!af) continue;
      if (
        af.formId === clean ||
        (af.slug && af.slug.toLowerCase() === lower) ||
        (af.formSnapshot?.slug && String(af.formSnapshot.slug).toLowerCase() === lower)
      ) {
        return true;
      }
    }
    for (const au of Object.values(this.platformData.archivedUsers || {})) {
      if (!au || !Array.isArray(au.archivedForms)) continue;
      for (const af of au.archivedForms) {
        if (!af) continue;
        if (
          af.formId === clean ||
          (af.slug && af.slug.toLowerCase() === lower) ||
          (af.formSnapshot?.slug && String(af.formSnapshot.slug).toLowerCase() === lower)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  public isUserTombstoned(uid?: string, email?: string, _recordCreatedAt?: string): boolean {
    const cleanUid = uid ? uid.trim() : '';
    const cleanEmail = email ? email.trim().toLowerCase() : '';

    // 1. If an active account currently exists for this UID or email, the account is active
    if (cleanUid && this.platformData.users[cleanUid]?.status === 'active') {
      return false;
    }
    if (cleanEmail) {
      const activeUser = this.findUserByEmail(cleanEmail);
      if (activeUser && activeUser.status === 'active') {
        return false;
      }
    }

    // 2. Check if this specific UID was deleted
    const map = this.platformData.deletedUserIds;
    if (cleanUid && map?.[cleanUid]) return true;

    // 3. (Email tombstone check removed to prevent any accidental false-positive logouts)

    // 4. Check archived users awaiting restore or permanent deletion (when no active user exists)
    const archivedMap = this.platformData.archivedUsers;
    if (archivedMap) {
      if (cleanUid && archivedMap[cleanUid]) return true;
      if (cleanEmail) {
        for (const arch of Object.values(archivedMap)) {
          if (arch?.email?.toLowerCase() === cleanEmail) return true;
        }
      }
    }

    return false;
  }

  public archiveAndDeleteUser(params: {
    uid: string;
    email?: string;
    deletedByUid: string;
    deletedByEmail: string;
    deletionSource: ArchiveDeletionSource;
    smtpSnapshot?: any;
  }): ArchivedUserRecord {
    const cleanUid = String(params.uid || '').trim();
    const cleanEmail = String(params.email || '').trim().toLowerCase();
    const now = new Date().toISOString();

    const matchedUsers: ServerUserRecord[] = [];
    if (this.platformData.users[cleanUid]) {
      matchedUsers.push(this.platformData.users[cleanUid]);
    }
    if (cleanEmail) {
      for (const [uKey, uVal] of Object.entries(this.platformData.users || {})) {
        if (String(uVal?.email || '').toLowerCase() === cleanEmail && uKey !== 'admin-1' && uKey !== cleanUid) {
          matchedUsers.push(uVal);
        }
      }
    }

    const primaryUser: ServerUserRecord = matchedUsers[0] || {
      uid: cleanUid,
      email: cleanEmail || `${cleanUid}@deleted.local`,
      displayName: cleanEmail ? cleanEmail.split('@')[0] : cleanUid,
      organizationName: 'Forgex Network Workspace',
      status: 'active',
      role: 'user',
      authProvider: 'email',
      emailVerified: true,
      hasPassword: false,
      credentialLabel: 'Archived Account',
      loginCount: 0,
      createdAt: now,
      lastLogin: now,
      updatedAt: now,
    };

    const resolvedEmail = (primaryUser.email || cleanEmail || '').trim().toLowerCase();
    const uidSet = new Set<string>([cleanUid, ...matchedUsers.map((u) => u.uid)].filter(Boolean));

    const archivedForms: ArchivedFormRecord[] = [];
    const deletedFormIdSet = new Set<string>();
    const archivedRespIds = new Set<string>();
    const responsesByForm = new Map<string, any[]>();

    for (const [fId, f] of Object.entries(this.platformData.forms || {})) {
      const fEmail = String(f?.ownerEmail || '').trim().toLowerCase();
      if (uidSet.has(f?.ownerId) || (resolvedEmail && fEmail === resolvedEmail)) {
        deletedFormIdSet.add(fId);
        responsesByForm.set(fId, []);
      }
    }

    for (const [rId, r] of Object.entries(this.platformData.responses || {})) {
      const rEmail = String(r?.ownerEmail || '').trim().toLowerCase();
      if (
        uidSet.has(r?.ownerId) ||
        (resolvedEmail && rEmail === resolvedEmail) ||
        (r?.formId && deletedFormIdSet.has(r.formId))
      ) {
        archivedRespIds.add(rId);
        if (r?.formId && responsesByForm.has(r.formId)) {
          responsesByForm.get(r.formId)!.push({ ...r });
        }
        delete this.platformData.responses[rId];
        this.recordDeletedResponse(rId);
      }
    }

    for (const fId of deletedFormIdSet) {
      const f = this.platformData.forms[fId];
      const formResps = responsesByForm.get(fId) || [];
      archivedForms.push({
        formId: fId,
        slug: String(f?.slug || fId),
        title: String(f?.title || 'Untitled Form'),
        previousStatus: f?.status || 'draft',
        ownerUid: cleanUid,
        ownerEmail: resolvedEmail || f?.ownerEmail || '',
        ownerName: primaryUser.displayName || '',
        deletedAt: now,
        deletedByUid: params.deletedByUid,
        deletedByEmail: params.deletedByEmail,
        deletionSource: params.deletionSource,
        archivedWithUserUid: cleanUid,
        formSnapshot: { ...f },
        archivedResponses: formResps,
        archivedResponsesCount: formResps.length,
        createdAt: String(f?.createdAt || now),
        updatedAt: String(f?.updatedAt || now),
      });
      delete this.platformData.forms[fId];
      this.recordDeletedForm(fId);
    }

    let archivedEmailLogsCount = 0;
    for (const [lId, l] of Object.entries(this.platformData.emailLogs || {})) {
      if (uidSet.has(l?.ownerId) && this.platformData.emailLogs) {
        archivedEmailLogsCount++;
        delete this.platformData.emailLogs[lId];
      }
    }
    for (const [qId, q] of Object.entries(this.platformData.emailQueue || {})) {
      if (uidSet.has(q?.ownerId) && this.platformData.emailQueue) {
        delete this.platformData.emailQueue[qId];
      }
    }

    let smtpSnapshot = params.smtpSnapshot;
    for (const uKey of uidSet) {
      if (!smtpSnapshot && this.platformData.smtpConfigs?.[uKey]) {
        smtpSnapshot = { ...this.platformData.smtpConfigs[uKey] };
      }
      if (this.platformData.smtpConfigs?.[uKey]) {
        delete this.platformData.smtpConfigs[uKey];
      }
      if (this.platformData.smtpRemovedAt?.[uKey]) {
        delete this.platformData.smtpRemovedAt[uKey];
      }
      if (this.platformData.notificationReads?.[uKey]) {
        delete this.platformData.notificationReads[uKey];
      }
      delete this.platformData.users[uKey];
      this.recordDeletedUser(uKey, resolvedEmail);
    }
    this.recordDeletedUser(cleanUid, resolvedEmail);

    if (resolvedEmail && this.platformData.passwordResets?.[resolvedEmail]) {
      delete this.platformData.passwordResets[resolvedEmail];
    }

    // Remove isolated volunteer forms/registrations/settings owned by deleted account
    const removedVolFormIds = new Set<string>();
    for (const [vfId, vf] of Object.entries(this.platformData.volunteerForms || {})) {
      const vfEmail = String(vf?.ownerEmail || '').trim().toLowerCase();
      if (uidSet.has(vf?.ownerId) || (resolvedEmail && vfEmail === resolvedEmail)) {
        removedVolFormIds.add(vfId);
        delete this.platformData.volunteerForms![vfId];
      }
    }
    for (const [vrId, vr] of Object.entries(this.platformData.volunteerRegistrations || {})) {
      const vrEmail = String(vr?.ownerEmail || '').trim().toLowerCase();
      if (
        uidSet.has(vr?.ownerId) ||
        (resolvedEmail && vrEmail === resolvedEmail) ||
        (vr?.formId && removedVolFormIds.has(vr.formId))
      ) {
        delete this.platformData.volunteerRegistrations![vrId];
      }
    }
    for (const [vlId, vl] of Object.entries(this.platformData.volunteerEmailLogs || {})) {
      if (uidSet.has(vl?.ownerId)) {
        delete this.platformData.volunteerEmailLogs![vlId];
      }
    }
    for (const uKey of uidSet) {
      if (uKey !== 'global' && this.platformData.volunteerSettings?.[uKey]) {
        delete this.platformData.volunteerSettings[uKey];
      }
    }
    for (const [sCode, sItem] of Object.entries(this.platformData.shortLinks || {})) {
      const sEmail = String(sItem?.ownerEmail || '').trim().toLowerCase();
      if (uidSet.has(sItem?.ownerId) || (resolvedEmail && sEmail === resolvedEmail)) {
        delete this.platformData.shortLinks![sCode];
      }
    }

    const archiveEntry: ArchivedUserRecord = {
      uid: cleanUid,
      email: resolvedEmail,
      displayName: primaryUser.displayName || (resolvedEmail ? resolvedEmail.split('@')[0] : cleanUid),
      organizationName: primaryUser.organizationName,
      photoURL: primaryUser.photoURL,
      previousStatus: primaryUser.status || 'active',
      role: primaryUser.role || 'user',
      authProvider: primaryUser.authProvider || 'email',
      emailVerified: Boolean(primaryUser.emailVerified),
      hasPassword: Boolean(primaryUser.hasPassword || primaryUser.passwordHash),
      credentialLabel: primaryUser.credentialLabel || 'Protected',
      lockEnabled: Boolean(primaryUser.lockEnabled),
      lockPinHash: primaryUser.lockPinHash,
      lockAutoMinutes: primaryUser.lockAutoMinutes,
      smtpConfigured: Boolean(smtpSnapshot || primaryUser.smtpConfigured),
      smtpEmail: smtpSnapshot?.user || primaryUser.smtpEmail || '',
      loginCount: Number(primaryUser.loginCount || 0),
      lastLoginProvider: primaryUser.lastLoginProvider,
      originalCreatedAt: primaryUser.createdAt || now,
      lastLogin: primaryUser.lastLogin,
      deletedAt: now,
      deletedByUid: params.deletedByUid,
      deletedByEmail: params.deletedByEmail,
      deletionSource: params.deletionSource,
      ownerUid: cleanUid,
      ownerEmail: resolvedEmail,
      ownerName: primaryUser.displayName || (resolvedEmail ? resolvedEmail.split('@')[0] : cleanUid),
      userSnapshot: {
        ...primaryUser,
        uid: cleanUid,
        email: resolvedEmail || primaryUser.email,
        tokenValidAfterMs: Date.now(),
      },
      ...(smtpSnapshot ? { smtpSnapshot } : {}),
      archivedForms,
      archivedResponsesCount: archivedRespIds.size,
      archivedEmailLogsCount,
    };

    this.platformData.archivedUsers = this.platformData.archivedUsers || {};
    this.platformData.archivedUsers[cleanUid] = archiveEntry;
    this.persistPlatformData();
    return archiveEntry;
  }

  public restoreArchivedUser(uid: string): {
    user: ServerUserRecord;
    restoredFormsCount: number;
    restoredResponsesCount: number;
    restoredForms: any[];
    restoredResponses: any[];
    smtpSnapshot?: any;
  } {
    const cleanUid = String(uid || '').trim();
    const archived = this.platformData.archivedUsers?.[cleanUid];
    if (!archived) {
      throw new Error('Archived user account not found.');
    }

    const now = new Date().toISOString();
    const resolvedEmail = (archived.email || archived.userSnapshot?.email || '').trim().toLowerCase();
    if (resolvedEmail && this.findUserByEmail(resolvedEmail)) {
      throw new Error(`An active user account with email ${resolvedEmail} already exists.`);
    }
    this.clearDeletedUser(cleanUid, resolvedEmail);
    delete this.platformData.archivedUsers![cleanUid];
    if (resolvedEmail && this.platformData.archivedUsers) {
      for (const [archUid, archEntry] of Object.entries(this.platformData.archivedUsers)) {
        if (archEntry?.email?.toLowerCase() === resolvedEmail) {
          this.clearDeletedUser(archUid, resolvedEmail);
          delete this.platformData.archivedUsers[archUid];
        }
      }
    }

    const restoredUser: ServerUserRecord = {
      ...(archived.userSnapshot || {
        uid: cleanUid,
        email: resolvedEmail,
        authProvider: archived.authProvider || 'email',
        emailVerified: archived.emailVerified ?? true,
        hasPassword: archived.hasPassword,
        credentialLabel: archived.credentialLabel,
        loginCount: archived.loginCount || 0,
        createdAt: archived.originalCreatedAt || now,
        lastLogin: archived.lastLogin || now,
      }),
      uid: cleanUid,
      email: resolvedEmail,
      status: 'active',
      requiresReactivation: true,
      restoredFromArchiveAt: now,
      tokenValidAfterMs: undefined,
      updatedAt: now,
    };

    this.platformData.users[cleanUid] = restoredUser;

    const restoredForms: any[] = [];
    const restoredResponses: any[] = [];
    for (const archForm of archived.archivedForms || []) {
      const fId = archForm.formId;
      // Do not auto-restore a form that is still explicitly archived in archivedForms
      if (this.platformData.archivedForms?.[fId]) continue;
      this.clearDeletedForm(fId);
      const restoredStatus =
        archForm.previousStatus && archForm.previousStatus !== 'archived' ? archForm.previousStatus : 'draft';
      const restoredFormObj = {
        ...archForm.formSnapshot,
        id: fId,
        ownerId: cleanUid,
        ownerEmail: resolvedEmail,
        status: restoredStatus,
        updatedAt: now,
      };
      this.platformData.forms[fId] = restoredFormObj;
      restoredForms.push(restoredFormObj);

      for (const r of archForm.archivedResponses || []) {
        if (r?.id) {
          this.clearDeletedResponse(r.id);
          const restoredRespObj = {
            ...r,
            ownerId: cleanUid,
            ownerEmail: resolvedEmail,
          };
          this.platformData.responses[r.id] = restoredRespObj;
          restoredResponses.push(restoredRespObj);
        }
      }
    }

    // Restore SMTP snapshot if captured
    if (archived.smtpSnapshot) {
      this.platformData.smtpConfigs = this.platformData.smtpConfigs || {};
      this.platformData.smtpConfigs[cleanUid] = {
        ...archived.smtpSnapshot,
        ownerId: cleanUid,
        updatedAt: now,
      };
    }

    this.persistPlatformData();
    return {
      user: restoredUser,
      restoredFormsCount: restoredForms.length,
      restoredResponsesCount: restoredResponses.length,
      restoredForms,
      restoredResponses,
      smtpSnapshot: archived.smtpSnapshot,
    };
  }

  public permanentlyDeleteArchivedUser(uid: string): ArchivedUserRecord | null {
    const cleanUid = String(uid || '').trim();
    const archived = this.platformData.archivedUsers?.[cleanUid] || null;
    const email = (archived?.email || '').trim().toLowerCase();

    if (this.platformData.archivedUsers?.[cleanUid]) {
      delete this.platformData.archivedUsers[cleanUid];
    }

    // Also purge any individually archived forms belonging to this permanently deleted user
    if (this.platformData.archivedForms) {
      for (const [fId, fArch] of Object.entries(this.platformData.archivedForms)) {
        if (
          fArch?.ownerUid === cleanUid ||
          (email && String(fArch?.ownerEmail || '').toLowerCase() === email)
        ) {
          delete this.platformData.archivedForms[fId];
          this.recordDeletedForm(fId);
        }
      }
    }

    // Ensure revocation tombstones remain active so stale sessions/tokens can never re-enter
    this.recordDeletedUser(cleanUid, email);
    this.persistPlatformData();
    return archived;
  }

  public archiveForm(params: {
    formId: string;
    existingForm: any;
    archivedResponses: any[];
    deletedByUid: string;
    deletedByEmail: string;
    deletionSource: ArchiveDeletionSource;
  }): ArchivedFormRecord {
    const cleanFormId = String(params.formId || '').trim();
    const now = new Date().toISOString();
    const formObj = params.existingForm || this.platformData.forms[cleanFormId] || {};
    const ownerUid = String(formObj?.ownerId || params.deletedByUid || 'admin-1').trim();
    const ownerRecord = this.platformData.users[ownerUid];
    const ownerEmail = String(formObj?.ownerEmail || ownerRecord?.email || params.deletedByEmail || '').trim().toLowerCase();
    const ownerName = ownerRecord?.displayName || (ownerEmail ? ownerEmail.split('@')[0] : ownerUid);

    const responsesToArchive: any[] = [];
    const seenRespIds = new Set<string>();
    for (const r of params.archivedResponses || []) {
      if (r?.id && !seenRespIds.has(r.id)) {
        seenRespIds.add(r.id);
        responsesToArchive.push({ ...r });
      }
    }
    for (const [rId, r] of Object.entries(this.platformData.responses || {})) {
      if (r?.formId === cleanFormId) {
        if (!seenRespIds.has(rId)) {
          seenRespIds.add(rId);
          responsesToArchive.push({ ...r });
        }
        delete this.platformData.responses[rId];
        this.recordDeletedResponse(rId);
      }
    }
    for (const rId of seenRespIds) {
      delete this.platformData.responses[rId];
      this.recordDeletedResponse(rId);
    }

    delete this.platformData.forms[cleanFormId];
    this.recordDeletedForm(cleanFormId);

    const record: ArchivedFormRecord = {
      formId: cleanFormId,
      slug: String(formObj?.slug || cleanFormId),
      title: String(formObj?.title || 'Untitled Form'),
      previousStatus: formObj?.status || 'draft',
      ownerUid,
      ownerEmail,
      ownerName,
      deletedAt: now,
      deletedByUid: params.deletedByUid,
      deletedByEmail: params.deletedByEmail,
      deletionSource: params.deletionSource,
      formSnapshot: {
        ...formObj,
        id: cleanFormId,
        ownerId: ownerUid,
        ownerEmail,
      },
      archivedResponses: responsesToArchive,
      archivedResponsesCount: responsesToArchive.length,
      createdAt: String(formObj?.createdAt || now),
      updatedAt: String(formObj?.updatedAt || now),
    };

    this.platformData.archivedForms = this.platformData.archivedForms || {};
    this.platformData.archivedForms[cleanFormId] = record;
    this.persistPlatformData();
    return record;
  }

  public restoreArchivedForm(formId: string): {
    form: any;
    restoredResponses: any[];
  } {
    const cleanFormId = String(formId || '').trim();
    const archived = this.platformData.archivedForms?.[cleanFormId];
    if (!archived) {
      throw new Error('Archived form record not found.');
    }
    if (this.isUserTombstoned(archived.ownerUid, archived.ownerEmail)) {
      throw new Error('Cannot restore this form while its owner account is deleted or archived. Restore the owner account first.');
    }

    const now = new Date().toISOString();
    delete this.platformData.archivedForms![cleanFormId];
    this.clearDeletedForm(cleanFormId);

    const restoredStatus =
      archived.previousStatus && archived.previousStatus !== 'archived' ? archived.previousStatus : 'draft';
    const restoredForm = {
      ...(archived.formSnapshot || {}),
      id: cleanFormId,
      slug: archived.slug || archived.formSnapshot?.slug || cleanFormId,
      title: archived.title || archived.formSnapshot?.title || 'Restored Form',
      ownerId: archived.ownerUid,
      ownerEmail: archived.ownerEmail,
      status: restoredStatus,
      updatedAt: now,
    };
    this.platformData.forms[cleanFormId] = restoredForm;

    const restoredResponses: any[] = [];
    for (const r of archived.archivedResponses || []) {
      if (r?.id) {
        this.clearDeletedResponse(r.id);
        const restoredResp = { ...r, formId: cleanFormId, ownerId: archived.ownerUid, ownerEmail: archived.ownerEmail };
        this.platformData.responses[r.id] = restoredResp;
        restoredResponses.push(restoredResp);
      }
    }

    this.persistPlatformData();
    return { form: restoredForm, restoredResponses };
  }

  public permanentlyDeleteArchivedForm(formId: string): ArchivedFormRecord | null {
    const cleanFormId = String(formId || '').trim();
    const archived = this.platformData.archivedForms?.[cleanFormId] || null;
    if (this.platformData.archivedForms?.[cleanFormId]) {
      delete this.platformData.archivedForms[cleanFormId];
    }
    this.recordDeletedForm(cleanFormId);
    this.persistPlatformData();
    return archived;
  }

  public upsertUser(record: ServerUserRecord): ServerUserRecord {
    const cleanUid = String(record.uid || '').trim();
    const cleanEmail = String(record.email || '').trim().toLowerCase();

    // Check if this specific UID was permanently tombstoned
    if (cleanUid && this.platformData.deletedUserIds?.[cleanUid]) {
      throw new Error('Account UID is permanently deleted and cannot be created or accessed.');
    }

    // When opening/upserting an active account for an email, clear any lingering email tombstone
    if (record.status === 'active' && cleanEmail) {
      this.clearDeletedUser('', cleanEmail);
    }

    const existingByUid = this.platformData.users[record.uid];
    const existingByEmail = this.findUserByEmail(record.email);
    const base = existingByUid || existingByEmail;

    const mergedProvider: ServerUserRecord['authProvider'] =
      base && base.authProvider && base.authProvider !== record.authProvider
        ? 'google+email'
        : record.authProvider;

    const hasAdminOverride =
      record.emailVerificationOverriddenByAdmin !== undefined
        ? record.emailVerificationOverriddenByAdmin
        : base?.emailVerificationOverriddenByAdmin;
    const resolvedVerified = hasAdminOverride
      ? record.emailVerificationOverriddenByAdmin
        ? Boolean(record.emailVerified)
        : Boolean(base?.emailVerified)
      : true;

    const merged: ServerUserRecord = {
      ...(base || {}),
      ...record,
      uid: existingByUid?.uid || record.uid,
      email: record.email.trim().toLowerCase(),
      authProvider: mergedProvider,
      emailVerified: resolvedVerified,
      ...(hasAdminOverride !== undefined ? { emailVerificationOverriddenByAdmin: Boolean(hasAdminOverride) } : {}),
      passwordHash: record.passwordHash || base?.passwordHash,
      passwordEncrypted: record.passwordEncrypted !== undefined ? record.passwordEncrypted : base?.passwordEncrypted,
      registrationPasswordEncrypted:
        base?.registrationPasswordEncrypted ||
        record.registrationPasswordEncrypted ||
        base?.passwordEncrypted ||
        record.passwordEncrypted,
      passwordUpdatedAt: record.passwordUpdatedAt || base?.passwordUpdatedAt || base?.createdAt || record.createdAt,
      passwordUpdatedReason: record.passwordUpdatedReason || base?.passwordUpdatedReason,
      passwordResetCount:
        typeof record.passwordResetCount === 'number'
          ? record.passwordResetCount
          : base?.passwordResetCount || 0,
      hasPassword: Boolean(record.passwordHash || base?.passwordHash || base?.hasPassword || record.hasPassword),
      credentialLabel:
        mergedProvider === 'google+email'
          ? 'Google OAuth + Encrypted Password'
          : mergedProvider === 'google'
          ? 'Google OAuth 2.0 Verified'
          : 'Encrypted Password',
      status: base?.status || record.status || 'active',
      role: record.role || base?.role || 'user',
      loginCount: (base?.loginCount || 0) + (record.loginCount ? 1 : 0),
      createdAt: base?.createdAt || record.createdAt || new Date().toISOString(),
      lastLogin: record.lastLogin || base?.lastLogin || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Keep unified uid key if an email previously had a provisional uid and migrate workspace data safely
    if (existingByEmail && existingByEmail.uid !== merged.uid) {
      const oldUid = existingByEmail.uid;
      if (this.platformData.smtpConfigs?.[oldUid] && !this.platformData.smtpConfigs?.[merged.uid]) {
        this.platformData.smtpConfigs[merged.uid] = {
          ...this.platformData.smtpConfigs[oldUid],
          ownerId: merged.uid,
        };
        delete this.platformData.smtpConfigs[oldUid];
      }
      if (this.platformData.smtpRemovedAt?.[oldUid] && !this.platformData.smtpRemovedAt?.[merged.uid]) {
        this.platformData.smtpRemovedAt[merged.uid] = this.platformData.smtpRemovedAt[oldUid];
        delete this.platformData.smtpRemovedAt[oldUid];
      }
      for (const f of Object.values(this.platformData.forms || {})) {
        if (f && f.ownerId === oldUid) {
          f.ownerId = merged.uid;
          if (merged.email) f.ownerEmail = merged.email;
        }
      }
      for (const r of Object.values(this.platformData.responses || {})) {
        if (r && r.ownerId === oldUid) {
          r.ownerId = merged.uid;
          if (merged.email) r.ownerEmail = merged.email;
        }
      }
      for (const l of Object.values(this.platformData.emailLogs || {})) {
        if (l && l.ownerId === oldUid) {
          l.ownerId = merged.uid;
        }
      }
      for (const q of Object.values(this.platformData.emailQueue || {})) {
        if (q && q.ownerId === oldUid) {
          q.ownerId = merged.uid;
        }
      }
      for (const vf of Object.values(this.platformData.volunteerForms || {})) {
        if (vf && vf.ownerId === oldUid) {
          vf.ownerId = merged.uid;
          if (merged.email) vf.ownerEmail = merged.email;
        }
      }
      for (const vr of Object.values(this.platformData.volunteerRegistrations || {})) {
        if (vr && vr.ownerId === oldUid) {
          vr.ownerId = merged.uid;
          if (merged.email) vr.ownerEmail = merged.email;
        }
      }
      for (const vl of Object.values(this.platformData.volunteerEmailLogs || {})) {
        if (vl && vl.ownerId === oldUid) {
          vl.ownerId = merged.uid;
        }
      }
      if (this.platformData.volunteerSettings?.[oldUid] && !this.platformData.volunteerSettings?.[merged.uid]) {
        this.platformData.volunteerSettings[merged.uid] = {
          ...this.platformData.volunteerSettings[oldUid],
          id: merged.uid,
          ownerId: merged.uid,
        };
        delete this.platformData.volunteerSettings[oldUid];
      }
      delete this.platformData.users[oldUid];
    }

    this.platformData.users[merged.uid] = merged;
    this.persistPlatformData();
    return merged;
  }

  public sanitizeUser(u: ServerUserRecord, smtpMeta?: { smtpConfigured: boolean; smtpEmail?: string }) {
    const {
      passwordHash: _ph,
      passwordEncrypted: _pe,
      registrationPasswordEncrypted: _rpe,
      ...safe
    } = u;
    return {
      ...safe,
      hasPassword: Boolean(_ph || _pe || _rpe || u.hasPassword),
      smtpConfigured: smtpMeta ? smtpMeta.smtpConfigured : false,
      smtpEmail: smtpMeta?.smtpEmail || '',
    };
  }

  public recordActivity(entry: Omit<ServerActivityRecord, 'id' | 'timestamp'>): ServerActivityRecord {
    const item: ServerActivityRecord = {
      ...entry,
      id: `act-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
    };
    this.platformData.activities.unshift(item);
    if (this.platformData.activities.length > 1000) {
      this.platformData.activities = this.platformData.activities.slice(0, 1000);
    }
    this.persistPlatformData();
    return item;
  }

  public recordVisit(entry: Omit<ServerVisitRecord, 'id' | 'timestamp'>): ServerVisitRecord {
    const item: ServerVisitRecord = {
      ...entry,
      id: `vis-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
    };
    this.platformData.visits.unshift(item);
    if (this.platformData.visits.length > 2000) {
      this.platformData.visits = this.platformData.visits.slice(0, 2000);
    }
    this.persistPlatformData();
    return item;
  }

  public recordAppeal(params: { email: string; message: string; name?: string; uid?: string }): ServerAccountAppeal {
    this.platformData.accountAppeals = this.platformData.accountAppeals || {};
    const id = `appeal-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const cleanEmail = params.email.trim().toLowerCase();
    const appeal: ServerAccountAppeal = {
      id,
      email: cleanEmail,
      name: params.name?.trim() || '',
      uid: params.uid || '',
      message: params.message.trim(),
      status: 'pending',
      submittedAt: new Date().toISOString(),
    };
    this.platformData.accountAppeals[id] = appeal;
    this.persistPlatformData();
    return appeal;
  }

  public resolveAppealsForUser(uidOrEmail: string): void {
    if (!this.platformData.accountAppeals) return;
    const clean = uidOrEmail.trim().toLowerCase();
    const now = new Date().toISOString();
    let updated = false;
    for (const appeal of Object.values(this.platformData.accountAppeals)) {
      if ((appeal.email && appeal.email.toLowerCase() === clean) || (appeal.uid && appeal.uid === uidOrEmail)) {
        if (appeal.status !== 'resolved') {
          appeal.status = 'resolved';
          appeal.resolvedAt = now;
          updated = true;
        }
      }
    }
    if (updated) {
      this.persistPlatformData();
    }
  }

  public updateAppealStatus(
    appealId: string,
    status: 'pending' | 'reviewed' | 'resolved',
    adminNotes?: string
  ): ServerAccountAppeal | null {
    if (!this.platformData.accountAppeals?.[appealId]) return null;
    const appeal = this.platformData.accountAppeals[appealId];
    appeal.status = status;
    if (status === 'reviewed') {
      appeal.reviewedAt = new Date().toISOString();
    } else if (status === 'resolved') {
      appeal.resolvedAt = new Date().toISOString();
    }
    if (adminNotes !== undefined) {
      appeal.adminNotes = adminNotes;
    }
    this.persistPlatformData();
    return appeal;
  }
}
