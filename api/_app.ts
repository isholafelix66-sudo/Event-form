import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express from 'express';
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import { answerFromKnowledgeBaseUniversal } from './_helpdesk.js';
import {
  ServerStoreManager,
  ServerUserRecord,
  ServerGlobalNotification,
  INITIAL_ADMIN_PASSCODE_HASH,
  hashSecretScrypt,
  verifySecretScrypt,
  timingSafeEqualString,
  hashTokenSha256,
  buildDeterministicUid,
} from './_store.js';

try {
  dotenv.config();
} catch {
  // ignore dotenv config warnings in serverless environments
}

const UNIVERSAL_ADMIN_EMAIL = 'isholafelix609@gmail.com';
const ENV_ADMIN_PASSCODE = (process.env.UNIVERSAL_ADMIN_PASSCODE || '').trim();

interface FirebaseAppletConfig {
  projectId: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  firestoreDatabaseId?: string;
  oAuthClientId?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;
    }
  } catch (e) {
    console.warn('Could not read firebase-applet-config.json:', e);
  }
  return {
    projectId: process.env.FIREBASE_PROJECT_ID || 'deft-return-cnn32',
    firestoreDatabaseId: process.env.FIRESTORE_DATABASE_ID || 'ai-studio-eventform-a39c7398-20ae-44ba-997a-20337fc5d068',
  };
}

const firebaseConfig = loadFirebaseConfig();

let adminInitAttempted = false;
let cachedAdminDb: any = null;
let cachedAdminAuth: any = null;

async function getAdminServices(): Promise<{ adminDb: any; adminAuth: any }> {
  if (adminInitAttempted) {
    return { adminDb: cachedAdminDb, adminAuth: cachedAdminAuth };
  }
  adminInitAttempted = true;

  const hasExplicitCreds = Boolean(
    process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  );
  // Skip loading firebase-admin on Vercel unless explicit GCP credentials are configured
  if (process.env.VERCEL && !hasExplicitCreds) {
    return { adminDb: null, adminAuth: null };
  }

  try {
    const appMod = await import('firebase-admin/app');
    const fsMod = await import('firebase-admin/firestore');
    const authMod = await import('firebase-admin/auth');

    let appOptions: any = { projectId: firebaseConfig.projectId };
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      try {
        const parsedSa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
        appOptions = {
          credential: appMod.cert(parsedSa),
          projectId: parsedSa.project_id || firebaseConfig.projectId,
        };
      } catch {
        // Fallback to projectId-only init
      }
    }

    const adminApp = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(appOptions);
    cachedAdminDb = firebaseConfig.firestoreDatabaseId
      ? fsMod.getFirestore(adminApp, firebaseConfig.firestoreDatabaseId)
      : fsMod.getFirestore(adminApp);
    cachedAdminAuth = authMod.getAuth(adminApp);
  } catch (e) {
    console.warn('Firebase Admin lazy init skipped:', e);
    cachedAdminDb = null;
    cachedAdminAuth = null;
  }

  return { adminDb: cachedAdminDb, adminAuth: cachedAdminAuth };
}

// Cached Google public certificates for pure-Node RS256 ID token verification fallback
const certCache: Record<string, { certs: Record<string, string>; expiresAt: number }> = {};

async function fetchGooglePublicCerts(url: string): Promise<Record<string, string>> {
  const cached = certCache[url];
  if (cached && cached.expiresAt > Date.now()) {
    return cached.certs;
  }
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to fetch public certificates (${resp.status})`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;
  const certs = (await resp.json()) as Record<string, string>;
  certCache[url] = { certs, expiresAt: Date.now() + ttlMs };
  return certs;
}

async function verifyIdTokenWithFallback(idToken: string): Promise<{
  uid: string;
  email: string;
  email_verified: boolean;
  name?: string;
  picture?: string;
  firebase?: { sign_in_provider?: string };
} | null> {
  if (!idToken) return null;

  const { adminAuth } = await getAdminServices();
  if (adminAuth) {
    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      return {
        uid: decoded.uid,
        email: (decoded.email || '').toLowerCase(),
        email_verified: Boolean(decoded.email_verified),
        name: decoded.name,
        picture: decoded.picture,
        firebase: decoded.firebase,
      };
    } catch {
      // Fall through to pure-Node certificate verification
    }
  }

  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (header?.alg !== 'RS256' || !header?.kid) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 60) return null;
    if (typeof payload.iat === 'number' && payload.iat > nowSec + 300) return null;

    const expectedFirebaseIss = `https://securetoken.google.com/${firebaseConfig.projectId}`;
    const isFirebaseJwt =
      payload.iss === expectedFirebaseIss && payload.aud === firebaseConfig.projectId && typeof payload.sub === 'string' && payload.sub.length > 0;
    const isGoogleOAuthJwt =
      (payload.iss === 'https://accounts.google.com' || payload.iss === 'accounts.google.com') &&
      firebaseConfig.oAuthClientId &&
      payload.aud === firebaseConfig.oAuthClientId &&
      typeof payload.sub === 'string';

    if (!isFirebaseJwt && !isGoogleOAuthJwt) return null;

    const certUrl = isFirebaseJwt
      ? 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
      : 'https://www.googleapis.com/oauth2/v1/certs';
    const certs = await fetchGooglePublicCerts(certUrl);
    const pem = certs[header.kid];
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const isValid = verifier.verify(pem, Buffer.from(sigB64, 'base64url'));
    if (!isValid) return null;

    return {
      uid: payload.user_id || payload.sub,
      email: String(payload.email || '').toLowerCase(),
      email_verified: Boolean(payload.email_verified),
      name: payload.name,
      picture: payload.picture,
      firebase: payload.firebase || { sign_in_provider: isGoogleOAuthJwt ? 'google.com' : undefined },
    };
  } catch {
    return null;
  }
}

// Encryption key for server-side encrypted vaults + deterministic fallback session signing key
const KEY_MATERIAL =
  process.env.SMTP_ENCRYPTION_KEY ||
  process.env.SESSION_SECRET ||
  `${firebaseConfig.projectId}:${firebaseConfig.appId || 'eventform'}:forgex-network-v1`;

const AES_KEY = crypto.createHash('sha256').update(KEY_MATERIAL).digest();
const HMAC_SECRET = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(`hmac:${process.env.SESSION_SECRET}`).digest()
  : crypto.createHash('sha256').update(`hmac:${KEY_MATERIAL}`).digest();

const serverStore = new ServerStoreManager(AES_KEY);

export function encryptSecret(plainText: string): string {
  if (!plainText) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', AES_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(cipherText: string): string {
  if (!cipherText || !cipherText.includes(':')) return '';
  const parts = cipherText.split(':');
  if (parts.length !== 3) return '';
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encrypted = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', AES_KEY, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

interface StoredSmtpRecord {
  ownerId: string;
  host: string;
  port: number;
  user: string;
  passEncrypted: string;
  fromName: string;
  fromEmail: string;
  enabled: boolean;
  updatedAt: string;
}

const VAULT_FILE_CANDIDATES = [
  path.resolve(process.cwd(), '.forgex_smtp_vault.json'),
  '/tmp/forgex_smtp_vault.json',
];

const memorySmtpVault = new Map<string, StoredSmtpRecord>();

function loadVaultFromDisk(): void {
  for (const filePath of VAULT_FILE_CANDIDATES) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, StoredSmtpRecord>;
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v === 'object') {
            memorySmtpVault.set(k, v);
          }
        }
        break;
      }
    } catch {
      // ignore disk read errors
    }
  }
}

function persistVaultToDisk(): void {
  const payload = JSON.stringify(Object.fromEntries(memorySmtpVault.entries()), null, 2);
  for (const filePath of VAULT_FILE_CANDIDATES) {
    try {
      fs.writeFileSync(filePath, payload, { mode: 0o600 });
      return;
    } catch {
      // try next path (/tmp on serverless)
    }
  }
}

loadVaultFromDisk();

function normalizeSmtpPassword(host: string, rawPass: string): string {
  const trimmed = (rawPass || '').trim();
  if (!trimmed || trimmed === '********') return '';
  // Google 16-character App Passwords are displayed in 4-character groups with spaces
  if (/gmail\.com|googlemail\.com/i.test(host)) {
    return trimmed.replace(/\s+/g, '');
  }
  return trimmed;
}

function getSmtpFirestoreDocUrl(ownerId: string): string {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents/smtp_configs/${encodeURIComponent(ownerId)}`;
}

async function readSmtpViaCallerToken(ownerId: string, firebaseIdToken: string): Promise<StoredSmtpRecord | null> {
  if (!firebaseIdToken || !ownerId) return null;
  try {
    const resp = await fetch(getSmtpFirestoreDocUrl(ownerId), {
      headers: { Authorization: `Bearer ${firebaseIdToken}` },
      signal: AbortSignal.timeout(3500),
    });
    if (!resp.ok) return null;
    const docJson = (await resp.json()) as { fields?: Record<string, any> };
    const f = docJson?.fields;
    if (!f) return null;
    return {
      ownerId,
      host: f.host?.stringValue || 'smtp.gmail.com',
      port: Number(f.port?.integerValue ?? f.port?.doubleValue ?? 587),
      user: (f.user?.stringValue || '').trim(),
      passEncrypted: f.passEncrypted?.stringValue || '',
      fromName: f.fromName?.stringValue || 'Event Notifications',
      fromEmail: (f.fromEmail?.stringValue || f.user?.stringValue || '').trim(),
      enabled: f.enabled?.booleanValue ?? true,
      updatedAt: f.updatedAt?.stringValue || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function writeSmtpViaCallerToken(record: StoredSmtpRecord, firebaseIdToken: string): Promise<boolean> {
  if (!firebaseIdToken || !record.ownerId) return false;
  try {
    const resp = await fetch(getSmtpFirestoreDocUrl(record.ownerId), {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firebaseIdToken}`,
      },
      body: JSON.stringify({
        fields: {
          ownerId: { stringValue: record.ownerId },
          host: { stringValue: record.host },
          port: { integerValue: String(Math.round(Number(record.port) || 587)) },
          user: { stringValue: record.user },
          passEncrypted: { stringValue: record.passEncrypted || '' },
          fromName: { stringValue: record.fromName },
          fromEmail: { stringValue: record.fromEmail },
          enabled: { booleanValue: Boolean(record.enabled) },
          hasPassword: { booleanValue: Boolean(record.passEncrypted) },
          updatedAt: { stringValue: record.updatedAt },
        },
      }),
      signal: AbortSignal.timeout(3500),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function getOwnerSmtpRecord(ownerId: string, firebaseIdToken?: string): Promise<StoredSmtpRecord | null> {
  const cleanOwnerId = (ownerId || 'admin-1').trim();
  const cached = memorySmtpVault.get(cleanOwnerId);

  const { adminDb } = await getAdminServices();
  if (adminDb) {
    try {
      const snap = await adminDb.collection('smtp_configs').doc(cleanOwnerId).get();
      if (snap.exists) {
        const data = snap.data() as StoredSmtpRecord;
        const record: StoredSmtpRecord = {
          ownerId: cleanOwnerId,
          host: data.host || 'smtp.gmail.com',
          port: Number(data.port) || 587,
          user: (data.user || '').trim(),
          passEncrypted: data.passEncrypted || cached?.passEncrypted || '',
          fromName: data.fromName || 'Event Notifications',
          fromEmail: (data.fromEmail || data.user || '').trim(),
          enabled: data.enabled ?? true,
          updatedAt: data.updatedAt || new Date().toISOString(),
        };
        if (record.passEncrypted || record.user) {
          memorySmtpVault.set(cleanOwnerId, record);
          persistVaultToDisk();
          return record;
        }
      }
    } catch {
      // IAM may restrict server Firestore on Starter Tier; fall back to caller token / local vault
    }
  }

  if (cached && cached.passEncrypted) return cached;

  if (firebaseIdToken) {
    const restRecord = await readSmtpViaCallerToken(cleanOwnerId, firebaseIdToken);
    if (restRecord && (restRecord.passEncrypted || restRecord.user)) {
      const mergedRest: StoredSmtpRecord = {
        ...restRecord,
        passEncrypted: restRecord.passEncrypted || cached?.passEncrypted || '',
      };
      memorySmtpVault.set(cleanOwnerId, mergedRest);
      persistVaultToDisk();
      return mergedRest;
    }
  }

  if (cached) return cached;

  // Platform-level ENV fallback ONLY for the universal platform owner ('admin-1')
  if (cleanOwnerId === 'admin-1' && process.env.SMTP_USER && process.env.SMTP_PASS) {
    const host = process.env.SMTP_HOST || 'smtp.gmail.com';
    return {
      ownerId: 'admin-1',
      host,
      port: Number(process.env.SMTP_PORT || 587),
      user: process.env.SMTP_USER.trim(),
      passEncrypted: encryptSecret(normalizeSmtpPassword(host, process.env.SMTP_PASS)),
      fromName: (process.env.SMTP_FROM_NAME || 'Event Notifications').trim(),
      fromEmail: (process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER).trim(),
      enabled: true,
      updatedAt: new Date().toISOString(),
    };
  }

  return null;
}

async function saveOwnerSmtpRecord(
  ownerId: string,
  input: {
    host?: string;
    port?: number;
    user?: string;
    pass?: string;
    fromName?: string;
    fromEmail?: string;
    enabled?: boolean;
  },
  firebaseIdToken?: string
): Promise<StoredSmtpRecord> {
  const cleanOwnerId = ownerId.trim();
  const existing = await getOwnerSmtpRecord(cleanOwnerId, firebaseIdToken);
  const resolvedHost = String(input.host || existing?.host || 'smtp.gmail.com').trim() || 'smtp.gmail.com';
  const rawIncomingPass = typeof input.pass === 'string' ? input.pass : '';
  const normalizedIncomingPass = normalizeSmtpPassword(resolvedHost, rawIncomingPass);
  const shouldKeepExistingPass = !normalizedIncomingPass;

  const passEncrypted = shouldKeepExistingPass
    ? existing?.passEncrypted || ''
    : encryptSecret(normalizedIncomingPass);

  const parsedPort = Number(input.port ?? existing?.port ?? 587);
  const resolvedPort = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
  const resolvedUser = String(input.user !== undefined ? input.user : existing?.user || '').trim();

  const record: StoredSmtpRecord = {
    ownerId: cleanOwnerId,
    host: resolvedHost,
    port: resolvedPort,
    user: resolvedUser,
    passEncrypted,
    fromName: String(input.fromName || existing?.fromName || 'Event Notifications').trim() || 'Event Notifications',
    fromEmail: String(input.fromEmail || resolvedUser || existing?.fromEmail || existing?.user || '').trim(),
    enabled: input.enabled ?? existing?.enabled ?? true,
    updatedAt: new Date().toISOString(),
  };

  memorySmtpVault.set(cleanOwnerId, record);
  persistVaultToDisk();

  let savedToFirestore = false;
  const { adminDb } = await getAdminServices();
  if (adminDb) {
    try {
      await adminDb.collection('smtp_configs').doc(cleanOwnerId).set(record, { merge: true });
      savedToFirestore = true;
    } catch {
      // Safe fallback below
    }
  }

  if (!savedToFirestore && firebaseIdToken) {
    await writeSmtpViaCallerToken(record, firebaseIdToken);
  }

  return record;
}

function toPublicSmtpConfig(record: StoredSmtpRecord | null) {
  if (!record) {
    return {
      host: 'smtp.gmail.com',
      port: 587,
      user: '',
      pass: '',
      fromName: 'Event Notifications',
      fromEmail: '',
      enabled: true,
      hasPassword: false,
    };
  }
  return {
    host: record.host,
    port: record.port,
    user: record.user,
    pass: '', // Never send plaintext password to client
    fromName: record.fromName,
    fromEmail: record.fromEmail,
    enabled: record.enabled,
    hasPassword: Boolean(record.passEncrypted),
  };
}

function signAdminSessionToken(): string {
  const payload = {
    role: 'universal_admin',
    email: UNIVERSAL_ADMIN_EMAIL,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', HMAC_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyAdminSessionToken(token: string | undefined): boolean {
  if (!token || !token.includes('.')) return false;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', HMAC_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    return payload.role === 'universal_admin' && typeof payload.exp === 'number' && payload.exp > Date.now();
  } catch {
    return false;
  }
}

function signUserSessionToken(user: { uid: string; email: string; role: string }): string {
  const payload = {
    uid: user.uid,
    email: user.email,
    role: user.role,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', HMAC_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyUserSessionToken(token: string | undefined): { uid: string; email: string; role: string } | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', HMAC_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (typeof payload.uid === 'string' && typeof payload.email === 'string' && typeof payload.exp === 'number' && payload.exp > Date.now()) {
      return { uid: payload.uid, email: payload.email, role: payload.role || 'user' };
    }
    return null;
  } catch {
    return null;
  }
}

function parseCookies(req: express.Request): Record<string, string> {
  const header = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx > 0) {
      const key = part.slice(0, eqIdx).trim();
      const val = part.slice(eqIdx + 1).trim();
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function setPartitionedCookie(res: express.Response, name: string, value: string, maxAgeSeconds: number) {
  const serialized = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`;
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [serialized]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, serialized]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), serialized]);
  }
}

function clearPartitionedCookie(res: express.Response, name: string) {
  setPartitionedCookie(res, name, '', 0);
}

function verifyMutationOrigin(req: express.Request): boolean {
  if (req.headers['x-requested-with'] === 'EventForm-Client') return true;
  if (req.headers.authorization || req.headers['x-admin-token']) return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

interface VerifiedCaller {
  uid: string;
  email: string;
  isUniversalAdmin: boolean;
  firebaseIdToken?: string;
}

async function verifyCaller(req: express.Request): Promise<VerifiedCaller | null> {
  const cookies = parseCookies(req);
  const explicitAdminHeader = req.headers['x-admin-token'] as string | undefined;
  if (verifyAdminSessionToken(explicitAdminHeader)) {
    return {
      uid: 'admin-1',
      email: UNIVERSAL_ADMIN_EMAIL,
      isUniversalAdmin: true,
    };
  }

  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      // Check server-issued user session token first
      const verifiedUser = verifyUserSessionToken(token);
      if (verifiedUser) {
        const stored = serverStore.platformData.users[verifiedUser.uid];
        if (stored?.status === 'suspended') return null;
        return {
          uid: verifiedUser.uid,
          email: verifiedUser.email,
          isUniversalAdmin: false,
        };
      }
      // Check Firebase / Google ID token (Admin SDK + pure-Node RSA fallback)
      const decoded = await verifyIdTokenWithFallback(token);
      if (decoded) {
        const email = (decoded.email || '').toLowerCase();
        const isUniversalAdmin =
          email === UNIVERSAL_ADMIN_EMAIL.toLowerCase() && decoded.email_verified === true;
        return {
          uid: decoded.uid,
          email: decoded.email || '',
          isUniversalAdmin,
          firebaseIdToken: token,
        };
      }
      // Do not fall back to a stale admin cookie if an explicit Bearer header was invalid
      return null;
    }
  }

  const adminCookie = cookies['ef_admin_session'];
  if (verifyAdminSessionToken(adminCookie)) {
    return {
      uid: 'admin-1',
      email: UNIVERSAL_ADMIN_EMAIL,
      isUniversalAdmin: true,
    };
  }

  const userCookie = cookies['ef_user_session'];
  if (userCookie) {
    const verifiedCookieUser = verifyUserSessionToken(userCookie);
    if (verifiedCookieUser) {
      const stored = serverStore.platformData.users[verifiedCookieUser.uid];
      if (stored?.status === 'suspended') return null;
      return {
        uid: verifiedCookieUser.uid,
        email: verifiedCookieUser.email,
        isUniversalAdmin: false,
      };
    }
  }

  return null;
}

function isAdminPasscodeConfigured(): boolean {
  return Boolean(ENV_ADMIN_PASSCODE || serverStore.adminAuthState.passcodeHash);
}

// Gemini Health Verification Cache
let geminiVerified = false;
let geminiAvailable = false;

async function isGeminiReady(): Promise<boolean> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return false;
  if (geminiVerified) return geminiAvailable;

  try {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    const testPromise = ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
    });
    const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 1500));
    await Promise.race([testPromise, timeoutPromise]);
    geminiAvailable = true;
  } catch {
    geminiAvailable = false;
  } finally {
    geminiVerified = true;
  }
  return geminiAvailable;
}

function answerFromKnowledgeBase(
  query: string,
  kb: any
): { answer: string; requiresFallback: boolean } {
  const result = answerFromKnowledgeBaseUniversal(query, kb);
  return {
    answer: result.answer,
    requiresFallback: result.requiresFallback,
  };
}

function parseDocumentTextLocally(rawText: string) {
  const text = (rawText || '').trim();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  let overview = '';
  let venueDetails = '';
  let scheduleDetails = '';
  let dressCode = '';
  const sections: Array<{ title: string; content: string }> = [];
  const faqs: Array<{ question: string; answer: string; category: string }> = [];
  const contacts: Array<{ type: string; label: string; value: string; link?: string }> = [];

  const qRegex = /^(?:Question|\d+\.?\s*Question|Q)[:.]?\s*(.+)$/i;
  const aRegex = /^(?:Answer|\d+\.?\s*Answer|A)[:.]?\s*(.+)$/i;

  let currentQ: string | null = null;
  let currentCategory = 'General';
  let currentSectionTitle = '';
  let currentSectionLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/phone|tel|call|whatsapp|contact/i.test(line) && /\+?\d[\d\s-]{7,}/.test(line)) {
      const phoneMatch = line.match(/\+?\d[\d\s-]{7,}/);
      if (phoneMatch) {
        const val = phoneMatch[0].trim();
        const isWa = /whatsapp/i.test(line);
        contacts.push({
          type: isWa ? 'whatsapp' : 'phone',
          label: line.split(':')[0] || (isWa ? 'WhatsApp Line' : 'Phone Desk'),
          value: val,
          link: isWa ? `https://wa.me/${val.replace(/[^0-9]/g, '')}` : `tel:${val.replace(/[^0-9+]/g, '')}`,
        });
      }
    }

    if (/email|mail/i.test(line) && /[\w.-]+@[\w.-]+\.\w+/.test(line)) {
      const emailMatch = line.match(/[\w.-]+@[\w.-]+\.\w+/);
      if (emailMatch) {
        const email = emailMatch[0].trim();
        contacts.push({
          type: 'email',
          label: line.split(':')[0] || 'Official Email',
          value: email,
          link: `mailto:${email}`,
        });
      }
    }

    const qMatch = line.match(qRegex);
    if (qMatch) {
      currentQ = qMatch[1].trim();
      continue;
    }

    const aMatch = line.match(aRegex);
    if (aMatch && currentQ) {
      let answerText = aMatch[1].trim();
      while (i + 1 < lines.length && !lines[i + 1].match(qRegex) && !lines[i + 1].match(/^[0-9]+\.\s+[A-Z]/)) {
        i++;
        answerText += ' ' + lines[i];
      }
      faqs.push({
        question: currentQ,
        answer: answerText,
        category: currentCategory,
      });
      currentQ = null;
      continue;
    }

    const headingMatch = line.match(/^(?:[0-9]+\.\s*)?([A-Z\s&/–-]{4,})$/);
    if (headingMatch && line.length < 60) {
      if (currentSectionTitle && currentSectionLines.length > 0) {
        sections.push({
          title: currentSectionTitle,
          content: currentSectionLines.join('\n\n'),
        });
        currentSectionLines = [];
      }
      currentSectionTitle = line.replace(/^[0-9]+\.\s*/, '').trim();

      if (/venue|location|address/i.test(currentSectionTitle)) currentCategory = 'Venue';
      else if (/date|time|schedule/i.test(currentSectionTitle)) currentCategory = 'Schedule';
      else if (/theme|overview|about/i.test(currentSectionTitle)) currentCategory = 'General';
      else if (/dress|attire/i.test(currentSectionTitle)) currentCategory = 'Attire';
      else currentCategory = currentSectionTitle;
      continue;
    }

    if (/^Venue[:.]/i.test(line)) {
      venueDetails = (venueDetails ? venueDetails + '\n' : '') + line.replace(/^Venue[:.]\s*/i, '').trim();
    } else if (/^Date[:.]/i.test(line) || /^Time[:.]/i.test(line)) {
      scheduleDetails = (scheduleDetails ? scheduleDetails + '\n' : '') + line;
    } else if (/^Theme[:.]/i.test(line) || /^Theme\s*is/i.test(line)) {
      overview = (overview ? overview + '\n' : '') + line;
    } else if (/^Dress\s*Code[:.]/i.test(line)) {
      dressCode = line.replace(/^Dress\s*Code[:.]\s*/i, '').trim();
    } else {
      currentSectionLines.push(line);
    }
  }

  if (currentSectionTitle && currentSectionLines.length > 0) {
    sections.push({
      title: currentSectionTitle,
      content: currentSectionLines.join('\n\n'),
    });
  }

  if (!overview && sections.length > 0) {
    overview = sections[0].content.substring(0, 400);
  }
  if (!venueDetails) {
    const vSec = sections.find((s) => /venue|direction|location/i.test(s.title));
    if (vSec) venueDetails = vSec.content;
  }
  if (!scheduleDetails) {
    const sSec = sections.find((s) => /date|time|schedule/i.test(s.title));
    if (sSec) scheduleDetails = sSec.content;
  }
  if (!dressCode) {
    const dSec = sections.find((s) => /dress|attire/i.test(s.title));
    if (dSec) dressCode = dSec.content;
  }

  return {
    overview: overview || text.substring(0, 400),
    venueDetails: venueDetails || 'See event guide for full venue details.',
    scheduleDetails: scheduleDetails || 'See event guide for schedule breakdown.',
    dressCode: dressCode || 'Modest & respectful attire recommended.',
    sections,
    faqs,
    contacts,
  };
}

const ipMap: Record<string, { count: number; resetTime: number }> = {};
function adminRateLimit(req: express.Request, res: express.Response, next: express.NextFunction) {
  const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  if (!ipMap[ip] || now > ipMap[ip].resetTime) {
    ipMap[ip] = { count: 1, resetTime: now + 60000 };
  } else {
    ipMap[ip].count++;
  }
  if (ipMap[ip].count > 40) {
    return res.status(429).json({ success: false, message: 'Rate limit exceeded. Please try again in a minute.' });
  }
  next();
}

async function sendRecoveryEmail(token: string, req: express.Request) {
  const hostHeader = req.headers.host || 'localhost:3000';
  const protocol = req.headers['x-forwarded-proto'] || 'http';
  const origin = req.headers.origin || `${protocol}://${hostHeader}`;
  const recoveryLink = `${origin}/admin?recovery_token=${token}`;

  const smtpRecord = await getOwnerSmtpRecord('admin-1');
  const pass = smtpRecord ? decryptSecret(smtpRecord.passEncrypted) : '';
  if (!smtpRecord?.user || !pass) {
    console.warn('[SECURITY] Recovery email skipped because admin SMTP is not configured.');
    return;
  }

  const transporter = nodemailer.createTransport({
    host: smtpRecord.host || 'smtp.gmail.com',
    port: Number(smtpRecord.port) || 587,
    secure: Number(smtpRecord.port) === 465,
    auth: { user: smtpRecord.user, pass },
    tls: { rejectUnauthorized: false },
    connectionTimeout: 10000,
  });

  const subject = '[URGENT] Security Alert: Admin Account Suspended & Recovery Link';
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #cbd5e1; border-radius: 12px; background: #ffffff;">
      <div style="background: #dc2626; color: #ffffff; padding: 16px 24px; border-radius: 8px 8px 0 0; font-weight: bold; font-size: 18px;">
        Administrator Security Alert
      </div>
      <div style="padding: 24px;">
        <h2 style="color: #0f172a; font-size: 20px; margin-top: 0;">Universal Admin Access Suspended</h2>
        <p style="color: #334155; line-height: 1.6;">
          Your universal administrator login for <strong>EventForm • Powered by Forgex Network</strong> was suspended following <strong>4 cumulative incorrect passcode attempts</strong>.
        </p>
        <div style="margin: 28px 0; text-align: center;">
          <a href="${recoveryLink}" style="background-color: #4f46e5; color: #ffffff; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 15px; display: inline-block;">
            Restore Admin Account Access
          </a>
        </div>
        <p style="color: #64748b; font-size: 13px;">Single-use recovery token (valid 15 minutes): <strong>${token}</strong></p>
      </div>
    </div>
  `;

  await transporter.sendMail({
    from: `"${smtpRecord.fromName || 'Event Security Operations'}" <${smtpRecord.fromEmail || smtpRecord.user}>`,
    to: UNIVERSAL_ADMIN_EMAIL,
    subject,
    html,
  });
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // Serve /__/firebase/init.json locally so same-origin Firebase auth helpers never hit a 404
  app.get('/__/firebase/init.json', (req, res) => {
    const hostHeader = ((req.headers['x-forwarded-host'] as string) || req.headers.host || '').split(',')[0].trim();
    return res.status(200).json({
      apiKey: firebaseConfig.apiKey || '',
      authDomain: hostHeader || firebaseConfig.authDomain || `${firebaseConfig.projectId}.firebaseapp.com`,
      databaseURL: '',
      projectId: firebaseConfig.projectId,
      storageBucket: firebaseConfig.storageBucket || `${firebaseConfig.projectId}.firebasestorage.app`,
      messagingSenderId: firebaseConfig.messagingSenderId || '',
      appId: firebaseConfig.appId || '',
    });
  });

  // Same-Origin Firebase Auth & Hosting Helper Proxy (/__/auth/* and /__/firebase/*)
  // Resolves third-party storage partitioning and iframe popup/redirect failures across Chrome, Safari, and tablets.
  const firebaseAuthOrigin = `https://${firebaseConfig.projectId}.firebaseapp.com`;
  app.use(['/__/auth', '/__/firebase'], express.raw({ type: '*/*', limit: '2mb' }), async (req, res) => {
    try {
      const targetPath = req.originalUrl || '';
      if (!targetPath.startsWith('/__/auth') && !targetPath.startsWith('/__/firebase')) {
        return res.status(400).send('Invalid auth proxy path.');
      }

      const upstreamUrl = new URL(targetPath, firebaseAuthOrigin);
      const forwardHeaders: Record<string, string> = {};
      for (const h of ['accept', 'accept-language', 'content-type', 'cookie', 'user-agent']) {
        const val = req.headers[h];
        if (typeof val === 'string' && val) {
          forwardHeaders[h] = val;
        }
      }

      const method = req.method.toUpperCase();
      const hasBody = method !== 'GET' && method !== 'HEAD' && Buffer.isBuffer(req.body) && req.body.length > 0;
      const upstreamRes = await fetch(upstreamUrl.toString(), {
        method,
        headers: forwardHeaders,
        body: hasBody ? req.body : undefined,
        redirect: 'manual',
      });

      const hostHeader = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
      const protoHeader = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
      const selfOrigin = hostHeader ? `${protoHeader.split(',')[0].trim()}://${hostHeader.split(',')[0].trim()}` : '';

      const location = upstreamRes.headers.get('location');
      if (location) {
        const rewrittenLocation =
          selfOrigin && location.startsWith(`${firebaseAuthOrigin}/__/`)
            ? `${selfOrigin}${location.slice(firebaseAuthOrigin.length)}`
            : location;
        res.setHeader('Location', rewrittenLocation);
      }

      const contentType = upstreamRes.headers.get('content-type');
      if (contentType) res.setHeader('Content-Type', contentType);
      const cacheControl = upstreamRes.headers.get('cache-control');
      if (cacheControl) res.setHeader('Cache-Control', cacheControl);

      const getSetCookieFn = (upstreamRes.headers as any).getSetCookie;
      const setCookies: string[] = typeof getSetCookieFn === 'function' ? getSetCookieFn.call(upstreamRes.headers) : [];
      if (setCookies.length > 0) {
        const rewrittenCookies = setCookies.map((c) => {
          let cleaned = c.replace(/;\s*Domain=[^;]+/gi, '');
          if (protoHeader.includes('https')) {
            if (!/;\s*SameSite=/i.test(cleaned)) cleaned += '; SameSite=None';
            if (!/;\s*Secure/i.test(cleaned)) cleaned += '; Secure';
            if (!/;\s*Partitioned/i.test(cleaned)) cleaned += '; Partitioned';
          }
          return cleaned;
        });
        res.setHeader('Set-Cookie', rewrittenCookies);
      }

      const arrayBuf = await upstreamRes.arrayBuffer();
      return res.status(upstreamRes.status).send(Buffer.from(arrayBuf));
    } catch (proxyErr) {
      console.error('Firebase same-origin auth proxy error:', proxyErr);
      return res.status(502).send('Authentication helper proxy unavailable.');
    }
  });

  app.use(express.json({ limit: '5mb' }));

  // 1. Private-Link Event Help Desk AI Endpoint
  app.post('/api/helpdesk/chat', async (req, res) => {
    try {
      const { userMessage, knowledgeBase, chatHistory } = req.body;

      if (!userMessage || typeof userMessage !== 'string' || !userMessage.trim()) {
        return res.status(400).json({ success: false, error: 'User message is required.' });
      }
      if (!knowledgeBase || !knowledgeBase.eventTitle) {
        return res.status(400).json({ success: false, error: 'Knowledge base context is required.' });
      }

      const useGemini = await isGeminiReady();

      if (useGemini) {
        try {
          const { GoogleGenAI } = await import('@google/genai');
          const apiKey = process.env.GEMINI_API_KEY || '';
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });

          const sectionsText = Array.isArray(knowledgeBase.sections) && knowledgeBase.sections.length > 0
            ? knowledgeBase.sections.map((s: any) => `### SECTION: ${s.title}\n${s.content}`).join('\n\n')
            : '';

          const faqsListText = Array.isArray(knowledgeBase.faqs) && knowledgeBase.faqs.length > 0
            ? knowledgeBase.faqs.map((f: any, i: number) => `${i + 1}. [Category: ${f.category || 'General'}]\n   Q: ${f.question}\n   A: ${f.answer}`).join('\n\n')
            : 'No custom FAQs listed.';

          const contactsListText = Array.isArray(knowledgeBase.contacts) && knowledgeBase.contacts.length > 0
            ? knowledgeBase.contacts.map((c: any) => `- ${c.label || c.type}: ${c.value}`).join('\n')
            : `Phone: ${knowledgeBase.contactPhone || 'N/A'}, Email: ${knowledgeBase.contactEmail || 'N/A'}`;

          const systemInstruction = `OFFICIAL AI EVENT CONCIERGE FOR "${knowledgeBase.eventTitle}"
Communicate naturally, politely, and accurately based strictly on the provided event knowledge base.

EVENT DETAILS:
Event Name: ${knowledgeBase.eventTitle}
Overview: ${knowledgeBase.overview || 'See FAQs'}
Venue Details: ${knowledgeBase.venueDetails || 'Provided upon registration'}
Schedule Details: ${knowledgeBase.scheduleDetails || 'Check official event schedule'}
Dress Code: ${knowledgeBase.dressCode || 'Standard event attire'}
${knowledgeBase.eventSlug ? `Registration Link: ${req.headers.origin || ''}/#f=${knowledgeBase.eventSlug}` : ''}

${sectionsText ? `SECTIONS:\n${sectionsText}\n` : ''}
FAQS:
${faqsListText}

CONTACTS:
${contactsListText}

If the question is outside this knowledge base, respond politely and include [FALLBACK_REQUIRED].`;

          const contents: any[] = [];
          if (Array.isArray(chatHistory) && chatHistory.length > 0) {
            for (const msg of chatHistory.slice(-8)) {
              if (msg.text) {
                contents.push({
                  role: msg.sender === 'user' ? 'user' : 'model',
                  parts: [{ text: msg.text }],
                });
              }
            }
          }
          contents.push({ role: 'user', parts: [{ text: userMessage.trim() }] });

          const geminiPromise = ai.models.generateContent({
            model: 'gemini-3.8-flash',
            contents,
            config: { systemInstruction },
          });
          const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('AI generation timeout')), 3000));
          const response: any = await Promise.race([geminiPromise, timeoutPromise]);

          const fullText = response.text || '';
          const requiresFallback = fullText.includes('[FALLBACK_REQUIRED]');
          const cleanAnswer = fullText.replace(/\[FALLBACK_REQUIRED\]/g, '').trim();

          return res.status(200).json({
            success: true,
            answer: cleanAnswer || "I don't have that specific detail right now.",
            requiresFallback,
            fallbackDetails: {
              message: knowledgeBase.fallbackMessage || 'For further assistance, contact our event support team:',
              contacts: knowledgeBase.contacts || [],
              contactPhone: knowledgeBase.contactPhone,
              contactEmail: knowledgeBase.contactEmail,
              whatsappLink: knowledgeBase.whatsappLink,
              socialLink: knowledgeBase.socialLink,
              fallbackLink: knowledgeBase.fallbackLink,
            },
          });
        } catch {
          // fall back to instant grounded engine
        }
      }

      const localResult = answerFromKnowledgeBase(userMessage, knowledgeBase);

      const { adminDb } = await getAdminServices();
      if (adminDb && knowledgeBase.eventId) {
        try {
          const intId = `int-${Date.now()}`;
          await adminDb.collection('helpdesk_analytics').doc(knowledgeBase.eventId).collection('interactions').doc(intId).set({
            id: intId,
            ownerId: knowledgeBase.ownerId || 'admin-1',
            question: userMessage,
            answer: localResult.answer,
            timestamp: new Date().toISOString(),
          });
        } catch {
          // non-fatal
        }
      }

      return res.status(200).json({
        success: true,
        answer: localResult.answer,
        requiresFallback: localResult.requiresFallback,
        fallbackDetails: {
          message: knowledgeBase.fallbackMessage || 'For further assistance, our event support team is available below:',
          contacts: knowledgeBase.contacts || [],
          contactPhone: knowledgeBase.contactPhone,
          contactEmail: knowledgeBase.contactEmail,
          whatsappLink: knowledgeBase.whatsappLink,
          socialLink: knowledgeBase.socialLink,
          fallbackLink: knowledgeBase.fallbackLink,
        },
      });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e?.message || 'Chat error' });
    }
  });

  // 2. Bulk Knowledge Base Document Parser Endpoint
  app.post('/api/helpdesk/parse-kb', async (req, res) => {
    try {
      const { rawText, eventTitle } = req.body;
      if (!rawText || typeof rawText !== 'string' || !rawText.trim()) {
        return res.status(400).json({ success: false, error: 'Raw text document content is required.' });
      }

      const useGemini = await isGeminiReady();
      if (useGemini) {
        try {
          const { GoogleGenAI } = await import('@google/genai');
          const apiKey = process.env.GEMINI_API_KEY || '';
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          const prompt = `Analyze and structure the following raw document text for "${eventTitle || 'Event'}". Return valid JSON with overview, venueDetails, scheduleDetails, dressCode, sections, faqs, contacts.\n\nDOCUMENT TEXT:\n${rawText.trim()}`;
          const parsePromise = ai.models.generateContent({
            model: 'gemini-3.8-flash',
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            config: { responseMimeType: 'application/json' },
          });
          const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('AI parser timeout')), 3000));
          const response: any = await Promise.race([parsePromise, timeoutPromise]);
          const parsedData = JSON.parse(response.text || '{}');
          return res.status(200).json({ success: true, data: parsedData });
        } catch {
          // fallback to local parser
        }
      }

      const parsedData = parseDocumentTextLocally(rawText);
      return res.status(200).json({ success: true, data: parsedData });
    } catch (parseErr: any) {
      return res.status(500).json({ success: false, error: parseErr?.message || 'Failed to process document text.' });
    }
  });

  // 3. Hardened Admin Security Endpoints (/admin universal access gateway)
  app.get('/api/admin/status', adminRateLimit, (_req, res) => {
    const state = serverStore.adminAuthState;
    if (state.isSuspended || state.lockoutUntil || state.failedAttempts > 0) {
      state.isSuspended = false;
      state.lockoutUntil = null;
      state.failedAttempts = 0;
      serverStore.persistAdminAuthState();
    }

    return res.status(200).json({
      success: true,
      needsBootstrap: !isAdminPasscodeConfigured(),
      hasCustomPasscode: Boolean(state.passcodeHash),
      failedAttempts: 0,
      isLocked: false,
      lockoutRemainingMs: 0,
      isSuspended: false,
      message: 'Admin App Lock ready',
    });
  });

  app.get('/api/admin/session', async (req, res) => {
    const caller = await verifyCaller(req);
    if (caller?.isUniversalAdmin) {
      return res.status(200).json({
        success: true,
        authenticated: true,
        email: UNIVERSAL_ADMIN_EMAIL,
      });
    }
    return res.status(200).json({
      success: true,
      authenticated: false,
    });
  });

  app.post('/api/admin/bootstrap', adminRateLimit, (req, res) => {
    if (isAdminPasscodeConfigured()) {
      return res.status(409).json({
        success: false,
        message: 'Universal Administrator passcode has already been initialized.',
      });
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 8 || passcode.length > 128) {
      return res.status(400).json({
        success: false,
        message: 'Please choose an administrator passcode between 8 and 128 characters.',
      });
    }

    const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || 'unknown';
    serverStore.adminAuthState.passcodeHash = hashSecretScrypt(passcode);
    serverStore.adminAuthState.passcodeEncrypted = encryptSecret(passcode);
    serverStore.adminAuthState.customPasscodeUpdated = true;
    serverStore.adminAuthState.failedAttempts = 0;
    serverStore.adminAuthState.lockoutUntil = null;
    serverStore.adminAuthState.isSuspended = false;
    serverStore.adminAuthState.logs.unshift({
      timestamp: new Date().toISOString(),
      event: 'ADMIN_BOOTSTRAP_CLAIMED',
      ip,
    });
    serverStore.persistAdminAuthState();

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: 'admin-1',
      actorEmail: UNIVERSAL_ADMIN_EMAIL,
      actorName: 'Universal Administrator',
      action: 'ADMIN_BOOTSTRAP',
      category: 'security',
      details: 'Universal Administrator credential initialized and locked with scrypt hashing.',
    });

    const adminToken = signAdminSessionToken();
    setPartitionedCookie(res, 'ef_admin_session', adminToken, 12 * 60 * 60);
    return res.status(200).json({
      success: true,
      adminToken,
      message: 'Administrator credential set and session unlocked.',
    });
  });

  app.post('/api/admin/login', adminRateLimit, async (req, res) => {
    const passcode =
      typeof req.body?.passcode === 'string'
        ? req.body.passcode.replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
        : '';
    const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || 'unknown';
    const state = serverStore.adminAuthState;

    if (!isAdminPasscodeConfigured()) {
      return res.status(400).json({
        success: false,
        needsBootstrap: true,
        message: 'Universal Administrator passcode has not been initialized yet.',
      });
    }

    // Clear any legacy lockout/suspension flags so App Lock stays unlockable with the valid passcode
    if (state.isSuspended || state.lockoutUntil) {
      state.isSuspended = false;
      state.lockoutUntil = null;
    }

    const matchesScrypt = state.passcodeHash ? verifySecretScrypt(passcode, state.passcodeHash) : false;
    const matchesInitial = !state.customPasscodeUpdated && verifySecretScrypt(passcode, INITIAL_ADMIN_PASSCODE_HASH);
    const matchesEnv = Boolean(
      !state.customPasscodeUpdated &&
        ENV_ADMIN_PASSCODE &&
        timingSafeEqualString(passcode, ENV_ADMIN_PASSCODE)
    );
    const isValidPasscode = matchesScrypt || matchesInitial || matchesEnv;

    if (isValidPasscode) {
      state.failedAttempts = 0;
      state.lockoutUntil = null;
      state.isSuspended = false;
      state.recoveryTokenHash = null;
      state.recoveryTokenExpires = null;
      state.passcodeEncrypted = encryptSecret(passcode);
      state.logs.unshift({ timestamp: new Date().toISOString(), event: 'APP_LOCK_UNLOCKED', ip });
      serverStore.persistAdminAuthState();

      serverStore.recordActivity({
        ownerId: 'admin-1',
        actorUid: 'admin-1',
        actorEmail: UNIVERSAL_ADMIN_EMAIL,
        actorName: 'Universal Administrator',
        action: 'ADMIN_SIGNIN',
        category: 'security',
        details: 'Universal Administrator App Lock unlocked.',
      });

      const adminToken = signAdminSessionToken();
      setPartitionedCookie(res, 'ef_admin_session', adminToken, 12 * 60 * 60);
      return res.status(200).json({
        success: true,
        adminToken,
        message: 'Admin App Lock unlocked.',
      });
    }

    state.failedAttempts += 1;
    state.logs.unshift({ timestamp: new Date().toISOString(), event: 'APP_LOCK_INCORRECT', ip });
    serverStore.persistAdminAuthState();

    return res.status(401).json({
      success: false,
      status: 'incorrect',
      message: 'Incorrect passcode. Please try again.',
    });
  });

  app.post('/api/admin/logout', (req, res) => {
    if (!verifyMutationOrigin(req)) {
      return res.status(403).json({ success: false, message: 'Invalid request origin.' });
    }
    clearPartitionedCookie(res, 'ef_admin_session');
    return res.status(200).json({ success: true });
  });

  app.get('/api/admin/passcode', adminRateLimit, async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Only an authenticated Universal Administrator can view the gateway passcode.',
      });
    }
    const state = serverStore.adminAuthState;
    let currentPasscode: string | null = null;
    if (state.passcodeEncrypted) {
      const dec = decryptSecret(state.passcodeEncrypted);
      if (dec) currentPasscode = dec;
    }
    if (!currentPasscode && !state.customPasscodeUpdated && ENV_ADMIN_PASSCODE) {
      currentPasscode = ENV_ADMIN_PASSCODE;
    }
    return res.status(200).json({
      success: true,
      hasPasscode: isAdminPasscodeConfigured(),
      currentPasscode,
    });
  });

  app.post('/api/admin/set-passcode', adminRateLimit, async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      return res.status(403).json({ success: false, message: 'Invalid request origin.' });
    }
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Only an authenticated Universal Administrator can change the gateway passcode.',
      });
    }

    const state = serverStore.adminAuthState;
    const currentPasscodeInput =
      typeof req.body?.currentPasscode === 'string'
        ? req.body.currentPasscode.replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
        : '';

    if (currentPasscodeInput) {
      const matchesScrypt = state.passcodeHash ? verifySecretScrypt(currentPasscodeInput, state.passcodeHash) : false;
      const matchesInitial = !state.customPasscodeUpdated && verifySecretScrypt(currentPasscodeInput, INITIAL_ADMIN_PASSCODE_HASH);
      const matchesEnv = Boolean(!state.customPasscodeUpdated && ENV_ADMIN_PASSCODE && timingSafeEqualString(currentPasscodeInput, ENV_ADMIN_PASSCODE));
      if (!matchesScrypt && !matchesInitial && !matchesEnv) {
        return res.status(400).json({
          success: false,
          message: 'Current gateway passcode is incorrect.',
        });
      }
    }

    const passcode =
      typeof req.body?.newPasscode === 'string'
        ? req.body.newPasscode.replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
        : '';
    if (passcode.length < 8 || passcode.length > 128) {
      return res.status(400).json({
        success: false,
        message: 'Passcode must be between 8 and 128 characters long.',
      });
    }

    state.passcodeHash = hashSecretScrypt(passcode);
    state.passcodeEncrypted = encryptSecret(passcode);
    state.customPasscodeUpdated = true;
    state.failedAttempts = 0;
    state.lockoutUntil = null;
    state.isSuspended = false;
    state.recoveryTokenHash = null;
    state.recoveryTokenExpires = null;
    const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || 'unknown';
    state.logs.unshift({ timestamp: new Date().toISOString(), event: 'ADMIN_PASSCODE_UPDATED', ip });
    serverStore.persistAdminAuthState();

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: 'ADMIN_PASSCODE_UPDATED',
      category: 'security',
      details: 'Universal Administrator updated gateway passcode (scrypt hashed).',
    });

    const adminToken = signAdminSessionToken();
    setPartitionedCookie(res, 'ef_admin_session', adminToken, 12 * 60 * 60);

    return res.status(200).json({
      success: true,
      adminToken,
      message: 'Universal Administrator passcode updated securely.',
    });
  });

  app.post('/api/admin/recover', adminRateLimit, (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const now = Date.now();
    const state = serverStore.adminAuthState;

    if (!token || !state.recoveryTokenHash || !timingSafeEqualString(hashTokenSha256(token), state.recoveryTokenHash)) {
      return res.status(400).json({ success: false, message: 'Invalid or expired recovery token.' });
    }
    if (state.recoveryTokenExpires && now > state.recoveryTokenExpires) {
      state.recoveryTokenHash = null;
      serverStore.persistAdminAuthState();
      return res.status(400).json({ success: false, message: 'Recovery token expired (15-minute limit).' });
    }

    state.failedAttempts = 0;
    state.isSuspended = false;
    state.lockoutUntil = null;
    state.recoveryTokenHash = null;
    state.recoveryTokenExpires = null;
    serverStore.persistAdminAuthState();

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: 'admin-1',
      actorEmail: UNIVERSAL_ADMIN_EMAIL,
      actorName: 'Universal Administrator',
      action: 'ADMIN_RECOVERED',
      category: 'security',
      details: 'Universal Administrator access restored via single-use recovery token.',
    });

    return res.status(200).json({
      success: true,
      message: 'Admin account login access restored.',
    });
  });

  // 3.5 Server-Verified User Authentication & Activity Sync (Email + Google)
  app.post('/api/auth/signup', adminRateLimit, (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 160) : '';

    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 254) {
      return res.status(400).json({ success: false, code: 'auth/invalid-email', message: 'Please enter a valid email address.' });
    }
    if (!password || password.length < 6 || password.length > 256) {
      return res.status(400).json({ success: false, code: 'auth/weak-password', message: 'Password must be at least 6 characters long.' });
    }

    const existing = serverStore.findUserByEmail(rawEmail);
    if (existing && existing.hasPassword) {
      return res.status(409).json({
        success: false,
        code: 'auth/email-already-in-use',
        message: 'An account with this email address already exists. Please sign in instead.',
      });
    }

    const uid = existing?.uid || buildDeterministicUid('user', rawEmail);
    const now = new Date().toISOString();
    const isUniversalEmail = rawEmail === UNIVERSAL_ADMIN_EMAIL.toLowerCase();

    const userRecord = serverStore.upsertUser({
      uid,
      email: rawEmail,
      displayName: displayName || rawEmail.split('@')[0],
      organizationName: displayName || 'Forgex Network Workspace',
      status: 'active',
      role: isUniversalEmail ? 'universal_admin' : 'user',
      authProvider: 'email',
      emailVerified: false,
      passwordHash: hashSecretScrypt(password),
      passwordEncrypted: encryptSecret(password),
      hasPassword: true,
      credentialLabel: 'Encrypted Password',
      loginCount: 1,
      lastLoginProvider: 'email',
      createdAt: now,
      lastLogin: now,
      updatedAt: now,
    });

    serverStore.recordActivity({
      ownerId: userRecord.uid,
      actorUid: userRecord.uid,
      actorEmail: userRecord.email,
      actorName: userRecord.displayName || userRecord.email,
      action: 'USER_SIGNUP',
      category: 'auth',
      authProvider: 'email',
      details: `New organizer account created using Email & Password.`,
    });

    const userToken = signUserSessionToken({ uid: userRecord.uid, email: userRecord.email, role: userRecord.role });
    setPartitionedCookie(res, 'ef_user_session', userToken, 24 * 60 * 60);

    return res.status(200).json({
      success: true,
      userToken,
      user: serverStore.sanitizeUser(userRecord),
    });
  });

  app.post('/api/auth/signin', adminRateLimit, (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawEmail || !password) {
      return res.status(400).json({ success: false, code: 'auth/invalid-credential', message: 'Please provide both email and password.' });
    }

    const existing = serverStore.findUserByEmail(rawEmail);
    if (!existing || !existing.passwordHash || !verifySecretScrypt(password, existing.passwordHash)) {
      serverStore.recordActivity({
        actorEmail: rawEmail,
        actorName: rawEmail,
        action: 'USER_SIGNIN_FAILED',
        category: 'security',
        authProvider: 'email',
        details: `Failed email sign-in attempt for ${rawEmail}.`,
      });
      return res.status(401).json({
        success: false,
        code: 'auth/invalid-credential',
        message: 'Invalid email or password. Please verify your credentials.',
      });
    }

    if (existing.status === 'suspended') {
      return res.status(403).json({
        success: false,
        message: 'Your workspace account has been suspended by an administrator.',
      });
    }

    const now = new Date().toISOString();
    const updated = serverStore.upsertUser({
      ...existing,
      passwordEncrypted: existing.passwordEncrypted || encryptSecret(password),
      lastLogin: now,
      lastLoginProvider: 'email',
      loginCount: 1,
      updatedAt: now,
    });

    serverStore.recordActivity({
      ownerId: updated.uid,
      actorUid: updated.uid,
      actorEmail: updated.email,
      actorName: updated.displayName || updated.email,
      action: 'USER_SIGNIN',
      category: 'auth',
      authProvider: 'email',
      details: 'Signed into organizer workspace with Email & Password.',
    });

    const userToken = signUserSessionToken({ uid: updated.uid, email: updated.email, role: updated.role });
    setPartitionedCookie(res, 'ef_user_session', userToken, 24 * 60 * 60);

    return res.status(200).json({
      success: true,
      userToken,
      user: serverStore.sanitizeUser(updated),
    });
  });

  app.post('/api/auth/sync', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookies = parseCookies(req);

    let verifiedUid = '';
    let verifiedEmail = '';
    let verifiedName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 160) : '';
    let photoURL = typeof req.body?.photoURL === 'string' ? req.body.photoURL.slice(0, 1000) : undefined;
    let emailVerified = false;
    let authProvider: 'google' | 'email' = req.body?.provider === 'google' ? 'google' : 'email';

    // 1. Prefer verified Firebase / Google ID Token
    if (bearer) {
      const decoded = await verifyIdTokenWithFallback(bearer);
      if (decoded) {
        verifiedUid = decoded.uid;
        verifiedEmail = (decoded.email || '').toLowerCase();
        verifiedName = verifiedName || decoded.name || verifiedEmail.split('@')[0];
        photoURL = decoded.picture || photoURL;
        emailVerified = Boolean(decoded.email_verified);
        const signInProv = decoded.firebase?.sign_in_provider || '';
        authProvider = signInProv.includes('google') ? 'google' : authProvider;
      }
    }

    // 2. Fallback to server-issued HMAC userToken / HttpOnly cookie
    if (!verifiedUid) {
      const tokenCandidate = bearer || cookies['ef_user_session'];
      const verifiedToken = verifyUserSessionToken(tokenCandidate);
      if (verifiedToken) {
        verifiedUid = verifiedToken.uid;
        verifiedEmail = verifiedToken.email.toLowerCase();
      }
    }

    if (!verifiedUid || !verifiedEmail) {
      return res.status(401).json({ success: false, message: 'Verified authentication token is required.' });
    }

    const existing = serverStore.platformData.users[verifiedUid] || serverStore.findUserByEmail(verifiedEmail);
    const now = new Date().toISOString();
    const isExplicitLogin = Boolean(req.body?.isLoginEvent);
    const isNewAccount = !existing;

    const incomingCredential =
      typeof req.body?.syncCredential === 'string' &&
      req.body.syncCredential.length >= 6 &&
      req.body.syncCredential.length <= 256
        ? req.body.syncCredential
        : '';

    const synced = serverStore.upsertUser({
      uid: verifiedUid,
      email: verifiedEmail,
      displayName: verifiedName || existing?.displayName || verifiedEmail.split('@')[0],
      organizationName:
        (typeof req.body?.organizationName === 'string' && req.body.organizationName.trim().slice(0, 200)) ||
        existing?.organizationName ||
        'Forgex Network Workspace',
      photoURL: photoURL || existing?.photoURL,
      status: existing?.status || 'active',
      role: verifiedEmail === UNIVERSAL_ADMIN_EMAIL.toLowerCase() ? 'universal_admin' : (existing?.role || 'user'),
      authProvider,
      emailVerified,
      ...(incomingCredential
        ? {
            passwordHash: hashSecretScrypt(incomingCredential),
            passwordEncrypted: encryptSecret(incomingCredential),
          }
        : {}),
      hasPassword: Boolean(incomingCredential || existing?.hasPassword || authProvider === 'email'),
      credentialLabel: authProvider === 'google' ? 'Google OAuth 2.0 Verified' : 'Encrypted Password',
      lockEnabled: typeof req.body?.lockEnabled === 'boolean' ? req.body.lockEnabled : existing?.lockEnabled,
      loginCount: isExplicitLogin ? 1 : 0,
      lastLoginProvider: isExplicitLogin ? authProvider : existing?.lastLoginProvider,
      createdAt: existing?.createdAt || now,
      lastLogin: isExplicitLogin ? now : (existing?.lastLogin || now),
      updatedAt: now,
    });

    if (isNewAccount || isExplicitLogin) {
      serverStore.recordActivity({
        ownerId: synced.uid,
        actorUid: synced.uid,
        actorEmail: synced.email,
        actorName: synced.displayName || synced.email,
        action: isNewAccount ? 'USER_SIGNUP' : 'USER_SIGNIN',
        category: 'auth',
        authProvider,
        details: isNewAccount
          ? `New organizer account created via ${authProvider === 'google' ? 'Google / Gmail' : 'Email'}.`
          : `Signed in via ${authProvider === 'google' ? 'Google / Gmail' : 'Email'}.`,
      });
    }

    const userToken = signUserSessionToken({ uid: synced.uid, email: synced.email, role: synced.role });
    setPartitionedCookie(res, 'ef_user_session', userToken, 24 * 60 * 60);

    const smtp = await getOwnerSmtpRecord(synced.uid);
    return res.status(200).json({
      success: true,
      userToken,
      user: serverStore.sanitizeUser(synced, {
        smtpConfigured: Boolean(smtp?.user && smtp?.passEncrypted),
        smtpEmail: smtp?.user || '',
      }),
    });
  });

  app.get('/api/auth/session', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller || caller.isUniversalAdmin) {
      return res.status(200).json({ success: true, authenticated: false });
    }
    const stored = serverStore.platformData.users[caller.uid] || serverStore.findUserByEmail(caller.email);
    if (!stored || stored.status === 'suspended') {
      return res.status(200).json({ success: true, authenticated: false });
    }
    const userToken = signUserSessionToken({ uid: stored.uid, email: stored.email, role: stored.role });
    const smtp = await getOwnerSmtpRecord(stored.uid);
    return res.status(200).json({
      success: true,
      authenticated: true,
      userToken,
      user: serverStore.sanitizeUser(stored, {
        smtpConfigured: Boolean(smtp?.user && smtp?.passEncrypted),
        smtpEmail: smtp?.user || '',
      }),
    });
  });

  app.post('/api/auth/signout', async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      return res.status(403).json({ success: false, message: 'Invalid request origin.' });
    }
    const caller = await verifyCaller(req);
    if (caller && !caller.isUniversalAdmin) {
      serverStore.recordActivity({
        ownerId: caller.uid,
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorName: caller.email,
        action: 'USER_SIGNOUT',
        category: 'auth',
        details: 'Signed out of workspace.',
      });
    }
    clearPartitionedCookie(res, 'ef_user_session');
    return res.status(200).json({ success: true });
  });

  app.get('/api/auth/password', adminRateLimit, async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    const stored =
      serverStore.platformData.users[caller.uid] ||
      (caller.email ? serverStore.findUserByEmail(caller.email) : null);
    if (!stored) {
      return res.status(200).json({
        success: true,
        hasPassword: false,
        password: null,
        authProvider: 'email',
      });
    }
    const plain = stored.passwordEncrypted ? decryptSecret(stored.passwordEncrypted) : '';
    return res.status(200).json({
      success: true,
      hasPassword: Boolean(stored.hasPassword || stored.passwordHash || plain),
      password: plain || null,
      authProvider: stored.authProvider || 'email',
    });
  });

  app.post('/api/auth/change-password', adminRateLimit, async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      return res.status(403).json({ success: false, message: 'Invalid request origin.' });
    }
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!newPassword || newPassword.length < 6 || newPassword.length > 256) {
      return res.status(400).json({
        success: false,
        message: 'New password must be between 6 and 256 characters long.',
      });
    }

    const stored =
      serverStore.platformData.users[caller.uid] ||
      (caller.email ? serverStore.findUserByEmail(caller.email) : null);

    if (stored?.passwordHash) {
      if (!currentPassword || !verifySecretScrypt(currentPassword, stored.passwordHash)) {
        return res.status(400).json({
          success: false,
          message: 'Current password is incorrect.',
        });
      }
    }

    const now = new Date().toISOString();
    const targetUid = stored?.uid || caller.uid;
    const targetEmail = (stored?.email || caller.email || '').toLowerCase();

    const updated = serverStore.upsertUser({
      ...(stored || {
        uid: targetUid,
        email: targetEmail,
        status: 'active',
        role: 'user',
        authProvider: 'email',
        emailVerified: false,
        loginCount: 1,
        createdAt: now,
        lastLogin: now,
      }),
      uid: targetUid,
      email: targetEmail,
      passwordHash: hashSecretScrypt(newPassword),
      passwordEncrypted: encryptSecret(newPassword),
      hasPassword: true,
      credentialLabel:
        stored?.authProvider === 'google' || stored?.authProvider === 'google+email'
          ? 'Google OAuth + Encrypted Password'
          : 'Encrypted Password',
      updatedAt: now,
    });

    const { adminAuth } = await getAdminServices();
    if (adminAuth && targetUid && !targetUid.startsWith('admin-')) {
      try {
        await adminAuth.updateUser(targetUid, { password: newPassword });
      } catch {
        // Optional if Admin Auth permissions aren't granted on local/serverless env
      }
    }

    serverStore.recordActivity({
      ownerId: updated.uid,
      actorUid: updated.uid,
      actorEmail: updated.email,
      actorName: updated.displayName || updated.email,
      action: 'USER_PASSWORD_CHANGED',
      category: 'security',
      details: 'Account sign-in password updated securely.',
    });

    const userToken = signUserSessionToken({ uid: updated.uid, email: updated.email, role: updated.role });
    setPartitionedCookie(res, 'ef_user_session', userToken, 24 * 60 * 60);

    return res.status(200).json({
      success: true,
      userToken,
      message: 'Account password updated successfully.',
    });
  });

  app.get('/api/admin/users/:uid/credentials', adminRateLimit, async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Universal Administrator authentication required to inspect user credentials.',
      });
    }
    const uid = String(req.params.uid || '').trim();
    const emailQuery = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
    const u = serverStore.platformData.users[uid] || (emailQuery ? serverStore.findUserByEmail(emailQuery) : null);
    if (!u) {
      return res.status(200).json({
        success: true,
        uid,
        hasPassword: false,
        password: null,
        authProvider: 'unknown',
      });
    }
    const decrypted = u.passwordEncrypted ? decryptSecret(u.passwordEncrypted) : '';
    return res.status(200).json({
      success: true,
      uid: u.uid,
      email: u.email,
      authProvider: u.authProvider,
      credentialLabel: u.credentialLabel,
      hasPassword: Boolean(u.hasPassword || u.passwordHash || decrypted),
      password: decrypted || null,
    });
  });

  app.post('/api/admin/users/:uid/password', adminRateLimit, async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      return res.status(403).json({ success: false, message: 'Invalid request origin.' });
    }
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Universal Administrator authentication required.',
      });
    }

    const uid = String(req.params.uid || '').trim();
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!newPassword || newPassword.length < 6 || newPassword.length > 256) {
      return res.status(400).json({
        success: false,
        message: 'Password must be between 6 and 256 characters long.',
      });
    }

    const emailBody = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const existing = serverStore.platformData.users[uid] || (emailBody ? serverStore.findUserByEmail(emailBody) : null);
    if (!existing && !emailBody) {
      return res.status(404).json({ success: false, message: 'User account record not found.' });
    }

    const now = new Date().toISOString();
    const updated = serverStore.upsertUser({
      ...(existing || {
        uid,
        email: emailBody,
        status: 'active',
        role: 'user',
        authProvider: 'email',
        emailVerified: false,
        loginCount: 0,
        createdAt: now,
        lastLogin: now,
      }),
      uid: existing?.uid || uid,
      email: existing?.email || emailBody,
      passwordHash: hashSecretScrypt(newPassword),
      passwordEncrypted: encryptSecret(newPassword),
      hasPassword: true,
      credentialLabel:
        existing?.authProvider === 'google' || existing?.authProvider === 'google+email'
          ? 'Google OAuth + Encrypted Password'
          : 'Encrypted Password',
      updatedAt: now,
    });

    const { adminAuth } = await getAdminServices();
    if (adminAuth && updated.uid && !updated.uid.startsWith('admin-')) {
      try {
        await adminAuth.updateUser(updated.uid, { password: newPassword });
      } catch {
        // Optional Firebase Auth IAM fallback
      }
    }

    serverStore.recordActivity({
      ownerId: updated.uid,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: 'ADMIN_UPDATED_USER_PASSWORD',
      category: 'security',
      targetId: updated.uid,
      details: `Universal Administrator updated sign-in password for ${updated.email}.`,
    });

    return res.status(200).json({
      success: true,
      uid: updated.uid,
      password: newPassword,
      message: `Updated sign-in password for ${updated.email}.`,
    });
  });

  // 3.6 Real Website Visit & Workspace Cross-Tenant Sync Endpoints (Zero demo data)
  app.post('/api/analytics/visit', adminRateLimit, async (req, res) => {
    try {
      const caller = await verifyCaller(req);
      const pathStr = typeof req.body?.path === 'string' ? req.body.path.trim().slice(0, 200) : '/';
      const allowedRouteTypes = ['home', 'auth', 'public_form', 'portal', 'helpdesk', 'dashboard', 'admin'] as const;
      const rawRouteType = String(req.body?.routeType || 'home');
      const routeType = (allowedRouteTypes as readonly string[]).includes(rawRouteType)
        ? (rawRouteType as typeof allowedRouteTypes[number])
        : 'home';
      const eventSlug = typeof req.body?.eventSlug === 'string' ? req.body.eventSlug.trim().slice(0, 128) : undefined;
      const sessionId = typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 64)
        : `sess-${crypto.randomBytes(6).toString('hex')}`;
      const deviceRaw = String(req.body?.deviceType || 'desktop');
      const deviceType: 'mobile' | 'tablet' | 'desktop' =
        deviceRaw === 'mobile' || deviceRaw === 'tablet' ? deviceRaw : 'desktop';

      const visit = serverStore.recordVisit({
        sessionId,
        path: pathStr || '/',
        routeType,
        ...(eventSlug ? { eventSlug } : {}),
        visitorType: caller ? 'authenticated' : 'guest',
        ...(caller ? { userUid: caller.uid, userEmail: caller.email } : {}),
        deviceType,
      });

      return res.status(200).json({ success: true, id: visit.id });
    } catch {
      return res.status(200).json({ success: false });
    }
  });

  app.post('/api/workspace/sync-snapshot', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const forms = Array.isArray(req.body?.forms) ? req.body.forms : [];
    const responses = Array.isArray(req.body?.responses) ? req.body.responses : [];
    let changed = false;

    for (const f of forms) {
      if (f && typeof f.id === 'string' && (caller.isUniversalAdmin || f.ownerId === caller.uid)) {
        if (!serverStore.platformData.forms[f.id]) {
          serverStore.platformData.forms[f.id] = f;
          changed = true;
        }
      }
    }
    for (const r of responses) {
      if (r && typeof r.id === 'string' && (caller.isUniversalAdmin || r.ownerId === caller.uid)) {
        if (!serverStore.platformData.responses[r.id]) {
          serverStore.platformData.responses[r.id] = r;
          changed = true;
        }
      }
    }
    if (changed) {
      serverStore.persistPlatformData();
    }
    return res.status(200).json({ success: true });
  });

  app.post('/api/workspace/forms', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const form = req.body?.form;
    if (!form || typeof form.id !== 'string' || typeof form.title !== 'string') {
      return res.status(400).json({ success: false, error: 'Valid form payload is required.' });
    }
    if (!caller.isUniversalAdmin && form.ownerId && form.ownerId !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Cross-account form modification is forbidden.' });
    }
    const existing = serverStore.platformData.forms[form.id];
    const safeForm = {
      ...form,
      ownerId: caller.isUniversalAdmin ? (form.ownerId || 'admin-1') : caller.uid,
      ownerEmail: caller.isUniversalAdmin ? (form.ownerEmail || UNIVERSAL_ADMIN_EMAIL) : caller.email,
    };
    serverStore.platformData.forms[safeForm.id] = safeForm;
    serverStore.persistPlatformData();

    serverStore.recordActivity({
      ownerId: safeForm.ownerId,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: caller.email,
      action: existing ? 'FORM_UPDATED' : 'FORM_CREATED',
      category: 'form',
      targetId: safeForm.id,
      details: `${existing ? 'Updated' : 'Created'} event form "${safeForm.title}" (/f/${safeForm.slug}).`,
    });

    return res.status(200).json({ success: true, form: safeForm });
  });

  app.delete('/api/workspace/forms/:formId', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const { formId } = req.params;
    const existing = serverStore.platformData.forms[formId];
    if (existing && !caller.isUniversalAdmin && existing.ownerId !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Cross-account form deletion is forbidden.' });
    }
    if (existing) {
      delete serverStore.platformData.forms[formId];
      if (req.query.deleteResponses !== 'false') {
        for (const [rId, r] of Object.entries(serverStore.platformData.responses)) {
          if (r?.formId === formId) {
            delete serverStore.platformData.responses[rId];
          }
        }
      }
      serverStore.persistPlatformData();
      serverStore.recordActivity({
        ownerId: existing.ownerId,
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorName: caller.email,
        action: 'FORM_DELETED',
        category: 'form',
        targetId: formId,
        details: `Deleted event form "${existing.title || formId}".`,
      });
    }
    return res.status(200).json({ success: true });
  });

  app.post('/api/public/responses', adminRateLimit, async (req, res) => {
    const caller = await verifyCaller(req);
    const response = req.body?.response;
    if (!response || typeof response.id !== 'string' || typeof response.formId !== 'string') {
      return res.status(400).json({ success: false, error: 'Valid registration payload is required.' });
    }
    const storedForm = serverStore.platformData.forms[response.formId];
    if (storedForm && storedForm.status !== 'published') {
      if (!caller || (!caller.isUniversalAdmin && storedForm.ownerId !== caller.uid)) {
        return res.status(403).json({ success: false, error: 'This registration form is not currently accepting submissions.' });
      }
    }

    const ownerId = storedForm?.ownerId || response.ownerId || 'admin-1';
    const ownerEmail = storedForm?.ownerEmail || response.ownerEmail || UNIVERSAL_ADMIN_EMAIL;
    const savedResp = { ...response, ownerId, ownerEmail };
    serverStore.platformData.responses[savedResp.id] = savedResp;
    serverStore.persistPlatformData();

    serverStore.recordActivity({
      ownerId,
      actorUid: caller?.uid || undefined,
      actorEmail: savedResp.email || caller?.email || 'attendee',
      actorName: savedResp.fullName || 'Attendee',
      action: 'REGISTRATION_SUBMITTED',
      category: 'registration',
      targetId: savedResp.id,
      details: `${savedResp.fullName || 'Attendee'} registered for "${savedResp.formTitle || savedResp.formId}" (${savedResp.reference}).`,
    });

    return res.status(200).json({ success: true });
  });

  app.post('/api/workspace/responses/:responseId/status', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const { responseId } = req.params;
    const existing = serverStore.platformData.responses[responseId];
    if (existing && !caller.isUniversalAdmin && existing.ownerId !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Cross-account record modification is forbidden.' });
    }
    if (existing) {
      const updates: Record<string, any> = {};
      if (typeof req.body?.status === 'string') updates.status = req.body.status;
      if (typeof req.body?.checkedIn === 'boolean') updates.checkedIn = req.body.checkedIn;
      if (typeof req.body?.checkedInAt === 'string') updates.checkedInAt = req.body.checkedInAt;
      if (typeof req.body?.checkedInBy === 'string') updates.checkedInBy = req.body.checkedInBy;
      serverStore.platformData.responses[responseId] = { ...existing, ...updates };
      serverStore.persistPlatformData();

      serverStore.recordActivity({
        ownerId: existing.ownerId,
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorName: caller.email,
        action: updates.checkedIn ? 'ATTENDEE_CHECKED_IN' : 'RESPONSE_UPDATED',
        category: updates.checkedIn ? 'checkin' : 'registration',
        targetId: responseId,
        details: `${updates.checkedIn ? 'Checked in' : 'Updated'} ${existing.fullName || 'attendee'} (${existing.reference}).`,
      });
    }
    return res.status(200).json({ success: true });
  });

  // 4. Universal Admin Overall Manager & User Management APIs
  async function buildMergedAdminOverview() {
    const userMap = new Map<string, any>();
    const formMap = new Map<string, any>();
    const responseMap = new Map<string, any>();

    // Start with server encrypted store records
    for (const u of Object.values(serverStore.platformData.users)) {
      userMap.set(u.uid, { ...u });
    }
    for (const f of Object.values(serverStore.platformData.forms)) {
      if (f?.id) formMap.set(f.id, f);
    }
    for (const r of Object.values(serverStore.platformData.responses)) {
      if (r?.id) responseMap.set(r.id, r);
    }

    let iamAvailable = false;
    const { adminDb, adminAuth } = await getAdminServices();
    if (adminDb) {
      try {
        const [usersSnap, formsSnap, responsesSnap] = await Promise.all([
          adminDb.collection('users').get(),
          adminDb.collection('forms').get(),
          adminDb.collection('responses').get(),
        ]);
        iamAvailable = true;
        usersSnap.docs.forEach((d: any) => {
          const data = d.data();
          const uid = data.uid || d.id;
          const prev = userMap.get(uid) || {};
          userMap.set(uid, { ...prev, ...data, uid });
        });
        formsSnap.docs.forEach((d: any) => {
          const data = d.data();
          if (data?.id || d.id) formMap.set(data.id || d.id, data);
        });
        responsesSnap.docs.forEach((d: any) => {
          const data = d.data();
          if (data?.id || d.id) responseMap.set(data.id || d.id, data);
        });
      } catch {
        // Starter Tier IAM unavailable — encrypted server store + client Firestore remain authoritative
      }
    }

    if (adminAuth) {
      try {
        const authList = await adminAuth.listUsers(1000);
        iamAvailable = true;
        authList.users.forEach((au: any) => {
          const prev = userMap.get(au.uid) || {};
          const providers = Array.isArray(au.providerData) ? au.providerData.map((p: any) => p.providerId) : [];
          const hasGoogle = providers.some((p: string) => p.includes('google'));
          const hasEmailPass = providers.some((p: string) => p.includes('password'));
          const authProvider = hasGoogle && hasEmailPass ? 'google+email' : hasGoogle ? 'google' : 'email';
          userMap.set(au.uid, {
            ...prev,
            uid: au.uid,
            email: (au.email || prev.email || '').toLowerCase(),
            displayName: au.displayName || prev.displayName || (au.email ? au.email.split('@')[0] : 'Workspace User'),
            photoURL: au.photoURL || prev.photoURL,
            emailVerified: Boolean(au.emailVerified || prev.emailVerified),
            authProvider: prev.authProvider || authProvider,
            hasPassword: Boolean(hasEmailPass || prev.hasPassword),
            credentialLabel:
              authProvider === 'google+email'
                ? 'Google OAuth + Password'
                : authProvider === 'google'
                ? 'Google OAuth 2.0 Verified'
                : 'Firebase Email & Password',
            status: au.disabled ? 'suspended' : (prev.status || 'active'),
            role: (au.email || '').toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase() ? 'universal_admin' : (prev.role || 'user'),
            createdAt: prev.createdAt || au.metadata?.creationTime || new Date().toISOString(),
            lastLogin: prev.lastLogin || au.metadata?.lastSignInTime || undefined,
          });
        });
      } catch {
        // Admin Auth listUsers requires IAM; server synced registry still includes all Gmail & Email users
      }
    }

    // Strip any password/PIN hashes and attach safe SMTP indicator
    const usersSanitized = await Promise.all(
      Array.from(userMap.values()).map(async (u: any) => {
        const smtp = await getOwnerSmtpRecord(u.uid);
        const { passwordHash: _ph, lockPinHash: _lph, ...safe } = u;
        return {
          ...safe,
          authProvider: safe.authProvider || 'email',
          emailVerified: Boolean(safe.emailVerified),
          hasPassword: Boolean(_ph || safe.hasPassword),
          credentialLabel:
            safe.credentialLabel ||
            (safe.authProvider === 'google' ? 'Google OAuth 2.0 Verified' : 'Encrypted Credential'),
          smtpConfigured: Boolean(smtp?.user && smtp?.passEncrypted),
          smtpEmail: smtp?.user || '',
          lockEnabled: Boolean(safe.lockEnabled || _lph),
          loginCount: Number(safe.loginCount) || (safe.lastLogin ? 1 : 0),
        };
      })
    );

    const forms = Array.from(formMap.values()).sort(
      (a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime()
    );
    const responses = Array.from(responseMap.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );

    return {
      iamAvailable,
      users: usersSanitized,
      forms,
      responses,
      activities: serverStore.platformData.activities,
      visits: serverStore.platformData.visits,
    };
  }

  app.get('/api/admin/overview', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const overview = await buildMergedAdminOverview();
    return res.status(200).json({
      success: true,
      ...overview,
    });
  });

  app.get('/api/admin/users', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const overview = await buildMergedAdminOverview();
    return res.status(200).json({
      success: true,
      iamAvailable: overview.iamAvailable,
      users: overview.users,
      forms: overview.forms,
      responses: overview.responses,
    });
  });

  app.post('/api/admin/users/:uid/status', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const { uid } = req.params;
    const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
    let dbUpdated = false;
    let authUpdated = false;

    if (serverStore.platformData.users[uid]) {
      serverStore.platformData.users[uid].status = status;
      serverStore.platformData.users[uid].updatedAt = new Date().toISOString();
      serverStore.persistPlatformData();
    }

    serverStore.recordActivity({
      ownerId: uid,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: status === 'suspended' ? 'USER_SUSPENDED' : 'USER_ACTIVATED',
      category: 'security',
      targetId: uid,
      details: `Account ${serverStore.platformData.users[uid]?.email || uid} marked ${status}.`,
    });

    const { adminDb, adminAuth } = await getAdminServices();
    if (adminDb) {
      try {
        await adminDb.collection('users').doc(uid).set({ status, updatedAt: new Date().toISOString() }, { merge: true });
        dbUpdated = true;
      } catch {
        // Starter Tier fallback handled by client Firestore SDK
      }
    }
    if (adminAuth && uid !== 'admin-1') {
      try {
        await adminAuth.updateUser(uid, { disabled: status === 'suspended' });
        authUpdated = true;
      } catch {
        // Optional Firebase Auth disable if IAM permits
      }
    }
    return res.status(200).json({ success: true, status, dbUpdated, authUpdated });
  });

  app.delete('/api/admin/users/:uid', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const { uid } = req.params;
    if (uid === 'admin-1') {
      return res.status(400).json({ success: false, error: 'Cannot delete the primary Universal Administrator.' });
    }

    const removedUser = serverStore.platformData.users[uid];
    delete serverStore.platformData.users[uid];
    for (const [fId, f] of Object.entries(serverStore.platformData.forms)) {
      if (f?.ownerId === uid) {
        delete serverStore.platformData.forms[fId];
      }
    }
    for (const [rId, r] of Object.entries(serverStore.platformData.responses)) {
      if (r?.ownerId === uid) {
        delete serverStore.platformData.responses[rId];
      }
    }
    serverStore.persistPlatformData();

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: 'USER_DELETED',
      category: 'security',
      targetId: uid,
      details: `Removed workspace account ${removedUser?.email || uid}.`,
    });

    memorySmtpVault.delete(uid);
    persistVaultToDisk();

    let dbDeleted = false;
    let authDeleted = false;

    const { adminDb, adminAuth } = await getAdminServices();
    if (adminDb) {
      try {
        const formsSnap = await adminDb.collection('forms').where('ownerId', '==', uid).get();
        for (const fDoc of formsSnap.docs) {
          const respSnap = await adminDb.collection('responses').where('formId', '==', fDoc.id).get();
          for (const rDoc of respSnap.docs) {
            await rDoc.ref.delete().catch(() => {});
          }
          await fDoc.ref.delete().catch(() => {});
        }
        await adminDb.collection('smtp_configs').doc(uid).delete().catch(() => {});
        await adminDb.collection('settings').doc(`site_${uid}`).delete().catch(() => {});
        await adminDb.collection('users').doc(uid).delete().catch(() => {});
        dbDeleted = true;
      } catch {
        // Handled by authenticated client SDK in UsersManager
      }
    }

    if (adminAuth) {
      try {
        await adminAuth.deleteUser(uid);
        authDeleted = true;
      } catch {
        // Optional if Admin SDK Auth IAM is restricted
      }
    }

    return res.status(200).json({ success: true, dbDeleted, authDeleted });
  });

  // 5. Multi-Tenant Encrypted SMTP Endpoints
  async function withSmtpTimeout<T>(promise: Promise<T>, ms = 8500): Promise<T> {
    return Promise.race([
      promise,
      new Promise<T>((_, reject) =>
        setTimeout(() => {
          const err: any = new Error('Network Connection Timeout: Mail server took too long to respond.');
          err.code = 'ETIMEDOUT';
          reject(err);
        }, ms)
      ),
    ]);
  }

  app.get('/api/smtp/config', async (req, res) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        return res.status(401).json({ success: false, error: 'Authentication required to view SMTP configuration.' });
      }

      const requestedOwnerId = String(req.query.ownerId || caller.uid).trim();
      if (!caller.isUniversalAdmin && requestedOwnerId !== caller.uid) {
        return res.status(403).json({ success: false, error: 'Cross-account SMTP access is forbidden.' });
      }

      const record = await getOwnerSmtpRecord(requestedOwnerId, caller.firebaseIdToken);
      return res.status(200).json({
        success: true,
        ownerId: requestedOwnerId,
        config: toPublicSmtpConfig(record),
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Unable to load SMTP configuration.',
      });
    }
  });

  app.post('/api/smtp/save', async (req, res) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        return res.status(401).json({ success: false, error: 'Authentication required to save SMTP configuration.' });
      }

      const targetOwnerId = String(req.body?.ownerId || caller.uid).trim();
      if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
        return res.status(403).json({ success: false, error: 'You cannot modify another account’s SMTP settings.' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const userEmail = String(body.user || '').trim();
      if (!userEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail)) {
        return res.status(400).json({ success: false, error: 'Please enter a valid Gmail or SMTP account email address.' });
      }

      const saved = await saveOwnerSmtpRecord(targetOwnerId, body, caller.firebaseIdToken);
      return res.status(200).json({
        success: true,
        message: 'SMTP configuration encrypted and saved securely.',
        config: toPublicSmtpConfig(saved),
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Unable to save SMTP configuration.',
      });
    }
  });

  // Backward-compatible alias guarded by caller verification
  app.post('/api/save-smtp', async (req, res) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }
      const targetOwnerId = String(req.body?.ownerId || caller.uid).trim();
      if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
        return res.status(403).json({ success: false, error: 'Forbidden.' });
      }
      const saved = await saveOwnerSmtpRecord(targetOwnerId, req.body || {}, caller.firebaseIdToken);
      return res.status(200).json({ success: true, config: toPublicSmtpConfig(saved) });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Unable to save SMTP configuration.' });
    }
  });

  app.post('/api/smtp/test', async (req, res) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        return res.status(401).json({ success: false, error: 'Authentication required to test SMTP connection.' });
      }

      const targetOwnerId = String(req.body?.ownerId || caller.uid).trim();
      if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
        return res.status(403).json({ success: false, error: 'Cross-account SMTP test is forbidden.' });
      }

      const existing = await getOwnerSmtpRecord(targetOwnerId, caller.firebaseIdToken);
      const host = String(req.body?.host || existing?.host || 'smtp.gmail.com').trim();
      const parsedPort = Number(req.body?.port ?? existing?.port ?? 587);
      const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
      const user = String(req.body?.user || existing?.user || '').trim();
      const normalizedIncoming = typeof req.body?.pass === 'string' ? normalizeSmtpPassword(host, req.body.pass) : '';
      const rawPass = normalizedIncoming || (existing?.passEncrypted ? normalizeSmtpPassword(host, decryptSecret(existing.passEncrypted)) : '');
      const fromEmail = String(req.body?.fromEmail || existing?.fromEmail || user).trim();
      const fromName = String(req.body?.fromName || existing?.fromName || 'Event Notifications').trim();
      const recipient = String(req.body?.to || fromEmail || user || caller.email).trim();

      if (!user || !rawPass) {
        return res.status(400).json({
          success: false,
          error: 'Account Email and 16-character Gmail App Password are required to test SMTP.',
        });
      }

      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass: rawPass },
        tls: { rejectUnauthorized: false },
        connectionTimeout: 6500,
        greetingTimeout: 6500,
        socketTimeout: 8000,
      });

      await withSmtpTimeout(transporter.verify(), 8500);

      let messageId: string | undefined;
      if (req.body?.sendTestEmail !== false && recipient) {
        const info = await withSmtpTimeout(
          transporter.sendMail({
            from: `"${fromName}" <${fromEmail}>`,
            to: recipient,
            subject: req.body?.subject || 'Forgex Network SMTP Connection Verified',
            html: req.body?.html || `
              <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #4f46e5; border-radius: 14px; background: #ffffff;">
                <h3 style="color: #4f46e5; margin-top: 0;">SMTP Connection Successful</h3>
                <p style="color: #334155; font-size: 14px;">Your isolated account SMTP configuration is active and ready to deliver event passes and announcements.</p>
                <p style="color: #64748b; font-size: 12px;">Account Owner: ${caller.email || targetOwnerId} • ${new Date().toLocaleString()}</p>
              </div>
            `,
          }),
          8500
        );
        messageId = info.messageId;
      }

      return res.status(200).json({
        success: true,
        message: `SMTP connection verified${messageId ? ` and test email sent to ${recipient}` : ''}.`,
        messageId,
      });
    } catch (error: any) {
      let errorMessage = error?.message || 'SMTP connection verification failed.';
      if (error?.code === 'EAUTH' || errorMessage.includes('535')) {
        errorMessage = 'Email Authentication Failed (535): Verify your Gmail address and 16-character Google App Password.';
      } else if (error?.code === 'ETIMEDOUT' || error?.code === 'ECONNREFUSED' || error?.code === 'ESOCKET') {
        errorMessage = 'Network Connection Timeout: Verify SMTP host (smtp.gmail.com) and port (587 or 465).';
      }
      return res.status(500).json({ success: false, error: errorMessage });
    }
  });

  // 6. Owner-Isolated Email Dispatch Endpoint
  app.post('/api/send-email', async (req, res) => {
    const {
      to,
      subject,
      html,
      text,
      formId,
      ownerId: bodyOwnerId,
      host: bodyHost,
      port: bodyPort,
      user: bodyUser,
      pass: bodyPass,
      fromEmail: bodyFromEmail,
      fromName: bodyFromName,
    } = req.body || {};

    try {
      if (!to) {
        return res.status(400).json({ success: false, error: 'Recipient email address is required.' });
      }

      const caller = await verifyCaller(req);
      let resolvedOwnerId = String(bodyOwnerId || caller?.uid || '').trim();

      // Authoritative owner lookup from Firestore if formId is provided and Admin SDK is enabled
      let ownerLookupResolved = false;
      const { adminDb } = await getAdminServices();
      if (formId && adminDb) {
        try {
          const formSnap = await adminDb.collection('forms').doc(String(formId)).get();
          if (formSnap.exists) {
            const formData = formSnap.data();
            if (formData?.ownerId) {
              resolvedOwnerId = String(formData.ownerId);
              ownerLookupResolved = true;
            }
          }
        } catch {
          // Safe fallback to server store / resolvedOwnerId
        }
      }
      if (!ownerLookupResolved && formId && serverStore.platformData.forms[String(formId)]?.ownerId) {
        resolvedOwnerId = String(serverStore.platformData.forms[String(formId)].ownerId);
      }

      if (!resolvedOwnerId) {
        resolvedOwnerId = 'admin-1';
      }

      // If caller is authenticated, enforce cross-tenant isolation
      if (caller && !caller.isUniversalAdmin && resolvedOwnerId !== caller.uid) {
        return res.status(403).json({
          success: false,
          error: 'Cross-account email dispatch is forbidden.',
        });
      }

      const ownerRecord = await getOwnerSmtpRecord(resolvedOwnerId, caller?.firebaseIdToken);

      // Only allow caller-provided inline SMTP credentials when authenticated for their own account
      const allowInlineCredentials = Boolean(
        caller && (caller.isUniversalAdmin || resolvedOwnerId === caller.uid)
      );

      const host = String(allowInlineCredentials && bodyHost ? bodyHost : ownerRecord?.host || 'smtp.gmail.com').trim();
      const parsedPort = Number(allowInlineCredentials && bodyPort ? bodyPort : ownerRecord?.port || 587);
      const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
      const user = String(allowInlineCredentials && bodyUser ? bodyUser : ownerRecord?.user || '').trim();
      const decryptedStoredPass = ownerRecord?.passEncrypted ? decryptSecret(ownerRecord.passEncrypted) : '';
      const inlinePassNormalized =
        allowInlineCredentials && typeof bodyPass === 'string'
          ? normalizeSmtpPassword(host, bodyPass)
          : '';
      const pass = inlinePassNormalized || normalizeSmtpPassword(host, decryptedStoredPass);
      const fromEmail = String(allowInlineCredentials && bodyFromEmail ? bodyFromEmail : ownerRecord?.fromEmail || user).trim();
      const fromName = String(allowInlineCredentials && bodyFromName ? bodyFromName : ownerRecord?.fromName || 'Event Notifications').trim();

      if (!user || !pass) {
        return res.status(400).json({
          success: false,
          error: 'This event owner has not configured outgoing SMTP credentials yet.',
        });
      }

      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        tls: { rejectUnauthorized: false },
        connectionTimeout: 6500,
        greetingTimeout: 6500,
        socketTimeout: 8000,
      });

      const info = await withSmtpTimeout(
        transporter.sendMail({
          from: `"${fromName}" <${fromEmail}>`,
          to: Array.isArray(to) ? to.join(', ') : String(to),
          subject: subject || 'Event Registration Pass',
          text: text || 'Thank you for registering.',
          html: html || `<p>${text || 'Thank you for registering.'}</p>`,
        }),
        8500
      );

      return res.status(200).json({ success: true, messageId: info.messageId });
    } catch (error: any) {
      let errorMessage = error?.message || 'Failed to deliver message.';
      if (error?.code === 'EAUTH' || errorMessage.includes('535')) {
        errorMessage = 'Email Authentication Failed (535): Invalid Gmail address or 16-character App Password.';
      } else if (error?.code === 'ETIMEDOUT' || error?.code === 'ECONNREFUSED' || error?.code === 'ESOCKET') {
        errorMessage = 'Network Connection Timeout: Verify SMTP host (smtp.gmail.com) and port (587 or 465).';
      }
      return res.status(500).json({ success: false, error: errorMessage });
    }
  });

  // 7. Global Platform Notifications & Per-User Read Status
  const VALID_NOTIF_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
  const VALID_NOTIF_TYPES = new Set(['announcement', 'feature', 'maintenance', 'alert']);

  async function collectMergedNotifications(includeDrafts: boolean): Promise<ServerGlobalNotification[]> {
    const map = new Map<string, ServerGlobalNotification>();
    for (const n of Object.values(serverStore.platformData.globalNotifications || {})) {
      if (n && n.id) {
        map.set(n.id, n);
      }
    }
    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        const snap = await adminDb.collection('global_notifications').get();
        snap.docs.forEach((d: any) => {
          const data = d.data() as ServerGlobalNotification;
          if (data && (data.id || d.id)) {
            const id = data.id || d.id;
            map.set(id, { ...data, id });
          }
        });
      } catch {
        // Starter Tier fallback: encrypted server store remains authoritative
      }
    }
    return Array.from(map.values())
      .filter((n) => includeDrafts || n.published === true)
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
  }

  app.get('/api/notifications', async (req, res) => {
    const caller = await verifyCaller(req);
    const includeDrafts = req.query.includeDrafts === 'true' && Boolean(caller?.isUniversalAdmin);
    const notifications = await collectMergedNotifications(includeDrafts);

    const readSet = new Set<string>();
    if (caller) {
      const storedReads = serverStore.platformData.notificationReads?.[caller.uid] || {};
      Object.keys(storedReads).forEach((id) => readSet.add(id));
      const { adminDb } = await getAdminServices();
      if (adminDb) {
        try {
          const readSnap = await adminDb
            .collection('users')
            .doc(caller.uid)
            .collection('notification_reads')
            .get();
          readSnap.docs.forEach((d: any) => {
            const data = d.data();
            readSet.add(data?.notificationId || d.id);
          });
        } catch {
          // Starter Tier fallback handled by serverStore + client Firestore
        }
      }
    }

    return res.status(200).json({
      success: true,
      notifications,
      readIds: Array.from(readSet),
    });
  });

  app.post('/api/notifications/read-all', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required to update read status.' });
    }

    const notifications = await collectMergedNotifications(caller.isUniversalAdmin);
    const requestedIds = Array.isArray(req.body?.ids)
      ? req.body.ids.filter((id: any) => typeof id === 'string' && VALID_NOTIF_ID_RE.test(id))
      : notifications.map((n) => n.id);

    const now = new Date().toISOString();
    if (!serverStore.platformData.notificationReads[caller.uid]) {
      serverStore.platformData.notificationReads[caller.uid] = {};
    }
    const { adminDb } = await getAdminServices();
    for (const id of requestedIds) {
      serverStore.platformData.notificationReads[caller.uid][id] = now;
      if (adminDb) {
        adminDb
          .collection('users')
          .doc(caller.uid)
          .collection('notification_reads')
          .doc(id)
          .set({ notificationId: id, userId: caller.uid, readAt: now })
          .catch(() => {});
      }
    }
    serverStore.persistPlatformData();

    return res.status(200).json({
      success: true,
      readIds: Object.keys(serverStore.platformData.notificationReads[caller.uid]),
    });
  });

  app.post('/api/notifications/:id/read', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required to update read status.' });
    }
    const { id } = req.params;
    if (!VALID_NOTIF_ID_RE.test(id)) {
      return res.status(400).json({ success: false, error: 'Invalid notification ID.' });
    }
    const now = new Date().toISOString();
    if (!serverStore.platformData.notificationReads[caller.uid]) {
      serverStore.platformData.notificationReads[caller.uid] = {};
    }
    serverStore.platformData.notificationReads[caller.uid][id] = now;
    serverStore.persistPlatformData();

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      adminDb
        .collection('users')
        .doc(caller.uid)
        .collection('notification_reads')
        .doc(id)
        .set({ notificationId: id, userId: caller.uid, readAt: now })
        .catch(() => {});
    }

    return res.status(200).json({ success: true, notificationId: id, readAt: now });
  });

  app.get('/api/admin/notifications', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const notifications = await collectMergedNotifications(true);
    return res.status(200).json({ success: true, notifications });
  });

  app.post('/api/admin/notifications', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }

    const rawId = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    const id = rawId && VALID_NOTIF_ID_RE.test(rawId)
      ? rawId
      : `notif-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';
    const rawType = typeof req.body?.type === 'string' ? req.body.type.trim() : 'announcement';
    const type = (VALID_NOTIF_TYPES.has(rawType) ? rawType : 'announcement') as ServerGlobalNotification['type'];
    const published = typeof req.body?.published === 'boolean' ? req.body.published : true;

    if (!title || !message) {
      return res.status(400).json({ success: false, error: 'Notification title and message are required.' });
    }

    const existing = serverStore.platformData.globalNotifications[id];
    const now = new Date().toISOString();
    const record: ServerGlobalNotification = {
      id,
      title,
      message,
      type,
      published,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      createdBy: existing?.createdBy || caller.email || UNIVERSAL_ADMIN_EMAIL,
    };

    serverStore.platformData.globalNotifications[id] = record;
    serverStore.persistPlatformData();

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      await adminDb.collection('global_notifications').doc(id).set(record).catch(() => {});
    }

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: existing ? 'NOTIFICATION_UPDATED' : 'NOTIFICATION_CREATED',
      category: 'security',
      targetId: id,
      details: `${existing ? 'Updated' : 'Created'} global notification "${title}" (${published ? 'Published' : 'Draft'}).`,
    });

    return res.status(200).json({ success: true, notification: record });
  });

  app.put('/api/admin/notifications/:id', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const { id } = req.params;
    if (!VALID_NOTIF_ID_RE.test(id)) {
      return res.status(400).json({ success: false, error: 'Invalid notification ID.' });
    }

    const existing = serverStore.platformData.globalNotifications[id];
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : existing?.title || '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : existing?.message || '';
    const rawType = typeof req.body?.type === 'string' ? req.body.type.trim() : (existing?.type || 'announcement');
    const type = (VALID_NOTIF_TYPES.has(rawType) ? rawType : 'announcement') as ServerGlobalNotification['type'];
    const published = typeof req.body?.published === 'boolean' ? req.body.published : Boolean(existing?.published);

    if (!title || !message) {
      return res.status(400).json({ success: false, error: 'Notification title and message are required.' });
    }

    const now = new Date().toISOString();
    const record: ServerGlobalNotification = {
      id,
      title,
      message,
      type,
      published,
      createdAt: existing?.createdAt || (typeof req.body?.createdAt === 'string' ? req.body.createdAt.slice(0, 64) : now),
      updatedAt: now,
      createdBy: existing?.createdBy || caller.email || UNIVERSAL_ADMIN_EMAIL,
    };

    serverStore.platformData.globalNotifications[id] = record;
    serverStore.persistPlatformData();

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      await adminDb.collection('global_notifications').doc(id).set(record).catch(() => {});
    }

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: 'NOTIFICATION_UPDATED',
      category: 'security',
      targetId: id,
      details: `Updated global notification "${title}" (${published ? 'Published' : 'Draft'}).`,
    });

    return res.status(200).json({ success: true, notification: record });
  });

  app.delete('/api/admin/notifications/:id', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const { id } = req.params;
    if (!VALID_NOTIF_ID_RE.test(id)) {
      return res.status(400).json({ success: false, error: 'Invalid notification ID.' });
    }

    const existing = serverStore.platformData.globalNotifications[id];
    delete serverStore.platformData.globalNotifications[id];
    for (const reads of Object.values(serverStore.platformData.notificationReads || {})) {
      if (reads && reads[id]) {
        delete reads[id];
      }
    }
    serverStore.persistPlatformData();

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      await adminDb.collection('global_notifications').doc(id).delete().catch(() => {});
    }

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: 'NOTIFICATION_DELETED',
      category: 'security',
      targetId: id,
      details: `Deleted global notification "${existing?.title || id}".`,
    });

    return res.status(200).json({ success: true });
  });

  // Always return JSON for unmatched /api/* endpoints instead of HTML/text fallback
  app.use('/api', (_req, res) => {
    return res.status(404).json({ success: false, error: 'API endpoint not found.' });
  });

  // Always return JSON for malformed JSON payloads or unhandled /api errors
  app.use('/api', (err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    const message =
      err?.type === 'entity.parse.failed'
        ? 'Invalid JSON request payload.'
        : err?.message || 'Internal API error occurred.';
    if (!res.headersSent) {
      return res.status(status).json({ success: false, error: message });
    }
  });

  return app;
}
