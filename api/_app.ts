import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express from 'express';
import nodemailer from 'nodemailer';
import { Resend } from 'resend';
import dotenv from 'dotenv';
import { answerFromKnowledgeBaseUniversal } from './_helpdesk.js';
import {
  ServerStoreManager,
  ServerUserRecord,
  ServerGlobalNotification,
  ServerQueuedEmail,
  QueueEmailStatus,
  ServerVolunteerForm,
  ServerVolunteerRegistration,
  ServerVolunteerSettings,
  ServerVolunteerEmailLog,
  ServerShortLink,
  ServerShortLinkCategory,
  ServerMediaAsset,
  INITIAL_ADMIN_PASSCODE_HASH,
  INITIAL_VAULT_PASSCODE_HASH,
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
const ACCOUNT_NOT_FOUND_MESSAGE =
  'Account not found. Your account is no longer available. Please contact the administrator for assistance.';
const REACTIVATION_REQUIRED_MESSAGE =
  'Your account was restored from the Universal Admin Archive and requires secure reactivation before accessing your workspace.';
const ENV_ADMIN_PASSCODE = (process.env.UNIVERSAL_ADMIN_PASSCODE || '').trim();
const ENV_VAULT_PASSCODE = (process.env.UNIVERSAL_ADMIN_VAULT_PASSCODE || '').trim();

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

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

async function verifyIdTokenWithFallback(idToken: string): Promise<{
  uid: string;
  email: string;
  email_verified: boolean;
  name?: string;
  picture?: string;
  auth_time?: number;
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
        auth_time:
          typeof decoded.auth_time === 'number'
            ? decoded.auth_time
            : typeof decoded.iat === 'number'
            ? decoded.iat
            : undefined,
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
      auth_time:
        typeof payload.auth_time === 'number'
          ? payload.auth_time
          : typeof payload.iat === 'number'
          ? payload.iat
          : undefined,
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

export const serverStore = new ServerStoreManager(AES_KEY);

const CANDIDATE_AES_KEYS: Buffer[] = [
  AES_KEY,
  crypto.createHash('sha256').update('k7pQ2mX9vR4tL8nB3sW6yH1cf5dG0zJk').digest(),
  crypto.createHash('sha256').update('deft-return-cnn32:eventform:forgex-network-v1').digest(),
  crypto.createHash('sha256').update('Discovery609:forgex-network-v1').digest(),
  crypto.createHash('sha256').update('ai-studio-eventform-a39c7398-20ae-44ba-997a-20337fc5d068:forgex-network-v1').digest(),
];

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
  const iv = Buffer.from(parts[0], 'hex');
  const authTag = Buffer.from(parts[1], 'hex');
  const encrypted = Buffer.from(parts[2], 'hex');

  for (const k of CANDIDATE_AES_KEYS) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', k, iv);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
      return decrypted.toString('utf8');
    } catch {
      // try next key candidate
    }
  }
  return '';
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

function isSmtpRecordActive(record: StoredSmtpRecord | null | undefined): boolean {
  return Boolean(record && record.enabled !== false && record.user && record.passEncrypted);
}

function isDummySmokeSmtpRecord(rec: Partial<StoredSmtpRecord> | null | undefined): boolean {
  const user = String(rec?.user || '').trim().toLowerCase();
  return !user || (user.startsWith('smoketest_') && user.endsWith('@example.com'));
}

function hydrateSmtpVault(): void {
  // 1. Load disk vault mirror first
  for (const filePath of VAULT_FILE_CANDIDATES) {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, StoredSmtpRecord>;
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v === 'object' && !isDummySmokeSmtpRecord(v)) {
            memorySmtpVault.set(k, v);
          }
        }
        break;
      }
    } catch {
      // ignore disk read errors
    }
  }

  // 2. Authoritative overlay from encrypted serverStore.platformData.smtpConfigs
  if (!serverStore.platformData.smtpConfigs) {
    serverStore.platformData.smtpConfigs = {};
  }
  if (!serverStore.platformData.smtpRemovedAt) {
    serverStore.platformData.smtpRemovedAt = {};
  }

  for (const [ownerId, rec] of Object.entries(serverStore.platformData.smtpConfigs)) {
    if (rec && typeof rec === 'object') {
      memorySmtpVault.set(ownerId, rec as StoredSmtpRecord);
    }
  }

  // Respect explicit removal timestamps so deleted configs aren't resurrected from stale disk vault
  for (const [ownerId, removedAt] of Object.entries(serverStore.platformData.smtpRemovedAt)) {
    const existingDisk = memorySmtpVault.get(ownerId);
    if (existingDisk) {
      const existingTs = new Date(existingDisk.updatedAt || 0).getTime();
      const removedTs = new Date(removedAt || 0).getTime();
      if (!existingTs || removedTs >= existingTs) {
        memorySmtpVault.delete(ownerId);
      }
    }
  }

  // Sync back any active legacy vault records into serverStore.platformData.smtpConfigs
  let storeChanged = false;
  for (const [ownerId, rec] of memorySmtpVault.entries()) {
    if (!serverStore.platformData.smtpConfigs[ownerId] && isSmtpRecordActive(rec)) {
      serverStore.platformData.smtpConfigs[ownerId] = rec;
      storeChanged = true;
    }
  }
  if (storeChanged) {
    serverStore.persistPlatformData();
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

hydrateSmtpVault();

function normalizeSmtpPassword(host: string, rawPass: string): string {
  const trimmed = (rawPass || '').trim();
  if (!trimmed || trimmed === '********') return '';
  // Google 16-character App Passwords are displayed in 4-character groups with spaces
  if (/gmail\.com|googlemail\.com/i.test(host)) {
    return trimmed.replace(/\s+/g, '');
  }
  return trimmed;
}

const ADMIN_SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const ADMIN_SESSION_TTL_SEC = 365 * 24 * 60 * 60;

function getFirestoreCollectionUrl(collectionPath: string): string {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents/${collectionPath}`;
}

function getFirestoreDocUrl(collectionPath: string, docId: string): string {
  return `${getFirestoreCollectionUrl(collectionPath)}/${encodeURIComponent(docId)}`;
}

function getSmtpFirestoreDocUrl(ownerId: string): string {
  return getFirestoreDocUrl('smtp_configs', ownerId);
}

function parseFirestoreValue(v: any): any {
  if (!v || typeof v !== 'object') return undefined;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return String(v.timestampValue);
  if ('stringValue' in v) return String(v.stringValue);
  if ('arrayValue' in v) {
    const vals = Array.isArray(v.arrayValue?.values) ? v.arrayValue.values : [];
    return vals.map(parseFirestoreValue);
  }
  if ('mapValue' in v) {
    return parseFirestoreFields(v.mapValue?.fields);
  }
  return undefined;
}

function parseFirestoreFields(fields: Record<string, any> | undefined): Record<string, any> {
  const out: Record<string, any> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [k, v] of Object.entries(fields)) {
    const parsed = parseFirestoreValue(v);
    if (parsed !== undefined) {
      out[k] = parsed;
    }
  }
  return out;
}

function toFirestoreValue(v: any): Record<string, any> {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof v === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, val] of Object.entries(v)) {
      if (val !== undefined) fields[k] = toFirestoreValue(val);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

let cachedAdminFbToken: {
  idToken: string;
  uid: string;
  email: string;
  expiresAtMs: number;
} | null = null;

async function getStoredAdminFirebaseIdToken(forceRefresh = false): Promise<string | undefined> {
  const encryptedRefresh = serverStore.adminAuthState.adminFirebaseRefreshTokenEncrypted;
  if (!encryptedRefresh || !firebaseConfig.apiKey) return undefined;

  if (!forceRefresh && cachedAdminFbToken && cachedAdminFbToken.expiresAtMs > Date.now() + 5 * 60 * 1000) {
    return cachedAdminFbToken.idToken;
  }

  const refreshToken = decryptSecret(encryptedRefresh);
  if (!refreshToken) return undefined;

  try {
    const resp = await fetch(`https://securetoken.googleapis.com/v1/token?key=${firebaseConfig.apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }).toString(),
      signal: AbortSignal.timeout(5000),
    });
    const data = (await resp.json().catch(() => null)) as any;
    if (!resp.ok || !data?.id_token) {
      const errMsg = String(data?.error?.message || '');
      if (errMsg === 'TOKEN_EXPIRED' || errMsg === 'USER_DISABLED' || errMsg === 'INVALID_REFRESH_TOKEN') {
        serverStore.adminAuthState.adminFirebaseRefreshTokenEncrypted = undefined;
        serverStore.persistAdminAuthState();
        cachedAdminFbToken = null;
      }
      return undefined;
    }

    const rotatedRefresh = typeof data.refresh_token === 'string' && data.refresh_token.trim() ? data.refresh_token.trim() : '';
    if (rotatedRefresh && rotatedRefresh !== refreshToken) {
      serverStore.adminAuthState.adminFirebaseRefreshTokenEncrypted = encryptSecret(rotatedRefresh);
      serverStore.persistAdminAuthState();
    }

    const expiresInMs = Math.max(60, Number(data.expires_in || 3600)) * 1000;
    cachedAdminFbToken = {
      idToken: String(data.id_token),
      uid: String(data.user_id || serverStore.adminAuthState.adminFirebaseUid || 'admin-1'),
      email: serverStore.adminAuthState.adminFirebaseEmail || UNIVERSAL_ADMIN_EMAIL,
      expiresAtMs: Date.now() + expiresInMs,
    };
    return cachedAdminFbToken.idToken;
  } catch {
    return undefined;
  }
}

async function firestoreRestGetDoc(
  collectionPath: string,
  docId: string,
  idToken: string
): Promise<Record<string, any> | null> {
  if (!idToken || !docId) return null;
  try {
    const resp = await fetch(getFirestoreDocUrl(collectionPath, docId), {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { fields?: Record<string, any> };
    if (!json?.fields) return null;
    return parseFirestoreFields(json.fields);
  } catch {
    return null;
  }
}

async function firestoreRestPatchDoc(
  collectionPath: string,
  docId: string,
  dataObj: Record<string, any>,
  idToken: string,
  updateMaskFields?: string[]
): Promise<boolean> {
  if (!idToken || !docId) return false;
  try {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(dataObj)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    const maskQuery =
      Array.isArray(updateMaskFields) && updateMaskFields.length > 0
        ? `?${updateMaskFields.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&')}`
        : '';
    const resp = await fetch(`${getFirestoreDocUrl(collectionPath, docId)}${maskQuery}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ fields }),
      signal: AbortSignal.timeout(4500),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function firestoreRestDeleteDoc(collectionPath: string, docId: string, idToken: string): Promise<boolean> {
  if (!idToken || !docId) return false;
  try {
    const resp = await fetch(getFirestoreDocUrl(collectionPath, docId), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(4000),
    });
    return resp.ok || resp.status === 404;
  } catch {
    return false;
  }
}

async function firestoreRestListCollection(
  collectionPath: string,
  idToken: string
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  if (!idToken) return [];
  const results: Array<{ id: string; data: Record<string, any> }> = [];
  let pageToken = '';
  for (let page = 0; page < 5; page++) {
    try {
      const url = `${getFirestoreCollectionUrl(collectionPath)}?pageSize=300${
        pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
      }`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) break;
      const json = (await resp.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, any> }>;
        nextPageToken?: string;
      };
      for (const doc of json.documents || []) {
        const docId = doc.name ? doc.name.split('/').pop() || '' : '';
        if (docId && doc.fields) {
          results.push({ id: docId, data: parseFirestoreFields(doc.fields) });
        }
      }
      if (!json.nextPageToken) break;
      pageToken = json.nextPageToken;
    } catch {
      break;
    }
  }
  return results;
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

async function readPublicFormOwnerViaRest(formId: string): Promise<{ ownerId: string; status: string } | null> {
  if (!formId) return null;
  try {
    const resp = await fetch(getFirestoreDocUrl('forms', formId), {
      signal: AbortSignal.timeout(3000),
    });
    if (!resp.ok) return null;
    const docJson = (await resp.json()) as { fields?: Record<string, any> };
    const f = docJson?.fields;
    if (!f?.ownerId?.stringValue) return null;
    return {
      ownerId: String(f.ownerId.stringValue),
      status: String(f.status?.stringValue || ''),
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
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) {
      const errSnippet = await resp.text().catch(() => '');
      console.warn(
        `[SMTP Firestore REST] Write failed (${resp.status}) for owner=${record.ownerId}: ${errSnippet.slice(0, 180)}`
      );
    }
    return resp.ok;
  } catch (err: any) {
    console.warn(`[SMTP Firestore REST] Write error for owner=${record.ownerId}:`, err?.message || err);
    return false;
  }
}

async function mirrorEmailLogToFirestore(log: Record<string, any>, firebaseIdToken?: string): Promise<void> {
  if (!log?.id || !log?.ownerId || !log?.subject || !log?.status || !log?.timestamp) return;
  const cleanPayload: Record<string, any> = {
    id: String(log.id),
    ownerId: String(log.ownerId),
    subject: String(log.subject).slice(0, 400),
    status: String(log.status),
    timestamp: String(log.timestamp).slice(0, 64),
  };
  if (typeof log.recipientsCount === 'number') cleanPayload.recipientsCount = log.recipientsCount;
  if (typeof log.successCount === 'number') cleanPayload.successCount = log.successCount;
  if (typeof log.failedCount === 'number') cleanPayload.failedCount = log.failedCount;
  if (typeof log.formId === 'string' && log.formId) cleanPayload.formId = log.formId.slice(0, 128);
  if (typeof log.formTitle === 'string' && log.formTitle) cleanPayload.formTitle = log.formTitle.slice(0, 300);
  if (typeof log.recipientType === 'string' && ['all', 'form_specific', 'unattended', 'single'].includes(log.recipientType)) {
    cleanPayload.recipientType = log.recipientType;
  }
  if (typeof log.recipientEmail === 'string') cleanPayload.recipientEmail = log.recipientEmail.slice(0, 254);
  if (Array.isArray(log.acceptedRecipients)) cleanPayload.acceptedRecipients = log.acceptedRecipients.slice(0, 50).map(String);
  if (Array.isArray(log.rejectedRecipients)) cleanPayload.rejectedRecipients = log.rejectedRecipients.slice(0, 50).map(String);
  if (typeof log.messageId === 'string' && log.messageId) cleanPayload.messageId = log.messageId.slice(0, 256);
  if (typeof log.smtpResponse === 'string' && log.smtpResponse) cleanPayload.smtpResponse = log.smtpResponse.slice(0, 500);
  if (typeof log.errorMessage === 'string' && log.errorMessage) cleanPayload.errorMessage = log.errorMessage.slice(0, 1000);
  if (typeof log.acceptanceNote === 'string' && log.acceptanceNote) cleanPayload.acceptanceNote = log.acceptanceNote.slice(0, 300);
  if (typeof log.queueId === 'string' && log.queueId) cleanPayload.queueId = log.queueId.slice(0, 128);
  if (typeof log.attempts === 'number') cleanPayload.attempts = log.attempts;
  if (typeof log.sentAt === 'string' && log.sentAt) cleanPayload.sentAt = log.sentAt.slice(0, 64);
  if (typeof log.updatedAt === 'string' && log.updatedAt) cleanPayload.updatedAt = log.updatedAt.slice(0, 64);
  if (typeof log.sender === 'string' && log.sender) cleanPayload.sender = log.sender.slice(0, 254);

  let synced = false;
  const { adminDb } = await getAdminServices();
  if (adminDb) {
    try {
      await adminDb.collection('email_logs').doc(cleanPayload.id).set(cleanPayload, { merge: true });
      synced = true;
    } catch {
      // Fallback to caller REST token below
    }
  }

  if (!synced && firebaseIdToken) {
    try {
      const toFsVal = (v: any): Record<string, any> => {
        if (typeof v === 'number') return { integerValue: String(Math.round(v)) };
        if (typeof v === 'boolean') return { booleanValue: v };
        if (Array.isArray(v)) return { arrayValue: { values: v.map((item) => ({ stringValue: String(item) })) } };
        return { stringValue: String(v) };
      };
      const fields: Record<string, any> = {};
      for (const [k, v] of Object.entries(cleanPayload)) {
        fields[k] = toFsVal(v);
      }
      await fetch(getFirestoreDocUrl('email_logs', cleanPayload.id), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${firebaseIdToken}`,
        },
        body: JSON.stringify({ fields }),
        signal: AbortSignal.timeout(3500),
      });
    } catch {
      // Non-blocking audit mirror
    }
  }
}

async function deleteSmtpViaCallerToken(ownerId: string, firebaseIdToken: string): Promise<boolean> {
  if (!firebaseIdToken || !ownerId) return false;
  try {
    const resp = await fetch(getSmtpFirestoreDocUrl(ownerId), {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${firebaseIdToken}`,
      },
      signal: AbortSignal.timeout(3500),
    });
    return resp.ok || resp.status === 404;
  } catch {
    return false;
  }
}

async function syncUserSmtpMetadataEverywhere(
  ownerId: string,
  smtpConfigured: boolean,
  smtpEmail: string,
  updatedAt: string,
  firebaseIdToken?: string
): Promise<void> {
  const cleanOwnerId = ownerId.trim();
  if (!cleanOwnerId) return;

  if (serverStore.platformData.users[cleanOwnerId]) {
    serverStore.platformData.users[cleanOwnerId].smtpConfigured = smtpConfigured;
    serverStore.platformData.users[cleanOwnerId].smtpEmail = smtpEmail;
    serverStore.platformData.users[cleanOwnerId].updatedAt = updatedAt;
    serverStore.persistPlatformData();
  } else if (cleanOwnerId !== 'admin-1' && smtpEmail) {
    serverStore.upsertUser({
      uid: cleanOwnerId,
      email: smtpEmail.toLowerCase(),
      displayName: smtpEmail.split('@')[0],
      organizationName: 'Event Organizer',
      status: 'active',
      role: 'user',
      authProvider: 'email',
      emailVerified: true,
      hasPassword: false,
      credentialLabel: 'Configured SMTP Account',
      smtpConfigured,
      smtpEmail,
      loginCount: 1,
      createdAt: updatedAt,
      lastLogin: updatedAt,
      updatedAt,
    });
  }

  let fsSynced = false;
  const { adminDb } = await getAdminServices();
  if (adminDb) {
    try {
      await adminDb.collection('users').doc(cleanOwnerId).set(
        {
          smtpConfigured,
          smtpEmail,
          updatedAt,
        },
        { merge: true }
      );
      fsSynced = true;
    } catch {
      // Starter Tier IAM fallback below
    }
  }

  if (!fsSynced && firebaseIdToken) {
    try {
      const url = `${getFirestoreDocUrl('users', cleanOwnerId)}?updateMask.fieldPaths=smtpConfigured&updateMask.fieldPaths=smtpEmail&updateMask.fieldPaths=updatedAt`;
      await fetch(url, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${firebaseIdToken}`,
        },
        body: JSON.stringify({
          fields: {
            smtpConfigured: { booleanValue: smtpConfigured },
            smtpEmail: { stringValue: smtpEmail },
            updatedAt: { stringValue: updatedAt },
          },
        }),
        signal: AbortSignal.timeout(3500),
      });
    } catch {
      // Non-blocking fallback
    }
  }
}

function wasSmtpRemovedAfter(ownerId: string, recordUpdatedAt?: string): boolean {
  const removedAt = serverStore.platformData.smtpRemovedAt?.[ownerId];
  if (!removedAt) return false;
  if (!recordUpdatedAt) return true;
  return new Date(removedAt).getTime() >= new Date(recordUpdatedAt).getTime();
}

async function getOwnerSmtpRecord(
  ownerId: string,
  firebaseIdToken?: string,
  fallbackAdminUid?: string
): Promise<StoredSmtpRecord | null> {
  const cleanOwnerId = (ownerId || 'admin-1').trim();
  const storeRecord = serverStore.platformData.smtpConfigs?.[cleanOwnerId] as StoredSmtpRecord | undefined;
  const cached = storeRecord || memorySmtpVault.get(cleanOwnerId);

  if (cached && !wasSmtpRemovedAfter(cleanOwnerId, cached.updatedAt) && cached.passEncrypted) {
    memorySmtpVault.set(cleanOwnerId, cached);
    return cached;
  }

  const candidateIds =
    cleanOwnerId === 'admin-1' && fallbackAdminUid && fallbackAdminUid !== 'admin-1'
      ? ['admin-1', fallbackAdminUid]
      : [cleanOwnerId];

  const { adminDb } = await getAdminServices();
  if (adminDb) {
    for (const candidateId of candidateIds) {
      try {
        const snap = await adminDb.collection('smtp_configs').doc(candidateId).get();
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
          if (record.passEncrypted && !wasSmtpRemovedAfter(cleanOwnerId, record.updatedAt)) {
            serverStore.platformData.smtpConfigs = serverStore.platformData.smtpConfigs || {};
            serverStore.platformData.smtpConfigs[cleanOwnerId] = record;
            serverStore.persistPlatformData();
            memorySmtpVault.set(cleanOwnerId, record);
            persistVaultToDisk();
            return record;
          }
        }
      } catch {
        // IAM may restrict server Firestore on Starter Tier; fall back to caller token / encrypted server store
      }
    }
  }

  if (firebaseIdToken) {
    for (const candidateId of candidateIds) {
      const restRecord = await readSmtpViaCallerToken(candidateId, firebaseIdToken);
      if (
        restRecord &&
        (restRecord.passEncrypted || restRecord.user) &&
        !wasSmtpRemovedAfter(cleanOwnerId, restRecord.updatedAt)
      ) {
        const mergedRest: StoredSmtpRecord = {
          ...restRecord,
          ownerId: cleanOwnerId,
          passEncrypted: restRecord.passEncrypted || cached?.passEncrypted || '',
        };
        if (mergedRest.passEncrypted) {
          serverStore.platformData.smtpConfigs = serverStore.platformData.smtpConfigs || {};
          serverStore.platformData.smtpConfigs[cleanOwnerId] = mergedRest;
          serverStore.persistPlatformData();
          memorySmtpVault.set(cleanOwnerId, mergedRest);
          persistVaultToDisk();
          return mergedRest;
        }
      }
    }
  }

  if (cached && !wasSmtpRemovedAfter(cleanOwnerId, cached.updatedAt)) {
    return cached;
  }

  // Platform-level ENV fallback ONLY for the universal platform owner ('admin-1') — NEVER leaked to other users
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
  firebaseIdToken?: string,
  fallbackAdminUid?: string
): Promise<StoredSmtpRecord & { firestorePersisted?: boolean }> {
  const cleanOwnerId = ownerId.trim();
  const existing = await getOwnerSmtpRecord(cleanOwnerId, firebaseIdToken, fallbackAdminUid);
  const resolvedHost = String(input.host || existing?.host || 'smtp.gmail.com').trim() || 'smtp.gmail.com';
  const rawIncomingPass = typeof input.pass === 'string' ? input.pass : '';
  const normalizedIncomingPass = normalizeSmtpPassword(resolvedHost, rawIncomingPass);
  const shouldKeepExistingPass = !normalizedIncomingPass;

  const passEncrypted = shouldKeepExistingPass
    ? existing?.passEncrypted || ''
    : encryptSecret(normalizedIncomingPass);

  if (!passEncrypted) {
    throw new Error('Please enter your Gmail App Password or SMTP password before saving.');
  }

  const parsedPort = Number(input.port ?? existing?.port ?? 587);
  const resolvedPort = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
  const resolvedUser = String(input.user !== undefined ? input.user : existing?.user || '').trim();
  const now = new Date().toISOString();

  const record: StoredSmtpRecord = {
    ownerId: cleanOwnerId,
    host: resolvedHost,
    port: resolvedPort,
    user: resolvedUser,
    passEncrypted,
    fromName: String(input.fromName || existing?.fromName || 'Event Notifications').trim() || 'Event Notifications',
    fromEmail: String(input.fromEmail || resolvedUser || existing?.fromEmail || existing?.user || '').trim(),
    enabled: input.enabled ?? existing?.enabled ?? true,
    updatedAt: now,
  };

  serverStore.platformData.smtpConfigs = serverStore.platformData.smtpConfigs || {};
  serverStore.platformData.smtpConfigs[cleanOwnerId] = record;
  if (serverStore.platformData.smtpRemovedAt?.[cleanOwnerId]) {
    delete serverStore.platformData.smtpRemovedAt[cleanOwnerId];
  }
  memorySmtpVault.set(cleanOwnerId, record);

  // If the Universal Administrator saves SMTP under their Firebase UID, mirror it to 'admin-1' so system/reset emails work immediately
  if (
    cleanOwnerId !== 'admin-1' &&
    fallbackAdminUid &&
    cleanOwnerId === fallbackAdminUid &&
    !isDummySmokeSmtpRecord(record)
  ) {
    const adminMirror: StoredSmtpRecord = { ...record, ownerId: 'admin-1' };
    serverStore.platformData.smtpConfigs['admin-1'] = adminMirror;
    if (serverStore.platformData.smtpRemovedAt?.['admin-1']) {
      delete serverStore.platformData.smtpRemovedAt['admin-1'];
    }
    memorySmtpVault.set('admin-1', adminMirror);
  }

  serverStore.persistPlatformData();
  persistVaultToDisk();

  const configured = isSmtpRecordActive(record);
  await syncUserSmtpMetadataEverywhere(cleanOwnerId, configured, configured ? record.user : '', now, firebaseIdToken);

  serverStore.recordActivity({
    ownerId: cleanOwnerId,
    actorUid: cleanOwnerId,
    actorEmail: serverStore.platformData.users[cleanOwnerId]?.email || record.user,
    actorName: serverStore.platformData.users[cleanOwnerId]?.displayName || record.user,
    action: existing ? 'SMTP_UPDATED' : 'SMTP_CONFIGURED',
    category: 'email',
    targetId: cleanOwnerId,
    details: `${existing ? 'Updated' : 'Configured'} SMTP sender account (${record.user} via ${record.host}:${record.port}).`,
  });

  let savedToFirestore = false;
  const { adminDb } = await getAdminServices();
  if (adminDb) {
    try {
      await adminDb.collection('smtp_configs').doc(cleanOwnerId).set(
        {
          ...record,
          hasPassword: Boolean(record.passEncrypted),
        },
        { merge: true }
      );
      savedToFirestore = true;
    } catch {
      // Safe fallback below
    }
  }

  if (!savedToFirestore && firebaseIdToken) {
    savedToFirestore = await writeSmtpViaCallerToken(record, firebaseIdToken);
  }

  return Object.assign(record, { firestorePersisted: savedToFirestore });
}

async function removeOwnerSmtpRecord(ownerId: string, firebaseIdToken?: string): Promise<void> {
  const cleanOwnerId = ownerId.trim();
  const now = new Date().toISOString();
  const prevEmail =
    (serverStore.platformData.smtpConfigs?.[cleanOwnerId] as StoredSmtpRecord | undefined)?.user ||
    memorySmtpVault.get(cleanOwnerId)?.user ||
    '';

  if (serverStore.platformData.smtpConfigs?.[cleanOwnerId]) {
    delete serverStore.platformData.smtpConfigs[cleanOwnerId];
  }
  serverStore.platformData.smtpRemovedAt = serverStore.platformData.smtpRemovedAt || {};
  serverStore.platformData.smtpRemovedAt[cleanOwnerId] = now;
  serverStore.persistPlatformData();

  memorySmtpVault.delete(cleanOwnerId);
  persistVaultToDisk();

  await syncUserSmtpMetadataEverywhere(cleanOwnerId, false, '', now, firebaseIdToken);

  serverStore.recordActivity({
    ownerId: cleanOwnerId,
    actorUid: cleanOwnerId,
    actorEmail: serverStore.platformData.users[cleanOwnerId]?.email || prevEmail || cleanOwnerId,
    actorName: serverStore.platformData.users[cleanOwnerId]?.displayName || cleanOwnerId,
    action: 'SMTP_REMOVED',
    category: 'email',
    targetId: cleanOwnerId,
    details: `Removed SMTP configuration${prevEmail ? ` (${prevEmail})` : ''}.`,
  });

  let deletedFromFirestore = false;
  const { adminDb } = await getAdminServices();
  if (adminDb) {
    try {
      await adminDb.collection('smtp_configs').doc(cleanOwnerId).delete();
      deletedFromFirestore = true;
    } catch {
      // Starter Tier IAM fallback below
    }
  }

  if (!deletedFromFirestore && firebaseIdToken) {
    await deleteSmtpViaCallerToken(cleanOwnerId, firebaseIdToken);
  }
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
    updatedAt: record.updatedAt,
  };
}

function signAdminSessionToken(): string {
  const payload = {
    role: 'universal_admin',
    email: UNIVERSAL_ADMIN_EMAIL,
    exp: Date.now() + ADMIN_SESSION_TTL_MS,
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

function verifyVaultPasscode(candidate: string): boolean {
  const cleaned = (candidate || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!cleaned) return false;
  if (ENV_VAULT_PASSCODE) {
    return timingSafeEqualString(cleaned, ENV_VAULT_PASSCODE);
  }
  return verifySecretScrypt(cleaned, INITIAL_VAULT_PASSCODE_HASH);
}

function signVaultSessionToken(): string {
  const payload = {
    scope: 'admin_vault',
    exp: Date.now() + 30 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', HMAC_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyVaultSessionToken(token: string | undefined): boolean {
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
    return payload.scope === 'admin_vault' && typeof payload.exp === 'number' && payload.exp > Date.now();
  } catch {
    return false;
  }
}

function signUserSessionToken(user: { uid: string; email: string; role: string }): string {
  const payload = {
    uid: user.uid,
    email: user.email,
    role: user.role,
    iat: Date.now(),
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', HMAC_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyUserSessionToken(token: string | undefined): { uid: string; email: string; role: string; iat: number } | null {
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
      return {
        uid: payload.uid,
        email: payload.email,
        role: payload.role || 'user',
        iat: typeof payload.iat === 'number' ? payload.iat : 0,
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function purgeFirebaseAuthUser(params: {
  uid?: string;
  email?: string;
  password?: string;
  idToken?: string;
}): Promise<boolean> {
  const cleanUid = params.uid ? params.uid.trim() : '';
  const cleanEmail = params.email ? params.email.trim().toLowerCase() : '';
  const { adminAuth } = await getAdminServices();

  if (adminAuth && cleanUid && !cleanUid.startsWith('admin-')) {
    try {
      await adminAuth.deleteUser(cleanUid);
      return true;
    } catch {
      // Identity Toolkit API / IAM fallback
    }
  }

  if (params.idToken && firebaseConfig.apiKey) {
    try {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${firebaseConfig.apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: params.idToken }),
      });
      if (res.ok) return true;
    } catch {
      // ignore
    }
  }

  if (cleanEmail && params.password && firebaseConfig.apiKey) {
    try {
      const loginRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseConfig.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, password: params.password, returnSecureToken: true }),
        }
      );
      const loginData = await loginRes.json().catch(() => null);
      if (loginData?.idToken) {
        const delRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${firebaseConfig.apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: loginData.idToken }),
          }
        );
        if (delRes.ok) return true;
      }
    } catch {
      // ignore
    }
  }

  return false;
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
  const reqObj = (res as any).req as express.Request | undefined;
  const protoHeader = String(reqObj?.headers?.['x-forwarded-proto'] || reqObj?.protocol || '').toLowerCase();
  const isHttps = Boolean(reqObj?.secure || protoHeader.includes('https'));
  const serialized = isHttps
    ? `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`
    : `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax`;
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
  firebaseUid?: string;
}

async function resolveVerifiedFirebaseHeader(req: express.Request): Promise<{
  token: string;
  decoded: NonNullable<Awaited<ReturnType<typeof verifyIdTokenWithFallback>>>;
} | null> {
  const explicitFbHeader = req.headers['x-firebase-id-token'];
  const candidates: string[] = [];
  if (typeof explicitFbHeader === 'string' && explicitFbHeader.trim()) {
    candidates.push(explicitFbHeader.trim());
  }
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken && !verifyUserSessionToken(bearerToken)) {
      candidates.push(bearerToken);
    }
  }
  for (const candidate of candidates) {
    const decoded = await verifyIdTokenWithFallback(candidate);
    if (decoded) {
      return { token: candidate, decoded };
    }
  }
  return null;
}

async function verifyCaller(
  req: express.Request,
  options?: { preferAdmin?: boolean }
): Promise<VerifiedCaller | null> {
  (req as any)._terminatedReason = undefined;
  (req as any)._terminatedEmail = undefined;

  const cookies = parseCookies(req);
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const explicitFbHeader = typeof req.headers['x-firebase-id-token'] === 'string' ? req.headers['x-firebase-id-token'].trim() : '';
  const tokenToVerify = explicitFbHeader || bearerToken;

  const explicitAdminHeader = req.headers['x-admin-token'] as string | undefined;
  const adminCookie = cookies['ef_admin_session'];
  const reqPath = String(req.path || req.originalUrl || '');
  const preferAdmin = Boolean(options?.preferAdmin || reqPath.startsWith('/api/admin/'));

  const resolveAdminSessionCaller = async (): Promise<VerifiedCaller | null> => {
    if (!verifyAdminSessionToken(explicitAdminHeader) && !verifyAdminSessionToken(adminCookie)) {
      return null;
    }
    let firebaseIdToken: string | undefined;
    let firebaseUid: string | undefined;
    if (tokenToVerify) {
      const decoded = await verifyIdTokenWithFallback(tokenToVerify);
      if (
        decoded &&
        (decoded.email || '').toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase() &&
        decoded.email_verified === true
      ) {
        firebaseIdToken = tokenToVerify;
        firebaseUid = decoded.uid;
      }
    }
    if (!firebaseIdToken) {
      const storedAdminToken = await getStoredAdminFirebaseIdToken();
      if (storedAdminToken) {
        firebaseIdToken = storedAdminToken;
        firebaseUid = firebaseUid || serverStore.adminAuthState.adminFirebaseUid;
      }
    }
    return {
      uid: 'admin-1',
      email: UNIVERSAL_ADMIN_EMAIL,
      isUniversalAdmin: true,
      ...(firebaseIdToken ? { firebaseIdToken, firebaseUid } : {}),
    };
  };

  if (preferAdmin) {
    const adminSessionCaller = await resolveAdminSessionCaller();
    if (adminSessionCaller) {
      return adminSessionCaller;
    }
  }

  const checkAccountGate = (params: {
    uid: string;
    email: string;
    isUniversalAdmin: boolean;
    issuedAtMs?: number;
  }): boolean => {
    if (params.isUniversalAdmin) return true;
    const cleanEmail = params.email.toLowerCase();
    if (serverStore.isUserTombstoned(params.uid, cleanEmail)) {
      (req as any)._terminatedReason = 'deleted';
      (req as any)._terminatedEmail = cleanEmail;
      return false;
    }
    const stored =
      serverStore.platformData.users[params.uid] ||
      (cleanEmail ? serverStore.findUserByEmail(cleanEmail) : null);
    if (stored?.status === 'suspended') {
      (req as any)._terminatedReason = 'suspended';
      (req as any)._terminatedEmail = stored.email || cleanEmail;
      return false;
    }
    if (stored?.requiresReactivation) {
      (req as any)._terminatedReason = 'requires_reactivation';
      (req as any)._terminatedEmail = stored.email || cleanEmail;
      return false;
    }
    return true;
  };

  // 1. Check Bearer / Firebase ID token
  if (tokenToVerify) {
    const decoded = await verifyIdTokenWithFallback(tokenToVerify);
    if (decoded) {
      const email = (decoded.email || '').toLowerCase();
      const isUniversalAdmin = email === UNIVERSAL_ADMIN_EMAIL.toLowerCase() && decoded.email_verified === true;
      const issuedAtMs = typeof decoded.auth_time === 'number' ? decoded.auth_time * 1000 : undefined;
      if (!checkAccountGate({ uid: decoded.uid, email, isUniversalAdmin, issuedAtMs })) {
        return null;
      }
      return {
        uid: isUniversalAdmin ? 'admin-1' : decoded.uid,
        email: decoded.email || '',
        isUniversalAdmin,
        firebaseIdToken: tokenToVerify,
        firebaseUid: decoded.uid,
      };
    }
    const verifiedUser = verifyUserSessionToken(tokenToVerify);
    if (verifiedUser) {
      const emailLower = verifiedUser.email.toLowerCase();
      const isUniversalAdmin = emailLower === UNIVERSAL_ADMIN_EMAIL.toLowerCase();
      if (!checkAccountGate({ uid: verifiedUser.uid, email: emailLower, isUniversalAdmin, issuedAtMs: verifiedUser.iat })) {
        return null;
      }
      return {
        uid: isUniversalAdmin ? 'admin-1' : verifiedUser.uid,
        email: verifiedUser.email,
        isUniversalAdmin,
      };
    }
  }

  // 2. Check user session cookie
  const userCookie = cookies['ef_user_session'];
  if (userCookie) {
    const verifiedCookieUser = verifyUserSessionToken(userCookie);
    if (verifiedCookieUser) {
      const emailLower = verifiedCookieUser.email.toLowerCase();
      const isUniversalAdmin = emailLower === UNIVERSAL_ADMIN_EMAIL.toLowerCase();
      if (!checkAccountGate({ uid: verifiedCookieUser.uid, email: emailLower, isUniversalAdmin, issuedAtMs: verifiedCookieUser.iat })) {
        return null;
      }
      return {
        uid: isUniversalAdmin ? 'admin-1' : verifiedCookieUser.uid,
        email: verifiedCookieUser.email,
        isUniversalAdmin,
      };
    }
  }

  // 3. Fallback: Check admin session token / header
  return await resolveAdminSessionCaller();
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
setInterval(() => {
  const now = Date.now();
  for (const k of Object.keys(ipMap)) {
    if (now > ipMap[k].resetTime) delete ipMap[k];
  }
}, 300000);

function adminRateLimit(req: express.Request, res: express.Response, next: express.NextFunction) {
  const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  if (!ipMap[ip] || now > ipMap[ip].resetTime) {
    ipMap[ip] = { count: 1, resetTime: now + 60000 };
  } else {
    ipMap[ip].count++;
  }
  if (ipMap[ip].count > 300) {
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

  // Recover any interrupted 'PROCESSING' queue items back to 'PENDING' on startup
  if (serverStore.platformData.emailQueue) {
    let recovered = 0;
    for (const q of Object.values(serverStore.platformData.emailQueue)) {
      if (q && q.status === 'PROCESSING') {
        q.status = 'PENDING';
        q.error = 'Server restarted while processing email. Queued for automatic retry.';
        q.retryAfter = Date.now() + 1000;
        q.updatedAt = new Date().toISOString();
        syncQueueItemToEmailLog(q, q.fromEmail || '');
        recovered++;
      }
    }
    if (recovered > 0) {
      serverStore.persistPlatformData();
      setTimeout(() => void sweepPendingEmailQueue(), 1500);
    }
  }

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

  app.use(express.json({ limit: '10mb' }));

  app.get(['/api/health', '/health'], (_req, res) => {
    return res.status(200).json({ status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() });
  });

  // Backend Session & Revocation Enforcement Middleware for protected user endpoints
  app.use(
    [
      '/api/workspace',
      '/api/volunteers',
      '/api/smtp',
      '/api/save-smtp',
      '/api/email-queue',
      '/api/email-logs',
      '/api/email',
      '/api/auth/password',
      '/api/auth/change-password',
      '/api/auth/account',
      '/api/auth/delete-account',
    ],
    async (req, res, next) => {
      const caller = await verifyCaller(req);
      const termReason = (req as any)._terminatedReason;
      if (!caller && termReason === 'deleted') {
        clearPartitionedCookie(res, 'ef_user_session');
        return res.status(403).json({
          success: false,
          accountDeleted: true,
          code: 'auth/account-deleted',
          error: ACCOUNT_NOT_FOUND_MESSAGE,
          message: ACCOUNT_NOT_FOUND_MESSAGE,
        });
      }
      if (!caller && termReason === 'requires_reactivation') {
        clearPartitionedCookie(res, 'ef_user_session');
        return res.status(403).json({
          success: false,
          requiresReactivation: true,
          code: 'auth/requires-reactivation',
          email: (req as any)._terminatedEmail || '',
          error: REACTIVATION_REQUIRED_MESSAGE,
          message: REACTIVATION_REQUIRED_MESSAGE,
        });
      }
      return next();
    }
  );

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
    const caller = await verifyCaller(req, { preferAdmin: true });
    if (caller?.isUniversalAdmin) {
      const refreshedToken = signAdminSessionToken();
      setPartitionedCookie(res, 'ef_admin_session', refreshedToken, ADMIN_SESSION_TTL_SEC);
      return res.status(200).json({
        success: true,
        authenticated: true,
        email: UNIVERSAL_ADMIN_EMAIL,
        adminToken: refreshedToken,
        firebaseConnected: Boolean(serverStore.adminAuthState.adminFirebaseRefreshTokenEncrypted),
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
    setPartitionedCookie(res, 'ef_admin_session', adminToken, ADMIN_SESSION_TTL_SEC);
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
      setPartitionedCookie(res, 'ef_admin_session', adminToken, ADMIN_SESSION_TTL_SEC);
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
    setPartitionedCookie(res, 'ef_admin_session', adminToken, ADMIN_SESSION_TTL_SEC);

    return res.status(200).json({
      success: true,
      adminToken,
      message: 'Universal Administrator passcode updated securely.',
    });
  });

  app.get('/api/admin/firebase-status', async (req, res) => {
    const caller = await verifyCaller(req, { preferAdmin: true });
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Only an authenticated Universal Administrator can view Firebase connection status.',
      });
    }
    const hasRefresh = Boolean(serverStore.adminAuthState.adminFirebaseRefreshTokenEncrypted);
    const activeToken = hasRefresh ? await getStoredAdminFirebaseIdToken() : undefined;
    return res.status(200).json({
      success: true,
      connected: Boolean(serverStore.adminAuthState.adminFirebaseRefreshTokenEncrypted && (activeToken || hasRefresh)),
      email: serverStore.adminAuthState.adminFirebaseEmail || UNIVERSAL_ADMIN_EMAIL,
      uid: serverStore.adminAuthState.adminFirebaseUid || null,
      connectedAt: serverStore.adminAuthState.adminFirebaseConnectedAt || null,
    });
  });

  app.post('/api/admin/firebase-connect', adminRateLimit, async (req, res) => {
    if (!verifyMutationOrigin(req)) {
      return res.status(403).json({ success: false, message: 'Invalid request origin.' });
    }
    const caller = await verifyCaller(req, { preferAdmin: true });
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Only an authenticated Universal Administrator can connect the Admin Firebase account.',
      });
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const emailInput =
      typeof req.body?.email === 'string' && req.body.email.trim()
        ? req.body.email.trim().toLowerCase()
        : UNIVERSAL_ADMIN_EMAIL.toLowerCase();

    if (emailInput !== UNIVERSAL_ADMIN_EMAIL.toLowerCase()) {
      return res.status(400).json({
        success: false,
        message: `Admin Firebase account must match Universal Administrator email (${UNIVERSAL_ADMIN_EMAIL}).`,
      });
    }
    if (!password) {
      return res.status(400).json({
        success: false,
        message: 'Please enter the password for the Universal Admin Firebase account.',
      });
    }
    if (!firebaseConfig.apiKey) {
      return res.status(500).json({
        success: false,
        message: 'Firebase API key is not configured on the server.',
      });
    }

    try {
      const signInRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseConfig.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: emailInput,
            password,
            returnSecureToken: true,
          }),
          signal: AbortSignal.timeout(7000),
        }
      );
      const signInData = (await signInRes.json().catch(() => null)) as any;
      if (!signInRes.ok || !signInData?.idToken || !signInData?.refreshToken) {
        const errCode = String(signInData?.error?.message || '');
        const friendly =
          errCode.includes('INVALID_LOGIN_CREDENTIALS') || errCode.includes('INVALID_PASSWORD') || errCode.includes('EMAIL_NOT_FOUND')
            ? 'Incorrect Firebase account password for isholafelix609@gmail.com. Please verify and try again.'
            : errCode.includes('TOO_MANY_ATTEMPTS')
            ? 'Too many sign-in attempts. Wait a moment before trying again.'
            : `Firebase authentication failed (${errCode || signInRes.status}).`;
        return res.status(401).json({ success: false, message: friendly });
      }

      const now = new Date().toISOString();
      const uid = String(signInData.localId || '');
      serverStore.adminAuthState.adminFirebaseEmail = emailInput;
      serverStore.adminAuthState.adminFirebaseUid = uid;
      serverStore.adminAuthState.adminFirebaseRefreshTokenEncrypted = encryptSecret(String(signInData.refreshToken));
      serverStore.adminAuthState.adminFirebaseConnectedAt = now;
      serverStore.adminAuthState.logs.unshift({
        timestamp: now,
        event: 'ADMIN_FIREBASE_CONNECTED',
        details: `Persistent Admin Firebase authentication linked (${emailInput}).`,
      });
      serverStore.persistAdminAuthState();

      const expiresInMs = Math.max(60, Number(signInData.expiresIn || 3600)) * 1000;
      cachedAdminFbToken = {
        idToken: String(signInData.idToken),
        uid,
        email: emailInput,
        expiresAtMs: Date.now() + expiresInMs,
      };

      // Clean up any accidental tombstone on admin account and keep admin profile active
      serverStore.clearDeletedUser(uid, emailInput);
      await firestoreRestDeleteDoc('deleted_accounts', uid, String(signInData.idToken)).catch(() => false);

      return res.status(200).json({
        success: true,
        connected: true,
        email: emailInput,
        uid,
        connectedAt: now,
        message: 'Universal Admin Firebase database connected and kept permanently signed in.',
      });
    } catch (err: any) {
      return res.status(502).json({
        success: false,
        message: err?.message || 'Failed to connect to Firebase Authentication.',
      });
    }
  });

  app.post('/api/admin/firebase-disconnect', (req, res) => {
    if (!verifyMutationOrigin(req)) {
      return res.status(403).json({ success: false, message: 'Invalid request origin.' });
    }
    if (!verifyAdminSessionToken(req.headers['x-admin-token'] as string) && !verifyAdminSessionToken(parseCookies(req)['ef_admin_session'])) {
      return res.status(403).json({ success: false, message: 'Universal administrator authorization required.' });
    }
    serverStore.adminAuthState.adminFirebaseRefreshTokenEncrypted = undefined;
    serverStore.adminAuthState.adminFirebaseConnectedAt = undefined;
    serverStore.persistAdminAuthState();
    cachedAdminFbToken = null;
    return res.status(200).json({ success: true, connected: false });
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
  app.post('/api/auth/signup', adminRateLimit, async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const displayName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 160) : '';

    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 254) {
      return res.status(400).json({ success: false, code: 'auth/invalid-email', message: 'Please enter a valid email address.' });
    }
    if (!password || password.length < 6 || password.length > 256) {
      return res.status(400).json({ success: false, code: 'auth/weak-password', message: 'Password must be at least 6 characters long.' });
    }

    const fbCaller = await resolveVerifiedFirebaseHeader(req);
    const verifiedFbUid =
      fbCaller && (fbCaller.decoded.email || '').toLowerCase() === rawEmail ? fbCaller.decoded.uid : '';

    const existing =
      (verifiedFbUid ? serverStore.platformData.users[verifiedFbUid] : null) ||
      serverStore.findUserByEmail(rawEmail);

    const isActiveAccount = Boolean(
      existing &&
        existing.status === 'active' &&
        !serverStore.isUserTombstoned(existing.uid, existing.email)
    );

    if (isActiveAccount && existing?.requiresReactivation) {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        requiresReactivation: true,
        code: 'auth/requires-reactivation',
        email: existing.email,
        message: REACTIVATION_REQUIRED_MESSAGE,
      });
    }

    if (isActiveAccount && existing?.hasPassword && !verifiedFbUid) {
      return res.status(409).json({
        success: false,
        code: 'auth/email-already-in-use',
        message: 'An account with this email address already exists. Please sign in instead.',
      });
    }

    // Only purge an old orphaned Firebase Auth user if the caller has NOT already created/verified a fresh Firebase Auth user
    const oldArchived = Object.values(serverStore.platformData.archivedUsers || {}).find(
      (a) => a?.email?.toLowerCase() === rawEmail
    );
    if (!verifiedFbUid && (oldArchived || serverStore.isUserTombstoned('', rawEmail))) {
      const oldPass = oldArchived?.userSnapshot?.passwordEncrypted
        ? decryptSecret(oldArchived.userSnapshot.passwordEncrypted)
        : '';
      await purgeFirebaseAuthUser({
        email: rawEmail,
        password: password || oldPass,
      });
    }
    serverStore.clearDeletedUser(verifiedFbUid || '', rawEmail);

    const uid = verifiedFbUid || buildDeterministicUid('user', `${rawEmail}-${Date.now()}`);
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
      emailVerified: true,
      passwordHash: hashSecretScrypt(password),
      passwordEncrypted: encryptSecret(password),
      registrationPasswordEncrypted: encryptSecret(password),
      passwordUpdatedAt: now,
      passwordUpdatedReason: 'registration',
      passwordResetCount: 0,
      hasPassword: true,
      credentialLabel: 'Encrypted Password',
      requiresReactivation: false,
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

  app.post('/api/auth/signin', adminRateLimit, async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawEmail || !password) {
      return res.status(400).json({ success: false, code: 'auth/invalid-credential', message: 'Please provide both email and password.' });
    }

    let existing = serverStore.findUserByEmail(rawEmail);
    if (serverStore.isUserTombstoned(existing?.uid, rawEmail)) {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        message: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }

    // If not in local store yet (e.g., server store reset), verify directly against Firebase Identity Toolkit and hydrate
    if (!existing && firebaseConfig.apiKey) {
      try {
        const fbRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseConfig.apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: rawEmail, password, returnSecureToken: true }),
            signal: AbortSignal.timeout(5000),
          }
        );
        const fbData = (await fbRes.json().catch(() => null)) as any;
        if (fbRes.ok && fbData?.localId) {
          const fbUid = String(fbData.localId);
          if (serverStore.isUserTombstoned(fbUid, rawEmail)) {
            clearPartitionedCookie(res, 'ef_user_session');
            return res.status(403).json({
              success: false,
              accountDeleted: true,
              code: 'auth/account-deleted',
              message: ACCOUNT_NOT_FOUND_MESSAGE,
            });
          }
          const nowIso = new Date().toISOString();
          const fsUser = fbData.idToken ? await firestoreRestGetDoc('users', fbUid, String(fbData.idToken)) : null;
          existing = serverStore.upsertUser({
            uid: fbUid,
            email: rawEmail,
            displayName: String(fsUser?.displayName || fbData.displayName || rawEmail.split('@')[0]),
            organizationName: String(fsUser?.organizationName || 'Forgex Network Workspace'),
            photoURL: fsUser?.photoURL,
            status: fsUser?.status === 'suspended' ? 'suspended' : 'active',
            role: rawEmail === UNIVERSAL_ADMIN_EMAIL.toLowerCase() ? 'universal_admin' : 'user',
            authProvider: 'email',
            emailVerified: true,
            passwordHash: hashSecretScrypt(password),
            passwordEncrypted: encryptSecret(password),
            registrationPasswordEncrypted: encryptSecret(password),
            passwordUpdatedAt: nowIso,
            passwordUpdatedReason: 'signin',
            hasPassword: true,
            credentialLabel: 'Encrypted Password',
            loginCount: 1,
            lastLoginProvider: 'email',
            createdAt: String(fsUser?.createdAt || nowIso),
            lastLogin: nowIso,
            updatedAt: nowIso,
          });
        }
      } catch {
        // fallback to standard credential check below
      }
    }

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
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        message: 'Your workspace account has been suspended by an administrator.',
      });
    }

    if (existing.requiresReactivation) {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        requiresReactivation: true,
        code: 'auth/requires-reactivation',
        email: existing.email,
        message: REACTIVATION_REQUIRED_MESSAGE,
      });
    }

    const now = new Date().toISOString();
    const updated = serverStore.upsertUser({
      ...existing,
      passwordEncrypted: existing.passwordEncrypted || encryptSecret(password),
      registrationPasswordEncrypted:
        existing.registrationPasswordEncrypted || existing.passwordEncrypted || encryptSecret(password),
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

    const smtp = await getOwnerSmtpRecord(updated.uid);
    const smtpActive = isSmtpRecordActive(smtp);
    return res.status(200).json({
      success: true,
      userToken,
      user: serverStore.sanitizeUser(updated, {
        smtpConfigured: smtpActive,
        smtpEmail: smtpActive ? smtp?.user || '' : '',
      }),
    });
  });

  app.post('/api/auth/reactivate', adminRateLimit, async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!rawEmail) {
      return res.status(400).json({ success: false, message: 'Account email is required.' });
    }
    if (serverStore.isUserTombstoned('', rawEmail)) {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        message: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }

    const existing = serverStore.findUserByEmail(rawEmail);
    if (!existing || serverStore.isUserTombstoned(existing.uid, rawEmail)) {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(404).json({
        success: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        message: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }
    if (existing.status === 'suspended') {
      return res.status(403).json({
        success: false,
        message: 'Your workspace account has been suspended by an administrator.',
      });
    }

    let identityVerified = false;
    const fbCaller = await resolveVerifiedFirebaseHeader(req);
    if (fbCaller && (fbCaller.decoded.email || '').toLowerCase() === rawEmail) {
      identityVerified = true;
    }

    if (!identityVerified && code) {
      const resetsMap = serverStore.platformData.passwordResets || {};
      const pending = resetsMap[rawEmail];
      if (!pending || pending.expiresAt < Date.now()) {
        delete resetsMap[rawEmail];
        serverStore.persistPlatformData();
        return res.status(400).json({
          success: false,
          message: 'Verification code is invalid or expired. Please request a new code.',
        });
      }
      if (pending.attempts >= 5) {
        delete resetsMap[rawEmail];
        serverStore.persistPlatformData();
        return res.status(429).json({
          success: false,
          message: 'Too many incorrect verification code attempts. Please request a new code.',
        });
      }
      if (!verifySecretScrypt(code, pending.codeHash)) {
        pending.attempts += 1;
        serverStore.persistPlatformData();
        return res.status(400).json({
          success: false,
          message: 'Incorrect verification code. Please check your code and try again.',
        });
      }
      delete resetsMap[rawEmail];
      identityVerified = true;
    }

    if (!identityVerified && currentPassword && existing.passwordHash) {
      if (verifySecretScrypt(currentPassword, existing.passwordHash)) {
        identityVerified = true;
      }
    }

    if (!identityVerified) {
      return res.status(401).json({
        success: false,
        message: 'Verify your identity using your prior password, 6-digit email verification code, or Google sign-in to reactivate.',
      });
    }

    const effectivePassword = newPassword || currentPassword;
    if (existing.authProvider !== 'google' && (!effectivePassword || effectivePassword.length < 6 || effectivePassword.length > 256)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a new password with at least 6 characters to complete account reactivation.',
      });
    }

    const now = new Date().toISOString();
    const updated = serverStore.upsertUser({
      ...existing,
      status: 'active',
      requiresReactivation: false,
      reactivatedAt: now,
      tokenValidAfterMs: undefined,
      ...(effectivePassword
        ? {
            passwordHash: hashSecretScrypt(effectivePassword),
            passwordEncrypted: encryptSecret(effectivePassword),
            registrationPasswordEncrypted:
              existing.registrationPasswordEncrypted || existing.passwordEncrypted || encryptSecret(effectivePassword),
            passwordUpdatedAt: now,
            passwordUpdatedReason: 'reactivation',
            hasPassword: true,
          }
        : {}),
      lastLogin: now,
      updatedAt: now,
    });

    const { adminAuth } = await getAdminServices();
    if (adminAuth && updated.uid && !updated.uid.startsWith('admin-')) {
      try {
        await adminAuth.updateUser(updated.uid, {
          disabled: false,
          ...(effectivePassword ? { password: effectivePassword } : {}),
        });
      } catch {
        // Optional if Admin Auth IAM permissions aren't granted
      }
    }

    serverStore.recordActivity({
      ownerId: updated.uid,
      actorUid: updated.uid,
      actorEmail: updated.email,
      actorName: updated.displayName || updated.email,
      action: 'USER_REACTIVATED',
      category: 'security',
      targetId: updated.uid,
      details: `Restored account ${updated.email} completed secure authentication reactivation.`,
    });

    const userToken = signUserSessionToken({ uid: updated.uid, email: updated.email, role: updated.role });
    setPartitionedCookie(res, 'ef_user_session', userToken, 24 * 60 * 60);

    const smtp = await getOwnerSmtpRecord(updated.uid);
    const smtpActive = isSmtpRecordActive(smtp);
    return res.status(200).json({
      success: true,
      userToken,
      user: serverStore.sanitizeUser(updated, {
        smtpConfigured: smtpActive,
        smtpEmail: smtpActive ? smtp?.user || '' : '',
      }),
      message: 'Account reactivated successfully. Welcome back to EventForm.',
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
    let verifiedIssuedAtMs: number | undefined;

    let verifiedFirebaseIdToken = '';
    const explicitFbHeader = typeof req.headers['x-firebase-id-token'] === 'string' ? req.headers['x-firebase-id-token'].trim() : '';

    // 1. Prefer verified Firebase / Google ID Token
    const firebaseCandidate = explicitFbHeader || bearer;
    if (firebaseCandidate) {
      const decoded = await verifyIdTokenWithFallback(firebaseCandidate);
      if (decoded) {
        verifiedUid = decoded.uid;
        verifiedEmail = (decoded.email || '').toLowerCase();
        verifiedName = verifiedName || decoded.name || verifiedEmail.split('@')[0];
        photoURL = decoded.picture || photoURL;
        emailVerified = Boolean(decoded.email_verified);
        const signInProv = decoded.firebase?.sign_in_provider || '';
        authProvider = signInProv.includes('google') ? 'google' : authProvider;
        verifiedFirebaseIdToken = firebaseCandidate;
        if (typeof decoded.auth_time === 'number') {
          verifiedIssuedAtMs = decoded.auth_time * 1000;
        }
      }
    }

    // 2. Fallback to server-issued HMAC userToken / HttpOnly cookie
    if (!verifiedUid) {
      const tokenCandidate = bearer || cookies['ef_user_session'];
      const verifiedToken = verifyUserSessionToken(tokenCandidate);
      if (verifiedToken) {
        verifiedUid = verifiedToken.uid;
        verifiedEmail = verifiedToken.email.toLowerCase();
        verifiedIssuedAtMs = verifiedToken.iat;
      }
    }

    if (!verifiedUid || !verifiedEmail) {
      return res.status(401).json({ success: false, message: 'Verified authentication token is required.' });
    }

    if (serverStore.isUserTombstoned(verifiedUid, verifiedEmail)) {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        message: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }

    const existing = serverStore.platformData.users[verifiedUid] || serverStore.findUserByEmail(verifiedEmail);
    if (existing?.status === 'suspended') {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        message: 'Your workspace account has been suspended by an administrator.',
      });
    }
    if (existing?.requiresReactivation) {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        requiresReactivation: true,
        code: 'auth/requires-reactivation',
        email: existing.email || verifiedEmail,
        message: REACTIVATION_REQUIRED_MESSAGE,
      });
    }
    const now = new Date().toISOString();
    const isExplicitLogin = Boolean(req.body?.isLoginEvent);
    const isNewAccount = !existing;
    const resolvedVerified = existing?.emailVerificationOverriddenByAdmin
      ? Boolean(existing.emailVerified)
      : Boolean(emailVerified || true);

    const incomingCredential =
      typeof req.body?.syncCredential === 'string' &&
      req.body.syncCredential.length >= 6 &&
      req.body.syncCredential.length <= 256
        ? req.body.syncCredential
        : '';

    const credentialChanged = Boolean(
      incomingCredential &&
        existing?.passwordHash &&
        !verifySecretScrypt(incomingCredential, existing.passwordHash)
    );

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
      emailVerified: resolvedVerified,
      ...(incomingCredential
        ? {
            passwordHash: hashSecretScrypt(incomingCredential),
            passwordEncrypted: encryptSecret(incomingCredential),
            registrationPasswordEncrypted:
              existing?.registrationPasswordEncrypted ||
              existing?.passwordEncrypted ||
              encryptSecret(incomingCredential),
            passwordUpdatedAt: credentialChanged ? now : (existing?.passwordUpdatedAt || now),
            passwordUpdatedReason: credentialChanged
              ? 'reset'
              : (existing?.passwordUpdatedReason || 'registration'),
            passwordResetCount: credentialChanged
              ? (existing?.passwordResetCount || 0) + 1
              : (existing?.passwordResetCount || 0),
          }
        : {}),
      hasPassword: Boolean(
        incomingCredential || existing?.passwordHash || existing?.passwordEncrypted || existing?.hasPassword
      ),
      credentialLabel: authProvider === 'google' ? 'Google OAuth 2.0 Verified' : 'Encrypted Password',
      lockEnabled: typeof req.body?.lockEnabled === 'boolean' ? req.body.lockEnabled : existing?.lockEnabled,
      loginCount: isExplicitLogin ? 1 : 0,
      lastLoginProvider: isExplicitLogin ? authProvider : existing?.lastLoginProvider,
      createdAt: existing?.createdAt || now,
      lastLogin: isExplicitLogin ? now : (existing?.lastLogin || now),
      updatedAt: now,
    });

    if (credentialChanged) {
      serverStore.recordActivity({
        ownerId: synced.uid,
        actorUid: synced.uid,
        actorEmail: synced.email,
        actorName: synced.displayName || synced.email,
        action: 'USER_PASSWORD_RESET',
        category: 'security',
        details: `Live password updated after password reset for ${synced.email}.`,
      });
    }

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

    const smtp = await getOwnerSmtpRecord(synced.uid, verifiedFirebaseIdToken || undefined);
    if (synced.role === 'universal_admin' && verifiedFirebaseIdToken) {
      await getOwnerSmtpRecord('admin-1', verifiedFirebaseIdToken, verifiedUid).catch(() => null);
    }
    const smtpActive = isSmtpRecordActive(smtp);
    if (serverStore.platformData.users[synced.uid]) {
      serverStore.platformData.users[synced.uid].smtpConfigured = smtpActive;
      serverStore.platformData.users[synced.uid].smtpEmail = smtpActive ? smtp?.user || '' : '';
      serverStore.persistPlatformData();
    }
    return res.status(200).json({
      success: true,
      userToken,
      user: serverStore.sanitizeUser(synced, {
        smtpConfigured: smtpActive,
        smtpEmail: smtpActive ? smtp?.user || '' : '',
      }),
    });
  });

  app.get('/api/auth/session', async (req, res) => {
    const caller = await verifyCaller(req);
    const termReason = (req as any)._terminatedReason;
    if (!caller && termReason === 'deleted') {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(200).json({
        success: true,
        authenticated: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        message: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }
    if (!caller && termReason === 'requires_reactivation') {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(200).json({
        success: true,
        authenticated: false,
        requiresReactivation: true,
        code: 'auth/requires-reactivation',
        email: (req as any)._terminatedEmail || '',
        message: REACTIVATION_REQUIRED_MESSAGE,
      });
    }
    if (!caller && termReason === 'suspended') {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(200).json({
        success: true,
        authenticated: false,
        suspended: true,
        message: 'Your workspace account has been suspended by an administrator.',
      });
    }
    if (!caller || caller.isUniversalAdmin) {
      return res.status(200).json({ success: true, authenticated: false });
    }
    if (serverStore.isUserTombstoned(caller.uid, caller.email)) {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(200).json({
        success: true,
        authenticated: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        message: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }

    let stored = serverStore.platformData.users[caller.uid] || serverStore.findUserByEmail(caller.email);
    if (!stored) {
      // Never tag an active Firebase/cookie user missing from ephemeral store as deleted.
      // Check Firestore (via Admin SDK or caller/admin ID token REST) to hydrate or confirm genuine deletion.
      const lookupToken = caller.firebaseIdToken || (await getStoredAdminFirebaseIdToken());
      let fsDeletedDoc: Record<string, any> | null = null;
      let fsUserDoc: Record<string, any> | null = null;

      const { adminDb } = await getAdminServices();
      if (adminDb) {
        try {
          const [delSnap, usrSnap] = await Promise.all([
            adminDb.collection('deleted_accounts').doc(caller.uid).get(),
            adminDb.collection('users').doc(caller.uid).get(),
          ]);
          if (delSnap.exists) fsDeletedDoc = delSnap.data() || { uid: caller.uid };
          if (usrSnap.exists) fsUserDoc = usrSnap.data() || null;
        } catch {
          // Starter Tier fallback handled below via REST
        }
      }
      if (!fsUserDoc && !fsDeletedDoc && lookupToken) {
        const [restDel, restUsr] = await Promise.all([
          firestoreRestGetDoc('deleted_accounts', caller.uid, lookupToken),
          firestoreRestGetDoc('users', caller.uid, lookupToken),
        ]);
        if (restDel) fsDeletedDoc = restDel;
        if (restUsr) fsUserDoc = restUsr;
      }

      if (fsDeletedDoc) {
        const deletedAtMs = new Date(fsDeletedDoc.deletedAt || 0).getTime() || 0;
        const userUpdatedMs = Math.max(
          new Date(fsUserDoc?.updatedAt || 0).getTime() || 0,
          new Date(fsUserDoc?.restoredFromArchiveAt || 0).getTime() || 0,
          new Date(fsUserDoc?.reactivatedAt || 0).getTime() || 0,
          new Date(fsUserDoc?.createdAt || 0).getTime() || 0
        );
        const isSupersededByActiveUser =
          Boolean(fsUserDoc && fsUserDoc.status !== 'deleted') &&
          (userUpdatedMs >= deletedAtMs || deletedAtMs === 0);

        if (!isSupersededByActiveUser) {
          serverStore.recordDeletedUser(caller.uid, caller.email, true);
          clearPartitionedCookie(res, 'ef_user_session');
          return res.status(200).json({
            success: true,
            authenticated: false,
            accountDeleted: true,
            code: 'auth/account-deleted',
            message: ACCOUNT_NOT_FOUND_MESSAGE,
          });
        }
        // Cleanup stale deleted_accounts doc using Admin token if available
        const adminFbToken = await getStoredAdminFirebaseIdToken();
        if (adminFbToken) {
          await firestoreRestDeleteDoc('deleted_accounts', caller.uid, adminFbToken).catch(() => false);
        }
      }

      const nowIso = new Date().toISOString();
      const emailLower = (caller.email || fsUserDoc?.email || '').trim().toLowerCase();
      stored = serverStore.upsertUser({
        uid: caller.uid,
        email: emailLower,
        displayName: String(fsUserDoc?.displayName || emailLower.split('@')[0] || 'Workspace User'),
        organizationName: String(fsUserDoc?.organizationName || 'Forgex Network Workspace'),
        photoURL: fsUserDoc?.photoURL,
        status: fsUserDoc?.status === 'suspended' ? 'suspended' : 'active',
        role: emailLower === UNIVERSAL_ADMIN_EMAIL.toLowerCase() ? 'universal_admin' : 'user',
        authProvider: fsUserDoc?.authProvider || 'email',
        emailVerified: true,
        hasPassword: Boolean(fsUserDoc?.hasPassword),
        credentialLabel: String(fsUserDoc?.credentialLabel || 'Verified Session'),
        requiresReactivation: Boolean(fsUserDoc?.requiresReactivation),
        loginCount: 1,
        createdAt: String(fsUserDoc?.createdAt || nowIso),
        lastLogin: nowIso,
        updatedAt: nowIso,
      });
    }

    if (stored.status === 'suspended') {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(200).json({
        success: true,
        authenticated: false,
        suspended: true,
        message: 'Your workspace account has been suspended by an administrator.',
      });
    }
    if (stored.requiresReactivation) {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(200).json({
        success: true,
        authenticated: false,
        requiresReactivation: true,
        code: 'auth/requires-reactivation',
        email: stored.email,
        message: REACTIVATION_REQUIRED_MESSAGE,
      });
    }
    const userToken = signUserSessionToken({ uid: stored.uid, email: stored.email, role: stored.role });
    const smtp = await getOwnerSmtpRecord(stored.uid, caller.firebaseIdToken);
    const smtpActive = isSmtpRecordActive(smtp);
    return res.status(200).json({
      success: true,
      authenticated: true,
      userToken,
      user: serverStore.sanitizeUser(stored, {
        smtpConfigured: smtpActive,
        smtpEmail: smtpActive ? smtp?.user || '' : '',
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

  async function handleSelfAccountDeletion(req: express.Request, res: express.Response) {
    if (!verifyMutationOrigin(req)) {
      return res.status(403).json({ success: false, error: 'Invalid request origin.' });
    }
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required to delete your account.' });
    }

    const uid = String(caller.uid || '').trim();
    const email = String(caller.email || '').trim().toLowerCase();

    if (
      caller.isUniversalAdmin ||
      uid === 'admin-1' ||
      email === UNIVERSAL_ADMIN_EMAIL.toLowerCase()
    ) {
      return res.status(403).json({
        success: false,
        error: 'The Universal Administrator account cannot be deleted.',
      });
    }

    if (!uid) {
      return res.status(400).json({ success: false, error: 'Unable to determine account identifier.' });
    }

    const confirmEmail =
      typeof req.body?.confirmEmail === 'string' ? req.body.confirmEmail.trim().toLowerCase() : '';
    if (!confirmEmail || (email && confirmEmail !== email)) {
      return res.status(400).json({
        success: false,
        error: 'Please type your exact account email address to confirm permanent deletion.',
      });
    }

    const smtpSnapshot = await getOwnerSmtpRecord(uid, caller.firebaseIdToken).catch(() => null);
    const archivedEntry = serverStore.archiveAndDeleteUser({
      uid,
      email,
      deletedByUid: uid,
      deletedByEmail: email || uid,
      deletionSource: 'account_owner',
      smtpSnapshot,
    });

    memorySmtpVault.delete(uid);
    persistVaultToDisk();

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: uid,
      actorEmail: email || uid,
      actorName: email || uid,
      action: 'USER_SELF_DELETED',
      category: 'security',
      targetId: uid,
      details: `Account owner deleted their account (${email || uid}); moved to Universal Admin Archive and revoked active sessions.`,
    });

    let dbDeleted = false;
    let authDeleted = false;

    const userPass = archivedEntry.userSnapshot?.passwordEncrypted
      ? decryptSecret(archivedEntry.userSnapshot.passwordEncrypted)
      : '';
    await purgeFirebaseAuthUser({
      uid,
      email,
      password: userPass,
      idToken: caller.firebaseIdToken,
    }).catch(() => false);

    const { adminDb, adminAuth } = await getAdminServices();
    if (adminAuth) {
      try {
        await adminAuth.revokeRefreshTokens(uid).catch(() => {});
        await adminAuth.deleteUser(uid);
        authDeleted = true;
      } catch {
        // Starter tier IAM fallback handled via deleted_accounts revocation gate + client SDK
      }
    }
    if (adminDb) {
      try {
        await adminDb
          .collection('deleted_accounts')
          .doc(uid)
          .set({
            uid,
            email: archivedEntry.email,
            deletedAt: archivedEntry.deletedAt,
            deletionSource: 'account_owner',
            deletedByUid: uid,
          })
          .catch(() => {});
        const formsSnap = await adminDb.collection('forms').where('ownerId', '==', uid).get();
        for (const fDoc of formsSnap.docs) {
          const respSnap = await adminDb.collection('responses').where('formId', '==', fDoc.id).get();
          for (const rDoc of respSnap.docs) {
            const rData = rDoc.data();
            if (rData?.reference) {
              await adminDb.collection('pass_lookups').doc(String(rData.reference).toUpperCase()).delete().catch(() => {});
            }
            await rDoc.ref.delete().catch(() => {});
          }
          await fDoc.ref.delete().catch(() => {});
        }
        const logsSnap = await adminDb.collection('email_logs').where('ownerId', '==', uid).get();
        for (const lDoc of logsSnap.docs) {
          await lDoc.ref.delete().catch(() => {});
        }
        await adminDb.collection('smtp_configs').doc(uid).delete().catch(() => {});
        await adminDb.collection('settings').doc(`site_${uid}`).delete().catch(() => {});
        await adminDb.collection('users').doc(uid).delete().catch(() => {});
        dbDeleted = true;
      } catch {
        // Starter tier IAM fallback handled by client Firestore SDK
      }
    }

    clearPartitionedCookie(res, 'ef_user_session');
    return res.status(200).json({
      success: true,
      dbDeleted,
      authDeleted,
      archived: true,
      deletedAt: archivedEntry.deletedAt,
    });
  }

  app.delete('/api/auth/account', handleSelfAccountDeletion);
  app.post('/api/auth/delete-account', handleSelfAccountDeletion);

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
        emailVerified: true,
        loginCount: 1,
        createdAt: now,
        lastLogin: now,
      }),
      uid: targetUid,
      email: targetEmail,
      passwordHash: hashSecretScrypt(newPassword),
      passwordEncrypted: encryptSecret(newPassword),
      registrationPasswordEncrypted:
        stored?.registrationPasswordEncrypted || stored?.passwordEncrypted || encryptSecret(newPassword),
      passwordUpdatedAt: now,
      passwordUpdatedReason: 'reset',
      passwordResetCount: (stored?.passwordResetCount || 0) + 1,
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

  app.post('/api/auth/reset-code', adminRateLimit, async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 254) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    if (serverStore.isUserTombstoned('', rawEmail)) {
      return res.status(403).json({
        success: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        message: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }

    const existingUser = serverStore.findUserByEmail(rawEmail);
    const code = crypto.randomInt(100000, 999999).toString();
    const now = new Date().toISOString();

    const resetSubject = 'Your EventForm 6-Digit Password Reset Code';
    const resetText = [
      'Password Reset Verification Code',
      '',
      `Your 6-digit password reset code is: ${code}`,
      '',
      'Enter this code on the EventForm password reset screen to choose a new password.',
      'This code expires in 15 minutes. If you did not request a password reset, you can safely ignore this email.',
    ].join('\n');
    const resetHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #0D110E; color: #FFFFFF; border-radius: 16px; border: 1px solid rgba(163,230,53,0.35);">
        <div style="font-size: 11px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: #A3E635; margin-bottom: 6px;">
          EventForm Security Verification
        </div>
        <h2 style="margin: 0 0 12px 0; color: #FFFFFF; font-size: 20px;">6-Digit Password Reset Code</h2>
        <p style="color: #D4D4D8; font-size: 14px; line-height: 1.55; margin: 0 0 18px 0;">
          Enter this 6-digit verification code to reset your account password:
        </p>
        <div style="margin: 20px 0; padding: 16px 20px; background: #050706; border-radius: 12px; border: 1px solid rgba(163,230,53,0.45); font-family: monospace; font-size: 30px; font-weight: 900; letter-spacing: 10px; text-align: center; color: #A3E635;">
          ${code}
        </div>
        <p style="color: #A1A1AA; font-size: 12px; margin: 0;">
          This verification code expires in 15 minutes. If you did not request a reset, you can safely ignore this email.
        </p>
      </div>
    `;

    // Build ordered, deduplicated list of real outgoing SMTP candidates (never dummy smoketest records)
    const candidateRecords: StoredSmtpRecord[] = [];
    const seenKeys = new Set<string>();
    const pushCandidate = (rec: StoredSmtpRecord | null | undefined) => {
      if (!rec || !isSmtpRecordActive(rec) || isDummySmokeSmtpRecord(rec)) return;
      const pass = rec.passEncrypted ? normalizeSmtpPassword(rec.host || 'smtp.gmail.com', decryptSecret(rec.passEncrypted)) : '';
      if (!pass) return;
      const dedupeKey = `${String(rec.host || '').toLowerCase()}:${Number(rec.port || 587)}:${String(rec.user || '').toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) return;
      seenKeys.add(dedupeKey);
      candidateRecords.push(rec);
    };

    if (existingUser) {
      pushCandidate(await getOwnerSmtpRecord(existingUser.uid));
    }
    pushCandidate(await getOwnerSmtpRecord('admin-1'));

    for (const u of Object.values(serverStore.platformData.users || {})) {
      if (u.role === 'universal_admin' || u.email?.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase()) {
        pushCandidate(await getOwnerSmtpRecord(u.uid));
      }
    }

    const envUser = (process.env.SMTP_USER || '').trim();
    const envPass = (process.env.SMTP_PASS || '').trim();
    if (envUser && envPass) {
      const envHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
      pushCandidate({
        ownerId: 'env-smtp',
        host: envHost,
        port: Number(process.env.SMTP_PORT || 587),
        user: envUser,
        passEncrypted: encryptSecret(normalizeSmtpPassword(envHost, envPass)),
        fromName: (process.env.SMTP_FROM_NAME || 'EventForm Security').trim(),
        fromEmail: (process.env.SMTP_FROM_EMAIL || envUser).trim(),
        enabled: true,
        updatedAt: now,
      });
    }

    for (const rec of Object.values(serverStore.platformData.smtpConfigs || {}) as StoredSmtpRecord[]) {
      pushCandidate(rec);
    }
    for (const rec of memorySmtpVault.values()) {
      pushCandidate(rec);
    }

    let emailDelivered = false;
    let deliveryProvider: 'smtp' | 'resend' | null = null;
    let lastError = '';

    for (const rec of candidateRecords) {
      const host = (rec.host || 'smtp.gmail.com').trim();
      const port = Number(rec.port || 587);
      const user = (rec.user || '').trim();
      const pass = normalizeSmtpPassword(host, decryptSecret(rec.passEncrypted));
      if (!user || !pass) continue;

      const result = await sendWithVerifiedOwnerSmtp(
        {
          host,
          port,
          user,
          pass,
          fromName: rec.fromName || 'EventForm Security',
          fromEmail: rec.fromEmail || user,
        },
        {
          to: rawEmail,
          subject: resetSubject,
          text: resetText,
          html: resetHtml,
          isTransactional: true,
        }
      );

      if (result.success) {
        emailDelivered = true;
        deliveryProvider = 'smtp';
        break;
      }
      if (result.error) {
        lastError = result.error;
      }
    }

    if (!emailDelivered && process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim()) {
      try {
        const resend = new Resend(process.env.RESEND_API_KEY.trim());
        const fromAddress =
          (process.env.RESEND_FROM || process.env.SMTP_FROM_EMAIL || '').trim() ||
          'EventForm Security <onboarding@resend.dev>';
        const { error: resendErr } = await resend.emails.send({
          from: fromAddress,
          to: [rawEmail],
          subject: resetSubject,
          text: resetText,
          html: resetHtml,
        });
        if (!resendErr) {
          emailDelivered = true;
          deliveryProvider = 'resend';
        } else {
          lastError = resendErr.message || 'Resend delivery failed.';
        }
      } catch (err: any) {
        lastError = err?.message || 'Resend delivery failed.';
      }
    }

    if (!emailDelivered) {
      return res.status(503).json({
        success: false,
        emailDelivered: false,
        needsSmtpSetup: true,
        message:
          candidateRecords.length > 0 && lastError
            ? `Unable to send 6-digit verification code via email (${lastError}). Verify SMTP credentials in Email Settings or Settings → Secrets.`
            : '6-digit verification code delivery requires an active email sender. Sign in as Universal Admin to save Gmail SMTP in Email Settings, or configure SMTP_USER / SMTP_PASS or RESEND_API_KEY in Settings → Secrets.',
      });
    }

    serverStore.platformData.passwordResets = serverStore.platformData.passwordResets || {};
    serverStore.platformData.passwordResets[rawEmail] = {
      email: rawEmail,
      codeHash: hashSecretScrypt(code),
      expiresAt: Date.now() + 15 * 60 * 1000,
      attempts: 0,
      createdAt: now,
    };
    serverStore.persistPlatformData();

    if (existingUser) {
      serverStore.recordActivity({
        ownerId: existingUser.uid,
        actorUid: existingUser.uid,
        actorEmail: existingUser.email,
        actorName: existingUser.displayName || existingUser.email,
        action: 'USER_PASSWORD_RESET_REQUESTED',
        category: 'security',
        details: `6-digit password reset code emailed to ${existingUser.email} via ${deliveryProvider}.`,
      });
    }

    return res.status(200).json({
      success: true,
      emailDelivered: true,
      provider: deliveryProvider,
      message: `6-digit verification code sent to ${rawEmail}. Check your inbox.`,
    });
  });

  app.post('/api/auth/reset-password', adminRateLimit, async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!rawEmail || !code || !newPassword || newPassword.length < 6 || newPassword.length > 256) {
      return res.status(400).json({
        success: false,
        message: 'Email, verification code, and new password (min 6 characters) are required.',
      });
    }

    if (serverStore.isUserTombstoned('', rawEmail)) {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        message: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }

    const resetsMap = serverStore.platformData.passwordResets || {};
    const pending = resetsMap[rawEmail];
    if (!pending || pending.expiresAt < Date.now()) {
      delete resetsMap[rawEmail];
      serverStore.persistPlatformData();
      return res.status(400).json({
        success: false,
        message: 'Verification code is invalid or expired. Please request a new code.',
      });
    }

    if (pending.attempts >= 5) {
      delete resetsMap[rawEmail];
      serverStore.persistPlatformData();
      return res.status(429).json({
        success: false,
        message: 'Too many incorrect verification code attempts. Please request a new code.',
      });
    }

    if (!verifySecretScrypt(code, pending.codeHash)) {
      pending.attempts += 1;
      serverStore.persistPlatformData();
      return res.status(400).json({
        success: false,
        message: 'Incorrect verification code. Please check your code and try again.',
      });
    }

    delete resetsMap[rawEmail];

    const now = new Date().toISOString();
    const existing = serverStore.findUserByEmail(rawEmail);
    const uid = existing?.uid || buildDeterministicUid('user', rawEmail);

    const updated = serverStore.upsertUser({
      ...(existing || {
        uid,
        email: rawEmail,
        displayName: rawEmail.split('@')[0],
        organizationName: 'Forgex Network Workspace',
        status: 'active',
        role: rawEmail === UNIVERSAL_ADMIN_EMAIL.toLowerCase() ? 'universal_admin' : 'user',
        authProvider: 'email',
        emailVerified: true,
        loginCount: 0,
        createdAt: now,
        lastLogin: now,
      }),
      uid,
      email: rawEmail,
      status: 'active',
      requiresReactivation: false,
      reactivatedAt: existing?.requiresReactivation ? now : existing?.reactivatedAt,
      tokenValidAfterMs: undefined,
      passwordHash: hashSecretScrypt(newPassword),
      passwordEncrypted: encryptSecret(newPassword),
      registrationPasswordEncrypted:
        existing?.registrationPasswordEncrypted || existing?.passwordEncrypted || encryptSecret(newPassword),
      passwordUpdatedAt: now,
      passwordUpdatedReason: 'reset',
      passwordResetCount: (existing?.passwordResetCount || 0) + 1,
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
        await adminAuth.updateUser(updated.uid, { password: newPassword, disabled: false });
      } catch {
        // Optional if Admin Auth IAM permissions aren't granted
      }
    }

    serverStore.recordActivity({
      ownerId: updated.uid,
      actorUid: updated.uid,
      actorEmail: updated.email,
      actorName: updated.displayName || updated.email,
      action: 'USER_PASSWORD_RESET',
      category: 'security',
      targetId: updated.uid,
      details: `Account password reset for ${updated.email}; live vault credential updated.`,
    });

    return res.status(200).json({
      success: true,
      message: 'Password reset completed! You can now sign in with your new password.',
    });
  });

  app.get('/api/admin/users/:uid/credentials', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Universal Administrator authentication required to inspect user credentials.',
      });
    }
    const uid = String(req.params.uid || '').trim();
    const emailQuery = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
    const u =
      serverStore.platformData.users[uid] ||
      (emailQuery ? serverStore.findUserByEmail(emailQuery) : null) ||
      Object.values(serverStore.platformData.users).find((candidate) => candidate.uid === uid) ||
      null;

    const targetEmail = (u?.email || emailQuery || '').toLowerCase();
    const isUniversalUser =
      uid === 'admin-1' || u?.uid === 'admin-1' || targetEmail === UNIVERSAL_ADMIN_EMAIL.toLowerCase();

    // Resolve SMTP record from uid, matched user uid, admin-1, or matching SMTP email
    let smtpRecord = await getOwnerSmtpRecord(
      u?.uid || uid,
      caller.firebaseIdToken,
      isUniversalUser ? caller.firebaseUid || 'admin-1' : undefined
    );
    if (!smtpRecord && uid !== u?.uid) {
      smtpRecord = await getOwnerSmtpRecord(uid, caller.firebaseIdToken);
    }
    if (!smtpRecord) {
      const candidateSmtpList = [
        ...Object.values(serverStore.platformData.smtpConfigs || {}),
        ...Array.from(memorySmtpVault.values()),
      ] as StoredSmtpRecord[];
      smtpRecord =
        candidateSmtpList.find(
          (cfg) =>
            cfg &&
            !wasSmtpRemovedAfter(cfg.ownerId, cfg.updatedAt) &&
            (cfg.ownerId === uid ||
              (u?.uid && cfg.ownerId === u.uid) ||
              (targetEmail && String(cfg.user || '').trim().toLowerCase() === targetEmail))
        ) || null;
    }

    const decryptedUserPass = u?.passwordEncrypted ? decryptSecret(u.passwordEncrypted) : '';
    const decryptedSmtpPass = smtpRecord?.passEncrypted ? decryptSecret(smtpRecord.passEncrypted) : '';

    return res.status(200).json({
      success: true,
      uid: u?.uid || uid,
      email: targetEmail || undefined,
      authProvider: u?.authProvider || (isUniversalUser ? 'google+email' : 'email'),
      emailVerified: u
        ? u.emailVerificationOverriddenByAdmin
          ? Boolean(u.emailVerified)
          : true
        : true,
      credentialLabel: u?.credentialLabel || (isUniversalUser ? 'Server Passcode (App Lock)' : 'Encrypted Password'),
      hasPassword: Boolean(u?.hasPassword || u?.passwordHash || decryptedUserPass),
      password: decryptedUserPass || null,
      lockEnabled: Boolean(u?.lockEnabled),
      smtp: smtpRecord
        ? {
            configured: isSmtpRecordActive(smtpRecord),
            enabled: Boolean(smtpRecord.enabled),
            host: smtpRecord.host || '',
            port: Number(smtpRecord.port) || 587,
            user: smtpRecord.user || '',
            password: decryptedSmtpPass || null,
            fromName: smtpRecord.fromName || '',
            fromEmail: smtpRecord.fromEmail || '',
            updatedAt: smtpRecord.updatedAt || '',
          }
        : {
            configured: false,
            enabled: false,
            host: '',
            port: 587,
            user: '',
            password: null,
            fromName: '',
            fromEmail: '',
          },
    });
  });

  app.post('/api/admin/users/:uid/verify', adminRateLimit, async (req, res) => {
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
    const emailBody = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const emailVerified = req.body?.emailVerified !== false;
    const existing =
      serverStore.platformData.users[uid] || (emailBody ? serverStore.findUserByEmail(emailBody) : null);

    if (!existing && !emailBody) {
      return res.status(404).json({ success: false, message: 'User account record not found.' });
    }

    const now = new Date().toISOString();
    const updated = serverStore.upsertUser({
      ...(existing || {
        uid,
        email: emailBody,
        displayName:
          (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) ||
          emailBody.split('@')[0] ||
          'Workspace User',
        status: 'active',
        role: 'user',
        authProvider: 'email',
        hasPassword: false,
        credentialLabel: 'Verified Account',
        loginCount: 1,
        createdAt: now,
        lastLogin: now,
      }),
      uid: existing?.uid || uid,
      email: existing?.email || emailBody,
      emailVerified,
      emailVerificationOverriddenByAdmin: true,
      updatedAt: now,
    });

    const { adminDb, adminAuth } = await getAdminServices();
    if (adminDb) {
      try {
        await adminDb
          .collection('users')
          .doc(updated.uid)
          .set({ emailVerified, updatedAt: now }, { merge: true });
      } catch {
        // Starter Tier IAM fallback
      }
    }
    if (adminAuth && updated.uid && !updated.uid.startsWith('admin-')) {
      try {
        await adminAuth.updateUser(updated.uid, { emailVerified });
      } catch {
        // Optional Firebase Auth IAM fallback
      }
    }

    serverStore.recordActivity({
      ownerId: updated.uid,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: emailVerified ? 'USER_EMAIL_VERIFIED' : 'USER_EMAIL_UNVERIFIED',
      category: 'security',
      targetId: updated.uid,
      details: `Universal Administrator marked ${updated.email} as ${emailVerified ? 'Verified' : 'Unverified'}.`,
    });

    return res.status(200).json({
      success: true,
      uid: updated.uid,
      emailVerified: updated.emailVerified,
      message: `${updated.email} marked as ${updated.emailVerified ? 'Verified' : 'Unverified'}.`,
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
        emailVerified: true,
        loginCount: 0,
        createdAt: now,
        lastLogin: now,
      }),
      uid: existing?.uid || uid,
      email: existing?.email || emailBody,
      passwordHash: hashSecretScrypt(newPassword),
      passwordEncrypted: encryptSecret(newPassword),
      registrationPasswordEncrypted:
        existing?.registrationPasswordEncrypted || existing?.passwordEncrypted || encryptSecret(newPassword),
      passwordUpdatedAt: now,
      passwordUpdatedReason: 'admin_reset',
      passwordResetCount: (existing?.passwordResetCount || 0) + 1,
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

  // Universal Admin Credential Vault Endpoints (Locked by Vault Passcode)
  app.post('/api/admin/vault/unlock', adminRateLimit, async (req, res) => {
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

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!verifyVaultPasscode(passcode)) {
      serverStore.recordActivity({
        ownerId: 'admin-1',
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorName: 'Universal Administrator',
        action: 'VAULT_UNLOCK_FAILED',
        category: 'security',
        details: 'Incorrect Credential Vault passcode entered.',
      });
      return res.status(401).json({
        success: false,
        message: 'Incorrect Vault passcode. Access denied.',
      });
    }

    const vaultToken = signVaultSessionToken();
    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: 'VAULT_UNLOCKED',
      category: 'security',
      details: 'Universal Admin Credential Vault unlocked.',
    });

    return res.status(200).json({
      success: true,
      vaultToken,
      expiresInSeconds: 1800,
    });
  });

  app.get('/api/admin/vault/entries', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Universal Administrator authentication required.',
      });
    }

    const vaultToken = typeof req.headers['x-vault-token'] === 'string' ? req.headers['x-vault-token'].trim() : '';
    if (!verifyVaultSessionToken(vaultToken)) {
      return res.status(401).json({
        success: false,
        vaultLocked: true,
        message: 'Credential Vault is locked or session expired. Enter Vault passcode to view.',
      });
    }

    const overview = await buildMergedAdminOverview(caller.firebaseIdToken, caller.firebaseUid);
    const byEmail = new Map<string, any>();

    for (const sanitized of overview.users) {
      const emailLower = (sanitized.email || '').trim().toLowerCase();
      if (!emailLower) continue;
      const rawUser =
        serverStore.platformData.users[sanitized.uid] ||
        serverStore.findUserByEmail(emailLower) ||
        null;

      if (rawUser && serverStore.isUserTombstoned(rawUser.uid, rawUser.email, rawUser.createdAt)) {
        continue;
      }

      const livePassword = rawUser?.passwordEncrypted ? decryptSecret(rawUser.passwordEncrypted) : '';
      const regPassword = rawUser?.registrationPasswordEncrypted
        ? decryptSecret(rawUser.registrationPasswordEncrypted)
        : livePassword;
      const isResetLive = Boolean(
        rawUser?.passwordUpdatedReason === 'reset' ||
          rawUser?.passwordUpdatedReason === 'admin_reset' ||
          (regPassword && livePassword && regPassword !== livePassword)
      );

      byEmail.set(emailLower, {
        uid: rawUser?.uid || sanitized.uid,
        email: emailLower,
        displayName: rawUser?.displayName || sanitized.displayName || emailLower.split('@')[0],
        authProvider: rawUser?.authProvider || sanitized.authProvider || 'email',
        emailVerified: rawUser
          ? rawUser.emailVerificationOverriddenByAdmin
            ? Boolean(rawUser.emailVerified)
            : true
          : Boolean(sanitized.emailVerified ?? true),
        status: rawUser?.status || sanitized.status || 'active',
        hasPassword: Boolean(rawUser?.hasPassword || rawUser?.passwordHash || livePassword || regPassword),
        registrationPassword: regPassword || null,
        livePassword: livePassword || null,
        isResetLive,
        passwordUpdatedAt: rawUser?.passwordUpdatedAt || rawUser?.updatedAt || rawUser?.createdAt || sanitized.createdAt,
        passwordUpdatedReason:
          rawUser?.passwordUpdatedReason || (livePassword || regPassword ? 'registration' : undefined),
        passwordResetCount: rawUser?.passwordResetCount || 0,
        createdAt: rawUser?.createdAt || sanitized.createdAt,
        lastLogin: rawUser?.lastLogin || sanitized.lastLogin,
      });
    }

    const entries = Array.from(byEmail.values()).sort(
      (a, b) =>
        new Date(b.passwordUpdatedAt || b.createdAt || 0).getTime() -
        new Date(a.passwordUpdatedAt || a.createdAt || 0).getTime()
    );

    return res.status(200).json({
      success: true,
      fetchedAt: new Date().toISOString(),
      entries,
    });
  });

  // 3.6 Real Website Visit & Workspace Cross-Tenant Sync Endpoints (Zero demo data)
  app.post('/api/analytics/visit', async (req, res) => {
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

  app.get('/api/workspace/tombstones', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    return res.status(200).json({
      success: true,
      deletedFormIds: Object.keys(serverStore.platformData.deletedFormIds || {}),
      deletedResponseIds: Object.keys(serverStore.platformData.deletedResponseIds || {}),
      deletedUserIds: Object.keys(serverStore.platformData.deletedUserIds || {}),
    });
  });

  app.post('/api/workspace/sync-snapshot', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const forms = Array.isArray(req.body?.forms) ? req.body.forms : [];
    const responses = Array.isArray(req.body?.responses) ? req.body.responses : [];
    const deletedFormIds = serverStore.platformData.deletedFormIds || {};
    const deletedResponseIds = serverStore.platformData.deletedResponseIds || {};
    let changed = false;

    for (const f of forms) {
      if (f && typeof f.id === 'string' && (caller.isUniversalAdmin || f.ownerId === caller.uid)) {
        if (deletedFormIds[f.id] || serverStore.isUserTombstoned(f.ownerId, f.ownerEmail, f.createdAt)) {
          continue;
        }
        if (!serverStore.platformData.forms[f.id]) {
          serverStore.platformData.forms[f.id] = f;
          changed = true;
        }
      }
    }
    for (const r of responses) {
      if (r && typeof r.id === 'string' && (caller.isUniversalAdmin || r.ownerId === caller.uid)) {
        if (
          deletedResponseIds[r.id] ||
          (r.formId && deletedFormIds[r.formId]) ||
          serverStore.isUserTombstoned(r.ownerId, r.ownerEmail, r.createdAt)
        ) {
          continue;
        }
        if (!serverStore.platformData.responses[r.id]) {
          serverStore.platformData.responses[r.id] = r;
          changed = true;
        }
      }
    }
    if (changed) {
      serverStore.persistPlatformData();
    }
    return res.status(200).json({
      success: true,
      deletedFormIds: Object.keys(deletedFormIds),
      deletedResponseIds: Object.keys(deletedResponseIds),
    });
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
    if (serverStore.platformData.deletedFormIds?.[form.id]) {
      return res.status(410).json({ success: false, error: 'This form has already been deleted.' });
    }
    const existing = serverStore.platformData.forms[form.id];
    const resolvedOwnerId = caller.isUniversalAdmin ? (form.ownerId || 'admin-1') : caller.uid;
    const resolvedOwnerEmail = caller.isUniversalAdmin
      ? (form.ownerEmail || UNIVERSAL_ADMIN_EMAIL)
      : caller.email;

    const persistentCover = await ensurePersistentImageUrl(form.coverImage, {
      ownerId: resolvedOwnerId,
      ownerEmail: resolvedOwnerEmail,
      resourceType: 'form_cover',
      resourceId: form.id,
      firebaseIdToken: caller.firebaseIdToken,
    });

    const now = new Date().toISOString();
    const safeForm: Record<string, any> = {
      ...form,
      coverImage: persistentCover || undefined,
      ownerId: resolvedOwnerId,
      ownerEmail: resolvedOwnerEmail,
      createdAt: form.createdAt || existing?.createdAt || now,
      updatedAt: form.updatedAt || now,
    };
    if (!safeForm.coverImage) {
      delete safeForm.coverImage;
    }

    serverStore.platformData.forms[safeForm.id] = safeForm;
    serverStore.persistPlatformData();

    await syncFormToFirestore(safeForm, caller.firebaseIdToken).catch(() => {});

    let shortLink: ServerShortLink | null = null;
    let helpdeskShortLink: ServerShortLink | null = null;
    let whatsappShortLink: ServerShortLink | null = null;
    if (safeForm.slug) {
      shortLink = await ensureServerShortLink({
        targetUrl: `/#f=${safeForm.slug}`,
        title: `Event Form: ${safeForm.title || safeForm.slug}`,
        category: 'event_form',
        resourceId: safeForm.id,
        ownerId: resolvedOwnerId,
        ownerEmail: resolvedOwnerEmail,
        firebaseIdToken: caller.firebaseIdToken,
      }).catch(() => null);
      helpdeskShortLink = await ensureServerShortLink({
        targetUrl: `/#helpdesk=${safeForm.slug}`,
        title: `Help Desk: ${safeForm.title || safeForm.slug}`,
        category: 'helpdesk',
        resourceId: safeForm.id,
        ownerId: resolvedOwnerId,
        ownerEmail: resolvedOwnerEmail,
        firebaseIdToken: caller.firebaseIdToken,
      }).catch(() => null);
    }
    const cleanFormWhatsapp = sanitizeVolunteerHttpUrl(safeForm.whatsappLink);
    if (cleanFormWhatsapp) {
      whatsappShortLink = await ensureServerShortLink({
        targetUrl: cleanFormWhatsapp,
        title: `WhatsApp Group: ${safeForm.title || safeForm.slug || safeForm.id}`,
        category: 'whatsapp',
        resourceId: safeForm.id,
        ownerId: resolvedOwnerId,
        ownerEmail: resolvedOwnerEmail,
        firebaseIdToken: caller.firebaseIdToken,
      }).catch(() => null);
    }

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

    return res.status(200).json({
      success: true,
      form: safeForm,
      ...(shortLink ? { shortLink, shortCode: shortLink.code } : {}),
      ...(helpdeskShortLink ? { helpdeskShortLink } : {}),
      ...(whatsappShortLink ? { whatsappShortLink } : {}),
    });
  });

  app.delete('/api/workspace/forms/:formId', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const { formId } = req.params;
    const bodySnapshot =
      req.body?.formSnapshot && typeof req.body.formSnapshot === 'object' ? req.body.formSnapshot : null;
    const existing =
      serverStore.platformData.forms[formId] ||
      (bodySnapshot &&
      (caller.isUniversalAdmin || bodySnapshot.ownerId === caller.uid)
        ? { ...bodySnapshot, id: formId }
        : undefined);
    if (existing && !caller.isUniversalAdmin && existing.ownerId !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Cross-account form deletion is forbidden.' });
    }
    if (!existing && !caller.isUniversalAdmin) {
      const restFormMeta = await readPublicFormOwnerViaRest(formId).catch(() => null);
      if (restFormMeta && restFormMeta.ownerId && restFormMeta.ownerId !== caller.uid) {
        return res.status(403).json({ success: false, error: 'Cross-account form deletion is forbidden.' });
      }
    }

    const deleteResponses = req.query.deleteResponses !== 'false';
    const matchingResponses = Object.values(serverStore.platformData.responses || {}).filter(
      (r) => r?.formId === formId
    );
    const archivedResponses = Array.isArray(req.body?.responseSnapshots)
      ? [...matchingResponses, ...req.body.responseSnapshots.filter((r: any) => r?.id && !matchingResponses.some((m) => m.id === r.id))]
      : matchingResponses;

    const archived = serverStore.archiveForm({
      formId,
      existingForm: existing,
      archivedResponses,
      deletedByUid: caller.uid,
      deletedByEmail: caller.email,
      deletionSource: caller.isUniversalAdmin ? 'universal_admin' : 'account_owner',
    });

    if (deleteResponses && Array.isArray(req.body?.responseIds)) {
      for (const rawId of req.body.responseIds.slice(0, 1000)) {
        if (typeof rawId === 'string' && rawId.trim()) {
          const cleanId = rawId.trim();
          delete serverStore.platformData.responses[cleanId];
          serverStore.recordDeletedResponse(cleanId);
        }
      }
      serverStore.persistPlatformData();
    }

    serverStore.recordActivity({
      ownerId: archived.ownerUid || caller.uid,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: caller.email,
      action: 'FORM_DELETED',
      category: 'form',
      targetId: formId,
      details: `Archived deleted event form "${archived.title || formId}" and ${archived.archivedResponsesCount} associated responses.`,
    });

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        if (deleteResponses) {
          const respSnap = await adminDb.collection('responses').where('formId', '==', formId).get();
          for (const rDoc of respSnap.docs) {
            const rData = rDoc.data();
            if (rData?.reference) {
              await adminDb.collection('pass_lookups').doc(String(rData.reference).toUpperCase()).delete().catch(() => {});
            }
            await adminDb.collection('forms').doc(formId).collection('responses').doc(rDoc.id).delete().catch(() => {});
            await rDoc.ref.delete().catch(() => {});
          }
        }
        await adminDb.collection('forms').doc(formId).delete().catch(() => {});
      } catch {
        // Starter Tier IAM fallback handled by client Firestore SDK
      }
    }

    return res.status(200).json({ success: true, formId, archived: true });
  });

  app.get('/api/public/forms/:slugOrId', async (req, res) => {
    const slugOrId = decodeURIComponent(String(req.params.slugOrId || '')).trim();
    if (!slugOrId) {
      return res.status(400).json({ success: false, error: 'Form slug or ID is required.' });
    }
    const caller = await verifyCaller(req);

    if (serverStore.isFormArchivedOrDeleted(slugOrId)) {
      return res.status(404).json({
        success: false,
        archived: true,
        error: 'This event form has been archived or deleted and is no longer accessible.',
      });
    }

    let activeForm = Object.values(serverStore.platformData.forms || {}).find(
      (f) => f && (f.id === slugOrId || f.slug === slugOrId)
    );

    if (!activeForm) {
      const { adminDb } = await getAdminServices();
      if (adminDb) {
        try {
          const directSnap = await adminDb.collection('forms').doc(slugOrId).get();
          if (directSnap.exists) {
            activeForm = { ...directSnap.data(), id: directSnap.id };
          } else {
            const slugSnap = await adminDb
              .collection('forms')
              .where('slug', '==', slugOrId)
              .limit(1)
              .get();
            if (!slugSnap.empty) {
              activeForm = { ...slugSnap.docs[0].data(), id: slugSnap.docs[0].id };
            }
          }
        } catch {
          // Starter tier IAM fallback below
        }
      }
    }

    if (!activeForm) {
      const restForm = await readPublicEventFormViaRest(slugOrId).catch(() => null);
      if (restForm) activeForm = restForm;
    }

    if (!activeForm) {
      const archivedBySlug = Object.values(serverStore.platformData.archivedForms || {}).find(
        (af) => af && (af.formId === slugOrId || af.slug === slugOrId || af.formSnapshot?.slug === slugOrId)
      );
      if (archivedBySlug) {
        return res.status(404).json({
          success: false,
          archived: true,
          error: 'This event form has been archived or deleted and is no longer accessible.',
        });
      }
      return res.status(404).json({ success: false, error: 'Event form not found.' });
    }

    if (
      serverStore.isFormArchivedOrDeleted(activeForm.id) ||
      serverStore.isUserTombstoned(activeForm.ownerId, activeForm.ownerEmail, activeForm.createdAt)
    ) {
      return res.status(404).json({
        success: false,
        archived: true,
        error: 'This event form is no longer available.',
      });
    }

    const canViewUnpublished = Boolean(caller && (caller.isUniversalAdmin || caller.uid === activeForm.ownerId));
    if (activeForm.status !== 'published' && !canViewUnpublished) {
      return res.status(404).json({ success: false, error: 'This event form is not currently published.' });
    }

    return res.status(200).json({ success: true, form: activeForm });
  });

  app.post('/api/public/responses', adminRateLimit, async (req, res) => {
    const caller = await verifyCaller(req);
    const termReason = (req as any)._terminatedReason;
    if (!caller && termReason === 'deleted') {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        error: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }
    const response = req.body?.response;
    if (!response || typeof response.id !== 'string' || typeof response.formId !== 'string') {
      return res.status(400).json({ success: false, error: 'Valid registration payload is required.' });
    }
    if (serverStore.isFormArchivedOrDeleted(response.formId)) {
      return res.status(410).json({
        success: false,
        archived: true,
        error: 'This event form has been archived or deleted and is no longer accepting submissions.',
      });
    }
    const storedForm = serverStore.platformData.forms[response.formId];
    if (storedForm) {
      if (serverStore.isUserTombstoned(storedForm.ownerId, storedForm.ownerEmail, storedForm.createdAt)) {
        return res.status(410).json({
          success: false,
          archived: true,
          error: 'This event form is no longer accepting submissions.',
        });
      }
      if (storedForm.status !== 'published') {
        if (!caller || (!caller.isUniversalAdmin && storedForm.ownerId !== caller.uid)) {
          return res.status(403).json({ success: false, error: 'This registration form is not currently accepting submissions.' });
        }
      }
    }

    const ownerId = storedForm?.ownerId || response.ownerId || 'admin-1';
    const ownerEmail = storedForm?.ownerEmail || response.ownerEmail || UNIVERSAL_ADMIN_EMAIL;
    if (serverStore.isUserTombstoned(ownerId, ownerEmail)) {
      return res.status(410).json({
        success: false,
        archived: true,
        error: 'This registration form is no longer accepting submissions.',
      });
    }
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

  app.delete('/api/workspace/responses/:responseId', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const { responseId } = req.params;
    const existing = serverStore.platformData.responses[responseId];
    const parentForm = existing?.formId ? serverStore.platformData.forms[existing.formId] : null;
    const resolvedOwner = existing?.ownerId || parentForm?.ownerId;
    if (resolvedOwner && !caller.isUniversalAdmin && resolvedOwner !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Cross-account response deletion is forbidden.' });
    }

    if (existing) {
      delete serverStore.platformData.responses[responseId];
      if (parentForm) {
        const remainingCount = Object.values(serverStore.platformData.responses).filter(
          (r) => r?.formId === parentForm.id
        ).length;
        parentForm.responseCount = remainingCount;
      }
    }
    serverStore.recordDeletedResponse(responseId);
    serverStore.persistPlatformData();

    serverStore.recordActivity({
      ownerId: resolvedOwner || caller.uid,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: caller.email,
      action: 'RESPONSE_DELETED',
      category: 'registration',
      targetId: responseId,
      details: `Deleted attendee registration${existing?.fullName ? ` for ${existing.fullName}` : ''} (${existing?.reference || responseId}).`,
    });

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        if (existing?.formId) {
          await adminDb.collection('forms').doc(existing.formId).collection('responses').doc(responseId).delete().catch(() => {});
        }
        if (existing?.reference) {
          await adminDb.collection('pass_lookups').doc(String(existing.reference).toUpperCase()).delete().catch(() => {});
        }
        await adminDb.collection('responses').doc(responseId).delete().catch(() => {});
      } catch {
        // Starter Tier IAM fallback
      }
    }

    return res.status(200).json({ success: true, responseId });
  });

  app.post('/api/workspace/responses/bulk-delete', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const formId = typeof req.body?.formId === 'string' ? req.body.formId.trim() : '';
    const deleteAll = Boolean(req.body?.deleteAll);
    const requestedOwnerId = typeof req.body?.ownerId === 'string' ? req.body.ownerId.trim() : '';
    const responseIds = Array.isArray(req.body?.responseIds)
      ? req.body.responseIds.filter((id: any) => typeof id === 'string' && id.trim())
      : [];
    const idSet = new Set<string>(responseIds);

    if (formId) {
      const formObj = serverStore.platformData.forms[formId];
      if (formObj && !caller.isUniversalAdmin && formObj.ownerId !== caller.uid) {
        return res.status(403).json({ success: false, error: 'Cross-account response deletion is forbidden.' });
      }
    }

    const ownerFilter = caller.isUniversalAdmin ? requestedOwnerId : caller.uid;
    const deletedIds: string[] = [];
    const affectedFormIds = new Set<string>();
    const refsToDelete: string[] = [];
    const formRespPairs: Array<{ formId: string; id: string }> = [];

    for (const [rId, r] of Object.entries(serverStore.platformData.responses || {})) {
      if (!r) continue;
      if (ownerFilter && r.ownerId !== ownerFilter) continue;
      const matches =
        deleteAll ||
        (formId && r.formId === formId) ||
        (idSet.size > 0 && idSet.has(rId));
      if (!matches) continue;

      delete serverStore.platformData.responses[rId];
      serverStore.recordDeletedResponse(rId);
      deletedIds.push(rId);
      if (r.formId) {
        affectedFormIds.add(r.formId);
        formRespPairs.push({ formId: r.formId, id: rId });
      }
      if (r.reference) refsToDelete.push(String(r.reference).toUpperCase());
    }

    for (const extraId of idSet) {
      serverStore.recordDeletedResponse(extraId);
    }

    for (const fId of affectedFormIds) {
      const f = serverStore.platformData.forms[fId];
      if (f) {
        f.responseCount = Object.values(serverStore.platformData.responses).filter((r) => r?.formId === fId).length;
      }
    }

    serverStore.persistPlatformData();
    serverStore.recordActivity({
      ownerId: ownerFilter || caller.uid,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: caller.email,
      action: 'RESPONSES_BULK_DELETED',
      category: 'registration',
      targetId: formId || 'all',
      details: `Removed ${Math.max(deletedIds.length, idSet.size)} attendee registration record(s)${formId ? ` for form ${formId}` : ''}.`,
    });

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        for (const rId of new Set([...deletedIds, ...idSet])) {
          await adminDb.collection('responses').doc(rId).delete().catch(() => {});
        }
        for (const pair of formRespPairs) {
          await adminDb.collection('forms').doc(pair.formId).collection('responses').doc(pair.id).delete().catch(() => {});
        }
        for (const ref of refsToDelete) {
          await adminDb.collection('pass_lookups').doc(ref).delete().catch(() => {});
        }
      } catch {
        // Starter Tier IAM fallback
      }
    }

    return res.status(200).json({
      success: true,
      deletedCount: Math.max(deletedIds.length, idSet.size),
      deletedIds: Array.from(new Set([...deletedIds, ...idSet])),
    });
  });

  app.post('/api/public/responses/:responseId/delete', async (req, res) => {
    const { responseId } = req.params;
    const parentRef = typeof req.body?.parentReference === 'string' ? req.body.parentReference.trim().toUpperCase() : '';
    const existing = serverStore.platformData.responses[responseId];
    if (!parentRef) {
      return res.status(401).json({ success: false, error: 'Parent registration reference required.' });
    }
    if (existing) {
      if (!existing.parent_registration_id || existing.parent_registration_id.toUpperCase() !== parentRef) {
        return res.status(403).json({ success: false, error: 'You are not authorized to remove this registration.' });
      }
      delete serverStore.platformData.responses[responseId];
      if (existing.formId && serverStore.platformData.forms[existing.formId]) {
        serverStore.platformData.forms[existing.formId].responseCount = Object.values(
          serverStore.platformData.responses
        ).filter((r) => r?.formId === existing.formId).length;
      }
      serverStore.recordDeletedResponse(responseId);
      serverStore.persistPlatformData();
    }
    return res.status(200).json({ success: true, responseId });
  });

  // 4. Universal Admin Overall Manager & User Management APIs
  async function buildMergedAdminOverview(callerFirebaseIdToken?: string, callerFirebaseUid?: string) {
    const userMap = new Map<string, any>();
    const formMap = new Map<string, any>();
    const responseMap = new Map<string, any>();
    const deletedFormIds = serverStore.platformData.deletedFormIds || {};
    const deletedResponseIds = serverStore.platformData.deletedResponseIds || {};
    const deletedUserIds = serverStore.platformData.deletedUserIds || {};

    const putUser = (u: any) => {
      if (!u) return;
      let uid = String(u.uid || '').trim();
      const email = String(u.email || '').trim().toLowerCase();
      const isUniversal = email === UNIVERSAL_ADMIN_EMAIL.toLowerCase() || uid === 'admin-1';
      if (isUniversal) {
        uid = 'admin-1';
      }
      if (serverStore.isUserTombstoned(uid, email, u.createdAt) && !isUniversal) return;

      const key = isUniversal ? 'admin-1' : (email || uid);
      if (!key) return;
      const prev = userMap.get(key) || (isUniversal ? userMap.get('admin-1') : null);

      const resolvedUid = isUniversal ? 'admin-1' : (uid || prev?.uid);
      const resolvedRole = isUniversal ? 'universal_admin' : (u.role || prev?.role || 'user');
      const resolvedEmail = isUniversal ? UNIVERSAL_ADMIN_EMAIL : (email || prev?.email || '');

      if (!prev) {
        const initialRec = {
          ...u,
          uid: resolvedUid,
          email: resolvedEmail,
          role: resolvedRole,
          status: isUniversal ? 'active' : (u.status || 'active'),
          emailVerified: u.emailVerificationOverriddenByAdmin ? Boolean(u.emailVerified) : true,
          hasPassword: isUniversal || Boolean(u.hasPassword || u.passwordHash || u.passwordEncrypted),
        };
        userMap.set(key, initialRec);
        return;
      }

      const prevMs = prev.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
      const nextMs = u.updatedAt ? new Date(u.updatedAt).getTime() : 0;
      const preferNewUid = uid && !uid.startsWith('user-') && String(prev.uid || '').startsWith('user-');
      const mergedRec = {
        ...prev,
        ...u,
        uid: isUniversal ? 'admin-1' : (preferNewUid ? uid : prev.uid || uid),
        email: resolvedEmail,
        role: resolvedRole,
        status: isUniversal ? 'active' : (u.status || prev.status || 'active'),
        emailVerified: prev.emailVerificationOverriddenByAdmin
          ? Boolean(prev.emailVerified)
          : u.emailVerificationOverriddenByAdmin
          ? Boolean(u.emailVerified)
          : true,
        hasPassword: isUniversal || Boolean(prev.hasPassword || u.hasPassword || prev.passwordHash || u.passwordHash),
        passwordHash: u.passwordHash || prev.passwordHash,
        passwordEncrypted: u.passwordEncrypted || prev.passwordEncrypted,
        updatedAt: nextMs > prevMs ? u.updatedAt : prev.updatedAt || u.updatedAt,
      };
      userMap.set(key, mergedRec);
    };

    // Start with server encrypted store records
    for (const u of Object.values(serverStore.platformData.users)) {
      putUser(u);
    }
    for (const f of Object.values(serverStore.platformData.forms)) {
      if (
        f?.id &&
        !deletedFormIds[f.id] &&
        !serverStore.isUserTombstoned(f.ownerId, f.ownerEmail, f.createdAt)
      ) {
        formMap.set(f.id, f);
      }
    }
    for (const r of Object.values(serverStore.platformData.responses)) {
      if (
        r?.id &&
        !deletedResponseIds[r.id] &&
        !(r.formId && deletedFormIds[r.formId]) &&
        !serverStore.isUserTombstoned(r.ownerId, r.ownerEmail, r.createdAt)
      ) {
        responseMap.set(r.id, r);
      }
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
          putUser({ ...data, uid });
        });
        formsSnap.docs.forEach((d: any) => {
          const data = d.data();
          const fid = data?.id || d.id;
          if (
            fid &&
            !deletedFormIds[fid] &&
            !serverStore.isFormArchivedOrDeleted(fid) &&
            !serverStore.isUserTombstoned(data?.ownerId, data?.ownerEmail, data?.createdAt)
          ) {
            const existingForm = formMap.get(fid);
            if (!existingForm || getDocVersionTimestamp(data) >= getDocVersionTimestamp(existingForm)) {
              formMap.set(fid, { ...data, id: fid });
            }
          }
        });
        responsesSnap.docs.forEach((d: any) => {
          const data = d.data();
          const rid = data?.id || d.id;
          if (
            rid &&
            !deletedResponseIds[rid] &&
            !(data?.formId && (deletedFormIds[data.formId] || serverStore.isFormArchivedOrDeleted(data.formId))) &&
            !serverStore.isUserTombstoned(data?.ownerId, data?.ownerEmail, data?.createdAt)
          ) {
            responseMap.set(rid, data);
          }
        });
      } catch {
        // Starter Tier IAM unavailable — Firestore REST + encrypted server store remain authoritative
      }
    }

    if (!iamAvailable && callerFirebaseIdToken) {
      try {
        const [restUsers, restForms, restResponses, restDeleted] = await Promise.all([
          firestoreRestListCollection('users', callerFirebaseIdToken),
          firestoreRestListCollection('forms', callerFirebaseIdToken),
          firestoreRestListCollection('responses', callerFirebaseIdToken),
          firestoreRestListCollection('deleted_accounts', callerFirebaseIdToken),
        ]);
        const deletedMap = new Map<string, any>();
        for (const d of restDeleted) {
          deletedMap.set(d.id, d.data);
        }
        for (const uDoc of restUsers) {
          const uid = uDoc.data?.uid || uDoc.id;
          const delDoc = deletedMap.get(uid);
          if (delDoc) {
            const delMs = new Date(delDoc.deletedAt || 0).getTime() || 0;
            const usrMs = Math.max(
              new Date(uDoc.data?.updatedAt || 0).getTime() || 0,
              new Date(uDoc.data?.restoredFromArchiveAt || 0).getTime() || 0,
              new Date(uDoc.data?.reactivatedAt || 0).getTime() || 0,
              new Date(uDoc.data?.createdAt || 0).getTime() || 0
            );
            const storedActive = serverStore.platformData.users[uid]?.status === 'active';
            if (storedActive || (uDoc.data?.status === 'active' && (usrMs >= delMs || delMs === 0))) {
              await firestoreRestDeleteDoc('deleted_accounts', uid, callerFirebaseIdToken).catch(() => false);
            }
          }
          putUser({ ...uDoc.data, uid });
        }
        for (const fDoc of restForms) {
          const data = fDoc.data;
          const fid = data?.id || fDoc.id;
          if (
            fid &&
            !deletedFormIds[fid] &&
            !serverStore.isFormArchivedOrDeleted(fid) &&
            !serverStore.isUserTombstoned(data?.ownerId, data?.ownerEmail, data?.createdAt)
          ) {
            const existingForm = formMap.get(fid);
            if (!existingForm || getDocVersionTimestamp(data) >= getDocVersionTimestamp(existingForm)) {
              formMap.set(fid, { ...data, id: fid });
            }
          }
        }
        for (const rDoc of restResponses) {
          const data = rDoc.data;
          const rid = data?.id || rDoc.id;
          if (
            rid &&
            !deletedResponseIds[rid] &&
            !(data?.formId && (deletedFormIds[data.formId] || serverStore.isFormArchivedOrDeleted(data.formId))) &&
            !serverStore.isUserTombstoned(data?.ownerId, data?.ownerEmail, data?.createdAt)
          ) {
            responseMap.set(rid, data);
          }
        }
      } catch {
        // Ignore REST overview errors cleanly
      }
    }

    if (adminAuth) {
      try {
        const authList = await adminAuth.listUsers(1000);
        iamAvailable = true;
        authList.users.forEach((au: any) => {
          const providers = Array.isArray(au.providerData) ? au.providerData.map((p: any) => p.providerId) : [];
          const hasGoogle = providers.some((p: string) => p.includes('google'));
          const hasEmailPass = providers.some((p: string) => p.includes('password'));
          const authProvider = hasGoogle && hasEmailPass ? 'google+email' : hasGoogle ? 'google' : 'email';
          putUser({
            uid: au.uid,
            email: (au.email || '').toLowerCase(),
            displayName: au.displayName || (au.email ? au.email.split('@')[0] : 'Workspace User'),
            photoURL: au.photoURL,
            emailVerified: true,
            authProvider,
            hasPassword: Boolean(hasEmailPass),
            credentialLabel:
              authProvider === 'google+email'
                ? 'Google OAuth + Password'
                : authProvider === 'google'
                ? 'Google OAuth 2.0 Verified'
                : 'Firebase Email & Password',
            status: au.disabled ? 'suspended' : 'active',
            role: (au.email || '').toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase() ? 'universal_admin' : 'user',
            createdAt: au.metadata?.creationTime || new Date().toISOString(),
            lastLogin: au.metadata?.lastSignInTime || undefined,
          });
        });
      } catch {
        // Admin Auth listUsers requires IAM; server synced registry still includes all Gmail & Email users
      }
    }

    // Ensure any user with configured SMTP is included in userMap
    for (const [smtpUid, cfg] of Object.entries(serverStore.platformData.smtpConfigs || {})) {
      if (cfg && cfg.user && !serverStore.isUserTombstoned(smtpUid, cfg.user, cfg.updatedAt)) {
        const emailLower = cfg.user.toLowerCase();
        const lookupKey =
          smtpUid === 'admin-1' || emailLower === UNIVERSAL_ADMIN_EMAIL.toLowerCase()
            ? 'admin-1'
            : emailLower;
        if (!userMap.has(lookupKey)) {
          putUser({
            uid: smtpUid,
            email: emailLower,
            displayName: cfg.user.split('@')[0],
            organizationName: 'Event Organizer',
            status: 'active',
            role: 'user',
            authProvider: 'email',
            emailVerified: true,
            hasPassword: false,
            credentialLabel: 'Configured SMTP Account',
            smtpConfigured: isSmtpRecordActive(cfg),
            smtpEmail: cfg.user,
            createdAt: cfg.updatedAt || new Date().toISOString(),
            updatedAt: cfg.updatedAt || new Date().toISOString(),
          });
        }
      }
    }

    const responseCountsByForm = new Map<string, number>();
    const responses = Array.from(responseMap.values())
      .filter((r) => !(r?.formId && deletedFormIds[r.formId]))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    for (const r of responses) {
      if (r?.formId) {
        responseCountsByForm.set(r.formId, (responseCountsByForm.get(r.formId) || 0) + 1);
      }
    }

    const forms = Array.from(formMap.values())
      .map((f) => ({
        ...f,
        responseCount: responseCountsByForm.get(f.id) || 0,
      }))
      .sort(
        (a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime()
      );

    // Strip any password/PIN hashes and attach live authoritative SMTP status (never stale)
    const usersSanitized = await Promise.all(
      Array.from(userMap.values()).map(async (u: any) => {
        const isUniversalUser =
          u.uid === 'admin-1' || (u.email || '').toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase();
        const smtp = await getOwnerSmtpRecord(
          u.uid,
          callerFirebaseIdToken,
          isUniversalUser ? callerFirebaseUid || 'admin-1' : undefined
        );
        const configured = Boolean(
          (smtp && isSmtpRecordActive(smtp)) ||
          (!wasSmtpRemovedAfter(u.uid, u.updatedAt) && u.smtpConfigured && u.smtpEmail)
        );
        const resolvedSmtpEmail = configured ? (smtp?.user || u.smtpEmail || '') : '';
        const {
          passwordHash: _ph,
          passwordEncrypted: _pe,
          registrationPasswordEncrypted: _rpe,
          lockPinHash: _lph,
          ...safe
        } = u;
        return {
          ...safe,
          authProvider: safe.authProvider || 'email',
          emailVerified: safe.emailVerificationOverriddenByAdmin ? Boolean(safe.emailVerified) : true,
          hasPassword: Boolean(_ph || _pe || _rpe || safe.hasPassword),
          credentialLabel:
            safe.credentialLabel ||
            (safe.authProvider === 'google' ? 'Google OAuth 2.0 Verified' : 'Encrypted Credential'),
          smtpConfigured: configured,
          smtpEmail: resolvedSmtpEmail,
          lockEnabled: Boolean(safe.lockEnabled || _lph),
          loginCount: Number(safe.loginCount) || (safe.lastLogin ? 1 : 0),
        };
      })
    );

    return {
      iamAvailable,
      users: usersSanitized,
      forms,
      responses,
      activities: serverStore.platformData.activities,
      visits: serverStore.platformData.visits,
      appeals: Object.values(serverStore.platformData.accountAppeals || {}),
      deletedFormIds: Object.keys(deletedFormIds),
      deletedResponseIds: Object.keys(deletedResponseIds),
      deletedUserIds: Object.keys(deletedUserIds),
    };
  }

  app.get('/api/admin/overview', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const overview = await buildMergedAdminOverview(caller.firebaseIdToken, caller.firebaseUid);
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
    const overview = await buildMergedAdminOverview(caller.firebaseIdToken, caller.firebaseUid);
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

    const now = new Date().toISOString();
    if (serverStore.platformData.users[uid]) {
      serverStore.platformData.users[uid].status = status;
      serverStore.platformData.users[uid].updatedAt = now;
      serverStore.persistPlatformData();
    }

    if (status === 'active') {
      const userEmail = serverStore.platformData.users[uid]?.email;
      serverStore.clearDeletedUser(uid, userEmail);
      serverStore.resolveAppealsForUser(uid);
      if (userEmail) {
        serverStore.resolveAppealsForUser(userEmail);
      }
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
        await adminDb.collection('users').doc(uid).set({ status, updatedAt: now }, { merge: true });
        if (status === 'active') {
          await adminDb.collection('deleted_accounts').doc(uid).delete().catch(() => {});
        }
        dbUpdated = true;
      } catch {
        // Starter Tier fallback handled below via REST / client SDK
      }
    }
    if (!dbUpdated && caller.firebaseIdToken) {
      const patched = await firestoreRestPatchDoc('users', uid, { status, updatedAt: now }, caller.firebaseIdToken, [
        'status',
        'updatedAt',
      ]);
      if (status === 'active') {
        await firestoreRestDeleteDoc('deleted_accounts', uid, caller.firebaseIdToken).catch(() => false);
      }
      if (patched) dbUpdated = true;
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
    const removedEmail = (
      removedUser?.email ||
      (typeof req.query.email === 'string' ? req.query.email : '') ||
      (typeof req.body?.email === 'string' ? req.body.email : '')
    )
      .trim()
      .toLowerCase();

    if (removedEmail === UNIVERSAL_ADMIN_EMAIL.toLowerCase()) {
      return res.status(400).json({ success: false, error: 'Cannot delete the primary Universal Administrator.' });
    }

    const smtpSnapshot = await getOwnerSmtpRecord(uid, caller.firebaseIdToken).catch(() => null);
    const archivedEntry = serverStore.archiveAndDeleteUser({
      uid,
      email: removedEmail,
      deletedByUid: caller.uid,
      deletedByEmail: caller.email,
      deletionSource: 'universal_admin',
      smtpSnapshot,
    });

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: 'USER_DELETED',
      category: 'security',
      targetId: uid,
      details: `Removed workspace account ${removedEmail || uid}, revoked access, and archived snapshot.`,
    });

    memorySmtpVault.delete(uid);
    persistVaultToDisk();

    let dbDeleted = false;
    let authDeleted = false;

    const userPass = archivedEntry.userSnapshot?.passwordEncrypted
      ? decryptSecret(archivedEntry.userSnapshot.passwordEncrypted)
      : '';
    await purgeFirebaseAuthUser({
      uid,
      email: removedEmail,
      password: userPass,
    }).catch(() => false);

    const { adminDb, adminAuth } = await getAdminServices();
    if (adminAuth) {
      try {
        await adminAuth.revokeRefreshTokens(uid).catch(() => {});
        await adminAuth.deleteUser(uid);
        authDeleted = true;
      } catch {
        // Optional if Admin SDK Auth IAM is restricted
      }
    }

    if (adminDb) {
      try {
        await adminDb
          .collection('deleted_accounts')
          .doc(uid)
          .set({
            uid,
            email: archivedEntry.email,
            deletedAt: archivedEntry.deletedAt,
            deletionSource: 'universal_admin',
            deletedByUid: caller.uid,
          })
          .catch(() => {});
        const formsSnap = await adminDb.collection('forms').where('ownerId', '==', uid).get();
        for (const fDoc of formsSnap.docs) {
          const respSnap = await adminDb.collection('responses').where('formId', '==', fDoc.id).get();
          for (const rDoc of respSnap.docs) {
            const rData = rDoc.data();
            if (rData?.reference) {
              await adminDb.collection('pass_lookups').doc(String(rData.reference).toUpperCase()).delete().catch(() => {});
            }
            await rDoc.ref.delete().catch(() => {});
          }
          await fDoc.ref.delete().catch(() => {});
        }
        const logsSnap = await adminDb.collection('email_logs').where('ownerId', '==', uid).get();
        for (const lDoc of logsSnap.docs) {
          await lDoc.ref.delete().catch(() => {});
        }
        await adminDb.collection('smtp_configs').doc(uid).delete().catch(() => {});
        await adminDb.collection('settings').doc(`site_${uid}`).delete().catch(() => {});
        await adminDb.collection('users').doc(uid).delete().catch(() => {});
        dbDeleted = true;
      } catch {
        // Handled by authenticated client SDK in UsersManager
      }
    }

    return res.status(200).json({
      success: true,
      dbDeleted,
      authDeleted,
      archived: true,
      deletedAt: archivedEntry.deletedAt,
    });
  });

  // 4.5 Universal Admin Centralized Archive Endpoints (Accounts & Forms)
  app.get('/api/admin/archive', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }

    const archivedUsers = Object.values(serverStore.platformData.archivedUsers || {})
      .sort((a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime())
      .map((entry) => {
        const sanitizedUser = entry.userSnapshot
          ? (() => {
              const {
                passwordHash: _ph,
                passwordEncrypted: _pe,
                registrationPasswordEncrypted: _rpe,
                lockPinHash: _lph,
                ...safe
              } = entry.userSnapshot as any;
              return safe;
            })()
          : {
              uid: entry.uid,
              email: entry.email,
              displayName: entry.displayName,
              organizationName: entry.organizationName,
              photoURL: entry.photoURL,
              status: entry.previousStatus || 'active',
              role: entry.role || 'user',
              authProvider: entry.authProvider || 'email',
              emailVerified: entry.emailVerified,
              hasPassword: entry.hasPassword,
              credentialLabel: entry.credentialLabel,
              createdAt: entry.originalCreatedAt,
              lastLogin: entry.lastLogin,
            };
        const sanitizedSmtp = entry.smtpSnapshot
          ? (() => {
              const { passEncrypted: _sp, ...safeSmtp } = entry.smtpSnapshot as any;
              return {
                host: safeSmtp.host,
                port: safeSmtp.port,
                user: safeSmtp.user,
                fromName: safeSmtp.fromName,
                fromEmail: safeSmtp.fromEmail,
                enabled: safeSmtp.enabled,
                hasPassword: Boolean(entry.smtpSnapshot?.passEncrypted || safeSmtp.hasPassword),
              };
            })()
          : null;

        const formsList = (entry.archivedForms || []).map(
          (af) =>
            af.formSnapshot || {
              id: af.formId,
              title: af.title,
              slug: af.slug,
              ownerId: af.ownerUid,
              ownerEmail: af.ownerEmail,
              ownerName: af.ownerName,
              status: 'archived',
              fields: [],
              createdAt: af.createdAt,
            }
        );
        const responsesList = (entry.archivedForms || []).flatMap((af) =>
          Array.isArray(af.archivedResponses) ? af.archivedResponses : []
        );

        return {
          user: sanitizedUser,
          archivedAt: entry.deletedAt,
          deletionSource: entry.deletionSource,
          deletedByUid: entry.deletedByUid,
          deletedByEmail: entry.deletedByEmail,
          archivedForms: formsList,
          archivedResponses: responsesList,
          smtpSnapshot: sanitizedSmtp,
          emailLogsCount: Number(entry.archivedEmailLogsCount || 0),
        };
      });

    const archivedForms = Object.values(serverStore.platformData.archivedForms || {})
      .sort((a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime())
      .map((entry) => ({
        form: entry.formSnapshot || {
          id: entry.formId,
          title: entry.title,
          slug: entry.slug,
          ownerId: entry.ownerUid,
          ownerEmail: entry.ownerEmail,
          ownerName: entry.ownerName,
          status: 'archived',
          fields: [],
          createdAt: entry.createdAt,
        },
        responses: Array.isArray(entry.archivedResponses) ? entry.archivedResponses : [],
        responseCount: Number(
          entry.archivedResponsesCount ?? (Array.isArray(entry.archivedResponses) ? entry.archivedResponses.length : 0)
        ),
        archivedAt: entry.deletedAt,
        deletionSource: entry.deletionSource,
        deletedByUid: entry.deletedByUid,
        deletedByEmail: entry.deletedByEmail,
        ownerUid: entry.ownerUid,
        ownerEmail: entry.ownerEmail,
        ownerName: entry.ownerName,
      }));

    return res.status(200).json({
      success: true,
      archivedUsers,
      archivedForms,
      deletedUserIds: Object.keys(serverStore.platformData.deletedUserIds || {}),
      deletedFormIds: Object.keys(serverStore.platformData.deletedFormIds || {}),
    });
  });

  app.post('/api/admin/archive/users/:uid/restore', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const uid = String(req.params.uid || '').trim();
    let restored: ReturnType<typeof serverStore.restoreArchivedUser>;
    try {
      restored = serverStore.restoreArchivedUser(uid);
    } catch {
      return res.status(404).json({ success: false, error: 'Archived user record not found.' });
    }

    const { adminDb, adminAuth } = await getAdminServices();
    let firestoreRestored = false;
    if (adminAuth) {
      await adminAuth.updateUser(restored.user.uid, { disabled: false }).catch(() => {});
    }
    if (adminDb) {
      try {
        await adminDb.collection('deleted_accounts').doc(restored.user.uid).delete().catch(() => {});
        await adminDb
          .collection('users')
          .doc(restored.user.uid)
          .set(serverStore.sanitizeUser(restored.user))
          .catch(() => {});
        for (const f of restored.restoredForms) {
          await adminDb.collection('forms').doc(f.id).set(f).catch(() => {});
        }
        for (const r of restored.restoredResponses) {
          await adminDb.collection('responses').doc(r.id).set(r).catch(() => {});
        }
        firestoreRestored = true;
      } catch {
        // Starter Tier client SDK / REST fallback below
      }
    }
    if (!firestoreRestored && caller.firebaseIdToken) {
      await firestoreRestDeleteDoc('deleted_accounts', restored.user.uid, caller.firebaseIdToken).catch(() => false);
      await firestoreRestPatchDoc(
        'users',
        restored.user.uid,
        {
          status: 'active',
          requiresReactivation: true,
          restoredFromArchiveAt: restored.user.restoredFromArchiveAt || new Date().toISOString(),
          updatedAt: restored.user.updatedAt || new Date().toISOString(),
        },
        caller.firebaseIdToken,
        ['status', 'requiresReactivation', 'restoredFromArchiveAt', 'updatedAt']
      ).catch(() => false);
    }

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: 'USER_RESTORED_FROM_ARCHIVE',
      category: 'security',
      targetId: restored.user.uid,
      details: `Restored archived account ${restored.user.email} (${restored.restoredForms.length} forms, ${restored.restoredResponses.length} responses); secure reactivation required.`,
    });

    return res.status(200).json({
      success: true,
      user: serverStore.sanitizeUser(restored.user),
      restoredFormsCount: restored.restoredForms.length,
      restoredResponsesCount: restored.restoredResponses.length,
      restoredForms: restored.restoredForms,
      restoredResponses: restored.restoredResponses,
      message: `Account ${restored.user.email} restored from archive. Secure reactivation required before login.`,
    });
  });

  app.delete('/api/admin/archive/users/:uid', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const uid = String(req.params.uid || '').trim();
    const removed = serverStore.permanentlyDeleteArchivedUser(uid);
    if (!removed) {
      return res.status(404).json({ success: false, error: 'Archived user record not found.' });
    }

    memorySmtpVault.delete(uid);
    persistVaultToDisk();

    const userPass = removed.userSnapshot?.passwordEncrypted
      ? decryptSecret(removed.userSnapshot.passwordEncrypted)
      : '';
    await purgeFirebaseAuthUser({
      uid,
      email: removed.email,
      password: userPass,
    }).catch(() => false);

    const { adminDb, adminAuth } = await getAdminServices();
    if (adminAuth) {
      try {
        await adminAuth.revokeRefreshTokens(uid).catch(() => {});
        await adminAuth.deleteUser(uid).catch(() => {});
      } catch {
        // non-blocking on Starter Tier
      }
    }
    if (adminDb) {
      try {
        await adminDb.collection('users').doc(uid).delete().catch(() => {});
        await adminDb.collection('smtp_configs').doc(uid).delete().catch(() => {});
        await adminDb.collection('settings').doc(`site_${uid}`).delete().catch(() => {});
        await adminDb
          .collection('deleted_accounts')
          .doc(uid)
          .set({
            uid,
            email: removed.email,
            deletedAt: removed.deletedAt,
            deletionSource: removed.deletionSource,
            deletedByUid: caller.uid,
          })
          .catch(() => {});
      } catch {
        // non-blocking on Starter Tier
      }
    }

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: 'USER_PERMANENTLY_DELETED',
      category: 'security',
      targetId: uid,
      details: `Permanently erased archived account ${removed.email || uid} and all retained snapshot records.`,
    });

    return res.status(200).json({
      success: true,
      uid,
      email: removed.email,
    });
  });

  app.post('/api/admin/archive/forms/:formId/restore', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const formId = String(req.params.formId || '').trim();
    try {
      const restored = serverStore.restoreArchivedForm(formId);
      if (!restored) {
        return res.status(404).json({ success: false, error: 'Archived form record not found.' });
      }

      const { adminDb } = await getAdminServices();
      if (adminDb) {
        try {
          await adminDb.collection('forms').doc(restored.form.id).set(restored.form).catch(() => {});
          for (const r of restored.restoredResponses) {
            await adminDb.collection('responses').doc(r.id).set(r).catch(() => {});
          }
        } catch {
          // Starter Tier fallback handled by client SDK
        }
      }

      serverStore.recordActivity({
        ownerId: restored.form.ownerId || 'admin-1',
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorName: 'Universal Administrator',
        action: 'FORM_RESTORED_FROM_ARCHIVE',
        category: 'form',
        targetId: restored.form.id,
        details: `Restored archived form "${restored.form.title}" (${restored.restoredResponses.length} responses).`,
      });

      return res.status(200).json({
        success: true,
        form: restored.form,
        restoredResponsesCount: restored.restoredResponses.length,
        restoredResponses: restored.restoredResponses,
      });
    } catch (err: any) {
      return res.status(409).json({
        success: false,
        error: err?.message || 'Unable to restore archived form.',
      });
    }
  });

  app.delete('/api/admin/archive/forms/:formId', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const formId = String(req.params.formId || '').trim();
    const removed = serverStore.permanentlyDeleteArchivedForm(formId);
    if (!removed) {
      return res.status(404).json({ success: false, error: 'Archived form record not found.' });
    }

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        await adminDb.collection('forms').doc(formId).delete().catch(() => {});
        const respSnap = await adminDb.collection('responses').where('formId', '==', formId).get();
        for (const rDoc of respSnap.docs) {
          await rDoc.ref.delete().catch(() => {});
        }
      } catch {
        // non-blocking on Starter Tier
      }
    }

    serverStore.recordActivity({
      ownerId: 'admin-1',
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: 'Universal Administrator',
      action: 'FORM_PERMANENTLY_DELETED',
      category: 'form',
      targetId: formId,
      details: `Permanently erased archived form "${removed.title || formId}" and all associated responses.`,
    });

    return res.status(200).json({
      success: true,
      formId,
    });
  });

  // 5. Multi-Tenant Encrypted SMTP Endpoints & Shared Verified Transport Engine
  const SMTP_ACCEPTANCE_NOTE =
    'Accepted by SMTP server for delivery (SMTP acceptance does not guarantee final inbox placement).';
  const ANTI_SPAM_MIN_INTERVAL_MS = 350;
  const ownerQueueTail = new Map<string, Promise<any>>();
  const ownerLastSendTs = new Map<string, number>();

  async function withSmtpTimeout<T>(promise: Promise<T>, ms = 10000): Promise<T> {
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

  const STRICT_WEBMAIL_DOMAINS = new Set([
    'gmail.com',
    'googlemail.com',
    'outlook.com',
    'hotmail.com',
    'live.com',
    'msn.com',
    'yahoo.com',
    'ymail.com',
    'aol.com',
    'icloud.com',
    'me.com',
    'mac.com',
    'zoho.com',
    'proton.me',
    'protonmail.com',
  ]);

  function extractCleanEmail(raw: unknown): string {
    const str = String(raw || '').trim();
    const bracketMatch = str.match(/<([^<>\s]+@[^<>\s]+)>/);
    const candidate = (bracketMatch ? bracketMatch[1] : str).replace(/[\r\n<>"]/g, '').trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : '';
  }

  function sanitizeHeaderName(raw: unknown, fallback = 'Event Notifications'): string {
    const cleaned = String(raw || '')
      .replace(/[\r\n"<>\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
    return cleaned || fallback;
  }

  function htmlToPlainText(htmlInput: unknown): string {
    const raw = String(htmlInput || '');
    if (!raw.trim()) return '';
    return raw
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<hr\b[^>]*>/gi, '\n----------------------------------------\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|h1|h2|h3|h4|h5|h6|li|table)>/gi, '\n')
      .replace(/<(td|th)\b[^>]*>/gi, ' ')
      .replace(/<li\b[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  function resolveAlignedSender(creds: { host: string; user: string; fromEmail: string; fromName: string }) {
    const userEmail = extractCleanEmail(creds.user);
    const requestedFrom = extractCleanEmail(creds.fromEmail);
    const userDomain = (userEmail.split('@')[1] || '').toLowerCase();
    const requestedDomain = (requestedFrom.split('@')[1] || '').toLowerCase();
    const hostLower = String(creds.host || '').toLowerCase();

    const isStrictProvider =
      STRICT_WEBMAIL_DOMAINS.has(userDomain) ||
      hostLower.includes('gmail') ||
      hostLower.includes('office365') ||
      hostLower.includes('outlook') ||
      hostLower.includes('yahoo') ||
      hostLower.includes('icloud') ||
      hostLower.includes('zoho');

    // When sending through Gmail/Outlook/consumer providers, From must match the authenticated mailbox domain to pass DMARC/SPF alignment
    const alignedAddress =
      isStrictProvider && userEmail && requestedDomain && requestedDomain !== userDomain
        ? userEmail
        : requestedFrom || userEmail;

    const replyToAddress =
      requestedFrom && alignedAddress && requestedFrom.toLowerCase() !== alignedAddress.toLowerCase()
        ? requestedFrom
        : alignedAddress;

    const senderDomain = (alignedAddress.split('@')[1] || userDomain || 'localhost').toLowerCase();
    const safeName = sanitizeHeaderName(creds.fromName, 'Event Notifications');

    return {
      safeName,
      fromAddress: alignedAddress,
      fromHeader: alignedAddress ? `"${safeName}" <${alignedAddress}>` : `"${safeName}" <${creds.user}>`,
      replyToHeader: replyToAddress || undefined,
      envelopeFrom: alignedAddress || userEmail || creds.user,
      senderDomain,
    };
  }

  function createOwnerTransporter(creds: { host: string; port: number; user: string; pass: string; heloDomain?: string }) {
    const userDomain = (extractCleanEmail(creds.user).split('@')[1] || '').toLowerCase();
    const candidateHelo = (creds.heloDomain || userDomain || '').replace(/[^a-z0-9.-]/gi, '').toLowerCase();
    const useCustomHelo = Boolean(candidateHelo && !STRICT_WEBMAIL_DOMAINS.has(candidateHelo) && candidateHelo !== 'localhost');
    const isLoopback = creds.host === '127.0.0.1' || creds.host === 'localhost';
    return nodemailer.createTransport({
      host: creds.host,
      port: creds.port,
      secure: creds.port === 465,
      name: useCustomHelo ? candidateHelo : 'eventform.forgexnetwork.com',
      auth: { user: creds.user, pass: creds.pass },
      tls: isLoopback ? { rejectUnauthorized: false } : { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }

  function normalizeAddressList(input: unknown): string[] {
    if (!Array.isArray(input)) return [];
    return input
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object' && 'address' in item) {
          return String((item as any).address || '').trim();
        }
        return String(item || '').trim();
      })
      .filter(Boolean);
  }

  function parseRecipientList(to: unknown): string[] {
    if (Array.isArray(to)) {
      return to.map((v) => String(v || '').trim()).filter(Boolean);
    }
    if (typeof to === 'string') {
      return to
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
    }
    return [];
  }

  function formatSmtpFailureMessage(error: any): string {
    const rawMsg = String(error?.message || error || 'SMTP delivery failed.');
    const responseCode = Number(error?.responseCode || 0);
    if (error?.code === 'EAUTH' || responseCode === 535 || rawMsg.includes('535') || rawMsg.includes('534')) {
      return `Email Authentication Failed (535): Verify your email address and 16-character App Password. (${rawMsg})`;
    }
    if (responseCode >= 550 && responseCode <= 554) {
      return `SMTP Recipient/Policy Rejection (${responseCode}): ${rawMsg}`;
    }
    if (error?.code === 'ETIMEDOUT' || error?.code === 'ECONNREFUSED' || error?.code === 'ESOCKET' || error?.code === 'ECONNRESET') {
      return `Network/SMTP Connection Error (${error.code}): ${rawMsg}`;
    }
    return rawMsg;
  }

  function isTransientSmtpError(error: any): boolean {
    const code = String(error?.code || '').toUpperCase();
    const responseCode = Number(error?.responseCode || 0);
    const rejectedErrors = Array.isArray(error?.rejectedErrors) ? error.rejectedErrors : [];
    const nestedCodes = rejectedErrors
      .map((e: any) => Number(e?.responseCode || 0))
      .filter((n: number) => Number.isFinite(n) && n > 0);
    const allCodes = [responseCode, ...nestedCodes].filter((n) => n > 0);
    const combinedText = [
      error?.message,
      error?.response,
      ...rejectedErrors.map((e: any) => `${e?.response || ''} ${e?.message || ''}`),
    ]
      .filter(Boolean)
      .join(' ')
      .toUpperCase();

    if (code === 'EAUTH' || allCodes.some((c) => c === 534 || c === 535)) return false;
    if (['ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'ESOCKET', 'EAI_AGAIN', 'ENOTFOUND'].includes(code)) {
      return true;
    }
    if (allCodes.some((c) => c === 421 || (c >= 450 && c <= 459))) {
      return true;
    }
    if (/\b4(21|50|51|52|54)\b/.test(combinedText)) {
      return true;
    }
    if (combinedText.includes('TIMEOUT') || combinedText.includes('TRY AGAIN') || combinedText.includes('TEMPORARILY')) {
      return true;
    }
    if (allCodes.some((c) => c >= 550 && c <= 559)) return false;
    if (code === 'EENVELOPE') return false;
    return false;
  }

  interface VerifiedSmtpSendResult {
    success: boolean;
    status: 'SENT' | 'PARTIALLY SENT' | 'FAILED';
    messageId?: string;
    smtpResponse?: string;
    acceptedRecipients: string[];
    rejectedRecipients: string[];
    error?: string;
    transientFailure?: boolean;
    sentAt?: string;
    acceptanceNote?: string;
  }

  async function sendWithVerifiedOwnerSmtp(
    creds: { host: string; port: number; user: string; pass: string; fromEmail: string; fromName: string },
    mail: { to: string | string[]; subject: string; text?: string; html: string; isTransactional?: boolean }
  ): Promise<VerifiedSmtpSendResult> {
    const aligned = resolveAlignedSender(creds);
    const transporter = createOwnerTransporter({ ...creds, heloDomain: aligned.senderDomain });
    const targetList = parseRecipientList(mail.to);
    const rawHtml = String(mail.html || `<p>${String(mail.text || 'Event notification update.')}</p>`);
    const providedText = typeof mail.text === 'string' ? mail.text.trim() : '';
    const derivedPlainText =
      providedText && providedText !== 'Thank you for registering.'
        ? providedText
        : htmlToPlainText(rawHtml) || 'Event notification update.';
    const messageDomain = aligned.senderDomain || 'eventform.forgexnetwork.com';
    const outgoingMessageId = `<ef-${Date.now()}.${crypto.randomBytes(6).toString('hex')}@${messageDomain}>`;

    try {
      const info: any = await withSmtpTimeout(
        transporter.sendMail({
          from: aligned.fromHeader,
          ...(aligned.replyToHeader ? { replyTo: aligned.replyToHeader } : {}),
          to: targetList.length > 0 ? targetList.join(', ') : String(mail.to),
          subject: String(mail.subject || 'Event Registration Update').replace(/[\r\n]+/g, ' ').trim(),
          text: derivedPlainText,
          html: rawHtml,
          messageId: outgoingMessageId,
          date: new Date(),
          envelope: {
            from: aligned.envelopeFrom,
            to: targetList.length > 0 ? targetList : [String(mail.to)],
          },
          headers: {
            'X-Auto-Response-Suppress': 'OOF, AutoReply',
            'Auto-Submitted': 'auto-generated',
          },
        }),
        16000
      );

      const acceptedRecipients = normalizeAddressList((info as any)?.accepted);
      const rejectedRecipients = normalizeAddressList((info as any)?.rejected);
      const smtpResponse = typeof (info as any)?.response === 'string' ? (info as any).response : '';
      const messageId = (info as any)?.messageId ? String((info as any).messageId) : outgoingMessageId;
      const now = new Date().toISOString();

      if (acceptedRecipients.length > 0 && rejectedRecipients.length === 0) {
        return {
          success: true,
          status: 'SENT',
          messageId,
          smtpResponse,
          acceptedRecipients,
          rejectedRecipients: [],
          sentAt: now,
          acceptanceNote: SMTP_ACCEPTANCE_NOTE,
        };
      }

      if (acceptedRecipients.length > 0 && rejectedRecipients.length > 0) {
        return {
          success: true,
          status: 'PARTIALLY SENT',
          messageId,
          smtpResponse,
          acceptedRecipients,
          rejectedRecipients,
          error: `Rejected recipient(s): ${rejectedRecipients.join(', ')}`,
          sentAt: now,
          acceptanceNote: `${acceptedRecipients.length} accepted, ${rejectedRecipients.length} rejected by SMTP server.`,
        };
      }

      const fallbackRejected = rejectedRecipients.length > 0 ? rejectedRecipients : targetList;
      return {
        success: false,
        status: 'FAILED',
        messageId,
        smtpResponse,
        acceptedRecipients: [],
        rejectedRecipients: fallbackRejected,
        error:
          rejectedRecipients.length > 0
            ? `SMTP server rejected recipient(s): ${rejectedRecipients.join(', ')}${smtpResponse ? ` (${smtpResponse})` : ''}`
            : `SMTP server did not accept any recipient${smtpResponse ? ` (${smtpResponse})` : ''}.`,
        transientFailure: false,
      };
    } catch (error: any) {
      const rejected = Array.isArray(error?.rejected)
        ? normalizeAddressList(error.rejected)
        : targetList;
      return {
        success: false,
        status: 'FAILED',
        smtpResponse: typeof error?.response === 'string' ? error.response : undefined,
        acceptedRecipients: [],
        rejectedRecipients: rejected,
        error: formatSmtpFailureMessage(error),
        transientFailure: isTransientSmtpError(error),
      };
    } finally {
      try {
        transporter.close();
      } catch {
        // ignore socket close cleanup error
      }
    }
  }

  function serializeForOwnerSmtp<T>(ownerId: string, task: () => Promise<T>): Promise<T> {
    const prev = ownerQueueTail.get(ownerId) || Promise.resolve();
    const run = prev
      .catch(() => {})
      .then(async () => {
        const lastTs = ownerLastSendTs.get(ownerId) || 0;
        const elapsed = Date.now() - lastTs;
        if (elapsed < ANTI_SPAM_MIN_INTERVAL_MS) {
          await new Promise((r) => setTimeout(r, ANTI_SPAM_MIN_INTERVAL_MS - elapsed));
        }
        try {
          return await task();
        } finally {
          ownerLastSendTs.set(ownerId, Date.now());
        }
      });
    ownerQueueTail.set(ownerId, run.catch(() => {}));
    return run;
  }

  function upsertServerEmailLog(logEntry: Record<string, any>): Record<string, any> {
    serverStore.platformData.emailLogs = serverStore.platformData.emailLogs || {};
    const existing = serverStore.platformData.emailLogs[logEntry.id] || {};
    const merged = {
      ...existing,
      ...logEntry,
      updatedAt: new Date().toISOString(),
    };
    serverStore.platformData.emailLogs[merged.id] = merged;

    // Trim oldest email logs if excessive (>2500)
    const entries = Object.values(serverStore.platformData.emailLogs);
    if (entries.length > 2500) {
      entries.sort(
        (a: any, b: any) =>
          new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
      );
      const trimmed: Record<string, any> = {};
      for (const item of entries.slice(0, 2000)) {
        trimmed[item.id] = item;
      }
      serverStore.platformData.emailLogs = trimmed;
    }

    serverStore.persistPlatformData();
    return merged;
  }

  function syncQueueItemToEmailLog(
    q: ServerQueuedEmail,
    senderEmail: string,
    firebaseIdToken?: string
  ) {
    const logId = q.logId || `log-${q.id}`;
    q.logId = logId;
    const recipientCount = q.recipients?.length || parseRecipientList(q.to).length || 1;
    const successCount =
      q.status === 'SENT'
        ? q.acceptedRecipients?.length || recipientCount
        : q.status === 'PARTIALLY SENT'
        ? q.acceptedRecipients?.length || 0
        : 0;
    const failedCount =
      q.status === 'FAILED'
        ? q.rejectedRecipients?.length || recipientCount
        : q.status === 'PARTIALLY SENT'
        ? q.rejectedRecipients?.length || 0
        : 0;

    const merged = upsertServerEmailLog({
      id: logId,
      ownerId: q.ownerId,
      subject: q.subject,
      recipientsCount: recipientCount,
      successCount,
      failedCount,
      formId: q.formId || undefined,
      formTitle: q.formTitle || undefined,
      status: q.status,
      recipientType: q.recipientType || (recipientCount > 1 ? 'form_specific' : 'single'),
      recipientEmail: q.to,
      acceptedRecipients: q.acceptedRecipients || [],
      rejectedRecipients: q.rejectedRecipients || [],
      messageId: q.messageId || undefined,
      smtpResponse: q.smtpResponse || undefined,
      errorMessage: q.error || undefined,
      acceptanceNote: q.acceptanceNote || undefined,
      queueId: q.id,
      attempts: q.attempts,
      sentAt: q.sentAt || undefined,
      timestamp: q.createdAt,
      sender: q.fromEmail || senderEmail || '',
    });

    if (q.status === 'SENT' || q.status === 'PARTIALLY SENT' || q.status === 'FAILED') {
      void mirrorEmailLogToFirestore(merged, firebaseIdToken);
    }

    return merged;
  }

  async function processQueuedEmailById(
    queueId: string,
    inlineCreds?: { host?: string; port?: number; user?: string; pass?: string; fromEmail?: string; fromName?: string },
    firebaseIdToken?: string,
    allowBackgroundRetry: boolean = true,
    fallbackAdminUid?: string
  ): Promise<{ queueItem: ServerQueuedEmail; emailLog: Record<string, any>; result?: VerifiedSmtpSendResult }> {
    serverStore.platformData.emailQueue = serverStore.platformData.emailQueue || {};
    const item = serverStore.platformData.emailQueue[queueId];
    if (!item) {
      throw new Error('Queued email item not found.');
    }

    return serializeForOwnerSmtp(item.ownerId, async () => {
      // Reload fresh state inside lock to avoid concurrent double-sends
      const current = serverStore.platformData.emailQueue?.[queueId];
      if (!current) {
        throw new Error('Queued email item no longer exists.');
      }
      if (current.status === 'SENT' || current.status === 'PARTIALLY SENT') {
        const log = syncQueueItemToEmailLog(current, current.fromEmail || '', firebaseIdToken);
        return { queueItem: current, emailLog: log };
      }

      const ownerRecord = await getOwnerSmtpRecord(current.ownerId, firebaseIdToken, fallbackAdminUid);
      const host = String(inlineCreds?.host || ownerRecord?.host || 'smtp.gmail.com').trim();
      const parsedPort = Number(inlineCreds?.port || ownerRecord?.port || 587);
      const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
      const user = String(inlineCreds?.user || ownerRecord?.user || '').trim();
      const decryptedStoredPass = ownerRecord?.passEncrypted ? decryptSecret(ownerRecord.passEncrypted) : '';
      const inlinePassNormalized =
        typeof inlineCreds?.pass === 'string' ? normalizeSmtpPassword(host, inlineCreds.pass) : '';
      const pass = inlinePassNormalized || normalizeSmtpPassword(host, decryptedStoredPass);
      const fromEmail = String(inlineCreds?.fromEmail || current.fromEmail || ownerRecord?.fromEmail || user).trim();
      const fromName = String(inlineCreds?.fromName || current.fromName || ownerRecord?.fromName || 'Event Notifications').trim();

      current.attempts += 1;
      current.lastAttemptAt = new Date().toISOString();
      current.updatedAt = current.lastAttemptAt;
      current.status = 'PROCESSING';
      current.fromEmail = fromEmail || user;
      current.fromName = fromName;
      serverStore.persistPlatformData();
      syncQueueItemToEmailLog(current, fromEmail || user, firebaseIdToken);

      const disabledWithoutInlinePass = !inlinePassNormalized && ownerRecord?.enabled === false;
      if (!user || !pass || disabledWithoutInlinePass) {
        current.status = 'FAILED';
        current.error = disabledWithoutInlinePass
          ? 'SMTP delivery is disabled for this account.'
          : user && !pass
          ? 'SMTP password / App Password was not found on this deployment. Open Email Settings and re-save your App Password.'
          : 'This account has not configured active outgoing SMTP credentials.';
        current.rejectedRecipients = current.recipients || parseRecipientList(current.to);
        current.updatedAt = new Date().toISOString();
        serverStore.persistPlatformData();
        const log = syncQueueItemToEmailLog(current, fromEmail || user, firebaseIdToken);
        return {
          queueItem: current,
          emailLog: log,
          result: {
            success: false,
            status: 'FAILED',
            acceptedRecipients: [],
            rejectedRecipients: current.rejectedRecipients,
            error: current.error,
          },
        };
      }

      const sendResult = await sendWithVerifiedOwnerSmtp(
        { host, port, user, pass, fromEmail: fromEmail || user, fromName },
        {
          to: current.recipients && current.recipients.length > 0 ? current.recipients : current.to,
          subject: current.subject,
          text: current.text,
          html: current.html,
          isTransactional: current.isTransactional,
        }
      );

      current.messageId = sendResult.messageId;
      current.smtpResponse = sendResult.smtpResponse;
      current.acceptedRecipients = sendResult.acceptedRecipients;
      current.rejectedRecipients = sendResult.rejectedRecipients;
      current.acceptanceNote = sendResult.acceptanceNote;
      current.updatedAt = new Date().toISOString();

      if (sendResult.status === 'SENT' || sendResult.status === 'PARTIALLY SENT') {
        current.status = sendResult.status;
        current.sentAt = sendResult.sentAt;
        current.error = sendResult.error;
        current.retryAfter = undefined;
      } else if (
        allowBackgroundRetry &&
        sendResult.transientFailure &&
        current.attempts < current.maxAttempts
      ) {
        current.status = 'PENDING';
        current.error = `Temporary SMTP failure (attempt ${current.attempts}/${current.maxAttempts}), scheduled for retry: ${sendResult.error}`;
        current.retryAfter = Date.now() + Math.pow(2, Math.max(0, current.attempts - 1)) * 10000;
      } else {
        current.status = 'FAILED';
        current.error = sendResult.error || 'SMTP delivery failed.';
        current.retryAfter = undefined;
      }

      serverStore.persistPlatformData();
      const emailLog = syncQueueItemToEmailLog(current, fromEmail || user, firebaseIdToken);

      serverStore.recordActivity({
        ownerId: current.ownerId,
        actorUid: current.ownerId,
        actorEmail: fromEmail || user,
        actorName: fromName,
        action:
          current.status === 'SENT'
            ? 'EMAIL_SENT'
            : current.status === 'PARTIALLY SENT'
            ? 'EMAIL_PARTIALLY_SENT'
            : current.status === 'PENDING'
            ? 'EMAIL_RETRY_QUEUED'
            : 'EMAIL_FAILED',
        category: 'email',
        targetId: current.id,
        details: `${current.status}: "${current.subject}" -> ${current.to}${current.error ? ` (${current.error})` : ''}`,
      });

      return { queueItem: current, emailLog, result: sendResult };
    });
  }

  let queueSweepInProgress = false;
  async function sweepPendingEmailQueue(): Promise<void> {
    if (queueSweepInProgress) return;
    queueSweepInProgress = true;
    try {
      const queueMap = serverStore.platformData.emailQueue || {};
      const now = Date.now();
      const dueItems = Object.values(queueMap)
        .filter((item) => item && item.status === 'PENDING' && (!item.retryAfter || now >= item.retryAfter))
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

      const ownerGroups = new Map<string, ServerQueuedEmail[]>();
      for (const item of dueItems) {
        const list = ownerGroups.get(item.ownerId) || [];
        list.push(item);
        ownerGroups.set(item.ownerId, list);
      }

      const ownerEntries = Array.from(ownerGroups.entries());
      const concurrencyLimit = 4;
      for (let i = 0; i < ownerEntries.length; i += concurrencyLimit) {
        const chunk = ownerEntries.slice(i, i + concurrencyLimit);
        await Promise.allSettled(
          chunk.map(async ([ownerId, items]) => {
            for (const item of items) {
              try {
                await processQueuedEmailById(item.id, undefined, undefined, true);
              } catch (err) {
                console.warn('Background email queue item error for owner:', ownerId, err);
              }
            }
          })
        );
      }
    } finally {
      queueSweepInProgress = false;
    }
  }

  const queueTimer = setInterval(() => {
    void sweepPendingEmailQueue();
  }, 5000);
  if (typeof queueTimer.unref === 'function') {
    queueTimer.unref();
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

      const record = await getOwnerSmtpRecord(
        requestedOwnerId,
        caller.firebaseIdToken,
        caller.isUniversalAdmin ? caller.firebaseUid : undefined
      );
      return res.status(200).json({
        success: true,
        ownerId: requestedOwnerId,
        configured: isSmtpRecordActive(record),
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

      const saved = await saveOwnerSmtpRecord(
        targetOwnerId,
        body,
        caller.firebaseIdToken,
        caller.isUniversalAdmin ? caller.firebaseUid : undefined
      );
      const firestorePersisted = Boolean((saved as any).firestorePersisted);
      return res.status(200).json({
        success: true,
        message: 'SMTP configuration encrypted and saved securely.',
        configured: isSmtpRecordActive(saved),
        firestorePersisted,
        ...(!firestorePersisted && saved.passEncrypted ? { passEncrypted: saved.passEncrypted } : {}),
        config: toPublicSmtpConfig(saved),
      });
    } catch (error: any) {
      const msg = error?.message || 'Unable to save SMTP configuration.';
      const statusCode = msg.includes('App Password') ? 400 : 500;
      return res.status(statusCode).json({
        success: false,
        error: msg,
      });
    }
  });

  app.delete('/api/smtp/config', async (req, res) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        return res.status(401).json({ success: false, error: 'Authentication required to remove SMTP configuration.' });
      }
      const targetOwnerId = String(req.query.ownerId || req.body?.ownerId || caller.uid).trim();
      if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
        return res.status(403).json({ success: false, error: 'You cannot remove another account’s SMTP settings.' });
      }
      await removeOwnerSmtpRecord(targetOwnerId, caller.firebaseIdToken);
      return res.status(200).json({
        success: true,
        ownerId: targetOwnerId,
        configured: false,
        config: toPublicSmtpConfig(null),
        message: 'SMTP configuration removed cleanly.',
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Unable to remove SMTP configuration.',
      });
    }
  });

  app.post('/api/smtp/remove', async (req, res) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        return res.status(401).json({ success: false, error: 'Authentication required to remove SMTP configuration.' });
      }
      const targetOwnerId = String(req.body?.ownerId || req.query.ownerId || caller.uid).trim();
      if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
        return res.status(403).json({ success: false, error: 'You cannot remove another account’s SMTP settings.' });
      }
      await removeOwnerSmtpRecord(targetOwnerId, caller.firebaseIdToken);
      return res.status(200).json({
        success: true,
        ownerId: targetOwnerId,
        configured: false,
        config: toPublicSmtpConfig(null),
        message: 'SMTP configuration removed cleanly.',
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Unable to remove SMTP configuration.',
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
      const saved = await saveOwnerSmtpRecord(
        targetOwnerId,
        req.body || {},
        caller.firebaseIdToken,
        caller.isUniversalAdmin ? caller.firebaseUid : undefined
      );
      const firestorePersisted = Boolean((saved as any).firestorePersisted);
      return res.status(200).json({
        success: true,
        configured: isSmtpRecordActive(saved),
        firestorePersisted,
        config: toPublicSmtpConfig(saved),
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Unable to save SMTP configuration.' });
    }
  });

  app.post('/api/smtp/test', async (req, res) => {
    let verifyTransporter: any = null;
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        return res.status(401).json({ success: false, error: 'Authentication required to test SMTP connection.' });
      }

      const targetOwnerId = String(req.body?.ownerId || caller.uid).trim();
      if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
        return res.status(403).json({ success: false, error: 'Cross-account SMTP test is forbidden.' });
      }

      const existing = await getOwnerSmtpRecord(
        targetOwnerId,
        caller.firebaseIdToken,
        caller.isUniversalAdmin ? caller.firebaseUid : undefined
      );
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

      // Uses the exact same transporter builder as transactional & batch emails
      const alignedPreview = resolveAlignedSender({ host, user, fromEmail: fromEmail || user, fromName });
      verifyTransporter = createOwnerTransporter({ host, port, user, pass: rawPass, heloDomain: alignedPreview.senderDomain });
      await withSmtpTimeout(verifyTransporter.verify(), 10000);
      try {
        verifyTransporter.close();
      } catch {
        // ignore close error
      }
      verifyTransporter = null;

      let sendResult: VerifiedSmtpSendResult | null = null;
      if (req.body?.sendTestEmail !== false && recipient) {
        const testText = `Hello,\n\nThis is a verification email confirming that SMTP delivery for ${caller.email || targetOwnerId} is connected and ready to send event registration confirmations and updates.\n\nTested at: ${new Date().toUTCString()}`;
        sendResult = await sendWithVerifiedOwnerSmtp(
          { host, port, user, pass: rawPass, fromEmail: fromEmail || user, fromName },
          {
            to: recipient,
            isTransactional: true,
            subject: req.body?.subject || 'SMTP Configuration Verified – EventForm',
            text: req.body?.text || testText,
            html:
              req.body?.html ||
              `
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f8fafc;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                <tr>
                  <td align="center">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:540px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                      <tr>
                        <td style="padding:22px 24px;border-bottom:3px solid #65a30d;background:#f8faf6;">
                          <h3 style="color:#0f172a;margin:0;font-size:18px;font-weight:700;">SMTP Connection Verified</h3>
                        </td>
                      </tr>
                      <tr>
                        <td style="padding:22px 24px;">
                          <p style="color:#334155;font-size:14px;line-height:1.6;margin:0 0 12px 0;">
                            Your account SMTP configuration is active and ready to deliver event registration confirmations and attendee updates.
                          </p>
                          <p style="color:#64748b;font-size:12px;margin:0;">
                            Account: ${caller.email || targetOwnerId} &bull; ${new Date().toUTCString()}
                          </p>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            `,
          }
        );

        if (!sendResult.success) {
          return res.status(502).json({
            success: false,
            status: 'FAILED',
            error: sendResult.error || 'SMTP server rejected test email.',
            smtpResponse: sendResult.smtpResponse,
            rejected: sendResult.rejectedRecipients,
          });
        }
      }

      return res.status(200).json({
        success: true,
        status: sendResult?.status || 'SENT',
        message: `SMTP connection verified${sendResult?.messageId ? ` and test email accepted by server for ${recipient}` : ''}.`,
        messageId: sendResult?.messageId,
        smtpResponse: sendResult?.smtpResponse,
        accepted: sendResult?.acceptedRecipients || [],
        rejected: sendResult?.rejectedRecipients || [],
        acceptanceNote: sendResult?.acceptanceNote,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, status: 'FAILED', error: formatSmtpFailureMessage(error) });
    } finally {
      if (verifyTransporter) {
        try {
          verifyTransporter.close();
        } catch {
          // ignore close error
        }
      }
    }
  });

  // 6. Owner-Isolated Email Dispatch, Anti-Spam Queue & Delivery Audit Log Endpoints
  async function resolveAuthoritativeDispatchOwner(params: {
    formId?: string;
    bodyOwnerId?: string;
    caller: VerifiedCaller | null;
    isPublicConfirmation: boolean;
    hasInlineCredentials: boolean;
  }): Promise<{ ownerId: string; formTitle?: string; errorStatus?: number; errorMessage?: string }> {
    const { formId, bodyOwnerId, caller, isPublicConfirmation, hasInlineCredentials } = params;
    let resolvedOwnerId = String(bodyOwnerId || '').trim();
    let formTitle: string | undefined;
    let authoritativeFormFound = false;

    if (formId) {
      if (serverStore.isFormArchivedOrDeleted(String(formId))) {
        return {
          ownerId: '',
          errorStatus: 410,
          errorMessage: 'This event form has been archived or deleted and cannot dispatch emails.',
        };
      }
      const storeForm = serverStore.platformData.forms[String(formId)];
      if (storeForm?.ownerId) {
        resolvedOwnerId = String(storeForm.ownerId);
        formTitle = storeForm.title;
        authoritativeFormFound = true;
      }

      if (!authoritativeFormFound) {
        const { adminDb } = await getAdminServices();
        if (adminDb) {
          try {
            const formSnap = await adminDb.collection('forms').doc(String(formId)).get();
            if (formSnap.exists) {
              const formData = formSnap.data();
              if (formData?.ownerId) {
                resolvedOwnerId = String(formData.ownerId);
                formTitle = formData.title;
                authoritativeFormFound = true;
              }
            }
          } catch {
            // Starter Tier IAM fallback below
          }
        }
      }

      if (!authoritativeFormFound) {
        const restForm = await readPublicFormOwnerViaRest(String(formId));
        if (restForm?.ownerId) {
          resolvedOwnerId = restForm.ownerId;
          authoritativeFormFound = true;
        }
      }
    }

    if (!resolvedOwnerId && caller?.uid) {
      resolvedOwnerId = caller.uid;
    }

    if (!resolvedOwnerId) {
      return {
        ownerId: '',
        errorStatus: 400,
        errorMessage: 'Unable to determine the event owner account for email delivery.',
      };
    }

    if (resolvedOwnerId !== 'admin-1' && serverStore.isUserTombstoned(resolvedOwnerId)) {
      return {
        ownerId: resolvedOwnerId,
        errorStatus: 403,
        errorMessage: ACCOUNT_NOT_FOUND_MESSAGE,
      };
    }

    // Strict tenant isolation:
    // Authenticated callers CANNOT pass another user's ownerId or inline credentials unless they are Universal Admin
    // or sending a public registration confirmation cleanly through the form's verified owner (no inline overrides).
    if (caller && !caller.isUniversalAdmin && resolvedOwnerId !== caller.uid) {
      if (hasInlineCredentials || !isPublicConfirmation || !formId) {
        return {
          ownerId: resolvedOwnerId,
          errorStatus: 403,
          errorMessage: 'Cross-account email dispatch is forbidden.',
        };
      }
    }

    // Unauthenticated callers can only trigger email dispatch for a specific form (never arbitrary inline SMTP)
    if (!caller && hasInlineCredentials) {
      return {
        ownerId: resolvedOwnerId,
        errorStatus: 401,
        errorMessage: 'Authentication required to supply custom SMTP credentials.',
      };
    }

    return { ownerId: resolvedOwnerId, formTitle };
  }

  app.post('/api/send-email', async (req, res) => {
    const {
      to,
      subject,
      html,
      text,
      formId,
      formTitle: bodyFormTitle,
      ownerId: bodyOwnerId,
      host: bodyHost,
      port: bodyPort,
      user: bodyUser,
      pass: bodyPass,
      fromEmail: bodyFromEmail,
      fromName: bodyFromName,
      isRegistrationConfirmation,
      allowBackgroundRetry,
      queueOnly,
      idempotencyKey: rawIdempotencyKey,
      recipientType,
    } = req.body || {};

    try {
      const caller = await verifyCaller(req);
      const termReason = (req as any)._terminatedReason;
      if (!caller && termReason === 'deleted') {
        clearPartitionedCookie(res, 'ef_user_session');
        return res.status(403).json({
          success: false,
          status: 'FAILED',
          accountDeleted: true,
          code: 'auth/account-deleted',
          error: ACCOUNT_NOT_FOUND_MESSAGE,
        });
      }
      if (!caller && termReason === 'requires_reactivation') {
        clearPartitionedCookie(res, 'ef_user_session');
        return res.status(403).json({
          success: false,
          status: 'FAILED',
          requiresReactivation: true,
          code: 'auth/requires-reactivation',
          error: REACTIVATION_REQUIRED_MESSAGE,
        });
      }

      const recipients = parseRecipientList(to);
      if (recipients.length === 0) {
        return res.status(400).json({ success: false, status: 'FAILED', error: 'Recipient email address is required.' });
      }

      const hasInlineCredentials = Boolean(bodyHost || bodyPort || bodyUser || bodyPass || bodyFromEmail || bodyFromName);
      const isPublicConf = Boolean(isRegistrationConfirmation && formId && !hasInlineCredentials);

      const ownerCheck = await resolveAuthoritativeDispatchOwner({
        formId: formId ? String(formId) : undefined,
        bodyOwnerId: bodyOwnerId ? String(bodyOwnerId) : undefined,
        caller,
        isPublicConfirmation: isPublicConf,
        hasInlineCredentials,
      });

      if (ownerCheck.errorStatus) {
        return res.status(ownerCheck.errorStatus).json({
          success: false,
          status: 'FAILED',
          error: ownerCheck.errorMessage,
        });
      }

      const resolvedOwnerId = ownerCheck.ownerId;
      const allowInlineCredentials = Boolean(
        caller && (caller.isUniversalAdmin || resolvedOwnerId === caller.uid) && hasInlineCredentials
      );

      // Compute idempotency key to prevent accidental duplicate sends on retry
      const subjectStr = String(subject || 'Event Registration Pass').slice(0, 400);
      const recipientsKey = recipients.map((r) => r.toLowerCase()).sort().join(',');
      const idempotencyKey =
        typeof rawIdempotencyKey === 'string' && rawIdempotencyKey.trim()
          ? rawIdempotencyKey.trim().slice(0, 128)
          : crypto
              .createHash('sha256')
              .update(`${resolvedOwnerId}|${formId || ''}|${recipientsKey}|${subjectStr}`)
              .digest('hex')
              .slice(0, 32);

      serverStore.platformData.emailQueue = serverStore.platformData.emailQueue || {};

      // Check for active in-flight or already sent idempotent public confirmation
      const duplicateInFlight = Object.values(serverStore.platformData.emailQueue).find(
        (q) =>
          q.idempotencyKey === idempotencyKey &&
          (q.status === 'PENDING' || q.status === 'PROCESSING' || (isPublicConf && q.status === 'SENT'))
      );
      if (duplicateInFlight) {
        const log = syncQueueItemToEmailLog(duplicateInFlight, duplicateInFlight.fromEmail || '');
        return res.status(200).json({
          success: duplicateInFlight.status === 'SENT' || duplicateInFlight.status === 'PARTIALLY SENT' || duplicateInFlight.status === 'PENDING',
          deduplicated: true,
          status: duplicateInFlight.status,
          queueId: duplicateInFlight.id,
          logId: log.id,
          messageId: duplicateInFlight.messageId,
          smtpResponse: duplicateInFlight.smtpResponse,
          accepted: duplicateInFlight.acceptedRecipients || [],
          rejected: duplicateInFlight.rejectedRecipients || [],
          sentAt: duplicateInFlight.sentAt,
          acceptanceNote: duplicateInFlight.acceptanceNote,
        });
      }

      const now = new Date().toISOString();
      const queueId = `eq-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const logId = `log-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const ownerSmtp = await getOwnerSmtpRecord(
        resolvedOwnerId,
        caller?.firebaseIdToken,
        caller?.isUniversalAdmin ? caller.firebaseUid : undefined
      );

      const cleanHtml = String(html || `<p>${text || 'Thank you for registering.'}</p>`);
      const providedPlainText = typeof text === 'string' ? text.trim() : '';
      const resolvedPlainText =
        providedPlainText && providedPlainText !== 'Thank you for registering.'
          ? providedPlainText
          : htmlToPlainText(cleanHtml) || 'Thank you for registering.';

      const queueItem: ServerQueuedEmail = {
        id: queueId,
        logId,
        ownerId: resolvedOwnerId,
        to: recipients.join(', '),
        recipients,
        subject: subjectStr,
        html: cleanHtml,
        text: resolvedPlainText,
        fromName: allowInlineCredentials && bodyFromName ? String(bodyFromName).trim() : ownerSmtp?.fromName,
        fromEmail: allowInlineCredentials && bodyFromEmail ? String(bodyFromEmail).trim() : ownerSmtp?.fromEmail || ownerSmtp?.user,
        formId: formId ? String(formId) : undefined,
        formTitle: ownerCheck.formTitle || (bodyFormTitle ? String(bodyFormTitle) : undefined),
        recipientType:
          recipientType || (recipients.length > 1 ? 'form_specific' : 'single'),
        status: 'PENDING',
        attempts: 0,
        maxAttempts: 3,
        createdAt: now,
        updatedAt: now,
        idempotencyKey,
        isTransactional: Boolean(isRegistrationConfirmation || recipients.length === 1),
      };

      serverStore.platformData.emailQueue[queueId] = queueItem;
      serverStore.persistPlatformData();
      const initialLog = syncQueueItemToEmailLog(
        queueItem,
        ownerSmtp?.fromEmail || ownerSmtp?.user || '',
        caller?.firebaseIdToken
      );

      if (queueOnly === true) {
        setTimeout(() => {
          void processQueuedEmailById(
            queueId,
            undefined,
            caller?.firebaseIdToken,
            true,
            caller?.isUniversalAdmin ? caller.firebaseUid : undefined
          ).catch(() => {});
        }, 10);
        return res.status(202).json({
          success: true,
          status: 'PENDING',
          queued: true,
          queueId,
          logId: initialLog.id,
          message: 'Email queued (PENDING) for paced SMTP delivery.',
        });
      }

      const inlineCreds = allowInlineCredentials
        ? {
            host: bodyHost ? String(bodyHost).trim() : undefined,
            port: bodyPort ? Number(bodyPort) : undefined,
            user: bodyUser ? String(bodyUser).trim() : undefined,
            pass: typeof bodyPass === 'string' ? bodyPass : undefined,
            fromEmail: bodyFromEmail ? String(bodyFromEmail).trim() : undefined,
            fromName: bodyFromName ? String(bodyFromName).trim() : undefined,
          }
        : undefined;

      const { queueItem: finalItem, emailLog, result } = await processQueuedEmailById(
        queueId,
        inlineCreds,
        caller?.firebaseIdToken,
        Boolean(allowBackgroundRetry),
        caller?.isUniversalAdmin ? caller.firebaseUid : undefined
      );

      if (finalItem.status === 'SENT' || finalItem.status === 'PARTIALLY SENT') {
        return res.status(200).json({
          success: true,
          status: finalItem.status,
          queueId: finalItem.id,
          logId: emailLog.id,
          messageId: finalItem.messageId,
          smtpResponse: finalItem.smtpResponse,
          accepted: finalItem.acceptedRecipients || [],
          rejected: finalItem.rejectedRecipients || [],
          sentAt: finalItem.sentAt,
          error: finalItem.error,
          acceptanceNote: finalItem.acceptanceNote || SMTP_ACCEPTANCE_NOTE,
        });
      }

      if (finalItem.status === 'PENDING') {
        return res.status(202).json({
          success: true,
          queued: true,
          status: 'PENDING',
          queueId: finalItem.id,
          logId: emailLog.id,
          attempts: finalItem.attempts,
          maxAttempts: finalItem.maxAttempts,
          error: finalItem.error,
          message: 'Temporary SMTP issue detected. Email queued for automatic retry.',
        });
      }

      return res.status(result?.error?.includes('not configured') ? 400 : 500).json({
        success: false,
        status: 'FAILED',
        queueId: finalItem.id,
        logId: emailLog.id,
        smtpResponse: finalItem.smtpResponse,
        accepted: finalItem.acceptedRecipients || [],
        rejected: finalItem.rejectedRecipients || [],
        error: finalItem.error || 'Failed to deliver email.',
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        status: 'FAILED',
        error: formatSmtpFailureMessage(error),
      });
    }
  });

  app.get('/api/email-queue', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const targetOwnerId = String(req.query.ownerId || caller.uid).trim();
    if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Cross-account email queue access is forbidden.' });
    }
    const items = Object.values(serverStore.platformData.emailQueue || {})
      .filter((item) => item && (caller.isUniversalAdmin && !req.query.ownerId ? true : item.ownerId === targetOwnerId))
      .map(({ html: _h, text: _t, ...summary }) => summary)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 200);
    return res.status(200).json({ success: true, items });
  });

  app.post('/api/email-queue/process', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    await sweepPendingEmailQueue();
    return res.status(200).json({ success: true });
  });

  app.get('/api/email-logs', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const requestedOwner = typeof req.query.ownerId === 'string' ? req.query.ownerId.trim() : '';
    const effectiveOwner = caller.isUniversalAdmin ? requestedOwner : caller.uid;
    if (
      !caller.isUniversalAdmin &&
      requestedOwner &&
      requestedOwner !== caller.uid &&
      requestedOwner !== caller.firebaseUid
    ) {
      return res.status(403).json({ success: false, error: 'Cross-account email log access is forbidden.' });
    }
    const allLogs = Object.values(serverStore.platformData.emailLogs || {}) as Array<Record<string, any>>;
    const callerEmailLower = (caller.email || '').trim().toLowerCase();
    const filtered = allLogs
      .filter((l) => {
        if (!l) return false;
        if (!effectiveOwner) return true;
        if (l.ownerId === effectiveOwner) return true;
        if (!caller.isUniversalAdmin) {
          if (caller.firebaseUid && l.ownerId === caller.firebaseUid) return true;
          const form = l.formId ? serverStore.platformData.forms?.[String(l.formId)] : undefined;
          if (
            form &&
            (form.ownerId === caller.uid ||
              (caller.firebaseUid && form.ownerId === caller.firebaseUid) ||
              (callerEmailLower && String(form.ownerEmail || '').toLowerCase() === callerEmailLower))
          ) {
            return true;
          }
        }
        return false;
      })
      .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
    return res.status(200).json({ success: true, logs: filtered });
  });

  app.post('/api/email-logs', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const log = req.body?.log;
    if (!log || typeof log.id !== 'string' || typeof log.subject !== 'string') {
      return res.status(400).json({ success: false, error: 'Valid email log entry is required.' });
    }
    const ownerId = caller.isUniversalAdmin ? String(log.ownerId || caller.uid) : caller.uid;
    const saved = upsertServerEmailLog({ ...log, ownerId });
    return res.status(200).json({ success: true, log: saved });
  });

  app.delete('/api/email-logs', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const targetOwnerId = String(req.query.ownerId || caller.uid).trim();
    if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Cross-account email log deletion is forbidden.' });
    }
    if (serverStore.platformData.emailLogs) {
      for (const [id, entry] of Object.entries(serverStore.platformData.emailLogs)) {
        if (entry?.ownerId === targetOwnerId) {
          delete serverStore.platformData.emailLogs[id];
        }
      }
      serverStore.persistPlatformData();
    }
    return res.status(200).json({ success: true });
  });

  app.post('/api/email/retry', async (req, res) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        return res.status(401).json({ success: false, error: 'Authentication required to retry emails.' });
      }

      const { logId, queueId, logIds, retryAllFailed, ownerId: bodyOwnerId } = req.body || {};
      const targetOwnerId = caller.isUniversalAdmin ? String(bodyOwnerId || '').trim() : caller.uid;

      const allLogs = Object.values(serverStore.platformData.emailLogs || {}) as Array<Record<string, any>>;
      const allQueueItems = Object.values(serverStore.platformData.emailQueue || {}) as Array<ServerQueuedEmail>;

      let targets: Array<{ log?: Record<string, any>; queueItem?: ServerQueuedEmail }> = [];

      if (retryAllFailed) {
        const failedLogs = allLogs.filter(
          (l) =>
            l &&
            String(l.status || '').toUpperCase() === 'FAILED' &&
            (!targetOwnerId || l.ownerId === targetOwnerId)
        );
        targets = failedLogs.map((l) => ({
          log: l,
          queueItem: serverStore.platformData.emailQueue?.[l.queueId || ''] || allQueueItems.find((q) => q.logId === l.id || q.id === l.queueId),
        }));
      } else if (Array.isArray(logIds) && logIds.length > 0) {
        const idSet = new Set(logIds);
        const matched = allLogs.filter((l) => l && idSet.has(l.id) && (!targetOwnerId || l.ownerId === targetOwnerId));
        targets = matched.map((l) => ({
          log: l,
          queueItem: serverStore.platformData.emailQueue?.[l.queueId || ''] || allQueueItems.find((q) => q.logId === l.id || q.id === l.queueId),
        }));
      } else if (logId) {
        const l = serverStore.platformData.emailLogs?.[logId] || allLogs.find((item) => item.id === logId);
        if (l) {
          if (!caller.isUniversalAdmin && l.ownerId !== caller.uid) {
            return res.status(403).json({ success: false, error: 'Cross-account email retry is forbidden.' });
          }
          targets.push({
            log: l,
            queueItem: serverStore.platformData.emailQueue?.[l.queueId || ''] || allQueueItems.find((q) => q.logId === l.id || q.id === l.queueId),
          });
        }
      } else if (queueId) {
        const q = serverStore.platformData.emailQueue?.[queueId];
        if (q) {
          if (!caller.isUniversalAdmin && q.ownerId !== caller.uid) {
            return res.status(403).json({ success: false, error: 'Cross-account email retry is forbidden.' });
          }
          targets.push({
            log: serverStore.platformData.emailLogs?.[q.logId || ''] || allLogs.find((l) => l.id === q.logId),
            queueItem: q,
          });
        }
      }

      if (targets.length === 0) {
        return res.status(404).json({ success: false, error: 'No matching email items found for retry.' });
      }

      let succeededCount = 0;
      let failedCount = 0;
      const results: Array<{ id: string; status: string; recipient: string; error?: string; messageId?: string }> = [];

      for (const target of targets) {
        const targetOwner = target.queueItem?.ownerId || target.log?.ownerId || targetOwnerId || caller.uid;
        let qItem = target.queueItem;
        const log = target.log;

        // If queue item is not in memory/store, reconstruct it with full original registration details
        if (!qItem && log) {
          const generatedQId = `eq-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
          const recipientEmail = log.recipientEmail || '';
          const recipientList = parseRecipientList(recipientEmail);

          // Find original registration response if applicable
          let fullHtml = '';
          let fullText = '';
          if (log.formId && recipientEmail) {
            const formObj = serverStore.platformData.forms?.[log.formId];
            const responses = Object.values(serverStore.platformData.responses || {}) as Array<Record<string, any>>;
            const matchingResp = responses.find(
              (r) =>
                r.formId === log.formId &&
                ((r.email && r.email.toLowerCase() === recipientEmail.toLowerCase()) ||
                  (log.id && log.id.includes(r.id)))
            );

            if (matchingResp) {
              fullHtml = `
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f8fafc;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                  <tr>
                    <td align="center">
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                        <tr>
                          <td style="padding:22px 24px;border-bottom:3px solid #65a30d;background-color:#f8faf6;">
                            <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#4d7c0f;">Event Registration Confirmation</p>
                            <h2 style="margin:0;font-size:20px;line-height:1.3;font-weight:700;color:#0f172a;">${formObj?.title || log.formTitle || 'Event Registration'}</h2>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:24px;">
                            <p style="margin:0 0 12px 0;font-size:14px;color:#1e293b;">Hello <strong>${matchingResp.fullName || 'Attendee'}</strong>,</p>
                            <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#334155;">
                              Thank you for registering for ${formObj?.title || log.formTitle || 'this event'}. Your registration pass is confirmed and active. Please present your reference code below at the check-in desk when you arrive.
                            </p>
                            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f7fee7;border:1px solid #d9f99d;border-radius:10px;margin:0 0 18px 0;">
                              <tr>
                                <td align="center" style="padding:16px;">
                                  <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4d7c0f;">Registration Reference Code</p>
                                  <p style="margin:0;font-size:22px;font-family:monospace;font-weight:700;color:#365314;letter-spacing:2px;">${matchingResp.reference || 'ACTIVE'}</p>
                                </td>
                              </tr>
                            </table>
                            ${formObj?.eventDate ? `<p style="margin:0 0 6px 0;font-size:13px;color:#334155;"><strong>Date &amp; Time:</strong> ${formObj.eventDate}</p>` : ''}
                            ${formObj?.eventLocation ? `<p style="margin:0 0 16px 0;font-size:13px;color:#334155;"><strong>Venue:</strong> ${formObj.eventLocation}</p>` : ''}
                            <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0 14px 0;" />
                            <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
                              You received this transactional confirmation because you registered for ${formObj?.title || log.formTitle || 'this event'}.
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              `;
              fullText = `Hello ${matchingResp.fullName || 'Attendee'},\n\nYour registration pass for ${formObj?.title || log.formTitle} is confirmed.\nReference Code: ${matchingResp.reference}\n${formObj?.eventDate ? `Date: ${formObj.eventDate}\n` : ''}${formObj?.eventLocation ? `Venue: ${formObj.eventLocation}\n` : ''}`;
            }
          }

          if (!fullHtml) {
            fullHtml = `
              <div style="font-family:sans-serif;padding:24px;color:#1e293b;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;max-width:580px;">
                <h2 style="color:#0f172a;margin-top:0;">${log.subject}</h2>
                <p style="font-size:14px;line-height:1.6;">${log.formTitle ? `Event: ${log.formTitle}` : 'Notification from event organizer.'}</p>
                <hr style="border:none;border-top:1px solid #e2e8f0;margin:16px 0;" />
                <p style="font-size:12px;color:#64748b;margin:0;">Transactional event notification for: ${recipientEmail}</p>
              </div>
            `;
            fullText = `${log.subject}\n\n${log.formTitle ? `Event: ${log.formTitle}\n` : ''}Transactional notification for ${recipientEmail}`;
          }

          qItem = {
            id: generatedQId,
            logId: log.id,
            ownerId: targetOwner,
            to: recipientEmail,
            recipients: recipientList,
            subject: log.subject,
            html: fullHtml,
            text: fullText,
            formId: log.formId,
            formTitle: log.formTitle,
            status: 'PENDING',
            attempts: 0,
            maxAttempts: 3,
            createdAt: log.timestamp || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            isTransactional: true,
          };
          serverStore.platformData.emailQueue = serverStore.platformData.emailQueue || {};
          serverStore.platformData.emailQueue[generatedQId] = qItem;
        }

        if (!qItem) continue;

        // Reset queue item status and clear temporary error before retry
        qItem.status = 'PENDING';
        qItem.attempts = 0;
        qItem.error = undefined;
        qItem.rejectedRecipients = [];
        qItem.retryAfter = undefined;
        qItem.updatedAt = new Date().toISOString();
        serverStore.platformData.emailQueue = serverStore.platformData.emailQueue || {};
        serverStore.platformData.emailQueue[qItem.id] = qItem;

        try {
          const { queueItem: outcomeItem, result } = await processQueuedEmailById(
            qItem.id,
            undefined,
            caller?.firebaseIdToken,
            false,
            caller?.isUniversalAdmin ? caller.firebaseUid : undefined
          );

          if (outcomeItem.status === 'SENT' || outcomeItem.status === 'PARTIALLY SENT') {
            succeededCount++;
            results.push({
              id: outcomeItem.id,
              status: outcomeItem.status,
              recipient: outcomeItem.to,
              messageId: outcomeItem.messageId,
            });
          } else {
            failedCount++;
            results.push({
              id: outcomeItem.id,
              status: 'FAILED',
              recipient: outcomeItem.to,
              error: outcomeItem.error || result?.error || 'Delivery failed',
            });
          }
        } catch (err: any) {
          failedCount++;
          results.push({
            id: qItem.id,
            status: 'FAILED',
            recipient: qItem.to,
            error: formatSmtpFailureMessage(err),
          });
        }
      }

      serverStore.persistPlatformData();

      return res.status(200).json({
        success: succeededCount > 0 || failedCount === 0,
        retriedCount: targets.length,
        succeededCount,
        failedCount,
        results,
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Failed to process email retry.',
      });
    }
  });

  app.post('/api/email/dismiss', async (req, res) => {
    try {
      const caller = await verifyCaller(req);
      if (!caller) {
        return res.status(401).json({ success: false, error: 'Authentication required to dismiss notifications.' });
      }

      const { logId, logIds, dismissAllFailed, ownerId: bodyOwnerId } = req.body || {};
      const targetOwnerId = caller.isUniversalAdmin ? String(bodyOwnerId || '').trim() : caller.uid;

      let dismissedCount = 0;
      const logs = serverStore.platformData.emailLogs || {};
      const queue = serverStore.platformData.emailQueue || {};

      if (dismissAllFailed) {
        for (const [id, l] of Object.entries(logs)) {
          if (
            l &&
            String(l.status || '').toUpperCase() === 'FAILED' &&
            (!targetOwnerId || l.ownerId === targetOwnerId)
          ) {
            delete logs[id];
            if (l.queueId && queue[l.queueId]) {
              delete queue[l.queueId];
            }
            dismissedCount++;
          }
        }
      } else if (Array.isArray(logIds) && logIds.length > 0) {
        const idSet = new Set(logIds);
        for (const id of idSet) {
          const l = logs[id];
          if (l && (!targetOwnerId || l.ownerId === targetOwnerId)) {
            delete logs[id];
            if (l.queueId && queue[l.queueId]) {
              delete queue[l.queueId];
            }
            dismissedCount++;
          }
        }
      } else if (logId) {
        const l = logs[logId];
        if (l && (!targetOwnerId || l.ownerId === targetOwnerId)) {
          delete logs[logId];
          if (l.queueId && queue[l.queueId]) {
            delete queue[l.queueId];
          }
          dismissedCount++;
        }
      }

      serverStore.persistPlatformData();

      return res.status(200).json({ success: true, dismissedCount });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Failed to dismiss notifications.',
      });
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
    const termReason = (req as any)._terminatedReason;
    if (!caller && termReason === 'deleted') {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        error: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }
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
    const termReason = (req as any)._terminatedReason;
    if (!caller && termReason === 'deleted') {
      clearPartitionedCookie(res, 'ef_user_session');
      return res.status(403).json({
        success: false,
        accountDeleted: true,
        code: 'auth/account-deleted',
        error: ACCOUNT_NOT_FOUND_MESSAGE,
      });
    }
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

  // =========================================================================
  // SUSPENSION APPEALS (User submits to "Support Team", delivered to Universal Admin)
  // =========================================================================
  async function dispatchSuspensionAppealNotification(
    appeal: {
      id: string;
      email: string;
      name?: string;
      uid?: string;
      message: string;
      submittedAt: string;
    },
    req: express.Request
  ): Promise<boolean> {
    const hostHeader = req.headers.host || 'localhost:3000';
    const protocol = req.headers['x-forwarded-proto'] || 'http';
    const origin = req.headers.origin || `${protocol}://${hostHeader}`;
    const adminUrl = `${origin}/admin`;

    const appealSubject = `[Account Appeal] New Suspension Appeal Received - ${appeal.email}`;
    const appealText = `A user has submitted an account suspension appeal to the Support Team.\n\nAccount Email: ${appeal.email}\nName: ${appeal.name || 'Not specified'}\nAccount UID: ${appeal.uid || 'Pending lookup'}\nSubmitted: ${new Date(appeal.submittedAt).toUTCString()}\n\nUser Appeal Statement:\n"${appeal.message}"\n\nReview this appeal and manage user status in the Universal Admin dashboard:\n${adminUrl}`;

    const appealHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; color: #1e293b;">
        <div style="background: #0f172a; padding: 20px 24px; border-radius: 8px 8px 0 0; border-bottom: 3px solid #f59e0b;">
          <span style="color: #f59e0b; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; display: block; margin-bottom: 4px;">User Account Operations</span>
          <h1 style="color: #ffffff; font-size: 19px; margin: 0; font-weight: 700;">Account Suspension Appeal Received</h1>
        </div>
        <div style="padding: 24px; background: #fafafa; border: 1px solid #f1f5f9; border-top: none; border-radius: 0 0 8px 8px;">
          <p style="font-size: 14px; line-height: 1.6; color: #334155; margin-top: 0;">
            A user with a suspended account has submitted an appeal requesting account reinstatement:
          </p>

          <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px;">
            <tr>
              <td style="padding: 8px 12px; background: #f1f5f9; font-weight: 600; color: #475569; width: 130px; border-radius: 6px 0 0 0;">Account Email</td>
              <td style="padding: 8px 12px; background: #ffffff; border: 1px solid #e2e8f0; border-left: none; font-weight: bold; color: #0f172a;">${escapeHtml(appeal.email)}</td>
            </tr>
            <tr>
              <td style="padding: 8px 12px; background: #f1f5f9; font-weight: 600; color: #475569;">Display Name</td>
              <td style="padding: 8px 12px; background: #ffffff; border: 1px solid #e2e8f0; border-left: none; color: #334155;">${escapeHtml(appeal.name || 'Not specified')}</td>
            </tr>
            <tr>
              <td style="padding: 8px 12px; background: #f1f5f9; font-weight: 600; color: #475569;">Account UID</td>
              <td style="padding: 8px 12px; background: #ffffff; border: 1px solid #e2e8f0; border-left: none; font-family: monospace; font-size: 12px; color: #64748b;">${escapeHtml(appeal.uid || 'Pending lookup')}</td>
            </tr>
            <tr>
              <td style="padding: 8px 12px; background: #f1f5f9; font-weight: 600; color: #475569; border-radius: 0 0 0 6px;">Submitted At</td>
              <td style="padding: 8px 12px; background: #ffffff; border: 1px solid #e2e8f0; border-left: none; color: #334155;">${new Date(appeal.submittedAt).toUTCString()}</td>
            </tr>
          </table>

          <div style="margin: 20px 0; padding: 16px; background: #ffffff; border: 1px solid #e2e8f0; border-left: 4px solid #f59e0b; border-radius: 6px;">
            <strong style="display: block; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; margin-bottom: 8px;">User Appeal Statement:</strong>
            <p style="font-size: 14px; line-height: 1.6; color: #0f172a; margin: 0; white-space: pre-wrap;">${escapeHtml(appeal.message)}</p>
          </div>

          <div style="text-align: center; margin-top: 24px;">
            <a href="${adminUrl}" style="background-color: #0f172a; color: #ffffff; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px; display: inline-block;">
              Open Universal Admin Dashboard
            </a>
          </div>
        </div>
      </div>
    `;

    const candidateRecords: StoredSmtpRecord[] = [];
    const seenKeys = new Set<string>();
    const pushCandidate = (rec: StoredSmtpRecord | null | undefined) => {
      if (!rec || !isSmtpRecordActive(rec) || isDummySmokeSmtpRecord(rec)) return;
      const pass = rec.passEncrypted ? normalizeSmtpPassword(rec.host || 'smtp.gmail.com', decryptSecret(rec.passEncrypted)) : '';
      if (!pass) return;
      const dedupeKey = `${String(rec.host || '').toLowerCase()}:${Number(rec.port || 587)}:${String(rec.user || '').toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) return;
      seenKeys.add(dedupeKey);
      candidateRecords.push(rec);
    };

    pushCandidate(await getOwnerSmtpRecord('admin-1'));
    if (appeal.uid) {
      pushCandidate(await getOwnerSmtpRecord(appeal.uid));
    }
    for (const u of Object.values(serverStore.platformData.users || {})) {
      if (u.role === 'universal_admin' || u.email?.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase()) {
        pushCandidate(await getOwnerSmtpRecord(u.uid));
      }
    }
    const envUser = (process.env.SMTP_USER || '').trim();
    const envPass = (process.env.SMTP_PASS || '').trim();
    if (envUser && envPass) {
      const envHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
      pushCandidate({
        ownerId: 'env-smtp',
        host: envHost,
        port: Number(process.env.SMTP_PORT || 587),
        user: envUser,
        passEncrypted: encryptSecret(normalizeSmtpPassword(envHost, envPass)),
        fromName: (process.env.SMTP_FROM_NAME || 'Event Security Operations').trim(),
        fromEmail: (process.env.SMTP_FROM_EMAIL || envUser).trim(),
        enabled: true,
        updatedAt: new Date().toISOString(),
      });
    }
    for (const rec of Object.values(serverStore.platformData.smtpConfigs || {}) as StoredSmtpRecord[]) {
      pushCandidate(rec);
    }
    for (const rec of memorySmtpVault.values()) {
      pushCandidate(rec);
    }

    let emailDelivered = false;
    for (const rec of candidateRecords) {
      const host = (rec.host || 'smtp.gmail.com').trim();
      const port = Number(rec.port || 587);
      const user = (rec.user || '').trim();
      const pass = normalizeSmtpPassword(host, decryptSecret(rec.passEncrypted));
      if (!user || !pass) continue;

      const result = await sendWithVerifiedOwnerSmtp(
        {
          host,
          port,
          user,
          pass,
          fromName: rec.fromName || 'Event Security Operations',
          fromEmail: rec.fromEmail || user,
        },
        {
          to: UNIVERSAL_ADMIN_EMAIL,
          subject: appealSubject,
          text: appealText,
          html: appealHtml,
          isTransactional: true,
        }
      );

      if (result.success) {
        emailDelivered = true;
        break;
      }
    }

    if (!emailDelivered && process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim()) {
      try {
        const resend = new Resend(process.env.RESEND_API_KEY.trim());
        const fromAddress =
          (process.env.RESEND_FROM || process.env.SMTP_FROM_EMAIL || '').trim() ||
          'Event Security Operations <onboarding@resend.dev>';
        const { error: resendErr } = await resend.emails.send({
          from: fromAddress,
          to: [UNIVERSAL_ADMIN_EMAIL],
          subject: appealSubject,
          text: appealText,
          html: appealHtml,
        });
        if (!resendErr) {
          emailDelivered = true;
        }
      } catch (err) {
        console.warn('Resend appeal notification error:', err);
      }
    }

    return emailDelivered;
  }

  // User-facing appeal endpoint: presented strictly as "Support Team"
  app.post('/api/support/appeal', async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 100) : '';

    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 254) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid account email address.',
      });
    }

    if (!rawMessage || rawMessage.length < 10) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a detailed explanation of at least 10 characters for your appeal.',
      });
    }

    if (rawMessage.length > 4000) {
      return res.status(400).json({
        success: false,
        message: 'Your appeal message is too long (maximum 4000 characters).',
      });
    }

    const userRec = serverStore.findUserByEmail(rawEmail);
    const caller = await verifyCaller(req).catch(() => null);
    const matchedUid = caller?.uid || userRec?.uid || '';

    const appeal = serverStore.recordAppeal({
      email: rawEmail,
      message: rawMessage,
      name: rawName || userRec?.displayName || '',
      uid: matchedUid,
    });

    serverStore.recordActivity({
      ownerId: matchedUid || 'admin-1',
      actorUid: matchedUid || 'appeal-submitter',
      actorEmail: rawEmail,
      actorName: rawName || rawEmail.split('@')[0],
      action: 'SUSPENSION_APPEAL',
      category: 'support',
      details: `Account suspension appeal submitted to Support Team by ${rawEmail}.`,
    });

    dispatchSuspensionAppealNotification(appeal, req).catch((err) => {
      console.warn('Background appeal notification error:', err);
    });

    return res.status(200).json({
      success: true,
      appealId: appeal.id,
      message: 'Your appeal has been submitted to the Support Team. Our team will review your account status and respond directly to your email address.',
    });
  });

  // Universal Admin Appeal Operations
  app.get('/api/admin/appeals', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const appeals = Object.values(serverStore.platformData.accountAppeals || {}).sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );
    return res.status(200).json({ success: true, appeals });
  });

  app.post('/api/admin/appeals/:id/action', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    const { id } = req.params;
    const action = req.body?.action; // 'activate' | 'reviewed' | 'resolved'
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : undefined;

    if (!serverStore.platformData.accountAppeals?.[id]) {
      return res.status(404).json({ success: false, error: 'Appeal not found.' });
    }

    const appeal = serverStore.platformData.accountAppeals[id];
    let userActivated = false;

    if (action === 'activate') {
      appeal.status = 'resolved';
      appeal.resolvedAt = new Date().toISOString();
      if (notes) appeal.adminNotes = notes;

      const targetUser = appeal.uid
        ? serverStore.platformData.users[appeal.uid]
        : serverStore.findUserByEmail(appeal.email);

      if (targetUser) {
        const nowIso = new Date().toISOString();
        targetUser.status = 'active';
        targetUser.updatedAt = nowIso;
        serverStore.clearDeletedUser(targetUser.uid, targetUser.email);
        userActivated = true;

        const { adminDb, adminAuth } = await getAdminServices();
        let fsSynced = false;
        if (adminDb) {
          try {
            await adminDb.collection('users').doc(targetUser.uid).set(
              { status: 'active', updatedAt: nowIso },
              { merge: true }
            );
            await adminDb.collection('deleted_accounts').doc(targetUser.uid).delete().catch(() => {});
            fsSynced = true;
          } catch {}
        }
        if (!fsSynced && caller.firebaseIdToken) {
          await firestoreRestPatchDoc('users', targetUser.uid, { status: 'active', updatedAt: nowIso }, caller.firebaseIdToken, [
            'status',
            'updatedAt',
          ]).catch(() => false);
          await firestoreRestDeleteDoc('deleted_accounts', targetUser.uid, caller.firebaseIdToken).catch(() => false);
        }
        if (adminAuth && targetUser.uid !== 'admin-1') {
          try {
            await adminAuth.updateUser(targetUser.uid, { disabled: false });
          } catch {}
        }
      }

      serverStore.recordActivity({
        ownerId: targetUser?.uid || 'admin-1',
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorName: 'Universal Administrator',
        action: 'APPEAL_APPROVED_ACTIVATED',
        category: 'support',
        targetId: id,
        details: `Appeal approved and account activated for ${appeal.email}.`,
      });
    } else {
      const nextStatus = action === 'reviewed' ? 'reviewed' : 'resolved';
      appeal.status = nextStatus;
      if (nextStatus === 'reviewed') appeal.reviewedAt = new Date().toISOString();
      if (nextStatus === 'resolved') appeal.resolvedAt = new Date().toISOString();
      if (notes) appeal.adminNotes = notes;

      serverStore.recordActivity({
        ownerId: 'admin-1',
        actorUid: caller.uid,
        actorEmail: caller.email,
        actorName: 'Universal Administrator',
        action: 'APPEAL_STATUS_UPDATED',
        category: 'support',
        targetId: id,
        details: `Appeal for ${appeal.email} marked as ${nextStatus}.`,
      });
    }

    serverStore.persistPlatformData();
    return res.status(200).json({ success: true, appeal, userActivated });
  });

  // =========================================================================
  // 8. INDEPENDENT VOLUNTEER REGISTRATION PRODUCT ENDPOINTS
  // Strictly isolated from event forms, attendees, tickets, QR codes & passes.
  // Zero approval statuses, zero manual review workflow.
  // =========================================================================

  const VOLUNTEER_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

  const DEFAULT_VOLUNTEER_CATEGORIES = [
    'Logistics',
    'Media & Production',
    'Hospitality',
    'Protocol & Ushering',
    'Security',
    'Technical Support',
  ];

  function buildDefaultVolunteerSettings(ownerId: string): ServerVolunteerSettings {
    return {
      id: ownerId,
      ownerId,
      productEnabled: true,
      defaultCategories: [...DEFAULT_VOLUNTEER_CATEGORIES],
      requireWhatsappLinkOnPublish: true,
      allowPlatformEmailFallback: true,
      emailFromName: 'Volunteer Coordination Team',
      emailSubjectTemplate: 'Volunteer Registration Confirmed — {{formTitle}}',
      emailIntroTemplate:
        'Thank you for registering as a volunteer! Your registration has been recorded automatically. Use the button below to join the official volunteer WhatsApp group and connect with coordinators right away.',
      emailFooterText: 'You received this confirmation because you submitted a volunteer registration form.',
      updatedAt: new Date().toISOString(),
    };
  }

  function getGlobalVolunteerSettings(): ServerVolunteerSettings {
    const stored = serverStore.platformData.volunteerSettings?.['global'];
    const base = buildDefaultVolunteerSettings('global');
    if (!stored) return base;
    return {
      ...base,
      ...stored,
      id: 'global',
      ownerId: 'global',
      defaultCategories:
        Array.isArray(stored.defaultCategories) && stored.defaultCategories.length > 0
          ? stored.defaultCategories
          : base.defaultCategories,
    };
  }

  function getEffectiveVolunteerSettings(ownerId: string): {
    global: ServerVolunteerSettings;
    owner: ServerVolunteerSettings;
    effective: ServerVolunteerSettings;
  } {
    const globalCfg = getGlobalVolunteerSettings();
    const ownerStored = ownerId && ownerId !== 'global' ? serverStore.platformData.volunteerSettings?.[ownerId] : undefined;
    const ownerCfg: ServerVolunteerSettings = ownerStored
      ? {
          ...globalCfg,
          ...ownerStored,
          id: ownerId,
          ownerId,
          productEnabled: globalCfg.productEnabled,
          requireWhatsappLinkOnPublish: globalCfg.requireWhatsappLinkOnPublish,
          allowPlatformEmailFallback: globalCfg.allowPlatformEmailFallback,
          defaultCategories:
            Array.isArray(ownerStored.defaultCategories) && ownerStored.defaultCategories.length > 0
              ? ownerStored.defaultCategories
              : globalCfg.defaultCategories,
        }
      : {
          ...globalCfg,
          id: ownerId || 'global',
          ownerId: ownerId || 'global',
        };
    return { global: globalCfg, owner: ownerCfg, effective: ownerCfg };
  }

  function sanitizeVolunteerHttpUrl(rawUrl: unknown): string {
    const trimmed = typeof rawUrl === 'string' ? rawUrl.trim().slice(0, 600) : '';
    if (!trimmed) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
      return '';
    } catch {
      return '';
    }
  }

  function sanitizeVolunteerSlug(raw: unknown, fallbackPrefix = 'volunteer'): string {
    const base = String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 96);
    if (base) return base;
    return `${fallbackPrefix}-${Date.now().toString(36)}`;
  }

  function sanitizeCategories(raw: unknown, fallback: string[] = DEFAULT_VOLUNTEER_CATEGORIES): string[] {
    if (!Array.isArray(raw)) return [...fallback];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
      const label = String(item || '').trim().slice(0, 80);
      if (!label) continue;
      const key = label.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(label);
      }
      if (out.length >= 40) break;
    }
    return out.length > 0 ? out : [...fallback];
  }

  function applyVolunteerTemplateVars(
    template: string,
    vars: { fullName: string; formTitle: string; category: string; whatsappLink: string }
  ): string {
    return template
      .replace(/\{\{\s*fullName\s*\}\}/gi, vars.fullName)
      .replace(/\{\{\s*volunteerName\s*\}\}/gi, vars.fullName)
      .replace(/\{\{\s*formTitle\s*\}\}/gi, vars.formTitle)
      .replace(/\{\{\s*category\s*\}\}/gi, vars.category)
      .replace(/\{\{\s*whatsappLink\s*\}\}/gi, vars.whatsappLink);
  }

  async function syncVolunteerDocToFirestore(
    collectionName: 'volunteer_forms' | 'volunteer_registrations' | 'volunteer_settings' | 'volunteer_email_logs',
    docId: string,
    payload: Record<string, any>,
    firebaseIdToken?: string
  ): Promise<void> {
    const cleanPayload: Record<string, any> = {};
    for (const [k, v] of Object.entries(payload)) {
      if (v !== undefined) cleanPayload[k] = v;
    }

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        await adminDb.collection(collectionName).doc(docId).set(cleanPayload, { merge: true });
        return;
      } catch {
        // Fallback to caller REST token below
      }
    }

    const tokenToUse = firebaseIdToken || (await getStoredAdminFirebaseIdToken().catch(() => undefined));
    if (tokenToUse) {
      await firestoreRestPatchDoc(collectionName, docId, cleanPayload, tokenToUse).catch(() => false);
    }
  }

  async function deleteVolunteerDocFromFirestore(
    collectionName: 'volunteer_forms' | 'volunteer_registrations' | 'volunteer_settings' | 'volunteer_email_logs',
    docId: string,
    firebaseIdToken?: string
  ): Promise<void> {
    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        await adminDb.collection(collectionName).doc(docId).delete();
        return;
      } catch {
        // Fallback to REST delete
      }
    }
    const tokenToUse = firebaseIdToken || (await getStoredAdminFirebaseIdToken().catch(() => undefined));
    if (tokenToUse) {
      await firestoreRestDeleteDoc(collectionName, docId, tokenToUse).catch(() => false);
    }
  }

  function sanitizeVolunteerHeaderImage(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const mediaRelMatch = trimmed.match(/^(?:https?:\/\/[^/]+)?(\/api\/media\/[a-zA-Z0-9_-]+)$/i);
    if (mediaRelMatch) {
      return mediaRelMatch[1];
    }
    if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
      const normalized = trimmed.replace(/\s+/g, '');
      return normalized.length <= 920000 ? normalized : '';
    }
    if (/^https?:\/\//i.test(trimmed)) {
      return sanitizeVolunteerHttpUrl(trimmed).slice(0, 2048);
    }
    return '';
  }

  function getDocVersionTimestamp(item: any): number {
    if (!item || typeof item !== 'object') return 0;
    const raw = item.updatedAt || item.createdAt || item.timestamp || 0;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }

  async function readAllVolunteerCollectionDocs<T extends { id: string }>(
    collectionName: 'volunteer_forms' | 'volunteer_registrations' | 'volunteer_settings' | 'volunteer_email_logs',
    firebaseIdToken?: string
  ): Promise<T[]> {
    const map = new Map<string, T>();

    const upsertNewest = (candidate: T | undefined) => {
      if (!candidate || !candidate.id) return;
      const existing = map.get(candidate.id);
      if (!existing) {
        map.set(candidate.id, candidate);
        return;
      }
      if (getDocVersionTimestamp(candidate) >= getDocVersionTimestamp(existing)) {
        map.set(candidate.id, candidate);
      }
    };

    const storeBucket =
      collectionName === 'volunteer_forms'
        ? serverStore.platformData.volunteerForms
        : collectionName === 'volunteer_registrations'
        ? serverStore.platformData.volunteerRegistrations
        : collectionName === 'volunteer_settings'
        ? serverStore.platformData.volunteerSettings
        : serverStore.platformData.volunteerEmailLogs;

    for (const item of Object.values(storeBucket || {})) {
      if (item && (item as any).id) {
        upsertNewest(item as unknown as T);
      }
    }

    let readRemote = false;
    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        const snap = await adminDb.collection(collectionName).get();
        snap.docs.forEach((d: any) => {
          const data = d.data() as T;
          const id = data?.id || d.id;
          if (id) {
            upsertNewest({ ...data, id });
          }
        });
        readRemote = true;
      } catch {
        // Starter Tier IAM fallback handled below
      }
    }

    if (!readRemote && firebaseIdToken) {
      const restDocs = await firestoreRestListCollection(collectionName, firebaseIdToken).catch(() => []);
      for (const item of restDocs) {
        if (item.id) {
          upsertNewest({ ...item.data, id: item.id } as T);
        }
      }
    }

    return Array.from(map.values());
  }

  async function readPublicVolunteerFormViaRest(slugOrId: string): Promise<ServerVolunteerForm | null> {
    if (!slugOrId) return null;
    try {
      const directResp = await fetch(getFirestoreDocUrl('volunteer_forms', slugOrId), {
        signal: AbortSignal.timeout(2500),
      });
      if (directResp.ok) {
        const json = (await directResp.json()) as { fields?: Record<string, any> };
        if (json?.fields) {
          return { ...parseFirestoreFields(json.fields), id: slugOrId } as ServerVolunteerForm;
        }
      }
    } catch {
      // ignore direct REST fallback error
    }

    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;
      const queryResp = await fetch(runQueryUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'volunteer_forms' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'slug' },
                      op: 'EQUAL',
                      value: { stringValue: slugOrId.toLowerCase() },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'status' },
                      op: 'EQUAL',
                      value: { stringValue: 'published' },
                    },
                  },
                ],
              },
            },
            limit: 1,
          },
        }),
        signal: AbortSignal.timeout(2500),
      });
      if (queryResp.ok) {
        const rows = (await queryResp.json()) as Array<{ document?: { name?: string; fields?: Record<string, any> } }>;
        const matched = Array.isArray(rows) ? rows.find((r) => r?.document?.fields) : undefined;
        if (matched?.document?.fields) {
          const docName = matched.document.name || '';
          const parsedId = docName.split('/').pop() || slugOrId;
          return { ...parseFirestoreFields(matched.document.fields), id: parsedId } as ServerVolunteerForm;
        }
      }
    } catch {
      // ignore slug REST query error
    }
    return null;
  }

  function buildVolunteerConfirmationEmailContent(params: {
    form: ServerVolunteerForm;
    registration: ServerVolunteerRegistration;
    settings: ServerVolunteerSettings;
    whatsappLink: string;
  }): { subject: string; html: string; text: string } {
    const { form, registration, settings, whatsappLink } = params;
    const safeName = escapeHtml(registration.fullName || 'Volunteer');
    const safeFormTitle = escapeHtml(form.title || 'Volunteer Registration');
    const safeCategory = escapeHtml(registration.category || 'General');
    const safeWhatsappHref = sanitizeVolunteerHttpUrl(whatsappLink);
    const safeWhatsappDisplay = escapeHtml(safeWhatsappHref);

    const rawSubjectTemplate =
      form.confirmationEmailSubject?.trim() ||
      settings.emailSubjectTemplate?.trim() ||
      'Volunteer Registration Confirmed — {{formTitle}}';
    const subject = applyVolunteerTemplateVars(rawSubjectTemplate, {
      fullName: registration.fullName,
      formTitle: form.title,
      category: registration.category,
      whatsappLink: safeWhatsappHref,
    })
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 300);

    const rawIntro =
      form.confirmationMessage?.trim() ||
      settings.emailIntroTemplate?.trim() ||
      'Thank you for signing up as a volunteer! Your registration has been received. Click the button below to join our Volunteer WhatsApp Group immediately.';
    const resolvedIntro = applyVolunteerTemplateVars(rawIntro, {
      fullName: registration.fullName,
      formTitle: form.title,
      category: registration.category,
      whatsappLink: safeWhatsappHref,
    });
    const safeIntroHtml = escapeHtml(resolvedIntro).replace(/\r?\n/g, '<br />');
    const safeFooterHtml = escapeHtml(
      settings.emailFooterText || 'You received this confirmation because you submitted a volunteer registration form.'
    );

    const whatsappCtaBlock = safeWhatsappHref
      ? `
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0;">
          <tr>
            <td align="center">
              <a href="${safeWhatsappDisplay}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#25D366;color:#052e16;font-weight:700;font-size:15px;line-height:1.2;text-decoration:none;padding:14px 28px;border-radius:10px;border:1px solid #16a34a;">
                Join Volunteer WhatsApp Group
              </a>
            </td>
          </tr>
        </table>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;margin:0 0 20px 0;">
          <tr>
            <td style="padding:14px 16px;">
              <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#15803d;">WhatsApp Group Invitation Link</p>
              <p style="margin:0;font-size:13px;word-break:break-all;color:#14532d;">
                <a href="${safeWhatsappDisplay}" target="_blank" rel="noopener noreferrer" style="color:#15803d;font-weight:600;text-decoration:underline;">${safeWhatsappDisplay}</a>
              </p>
            </td>
          </tr>
        </table>
      `
      : '';

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeFormTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f7f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f7f5;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="padding:22px 24px;background-color:#0A140F;border-bottom:3px solid #A3E635;">
              <p style="margin:0 0 6px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#A3E635;">Volunteer Registration Confirmed</p>
              <h2 style="margin:0;font-size:21px;line-height:1.3;font-weight:700;color:#ffffff;">${safeFormTitle}</h2>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <p style="margin:0 0 12px 0;font-size:15px;color:#0f172a;">Hello <strong>${safeName}</strong>,</p>
              <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#334155;">${safeIntroHtml}</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin:0 0 16px 0;">
                <tr>
                  <td style="padding:14px 16px;">
                    <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#64748b;">Volunteer Team / Category</p>
                    <p style="margin:0;font-size:15px;font-weight:700;color:#0f172a;">${safeCategory}</p>
                  </td>
                </tr>
              </table>
              ${whatsappCtaBlock}
              <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0 14px 0;" />
              <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">${safeFooterHtml}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const text = [
      `Hello ${registration.fullName},`,
      '',
      resolvedIntro,
      '',
      `Volunteer Form: ${form.title}`,
      `Category: ${registration.category}`,
      ...(safeWhatsappHref ? ['', `Join the WhatsApp Group: ${safeWhatsappHref}`] : []),
      '',
      settings.emailFooterText || '',
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    return { subject, html, text };
  }

  async function dispatchVolunteerConfirmationEmail(params: {
    form: ServerVolunteerForm;
    registration: ServerVolunteerRegistration;
    whatsappLink: string;
    callerFirebaseIdToken?: string;
  }): Promise<ServerVolunteerEmailLog> {
    const { form, registration, whatsappLink, callerFirebaseIdToken } = params;
    const { global: globalSettings, effective: ownerSettings } = getEffectiveVolunteerSettings(form.ownerId);
    const { subject, html, text } = buildVolunteerConfirmationEmailContent({
      form,
      registration,
      settings: ownerSettings,
      whatsappLink,
    });

    const logId = `vlog-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date().toISOString();
    const baseLog: ServerVolunteerEmailLog = {
      id: logId,
      registrationId: registration.id,
      formId: form.id,
      formTitle: form.title,
      ownerId: form.ownerId,
      recipientEmail: registration.email,
      recipientName: registration.fullName,
      category: registration.category,
      subject,
      whatsappLink,
      status: 'SKIPPED',
      timestamp: now,
    };

    const saveEmailLog = async (log: ServerVolunteerEmailLog): Promise<ServerVolunteerEmailLog> => {
      serverStore.platformData.volunteerEmailLogs = serverStore.platformData.volunteerEmailLogs || {};
      serverStore.platformData.volunteerEmailLogs[log.id] = log;
      // Keep capped cleanly
      const entries = Object.values(serverStore.platformData.volunteerEmailLogs);
      if (entries.length > 2500) {
        entries.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
        const trimmed: Record<string, ServerVolunteerEmailLog> = {};
        for (const entry of entries.slice(0, 2000)) {
          trimmed[entry.id] = entry;
        }
        serverStore.platformData.volunteerEmailLogs = trimmed;
      }
      serverStore.persistPlatformData();
      await syncVolunteerDocToFirestore('volunteer_email_logs', log.id, log, callerFirebaseIdToken).catch(() => {});
      return log;
    };

    // Resolve SMTP credentials: Form Owner SMTP first -> Platform Admin fallback SMTP (if enabled)
    let smtpRecord = await getOwnerSmtpRecord(form.ownerId, callerFirebaseIdToken);
    let provider: ServerVolunteerEmailLog['provider'] = 'owner_smtp';

    const ownerPass = smtpRecord?.passEncrypted ? normalizeSmtpPassword(smtpRecord.host, decryptSecret(smtpRecord.passEncrypted)) : '';
    const ownerReady = Boolean(smtpRecord && smtpRecord.enabled !== false && smtpRecord.user && ownerPass);

    if (!ownerReady && globalSettings.allowPlatformEmailFallback) {
      const adminRecord = form.ownerId !== 'admin-1' ? await getOwnerSmtpRecord('admin-1') : null;
      const adminPass = adminRecord?.passEncrypted
        ? normalizeSmtpPassword(adminRecord.host, decryptSecret(adminRecord.passEncrypted))
        : '';
      if (adminRecord && adminRecord.enabled !== false && adminRecord.user && adminPass) {
        smtpRecord = adminRecord;
        provider = 'platform_smtp';
      }
    }

    const activePass = smtpRecord?.passEncrypted
      ? normalizeSmtpPassword(smtpRecord.host, decryptSecret(smtpRecord.passEncrypted))
      : '';

    if (smtpRecord && smtpRecord.enabled !== false && smtpRecord.user && activePass) {
      try {
        const sendResult = await sendWithVerifiedOwnerSmtp(
          {
            host: smtpRecord.host || 'smtp.gmail.com',
            port: Number(smtpRecord.port) || 587,
            user: smtpRecord.user,
            pass: activePass,
            fromEmail: smtpRecord.fromEmail || smtpRecord.user,
            fromName: ownerSettings.emailFromName || smtpRecord.fromName || 'Volunteer Coordination Team',
          },
          {
            to: registration.email,
            subject,
            text,
            html,
            isTransactional: true,
          }
        );

        return await saveEmailLog({
          ...baseLog,
          status: sendResult.success ? 'SENT' : 'FAILED',
          provider,
          messageId: sendResult.messageId,
          errorMessage: sendResult.error,
        });
      } catch (err: any) {
        return await saveEmailLog({
          ...baseLog,
          status: 'FAILED',
          provider,
          errorMessage: formatSmtpFailureMessage(err),
        });
      }
    }

    // Optional Resend fallback when configured on server and platform fallback is permitted
    const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
    const resendFrom = (process.env.RESEND_FROM_EMAIL || process.env.SMTP_FROM_EMAIL || '').trim();
    if (resendApiKey && resendFrom && globalSettings.allowPlatformEmailFallback) {
      try {
        const resend = new Resend(resendApiKey);
        const fromHeader = `${ownerSettings.emailFromName || 'Volunteer Coordinator'} <${resendFrom}>`;
        const resendReplyTo =
          form.ownerEmail && form.ownerEmail.toLowerCase() !== resendFrom.toLowerCase()
            ? form.ownerEmail
            : undefined;
        const resp: any = await resend.emails.send({
          from: fromHeader,
          ...(resendReplyTo ? { replyTo: resendReplyTo } : {}),
          to: [registration.email],
          subject,
          html,
          text,
        });
        if (resp?.error) {
          return await saveEmailLog({
            ...baseLog,
            status: 'FAILED',
            provider: 'resend',
            errorMessage: resp.error.message || 'Resend rejected volunteer email.',
          });
        }
        return await saveEmailLog({
          ...baseLog,
          status: 'SENT',
          provider: 'resend',
          messageId: resp?.data?.id,
        });
      } catch (err: any) {
        return await saveEmailLog({
          ...baseLog,
          status: 'FAILED',
          provider: 'resend',
          errorMessage: err?.message || 'Resend delivery failed.',
        });
      }
    }

    return await saveEmailLog({
      ...baseLog,
      status: 'SKIPPED',
      errorMessage:
        'No outgoing SMTP configuration found for this form owner or platform fallback. Configure Email / SMTP in Settings to deliver automatic confirmation emails.',
    });
  }

  // Public Volunteer Form Fetch (/api/public/volunteer-forms/:slugOrId)
  app.get('/api/public/volunteer-forms/:slugOrId', async (req, res) => {
    const slugOrId = decodeURIComponent(String(req.params.slugOrId || '')).trim();
    if (!slugOrId) {
      return res.status(400).json({ success: false, error: 'Volunteer form slug or ID is required.' });
    }

    const globalSettings = getGlobalVolunteerSettings();
    let form = Object.values(serverStore.platformData.volunteerForms || {}).find(
      (f) => f && (f.id === slugOrId || f.slug.toLowerCase() === slugOrId.toLowerCase())
    );

    // Fast path: return immediately from memory for published public forms without blocking on auth checks
    if (
      globalSettings.productEnabled !== false &&
      form &&
      form.status === 'published' &&
      !(form.ownerId !== 'admin-1' && serverStore.isUserTombstoned(form.ownerId, form.ownerEmail))
    ) {
      return res.status(200).json({ success: true, form });
    }

    const caller = await verifyCaller(req);
    if (globalSettings.productEnabled === false && !caller?.isUniversalAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Volunteer registration is currently paused platform-wide.',
      });
    }

    if (!form) {
      const { adminDb } = await getAdminServices();
      if (adminDb) {
        try {
          const directSnap = await adminDb.collection('volunteer_forms').doc(slugOrId).get();
          if (directSnap.exists) {
            form = { ...(directSnap.data() as ServerVolunteerForm), id: directSnap.id };
          } else {
            const slugSnap = await adminDb
              .collection('volunteer_forms')
              .where('slug', '==', slugOrId.toLowerCase())
              .limit(1)
              .get();
            if (!slugSnap.empty) {
              form = { ...(slugSnap.docs[0].data() as ServerVolunteerForm), id: slugSnap.docs[0].id };
            }
          }
        } catch {
          // Starter Tier fallback below
        }
      }
    }

    if (!form) {
      const restForm = await readPublicVolunteerFormViaRest(slugOrId);
      if (restForm) form = restForm;
    }

    if (!form) {
      return res.status(404).json({ success: false, error: 'Volunteer registration form not found.' });
    }

    if (form.ownerId !== 'admin-1' && serverStore.isUserTombstoned(form.ownerId, form.ownerEmail)) {
      return res.status(404).json({ success: false, error: 'This volunteer registration form is no longer available.' });
    }

    const canPreviewUnpublished = Boolean(caller && (caller.isUniversalAdmin || caller.uid === form.ownerId));
    if (form.status !== 'published' && !canPreviewUnpublished) {
      return res.status(404).json({
        success: false,
        error:
          form.status === 'closed'
            ? 'Volunteer registration for this form is now closed.'
            : 'This volunteer registration form is not currently published.',
      });
    }

    return res.status(200).json({ success: true, form });
  });

  // Public Volunteer Submission (/api/public/volunteer-registrations)
  app.post('/api/public/volunteer-registrations', adminRateLimit, async (req, res) => {
    try {
      const caller = await verifyCaller(req);
      const termReason = (req as any)._terminatedReason;
      if (!caller && termReason === 'deleted') {
        clearPartitionedCookie(res, 'ef_user_session');
        return res.status(403).json({
          success: false,
          accountDeleted: true,
          code: 'auth/account-deleted',
          error: ACCOUNT_NOT_FOUND_MESSAGE,
        });
      }

      const globalSettings = getGlobalVolunteerSettings();
      if (globalSettings.productEnabled === false && !caller?.isUniversalAdmin) {
        return res.status(403).json({
          success: false,
          error: 'Volunteer registration is currently disabled by the platform administrator.',
        });
      }

      const body = req.body || {};
      const formId = String(body.formId || '').trim();
      const rawFullName = String(body.fullName || '').trim().slice(0, 200);
      const rawEmail = String(body.email || '').trim().toLowerCase().slice(0, 254);
      const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 64) : '';
      const rawCategory = String(body.category || '').trim().slice(0, 120);
      const answers = body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers) ? body.answers : {};

      if (!formId || !VOLUNTEER_ID_RE.test(formId)) {
        return res.status(400).json({ success: false, error: 'Valid volunteer form ID is required.' });
      }

      let form = serverStore.platformData.volunteerForms?.[formId];
      if (!form) {
        const { adminDb } = await getAdminServices();
        if (adminDb) {
          try {
            const snap = await adminDb.collection('volunteer_forms').doc(formId).get();
            if (snap.exists) {
              form = { ...(snap.data() as ServerVolunteerForm), id: snap.id };
            }
          } catch {}
        }
      }
      if (!form) {
        const restForm = await readPublicVolunteerFormViaRest(formId);
        if (restForm) form = restForm;
      }

      if (!form) {
        return res.status(404).json({ success: false, error: 'Volunteer registration form not found.' });
      }

      if (form.ownerId !== 'admin-1' && serverStore.isUserTombstoned(form.ownerId, form.ownerEmail)) {
        return res.status(410).json({ success: false, error: 'This volunteer form is no longer accepting submissions.' });
      }

      if (form.status !== 'published') {
        return res.status(403).json({
          success: false,
          error:
            form.status === 'closed'
              ? 'This volunteer form is closed and no longer accepting submissions.'
              : 'This volunteer form is not published yet.',
        });
      }

      const formQuestions = Array.isArray(form.questions) ? form.questions : [];
      const isCustomOnly = Boolean(
        form.customQuestionsOnly || formQuestions.some((q: any) => Boolean(q?.systemRole))
      );

      if (!isCustomOnly) {
        if (!rawFullName) {
          return res.status(400).json({ success: false, error: 'Full name is required.' });
        }
        if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
          return res.status(400).json({ success: false, error: 'A valid email address is required.' });
        }
        if (!rawCategory) {
          return res.status(400).json({ success: false, error: 'Please select a volunteer category.' });
        }
        if (Array.isArray(form.categories) && form.categories.length > 0) {
          const matchedCategory = form.categories.find((c) => c.toLowerCase() === rawCategory.toLowerCase());
          if (!matchedCategory) {
            return res.status(400).json({ success: false, error: 'Selected volunteer category is not active on this form.' });
          }
        }
      } else {
        if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
          return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
        }
        const catQuestion = formQuestions.find((q: any) => q?.systemRole === 'category');
        if (
          rawCategory &&
          catQuestion &&
          (catQuestion.type === 'multiple_choice' || catQuestion.type === 'dropdown') &&
          Array.isArray(catQuestion.options) &&
          catQuestion.options.length > 0 &&
          !catQuestion.options.some((c: string) => String(c).toLowerCase() === rawCategory.toLowerCase())
        ) {
          return res.status(400).json({ success: false, error: 'Selected volunteer category is not active on this form.' });
        }
      }

      const fullName = rawFullName || 'Volunteer';
      const email = rawEmail || '';
      const category = rawCategory || form.categories?.[0] || 'General';

      for (const q of formQuestions) {
        if (!q || q.type === 'section_header' || !q.required) continue;
        const val = answers[q.id];
        const missing =
          val === undefined ||
          val === null ||
          (typeof val === 'string' && !val.trim()) ||
          (Array.isArray(val) && val.length === 0);
        if (missing) {
          return res.status(400).json({
            success: false,
            error: `Required field missing: ${String(q.title || 'Question')}`,
          });
        }
      }

      const safeWhatsappUrl = sanitizeVolunteerHttpUrl(form.whatsappLink);
      const now = new Date().toISOString();
      const rawId = typeof body.id === 'string' && VOLUNTEER_ID_RE.test(body.id) ? body.id : '';
      const regId = rawId || `vreg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

      const registration: ServerVolunteerRegistration = {
        id: regId,
        formId: form.id,
        formTitle: form.title,
        formSlug: form.slug,
        ownerId: form.ownerId,
        ownerEmail: form.ownerEmail || UNIVERSAL_ADMIN_EMAIL,
        ownerName: form.ownerName || '',
        fullName,
        email,
        phone,
        category,
        answers,
        whatsappLinkShown: safeWhatsappUrl,
        createdAt: now,
      };

      // Save strictly in the separate Volunteer Database
      serverStore.platformData.volunteerRegistrations = serverStore.platformData.volunteerRegistrations || {};
      serverStore.platformData.volunteerRegistrations[registration.id] = registration;

      const updatedFormCount = Object.values(serverStore.platformData.volunteerRegistrations).filter(
        (r) => r && r.formId === form!.id
      ).length;
      if (serverStore.platformData.volunteerForms?.[form.id]) {
        serverStore.platformData.volunteerForms[form.id].registrationCount = updatedFormCount;
      }
      serverStore.persistPlatformData();

      // Automatically send independent Volunteer Confirmation Email containing WhatsApp link when an email address is provided
      const hasValidEmail = Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
      const emailLog: ServerVolunteerEmailLog = hasValidEmail
        ? await dispatchVolunteerConfirmationEmail({
            form,
            registration,
            whatsappLink: safeWhatsappUrl,
            callerFirebaseIdToken: caller?.firebaseIdToken,
          })
        : {
            id: `vlog-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
            registrationId: registration.id,
            formId: form.id,
            formTitle: form.title,
            ownerId: form.ownerId,
            recipientEmail: '',
            recipientName: registration.fullName,
            category: registration.category,
            subject: 'Volunteer Confirmation',
            whatsappLink: safeWhatsappUrl,
            status: 'SKIPPED',
            errorMessage: 'No email address field was completed on this volunteer form.',
            timestamp: now,
          };

      registration.confirmationEmailStatus = emailLog.status;
      registration.confirmationEmailError = emailLog.errorMessage;
      if (emailLog.status === 'SENT') {
        registration.confirmationEmailSentAt = emailLog.timestamp;
      }
      serverStore.platformData.volunteerRegistrations[registration.id] = registration;
      serverStore.persistPlatformData();

      // Mirror registration & updated form count to Firestore when adminDb permits
      await syncVolunteerDocToFirestore('volunteer_registrations', registration.id, registration).catch(() => {});
      if (serverStore.platformData.volunteerForms?.[form.id]) {
        await syncVolunteerDocToFirestore(
          'volunteer_forms',
          form.id,
          { registrationCount: updatedFormCount },
          caller?.firebaseIdToken
        ).catch(() => {});
      }

      let whatsappShortCode: string | undefined;
      if (safeWhatsappUrl) {
        const wShort = await ensureServerShortLink({
          targetUrl: safeWhatsappUrl,
          title: `WhatsApp Group: ${form.title || form.slug}`,
          category: 'whatsapp',
          resourceId: form.id,
          ownerId: form.ownerId,
          ownerEmail: form.ownerEmail || UNIVERSAL_ADMIN_EMAIL,
          firebaseIdToken: caller?.firebaseIdToken,
        }).catch(() => null);
        if (wShort?.code) {
          whatsappShortCode = wShort.code;
        }
      }

      serverStore.recordActivity({
        ownerId: form.ownerId,
        actorUid: caller?.uid || undefined,
        actorEmail: registration.email,
        actorName: registration.fullName,
        action: 'VOLUNTEER_REGISTERED',
        category: 'volunteer',
        targetId: registration.id,
        details: `${registration.fullName} volunteered under "${registration.category}" for "${form.title}". Confirmation email: ${emailLog.status}.`,
      });

      return res.status(200).json({
        success: true,
        registration,
        whatsappLink: safeWhatsappUrl,
        ...(whatsappShortCode ? { whatsappShortCode } : {}),
        emailDelivery: {
          status: emailLog.status,
          error: emailLog.errorMessage,
          provider: emailLog.provider,
        },
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Unable to complete volunteer registration.',
      });
    }
  });

  // Workspace / Universal Admin: List Volunteer Forms
  app.get('/api/volunteers/forms', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const allForms = await readAllVolunteerCollectionDocs<ServerVolunteerForm>('volunteer_forms', caller.firebaseIdToken);
    const allRegs = await readAllVolunteerCollectionDocs<ServerVolunteerRegistration>(
      'volunteer_registrations',
      caller.firebaseIdToken
    );

    const countByForm = new Map<string, number>();
    for (const reg of allRegs) {
      if (reg?.formId) {
        countByForm.set(reg.formId, (countByForm.get(reg.formId) || 0) + 1);
      }
    }

    const requestedOwner = typeof req.query.ownerId === 'string' ? req.query.ownerId.trim() : '';
    const callerEmailLower = (caller.email || '').trim().toLowerCase();

    const scoped = allForms
      .filter((f) => {
        if (!f) return false;
        if (caller.isUniversalAdmin) {
          return requestedOwner ? f.ownerId === requestedOwner : true;
        }
        return (
          f.ownerId === caller.uid ||
          (caller.firebaseUid && f.ownerId === caller.firebaseUid) ||
          (callerEmailLower && String(f.ownerEmail || '').toLowerCase() === callerEmailLower)
        );
      })
      .map((f) => ({
        ...f,
        registrationCount: countByForm.get(f.id) ?? f.registrationCount ?? 0,
      }))
      .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());

    return res.status(200).json({ success: true, forms: scoped });
  });

  // Workspace / Universal Admin: Create or Update Volunteer Form
  app.post('/api/volunteers/forms', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const rawForm = req.body?.form || req.body;
    if (!rawForm || typeof rawForm !== 'object') {
      return res.status(400).json({ success: false, error: 'Valid volunteer form payload is required.' });
    }

    const title = String(rawForm.title || '').trim().slice(0, 300);
    if (!title) {
      return res.status(400).json({ success: false, error: 'Volunteer form title is required.' });
    }

    const rawId = typeof rawForm.id === 'string' && rawForm.id.trim() ? rawForm.id.trim() : '';
    const formId =
      rawId && VOLUNTEER_ID_RE.test(rawId)
        ? rawId
        : `vform-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    const existing = serverStore.platformData.volunteerForms?.[formId];
    if (existing && !caller.isUniversalAdmin && existing.ownerId !== caller.uid && existing.ownerId !== caller.firebaseUid) {
      return res.status(403).json({ success: false, error: 'Cross-account volunteer form modification is forbidden.' });
    }
    if (!existing && !caller.isUniversalAdmin && rawForm.ownerId && rawForm.ownerId !== caller.uid && rawForm.ownerId !== caller.firebaseUid) {
      return res.status(403).json({ success: false, error: 'Cannot create volunteer form under another account.' });
    }

    const globalSettings = getGlobalVolunteerSettings();
    const rawStatus = String(rawForm.status || 'draft').trim();
    const status: ServerVolunteerForm['status'] =
      rawStatus === 'published' || rawStatus === 'closed' ? rawStatus : 'draft';

    const whatsappLink = sanitizeVolunteerHttpUrl(rawForm.whatsappLink || '');
    if (status === 'published' && globalSettings.requireWhatsappLinkOnPublish !== false && !whatsappLink) {
      return res.status(400).json({
        success: false,
        error: 'A valid WhatsApp group invitation URL (https://...) is required before publishing.',
      });
    }
    if (rawForm.whatsappLink && String(rawForm.whatsappLink).trim() && !whatsappLink) {
      return res.status(400).json({
        success: false,
        error: 'WhatsApp group invitation link must begin with https:// or http://.',
      });
    }

    const categories = sanitizeCategories(rawForm.categories, globalSettings.defaultCategories);
    let slug = sanitizeVolunteerSlug(rawForm.slug || title, 'volunteer');
    const slugConflict = Object.values(serverStore.platformData.volunteerForms || {}).find(
      (f) => f && f.id !== formId && f.slug.toLowerCase() === slug.toLowerCase()
    );
    if (slugConflict) {
      slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const resolvedOwnerId = caller.isUniversalAdmin
      ? String(existing?.ownerId || rawForm.ownerId || 'admin-1').trim()
      : caller.uid;
    const ownerUserRecord = serverStore.platformData.users[resolvedOwnerId];
    const resolvedOwnerEmail = caller.isUniversalAdmin
      ? String(existing?.ownerEmail || rawForm.ownerEmail || ownerUserRecord?.email || UNIVERSAL_ADMIN_EMAIL)
          .trim()
          .toLowerCase()
      : caller.email;
    const resolvedOwnerName =
      existing?.ownerName ||
      rawForm.ownerName ||
      ownerUserRecord?.displayName ||
      resolvedOwnerEmail.split('@')[0];

    const questions = Array.isArray(rawForm.questions) ? rawForm.questions.slice(0, 100) : existing?.questions || [];
    const now = new Date().toISOString();

    const rawHeaderImg =
      'headerImage' in rawForm ? rawForm.headerImage : existing?.headerImage;
    const headerImage = await ensurePersistentImageUrl(rawHeaderImg, {
      ownerId: resolvedOwnerId,
      ownerEmail: resolvedOwnerEmail,
      resourceType: 'volunteer_header',
      resourceId: formId,
      firebaseIdToken: caller.firebaseIdToken,
    });

    const savedForm: ServerVolunteerForm = {
      id: formId,
      slug,
      title,
      description: String(rawForm.description || '').trim().slice(0, 5000),
      status,
      categories,
      whatsappLink,
      confirmationEmailSubject:
        typeof rawForm.confirmationEmailSubject === 'string'
          ? rawForm.confirmationEmailSubject.trim().slice(0, 240)
          : existing?.confirmationEmailSubject || '',
      confirmationMessage:
        typeof rawForm.confirmationMessage === 'string'
          ? rawForm.confirmationMessage.trim().slice(0, 2000)
          : existing?.confirmationMessage || '',
      questions,
      customQuestionsOnly:
        typeof rawForm.customQuestionsOnly === 'boolean'
          ? rawForm.customQuestionsOnly
          : Boolean(existing?.customQuestionsOnly),
      headerImage,
      ownerId: resolvedOwnerId,
      ownerEmail: resolvedOwnerEmail,
      ownerName: resolvedOwnerName,
      registrationCount:
        existing?.registrationCount ??
        Object.values(serverStore.platformData.volunteerRegistrations || {}).filter((r) => r?.formId === formId).length,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    serverStore.platformData.volunteerForms = serverStore.platformData.volunteerForms || {};
    serverStore.platformData.volunteerForms[savedForm.id] = savedForm;
    serverStore.persistPlatformData();

    await syncVolunteerDocToFirestore('volunteer_forms', savedForm.id, savedForm, caller.firebaseIdToken).catch(() => {});

    const shortLink = await ensureServerShortLink({
      targetUrl: `/#v=${savedForm.slug}`,
      title: `Volunteer: ${savedForm.title || savedForm.slug}`,
      category: 'volunteer_form',
      resourceId: savedForm.id,
      ownerId: resolvedOwnerId,
      ownerEmail: resolvedOwnerEmail,
      firebaseIdToken: caller.firebaseIdToken,
    }).catch(() => null);

    let whatsappShortLink: ServerShortLink | null = null;
    if (savedForm.whatsappLink && /^https?:\/\//i.test(savedForm.whatsappLink.trim())) {
      whatsappShortLink = await ensureServerShortLink({
        targetUrl: savedForm.whatsappLink.trim(),
        title: `WhatsApp Group: ${savedForm.title || savedForm.slug}`,
        category: 'whatsapp',
        resourceId: savedForm.id,
        ownerId: resolvedOwnerId,
        ownerEmail: resolvedOwnerEmail,
        firebaseIdToken: caller.firebaseIdToken,
      }).catch(() => null);
    }

    serverStore.recordActivity({
      ownerId: savedForm.ownerId,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: caller.email,
      action: existing ? 'VOLUNTEER_FORM_UPDATED' : 'VOLUNTEER_FORM_CREATED',
      category: 'volunteer',
      targetId: savedForm.id,
      details: `${existing ? 'Updated' : 'Created'} volunteer registration form "${savedForm.title}" (/v/${savedForm.slug}, ${savedForm.status}).`,
    });

    return res.status(200).json({
      success: true,
      form: savedForm,
      ...(shortLink ? { shortLink, shortCode: shortLink.code } : {}),
      ...(whatsappShortLink ? { whatsappShortLink } : {}),
    });
  });

  // Workspace / Universal Admin: Delete Volunteer Form
  app.delete('/api/volunteers/forms/:formId', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const { formId } = req.params;
    if (!VOLUNTEER_ID_RE.test(formId)) {
      return res.status(400).json({ success: false, error: 'Invalid volunteer form ID.' });
    }

    let existing = serverStore.platformData.volunteerForms?.[formId];
    if (!existing) {
      const { adminDb } = await getAdminServices();
      if (adminDb) {
        try {
          const snap = await adminDb.collection('volunteer_forms').doc(formId).get();
          if (snap.exists) existing = { ...(snap.data() as ServerVolunteerForm), id: snap.id };
        } catch {}
      }
    }

    if (
      existing &&
      !caller.isUniversalAdmin &&
      existing.ownerId !== caller.uid &&
      existing.ownerId !== caller.firebaseUid
    ) {
      return res.status(403).json({ success: false, error: 'Cross-account volunteer form deletion is forbidden.' });
    }

    const deleteRegistrations = req.query.deleteRegistrations !== 'false';
    const deletedRegIds: string[] = [];

    if (serverStore.platformData.volunteerForms?.[formId]) {
      delete serverStore.platformData.volunteerForms[formId];
    }

    if (deleteRegistrations && serverStore.platformData.volunteerRegistrations) {
      for (const [regId, reg] of Object.entries(serverStore.platformData.volunteerRegistrations)) {
        if (reg && reg.formId === formId) {
          delete serverStore.platformData.volunteerRegistrations[regId];
          deletedRegIds.push(regId);
        }
      }
    }
    serverStore.persistPlatformData();

    await deleteVolunteerDocFromFirestore('volunteer_forms', formId, caller.firebaseIdToken).catch(() => {});
    for (const regId of deletedRegIds) {
      await deleteVolunteerDocFromFirestore('volunteer_registrations', regId, caller.firebaseIdToken).catch(() => {});
    }

    serverStore.recordActivity({
      ownerId: existing?.ownerId || caller.uid,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: caller.email,
      action: 'VOLUNTEER_FORM_DELETED',
      category: 'volunteer',
      targetId: formId,
      details: `Deleted volunteer form "${existing?.title || formId}" and ${deletedRegIds.length} registration(s).`,
    });

    return res.status(200).json({ success: true, formId, deletedRegistrationsCount: deletedRegIds.length });
  });

  // Workspace / Universal Admin: List & Filter Volunteer Registrations
  app.get('/api/volunteers/registrations', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const allRegs = await readAllVolunteerCollectionDocs<ServerVolunteerRegistration>(
      'volunteer_registrations',
      caller.firebaseIdToken
    );

    const requestedOwner = typeof req.query.ownerId === 'string' ? req.query.ownerId.trim() : '';
    const requestedFormId = typeof req.query.formId === 'string' ? req.query.formId.trim() : '';
    const requestedCategory = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
    const textQuery = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const callerEmailLower = (caller.email || '').trim().toLowerCase();

    const dateFromTs = dateFrom ? new Date(dateFrom).getTime() : NaN;
    const dateToTs = dateTo ? new Date(`${dateTo}T23:59:59.999Z`).getTime() : NaN;

    const filtered = allRegs
      .filter((r) => {
        if (!r) return false;
        if (caller.isUniversalAdmin) {
          if (requestedOwner && r.ownerId !== requestedOwner) return false;
        } else {
          const isMine =
            r.ownerId === caller.uid ||
            (caller.firebaseUid && r.ownerId === caller.firebaseUid) ||
            (callerEmailLower && String(r.ownerEmail || '').toLowerCase() === callerEmailLower);
          if (!isMine) return false;
        }
        if (requestedFormId && r.formId !== requestedFormId) return false;
        if (requestedCategory && String(r.category || '').toLowerCase() !== requestedCategory) return false;

        if (Number.isFinite(dateFromTs) || Number.isFinite(dateToTs)) {
          const createdTs = new Date(r.createdAt || 0).getTime();
          if (Number.isFinite(dateFromTs) && createdTs < dateFromTs) return false;
          if (Number.isFinite(dateToTs) && createdTs > dateToTs) return false;
        }

        if (textQuery) {
          const hay = [
            r.fullName,
            r.email,
            r.phone,
            r.category,
            r.formTitle,
            r.ownerEmail,
            r.ownerName,
            JSON.stringify(r.answers || {}),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(textQuery)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    return res.status(200).json({ success: true, registrations: filtered });
  });

  // Workspace / Universal Admin: Delete Individual Volunteer Registration
  app.delete('/api/volunteers/registrations/:registrationId', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const { registrationId } = req.params;
    if (!VOLUNTEER_ID_RE.test(registrationId)) {
      return res.status(400).json({ success: false, error: 'Invalid volunteer registration ID.' });
    }

    const existing = serverStore.platformData.volunteerRegistrations?.[registrationId];
    if (
      existing &&
      !caller.isUniversalAdmin &&
      existing.ownerId !== caller.uid &&
      existing.ownerId !== caller.firebaseUid
    ) {
      return res.status(403).json({ success: false, error: 'Cross-account volunteer deletion is forbidden.' });
    }

    if (existing) {
      delete serverStore.platformData.volunteerRegistrations![registrationId];
      if (existing.formId && serverStore.platformData.volunteerForms?.[existing.formId]) {
        const remaining = Object.values(serverStore.platformData.volunteerRegistrations || {}).filter(
          (r) => r && r.formId === existing.formId
        ).length;
        serverStore.platformData.volunteerForms[existing.formId].registrationCount = remaining;
      }
      serverStore.persistPlatformData();
    }

    await deleteVolunteerDocFromFirestore('volunteer_registrations', registrationId, caller.firebaseIdToken).catch(() => {});

    serverStore.recordActivity({
      ownerId: existing?.ownerId || caller.uid,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: caller.email,
      action: 'VOLUNTEER_REGISTRATION_DELETED',
      category: 'volunteer',
      targetId: registrationId,
      details: `Removed volunteer record${existing?.fullName ? ` for ${existing.fullName}` : ''}.`,
    });

    return res.status(200).json({ success: true, registrationId });
  });

  // Workspace / Universal Admin: Volunteer Product Settings
  app.get('/api/volunteers/settings', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const requestedScope = typeof req.query.scope === 'string' ? req.query.scope.trim() : '';
    const requestedOwner = typeof req.query.ownerId === 'string' ? req.query.ownerId.trim() : '';

    if (requestedOwner && !caller.isUniversalAdmin && requestedOwner !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Cross-account volunteer settings access is forbidden.' });
    }

    const targetId =
      requestedScope === 'global' || (caller.isUniversalAdmin && !requestedOwner)
        ? 'global'
        : caller.isUniversalAdmin && requestedOwner
        ? requestedOwner
        : caller.uid;

    const bundle = getEffectiveVolunteerSettings(targetId);
    return res.status(200).json({
      success: true,
      globalSettings: bundle.global,
      settings: bundle.owner,
    });
  });

  app.post('/api/volunteers/settings', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const input = req.body?.settings || req.body || {};
    const requestedScope = String(input.scope || input.id || input.ownerId || '').trim();
    const isGlobalSave = requestedScope === 'global' || (caller.isUniversalAdmin && !requestedScope);

    if (isGlobalSave && !caller.isUniversalAdmin) {
      return res.status(403).json({
        success: false,
        error: 'Only Universal Admin can modify platform-wide Volunteer Product settings.',
      });
    }

    const targetId = isGlobalSave
      ? 'global'
      : caller.isUniversalAdmin && requestedScope
      ? requestedScope
      : caller.uid;

    if (!VOLUNTEER_ID_RE.test(targetId)) {
      return res.status(400).json({ success: false, error: 'Invalid settings owner ID.' });
    }

    const prev = serverStore.platformData.volunteerSettings?.[targetId] || buildDefaultVolunteerSettings(targetId);
    const now = new Date().toISOString();

    const updated: ServerVolunteerSettings = {
      id: targetId,
      ownerId: targetId,
      productEnabled: isGlobalSave && typeof input.productEnabled === 'boolean' ? input.productEnabled : prev.productEnabled,
      defaultCategories: sanitizeCategories(input.defaultCategories, prev.defaultCategories),
      requireWhatsappLinkOnPublish:
        isGlobalSave && typeof input.requireWhatsappLinkOnPublish === 'boolean'
          ? input.requireWhatsappLinkOnPublish
          : prev.requireWhatsappLinkOnPublish,
      allowPlatformEmailFallback:
        isGlobalSave && typeof input.allowPlatformEmailFallback === 'boolean'
          ? input.allowPlatformEmailFallback
          : prev.allowPlatformEmailFallback,
      emailFromName:
        typeof input.emailFromName === 'string' && input.emailFromName.trim()
          ? input.emailFromName.trim().slice(0, 160)
          : prev.emailFromName,
      emailSubjectTemplate:
        typeof input.emailSubjectTemplate === 'string' && input.emailSubjectTemplate.trim()
          ? input.emailSubjectTemplate.trim().slice(0, 300)
          : prev.emailSubjectTemplate,
      emailIntroTemplate:
        typeof input.emailIntroTemplate === 'string' && input.emailIntroTemplate.trim()
          ? input.emailIntroTemplate.trim().slice(0, 2000)
          : prev.emailIntroTemplate,
      emailFooterText:
        typeof input.emailFooterText === 'string'
          ? input.emailFooterText.trim().slice(0, 400)
          : prev.emailFooterText,
      updatedAt: now,
      updatedBy: caller.email || caller.uid,
    };

    serverStore.platformData.volunteerSettings = serverStore.platformData.volunteerSettings || {};
    serverStore.platformData.volunteerSettings[targetId] = updated;
    serverStore.persistPlatformData();

    await syncVolunteerDocToFirestore('volunteer_settings', targetId, updated, caller.firebaseIdToken).catch(() => {});

    serverStore.recordActivity({
      ownerId: targetId === 'global' ? 'admin-1' : targetId,
      actorUid: caller.uid,
      actorEmail: caller.email,
      actorName: caller.email,
      action: targetId === 'global' ? 'VOLUNTEER_PLATFORM_SETTINGS_UPDATED' : 'VOLUNTEER_SETTINGS_UPDATED',
      category: 'volunteer',
      targetId,
      details: `${targetId === 'global' ? 'Platform-wide' : 'Workspace'} Volunteer Registration settings updated.`,
    });

    return res.status(200).json({ success: true, settings: updated });
  });

  // Workspace / Universal Admin: Volunteer Email Logs
  app.get('/api/volunteers/email-logs', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const allLogs = await readAllVolunteerCollectionDocs<ServerVolunteerEmailLog>(
      'volunteer_email_logs',
      caller.firebaseIdToken
    );
    const requestedOwner = typeof req.query.ownerId === 'string' ? req.query.ownerId.trim() : '';
    const filtered = allLogs
      .filter((l) => {
        if (!l) return false;
        if (caller.isUniversalAdmin) {
          return requestedOwner ? l.ownerId === requestedOwner : true;
        }
        return l.ownerId === caller.uid || (caller.firebaseUid && l.ownerId === caller.firebaseUid);
      })
      .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

    return res.status(200).json({ success: true, logs: filtered });
  });

  // =========================================================================
  // URL / LINK SHORTENER SYSTEM (/s/:code + /api/short-links + /api/public/short-links)
  // =========================================================================

  const SHORT_CODE_RE = /^[a-zA-Z0-9_-]{3,40}$/;
  const SHORT_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
  const RESERVED_SHORT_CODES = new Set([
    'api',
    'admin',
    'agent',
    'portal',
    'helpdesk',
    'assets',
    'eventofficer',
    'checkiofficer',
    'test',
    'f',
    'v',
    's',
    'app',
    'links',
    'login',
    'signup',
    'oauth',
    'favicon',
  ]);
  const SHORT_LINK_CATEGORIES = new Set<ServerShortLinkCategory>([
    'event_form',
    'child_registration',
    'volunteer_form',
    'whatsapp',
    'helpdesk',
    'portal',
    'custom',
  ]);

  function sanitizeShortCodeInput(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const cleaned = raw
      .trim()
      .replace(/^https?:\/\/[^/]+/i, '')
      .replace(/^\/?s\//i, '')
      .replace(/^#?s=/i, '')
      .trim();
    if (!SHORT_CODE_RE.test(cleaned)) return '';
    if (RESERVED_SHORT_CODES.has(cleaned.toLowerCase())) return '';
    return cleaned;
  }

  function normalizeShortLinkTargetUrl(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 2048) return '';
    if (/[\u0000-\u001F\u007F]/.test(trimmed)) return '';
    const lower = trimmed.toLowerCase();
    if (
      lower.startsWith('javascript:') ||
      lower.startsWith('data:') ||
      lower.startsWith('vbscript:') ||
      lower.startsWith('file:')
    ) {
      return '';
    }

    // Internal hash route passed with or without leading slash
    if (trimmed.startsWith('#')) {
      return `/${trimmed}`.slice(0, 2048);
    }
    if (trimmed.startsWith('/#')) {
      return trimmed.slice(0, 2048);
    }
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
        // Normalize internal Forgex hash routes so links remain portable across preview/prod domains
        if (
          parsed.hash &&
          (parsed.hash.startsWith('#f=') ||
            parsed.hash.startsWith('#v=') ||
            parsed.hash.startsWith('#helpdesk=') ||
            parsed.hash === '#portal' ||
            parsed.hash.startsWith('#portal?'))
        ) {
          return `/${parsed.hash}`.slice(0, 2048);
        }
        return parsed.toString().slice(0, 2048);
      } catch {
        return '';
      }
    }
    if (trimmed.startsWith('/')) {
      return trimmed.slice(0, 2048);
    }
    return '';
  }

  function inferShortLinkCategory(targetUrl: string, rawCategory?: unknown): ServerShortLinkCategory {
    if (typeof rawCategory === 'string' && SHORT_LINK_CATEGORIES.has(rawCategory as ServerShortLinkCategory)) {
      return rawCategory as ServerShortLinkCategory;
    }
    const lower = targetUrl.toLowerCase();
    if (lower.includes('#f=') && lower.includes('&parent=')) return 'child_registration';
    if (lower.includes('#f=')) return 'event_form';
    if (lower.includes('#v=')) return 'volunteer_form';
    if (lower.includes('#helpdesk=')) return 'helpdesk';
    if (lower.includes('#portal')) return 'portal';
    if (lower.includes('chat.whatsapp.com') || lower.includes('wa.me/')) return 'whatsapp';
    return 'custom';
  }

  function findStoredShortLinkInMemory(code: string): ServerShortLink | null {
    const clean = code.trim();
    if (!clean) return null;
    const store = serverStore.platformData.shortLinks || {};
    if (store[clean]) return store[clean];
    const lower = clean.toLowerCase();
    for (const [k, v] of Object.entries(store)) {
      if (v && k.toLowerCase() === lower) {
        return v;
      }
    }
    return null;
  }

  async function syncShortLinkToFirestore(link: ServerShortLink, firebaseIdToken?: string): Promise<void> {
    const cleanPayload: Record<string, any> = {
      id: link.code,
      code: link.code,
      targetUrl: link.targetUrl,
      title: link.title,
      category: link.category,
      ownerId: link.ownerId,
      clicks: Number(link.clicks) || 0,
      active: Boolean(link.active),
      createdAt: link.createdAt,
      updatedAt: link.updatedAt,
    };
    if (link.resourceId) cleanPayload.resourceId = link.resourceId;
    if (link.ownerEmail) cleanPayload.ownerEmail = link.ownerEmail;
    if (link.lastClickedAt) cleanPayload.lastClickedAt = link.lastClickedAt;

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        await adminDb.collection('short_links').doc(link.code).set(cleanPayload, { merge: true });
        return;
      } catch {
        // Fallback to REST below
      }
    }

    const tokenToUse = firebaseIdToken || (await getStoredAdminFirebaseIdToken().catch(() => undefined));
    if (tokenToUse) {
      await firestoreRestPatchDoc('short_links', link.code, cleanPayload, tokenToUse).catch(() => false);
    }
  }

  async function deleteShortLinkFromFirestore(code: string, firebaseIdToken?: string): Promise<void> {
    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        await adminDb.collection('short_links').doc(code).delete();
        return;
      } catch {
        // Fallback to REST delete
      }
    }
    const tokenToUse = firebaseIdToken || (await getStoredAdminFirebaseIdToken().catch(() => undefined));
    if (tokenToUse) {
      await firestoreRestDeleteDoc('short_links', code, tokenToUse).catch(() => false);
    }
  }

  const MEDIA_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;
  const ALLOWED_FORM_FIRESTORE_KEYS = [
    'id',
    'slug',
    'title',
    'description',
    'status',
    'eventDate',
    'eventLocation',
    'coverImage',
    'themeColor',
    'accentColor',
    'fontFamily',
    'confirmationMessage',
    'whatsappLink',
    'questions',
    'ownerId',
    'ownerEmail',
    'responseCount',
    'maxAttendees',
    'createdAt',
    'updatedAt',
  ];

  async function syncFormToFirestore(form: Record<string, any>, firebaseIdToken?: string): Promise<void> {
    if (!form?.id || !form?.slug || !form?.title || !form?.ownerId) return;
    const cleanPayload: Record<string, any> = {};
    for (const k of ALLOWED_FORM_FIRESTORE_KEYS) {
      if (form[k] !== undefined && form[k] !== null) {
        cleanPayload[k] = form[k];
      }
    }

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        await adminDb.collection('forms').doc(String(form.id)).set(cleanPayload, { merge: true });
        return;
      } catch {
        // Fallback to REST patch below
      }
    }

    const tokenToUse = firebaseIdToken || (await getStoredAdminFirebaseIdToken().catch(() => undefined));
    if (tokenToUse) {
      await firestoreRestPatchDoc('forms', String(form.id), cleanPayload, tokenToUse).catch(() => false);
    }
  }

  async function readPublicEventFormViaRest(slugOrId: string): Promise<Record<string, any> | null> {
    if (!slugOrId) return null;
    try {
      const directResp = await fetch(getFirestoreDocUrl('forms', slugOrId), {
        signal: AbortSignal.timeout(2500),
      });
      if (directResp.ok) {
        const json = (await directResp.json()) as { fields?: Record<string, any> };
        if (json?.fields) {
          return { ...parseFirestoreFields(json.fields), id: slugOrId };
        }
      }
    } catch {
      // ignore direct REST lookup error
    }

    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;
      const queryResp = await fetch(runQueryUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'forms' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'slug' },
                      op: 'EQUAL',
                      value: { stringValue: slugOrId },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'status' },
                      op: 'EQUAL',
                      value: { stringValue: 'published' },
                    },
                  },
                ],
              },
            },
            limit: 1,
          },
        }),
        signal: AbortSignal.timeout(2500),
      });
      if (queryResp.ok) {
        const rows = (await queryResp.json()) as Array<{ document?: { name?: string; fields?: Record<string, any> } }>;
        const matched = Array.isArray(rows) ? rows.find((r) => r?.document?.fields) : undefined;
        if (matched?.document?.fields) {
          const parsedId = matched.document.name?.split('/').pop() || slugOrId;
          return { ...parseFirestoreFields(matched.document.fields), id: parsedId };
        }
      }
    } catch {
      // ignore slug REST query error
    }
    return null;
  }

  function parseImageDataUrl(raw: unknown): { mimeType: string; dataUrl: string; byteLength: number } | null {
    if (typeof raw !== 'string') return null;
    const normalized = raw.trim().replace(/\s+/g, '');
    const match = normalized.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) return null;
    if (normalized.length > 3500000) return null;
    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const byteLength = Buffer.from(match[2], 'base64').byteLength;
    if (byteLength <= 0 || byteLength > 2500000) return null;
    return {
      mimeType,
      dataUrl: `data:${mimeType};base64,${match[2]}`,
      byteLength,
    };
  }

  async function syncMediaAssetToFirestore(asset: ServerMediaAsset, firebaseIdToken?: string): Promise<void> {
    const cleanPayload: Record<string, any> = {
      id: asset.id,
      mimeType: asset.mimeType,
      dataUrl: asset.dataUrl,
      byteLength: asset.byteLength,
      ownerId: asset.ownerId,
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt,
    };
    if (asset.ownerEmail) cleanPayload.ownerEmail = asset.ownerEmail;
    if (asset.resourceType) cleanPayload.resourceType = asset.resourceType;
    if (asset.resourceId) cleanPayload.resourceId = asset.resourceId;

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        await adminDb.collection('media_assets').doc(asset.id).set(cleanPayload, { merge: true });
        return;
      } catch {
        // Fallback to REST patch below
      }
    }

    const tokenToUse = firebaseIdToken || (await getStoredAdminFirebaseIdToken().catch(() => undefined));
    if (tokenToUse) {
      await firestoreRestPatchDoc('media_assets', asset.id, cleanPayload, tokenToUse).catch(() => false);
    }
  }

  async function readMediaAssetById(mediaId: string): Promise<ServerMediaAsset | null> {
    const cleanId = mediaId.trim();
    if (!MEDIA_ID_RE.test(cleanId)) return null;

    const mem = serverStore.platformData.mediaAssets?.[cleanId];
    if (mem?.dataUrl) return mem;

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        const snap = await adminDb.collection('media_assets').doc(cleanId).get();
        if (snap.exists) {
          const data = snap.data() as ServerMediaAsset;
          if (data?.dataUrl) {
            const record: ServerMediaAsset = { ...data, id: data.id || snap.id };
            serverStore.platformData.mediaAssets = serverStore.platformData.mediaAssets || {};
            serverStore.platformData.mediaAssets[record.id] = record;
            return record;
          }
        }
      } catch {
        // Fallback to public Firestore REST below
      }
    }

    try {
      const resp = await fetch(getFirestoreDocUrl('media_assets', cleanId), {
        signal: AbortSignal.timeout(3000),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { fields?: Record<string, any> };
        if (json?.fields) {
          const parsed = parseFirestoreFields(json.fields);
          if (parsed?.dataUrl) {
            const record: ServerMediaAsset = {
              id: String(parsed.id || cleanId),
              mimeType: String(parsed.mimeType || 'image/jpeg'),
              dataUrl: String(parsed.dataUrl),
              byteLength: Number(parsed.byteLength) || 0,
              ownerId: String(parsed.ownerId || 'admin-1'),
              ownerEmail: parsed.ownerEmail ? String(parsed.ownerEmail) : undefined,
              resourceType: parsed.resourceType as ServerMediaAsset['resourceType'],
              resourceId: parsed.resourceId ? String(parsed.resourceId) : undefined,
              createdAt: String(parsed.createdAt || new Date().toISOString()),
              updatedAt: String(parsed.updatedAt || new Date().toISOString()),
            };
            serverStore.platformData.mediaAssets = serverStore.platformData.mediaAssets || {};
            serverStore.platformData.mediaAssets[record.id] = record;
            return record;
          }
        }
      }
    } catch {
      // ignore REST fetch error
    }

    return null;
  }

  async function ensurePersistentImageUrl(
    rawImage: unknown,
    meta: {
      ownerId: string;
      ownerEmail?: string;
      resourceType?: 'form_cover' | 'volunteer_header' | 'general';
      resourceId?: string;
      firebaseIdToken?: string;
    }
  ): Promise<string> {
    if (typeof rawImage !== 'string') return '';
    const trimmed = rawImage.trim();
    if (!trimmed) return '';

    const mediaRelMatch = trimmed.match(/^(?:https?:\/\/[^/]+)?(\/api\/media\/[a-zA-Z0-9_-]+)$/i);
    if (mediaRelMatch) {
      return mediaRelMatch[1];
    }

    const parsedData = parseImageDataUrl(trimmed);
    if (parsedData) {
      const ownerId = (meta.ownerId || 'admin-1').slice(0, 128);
      const hash = crypto
        .createHash('sha256')
        .update(`${ownerId}::${parsedData.dataUrl}`)
        .digest('hex')
        .slice(0, 20);
      const mediaId = `med-${hash}`;
      const existing = serverStore.platformData.mediaAssets?.[mediaId];
      const now = new Date().toISOString();
      const asset: ServerMediaAsset = existing || {
        id: mediaId,
        mimeType: parsedData.mimeType,
        dataUrl: parsedData.dataUrl,
        byteLength: parsedData.byteLength,
        ownerId,
        ...(meta.ownerEmail ? { ownerEmail: meta.ownerEmail.slice(0, 254) } : {}),
        ...(meta.resourceType ? { resourceType: meta.resourceType } : {}),
        ...(meta.resourceId ? { resourceId: meta.resourceId.slice(0, 128) } : {}),
        createdAt: now,
        updatedAt: now,
      };
      serverStore.platformData.mediaAssets = serverStore.platformData.mediaAssets || {};
      serverStore.platformData.mediaAssets[mediaId] = asset;
      serverStore.persistPlatformData();
      await syncMediaAssetToFirestore(asset, meta.firebaseIdToken).catch(() => {});
      return `/api/media/${mediaId}`;
    }

    if (/^https?:\/\//i.test(trimmed)) {
      return sanitizeVolunteerHttpUrl(trimmed).slice(0, 2048);
    }

    return '';
  }

  async function ensureServerShortLink(params: {
    targetUrl: string;
    title: string;
    category: ServerShortLinkCategory;
    resourceId?: string;
    ownerId: string;
    ownerEmail?: string;
    firebaseIdToken?: string;
  }): Promise<ServerShortLink | null> {
    const normalizedTarget = normalizeShortLinkTargetUrl(params.targetUrl);
    if (!normalizedTarget) return null;

    const allLinks = await readAllShortLinks(params.firebaseIdToken).catch(() =>
      Object.values(serverStore.platformData.shortLinks || {})
    );
    const existing = allLinks.find(
      (l) =>
        l &&
        l.active !== false &&
        normalizeShortLinkTargetUrl(l.targetUrl) === normalizedTarget &&
        (!params.ownerId || l.ownerId === params.ownerId)
    );
    if (existing) {
      serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
      serverStore.platformData.shortLinks[existing.code] = existing;
      return existing;
    }

    const code = await generateUniqueShortCode();
    const now = new Date().toISOString();
    const record: ServerShortLink = {
      id: code,
      code,
      targetUrl: normalizedTarget,
      title: String(params.title || normalizedTarget).trim().slice(0, 200),
      category: params.category,
      ...(params.resourceId ? { resourceId: params.resourceId.slice(0, 128) } : {}),
      ownerId: params.ownerId || 'admin-1',
      ...(params.ownerEmail ? { ownerEmail: params.ownerEmail.slice(0, 254) } : {}),
      clicks: 0,
      active: true,
      createdAt: now,
      updatedAt: now,
    };

    serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
    serverStore.platformData.shortLinks[record.code] = record;
    serverStore.persistPlatformData();
    await syncShortLinkToFirestore(record, params.firebaseIdToken).catch(() => {});
    return record;
  }

  app.post('/api/media/upload', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required to upload images.' });
    }
    const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const parsed = parseImageDataUrl(rawDataUrl);
    if (!parsed) {
      return res.status(400).json({
        success: false,
        error: 'Invalid or oversized image payload (max ~700KB JPEG/PNG/WebP/GIF).',
      });
    }

    const allowedTypes = new Set(['form_cover', 'volunteer_header', 'general']);
    const resourceType =
      typeof req.body?.resourceType === 'string' && allowedTypes.has(req.body.resourceType)
        ? (req.body.resourceType as ServerMediaAsset['resourceType'])
        : 'general';
    const resourceId =
      typeof req.body?.resourceId === 'string' && req.body.resourceId.trim()
        ? req.body.resourceId.trim().slice(0, 128)
        : undefined;
    const ownerId =
      caller.isUniversalAdmin && typeof req.body?.ownerId === 'string' && req.body.ownerId.trim()
        ? req.body.ownerId.trim().slice(0, 128)
        : caller.uid;

    const url = await ensurePersistentImageUrl(parsed.dataUrl, {
      ownerId,
      ownerEmail: caller.email,
      resourceType,
      resourceId,
      firebaseIdToken: caller.firebaseIdToken,
    });
    const id = url.replace('/api/media/', '');
    const asset = serverStore.platformData.mediaAssets?.[id];

    return res.status(200).json({
      success: true,
      id,
      url,
      mimeType: parsed.mimeType,
      byteLength: parsed.byteLength,
      asset,
    });
  });

  app.get('/api/media/:mediaId', async (req, res) => {
    const mediaId = decodeURIComponent(String(req.params.mediaId || '')).trim();
    if (!MEDIA_ID_RE.test(mediaId)) {
      return res.status(404).send('Image not found');
    }

    const asset = await readMediaAssetById(mediaId);
    if (!asset?.dataUrl) {
      return res.status(404).send('Image not found');
    }

    const parsed = parseImageDataUrl(asset.dataUrl);
    if (!parsed) {
      return res.status(404).send('Invalid image data');
    }
    const base64Part = parsed.dataUrl.slice(parsed.dataUrl.indexOf('base64,') + 7);
    const buffer = Buffer.from(base64Part, 'base64');

    res.setHeader('Content-Type', parsed.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Length', String(buffer.byteLength));
    return res.status(200).send(buffer);
  });

  async function readShortLinkViaPublicRest(code: string): Promise<ServerShortLink | null> {
    if (!code) return null;
    try {
      const resp = await fetch(getFirestoreDocUrl('short_links', code), {
        signal: AbortSignal.timeout(2500),
      });
      if (!resp.ok) return null;
      const json = (await resp.json()) as { fields?: Record<string, any> };
      if (!json?.fields) return null;
      const parsed = parseFirestoreFields(json.fields);
      if (!parsed?.targetUrl) return null;
      return {
        id: String(parsed.id || code),
        code: String(parsed.code || code),
        targetUrl: String(parsed.targetUrl),
        title: String(parsed.title || 'Short Link'),
        category: inferShortLinkCategory(String(parsed.targetUrl), parsed.category),
        resourceId: parsed.resourceId ? String(parsed.resourceId) : undefined,
        ownerId: String(parsed.ownerId || 'admin-1'),
        ownerEmail: parsed.ownerEmail ? String(parsed.ownerEmail) : undefined,
        clicks: Number(parsed.clicks) || 0,
        lastClickedAt: parsed.lastClickedAt ? String(parsed.lastClickedAt) : undefined,
        active: parsed.active !== false,
        createdAt: String(parsed.createdAt || new Date().toISOString()),
        updatedAt: String(parsed.updatedAt || new Date().toISOString()),
      };
    } catch {
      return null;
    }
  }

  async function readShortLinkByCode(code: string, firebaseIdToken?: string): Promise<ServerShortLink | null> {
    const clean = code.trim();
    if (!SHORT_CODE_RE.test(clean)) return null;

    const mem = findStoredShortLinkInMemory(clean);
    if (mem) return mem;

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        const snap = await adminDb.collection('short_links').doc(clean).get();
        if (snap.exists) {
          const d = snap.data() as ServerShortLink;
          const record: ServerShortLink = {
            ...d,
            id: d?.id || snap.id,
            code: d?.code || snap.id,
            clicks: Number(d?.clicks) || 0,
            active: d?.active !== false,
          };
          serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
          serverStore.platformData.shortLinks[record.code] = record;
          return record;
        }
      } catch {
        // Fallback below
      }
    }

    if (firebaseIdToken) {
      const restAuthed = await firestoreRestGetDoc('short_links', clean, firebaseIdToken).catch(() => null);
      if (restAuthed?.targetUrl) {
        const record: ServerShortLink = {
          id: String(restAuthed.id || clean),
          code: String(restAuthed.code || clean),
          targetUrl: String(restAuthed.targetUrl),
          title: String(restAuthed.title || 'Short Link'),
          category: inferShortLinkCategory(String(restAuthed.targetUrl), restAuthed.category),
          resourceId: restAuthed.resourceId ? String(restAuthed.resourceId) : undefined,
          ownerId: String(restAuthed.ownerId || 'admin-1'),
          ownerEmail: restAuthed.ownerEmail ? String(restAuthed.ownerEmail) : undefined,
          clicks: Number(restAuthed.clicks) || 0,
          lastClickedAt: restAuthed.lastClickedAt ? String(restAuthed.lastClickedAt) : undefined,
          active: restAuthed.active !== false,
          createdAt: String(restAuthed.createdAt || new Date().toISOString()),
          updatedAt: String(restAuthed.updatedAt || new Date().toISOString()),
        };
        serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
        serverStore.platformData.shortLinks[record.code] = record;
        return record;
      }
    }

    const publicRest = await readShortLinkViaPublicRest(clean);
    if (publicRest) {
      serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
      serverStore.platformData.shortLinks[publicRest.code] = publicRest;
      return publicRest;
    }

    return null;
  }

  async function readAllShortLinks(firebaseIdToken?: string): Promise<ServerShortLink[]> {
    const map = new Map<string, ServerShortLink>();
    const upsertNewest = (candidate: ServerShortLink | undefined) => {
      if (!candidate || !candidate.code) return;
      const existing = map.get(candidate.code);
      if (!existing) {
        map.set(candidate.code, candidate);
        return;
      }
      const existingTime = getDocVersionTimestamp(existing);
      const nextTime = getDocVersionTimestamp(candidate);
      if (nextTime >= existingTime || (Number(candidate.clicks) || 0) > (Number(existing.clicks) || 0)) {
        map.set(candidate.code, {
          ...candidate,
          clicks: Math.max(Number(candidate.clicks) || 0, Number(existing.clicks) || 0),
        });
      }
    };

    for (const item of Object.values(serverStore.platformData.shortLinks || {})) {
      if (item && item.code) upsertNewest(item);
    }

    let readRemote = false;
    const { adminDb } = await getAdminServices();
    if (adminDb) {
      try {
        const snap = await adminDb.collection('short_links').get();
        snap.docs.forEach((d: any) => {
          const data = d.data() as ServerShortLink;
          const code = data?.code || data?.id || d.id;
          if (code && data?.targetUrl) {
            upsertNewest({ ...data, id: code, code });
          }
        });
        readRemote = true;
      } catch {
        // Fallback below
      }
    }

    if (!readRemote && firebaseIdToken) {
      const restDocs = await firestoreRestListCollection('short_links', firebaseIdToken).catch(() => []);
      for (const item of restDocs) {
        if (item.id && item.data?.targetUrl) {
          upsertNewest({
            ...(item.data as unknown as ServerShortLink),
            id: String(item.data.id || item.id),
            code: String(item.data.code || item.id),
            clicks: Number(item.data.clicks) || 0,
            active: item.data.active !== false,
          });
        }
      }
    }

    return Array.from(map.values());
  }

  async function generateUniqueShortCode(): Promise<string> {
    for (let attempt = 0; attempt < 16; attempt++) {
      const len = attempt < 10 ? 6 : 8;
      let code = '';
      const bytes = crypto.randomBytes(len);
      for (let i = 0; i < len; i++) {
        code += SHORT_CODE_ALPHABET[bytes[i] % SHORT_CODE_ALPHABET.length];
      }
      if (RESERVED_SHORT_CODES.has(code)) continue;
      if (findStoredShortLinkInMemory(code)) continue;
      const remote = await readShortLinkViaPublicRest(code).catch(() => null);
      if (!remote) return code;
    }
    return `ef${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
  }

  function recordShortLinkClick(link: ServerShortLink): void {
    const now = new Date().toISOString();
    const updated: ServerShortLink = {
      ...link,
      clicks: (Number(link.clicks) || 0) + 1,
      lastClickedAt: now,
      updatedAt: now,
    };
    serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
    serverStore.platformData.shortLinks[updated.code] = updated;
    serverStore.persistPlatformData();

    getAdminServices()
      .then(({ adminDb }) => {
        if (adminDb) {
          return adminDb
            .collection('short_links')
            .doc(updated.code)
            .update({
              clicks: updated.clicks,
              lastClickedAt: updated.lastClickedAt,
              updatedAt: updated.updatedAt,
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }

  async function verifyPublishedFormBySlugViaRest(slug: string): Promise<{ id: string; title?: string; ownerId?: string } | null> {
    if (!slug) return null;
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;
      const queryResp = await fetch(runQueryUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'forms' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'slug' },
                      op: 'EQUAL',
                      value: { stringValue: slug },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'status' },
                      op: 'EQUAL',
                      value: { stringValue: 'published' },
                    },
                  },
                ],
              },
            },
            limit: 1,
          },
        }),
        signal: AbortSignal.timeout(3000),
      });
      if (queryResp.ok) {
        const rows = (await queryResp.json()) as Array<{ document?: { name?: string; fields?: Record<string, any> } }>;
        const matched = Array.isArray(rows) ? rows.find((r) => r?.document?.fields) : undefined;
        if (matched?.document?.fields) {
          const fields = parseFirestoreFields(matched.document.fields);
          const id = String(fields.id || matched.document.name?.split('/').pop() || slug);
          return {
            id,
            title: fields.title ? String(fields.title) : undefined,
            ownerId: fields.ownerId ? String(fields.ownerId) : undefined,
          };
        }
      }
    } catch {
      // ignore REST verification errors
    }
    return null;
  }

  function renderShortLinkNotFoundHtml(code: string): string {
    const safeCode = escapeHtml(code || 'unknown');
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Short Link Unavailable | Forgex EventForm</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0A140F; color: #f8fafc; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .card { max-width: 440px; width: 100%; background: #0F1B15; border: 1px solid rgba(255,255,255,0.1); border-radius: 24px; padding: 36px 28px; text-align: center; box-shadow: 0 24px 60px rgba(0,0,0,0.45); }
    .badge { display: inline-block; padding: 6px 12px; border-radius: 999px; background: rgba(192,253,2,0.12); color: #C0FD02; font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 16px; }
    h1 { font-size: 22px; margin: 0 0 10px; font-weight: 800; }
    p { font-size: 14px; line-height: 1.6; color: #94a3b8; margin: 0 0 24px; }
    code { color: #e2e8f0; background: rgba(255,255,255,0.06); padding: 2px 6px; border-radius: 6px; font-size: 12px; }
    a.btn { display: inline-block; background: #C0FD02; color: #0A140F; text-decoration: none; font-weight: 800; font-size: 14px; padding: 12px 22px; border-radius: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">Forgex Short Link</div>
    <h1>Short Link Unavailable</h1>
    <p>The short link <code>/s/${safeCode}</code> could not be found, has expired, or has been paused by its owner.</p>
    <a class="btn" href="/">Open Forgex EventForm</a>
  </div>
</body>
</html>`;
  }

  // Primary HTTP Redirect for Short Links (/s/:code)
  app.get('/s/:code', async (req, res) => {
    const rawCode = decodeURIComponent(String(req.params.code || '')).trim();
    if (!SHORT_CODE_RE.test(rawCode) || RESERVED_SHORT_CODES.has(rawCode.toLowerCase())) {
      return res.status(404).type('html').send(renderShortLinkNotFoundHtml(rawCode));
    }

    const link = await readShortLinkByCode(rawCode);
    if (
      !link ||
      link.active === false ||
      (link.ownerId && link.ownerId !== 'admin-1' && serverStore.isUserTombstoned(link.ownerId, link.ownerEmail))
    ) {
      return res.status(404).type('html').send(renderShortLinkNotFoundHtml(rawCode));
    }

    const safeTarget = normalizeShortLinkTargetUrl(link.targetUrl);
    if (!safeTarget) {
      return res.status(404).type('html').send(renderShortLinkNotFoundHtml(rawCode));
    }

    recordShortLinkClick(link);
    return res.redirect(302, safeTarget);
  });

  // Public Short Link Resolution JSON (for client SPA #s=:code / /s/:code fallback)
  app.get('/api/public/short-links/:code', async (req, res) => {
    const rawCode = decodeURIComponent(String(req.params.code || '')).trim();
    if (!SHORT_CODE_RE.test(rawCode) || RESERVED_SHORT_CODES.has(rawCode.toLowerCase())) {
      return res.status(404).json({ success: false, error: 'Short link not found.' });
    }

    const link = await readShortLinkByCode(rawCode);
    if (
      !link ||
      link.active === false ||
      (link.ownerId && link.ownerId !== 'admin-1' && serverStore.isUserTombstoned(link.ownerId, link.ownerEmail))
    ) {
      return res.status(404).json({ success: false, error: 'Short link not found or paused.' });
    }

    const safeTarget = normalizeShortLinkTargetUrl(link.targetUrl);
    if (!safeTarget) {
      return res.status(404).json({ success: false, error: 'Invalid short link target.' });
    }

    const isPeek = String(req.query.peek || '') === '1';
    if (!isPeek) {
      recordShortLinkClick(link);
    }

    return res.status(200).json({
      success: true,
      shortLink: {
        code: link.code,
        targetUrl: safeTarget,
        title: link.title,
        category: link.category,
        active: link.active,
      },
    });
  });

  // Public Child/Family Registration Short Link Generator (used on attendee Portal)
  app.post('/api/public/short-links/child', adminRateLimit, async (req, res) => {
    const rawSlug = typeof req.body?.formSlug === 'string' ? req.body.formSlug.trim() : '';
    const rawParentRef = typeof req.body?.parentRef === 'string' ? req.body.parentRef.trim() : '';
    const rawTitle = typeof req.body?.formTitle === 'string' ? req.body.formTitle.trim() : '';

    if (!rawSlug || rawSlug.length > 120 || !/^[a-zA-Z0-9_-]+$/.test(rawSlug)) {
      return res.status(400).json({ success: false, error: 'Invalid form identifier.' });
    }
    if (!rawParentRef || rawParentRef.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(rawParentRef)) {
      return res.status(400).json({ success: false, error: 'Invalid parent pass reference.' });
    }

    const targetUrl = `/#f=${rawSlug}&parent=${rawParentRef}`;

    // Reuse existing child registration short link if already created
    const existing = Object.values(serverStore.platformData.shortLinks || {}).find(
      (item) =>
        item &&
        item.active !== false &&
        item.category === 'child_registration' &&
        normalizeShortLinkTargetUrl(item.targetUrl) === targetUrl
    );
    if (existing) {
      return res.status(200).json({ success: true, shortLink: existing, reused: true });
    }

    const verifiedForm = await verifyPublishedFormBySlugViaRest(rawSlug);
    if (!verifiedForm) {
      return res.status(404).json({ success: false, error: 'Published event form not found for child link.' });
    }

    const code = await generateUniqueShortCode();
    const now = new Date().toISOString();
    const record: ServerShortLink = {
      id: code,
      code,
      targetUrl,
      title: (rawTitle ? `Family Link: ${rawTitle} (${rawParentRef})` : `Family Registration (${rawParentRef})`).slice(
        0,
        200
      ),
      category: 'child_registration',
      resourceId: `${verifiedForm.id}:${rawParentRef}`.slice(0, 128),
      ownerId: verifiedForm.ownerId || 'admin-1',
      clicks: 0,
      active: true,
      createdAt: now,
      updatedAt: now,
    };

    serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
    serverStore.platformData.shortLinks[record.code] = record;
    serverStore.persistPlatformData();

    const { adminDb } = await getAdminServices();
    if (adminDb) {
      await adminDb.collection('short_links').doc(record.code).set(record, { merge: true }).catch(() => {});
    }

    return res.status(200).json({ success: true, shortLink: record, reused: false });
  });

  // Authenticated: List Short Links
  app.get('/api/short-links', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const allLinks = await readAllShortLinks(caller.firebaseIdToken);
    const requestedOwner = typeof req.query.ownerId === 'string' ? req.query.ownerId.trim() : '';

    if (requestedOwner && !caller.isUniversalAdmin && requestedOwner !== caller.uid && requestedOwner !== caller.firebaseUid) {
      return res.status(403).json({ success: false, error: 'Cross-account short link listing is forbidden.' });
    }

    const filtered = allLinks
      .filter((item) => {
        if (!item) return false;
        if (caller.isUniversalAdmin) {
          return requestedOwner ? item.ownerId === requestedOwner : true;
        }
        return item.ownerId === caller.uid || (caller.firebaseUid && item.ownerId === caller.firebaseUid);
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    return res.status(200).json({ success: true, links: filtered });
  });

  // Authenticated: Create or Reuse Short Link
  app.post('/api/short-links', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const userRec = serverStore.platformData.users?.[caller.uid] || serverStore.findUserByEmail(caller.email);
    if (userRec?.status === 'suspended' && !caller.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Suspended accounts cannot create short links.' });
    }

    const targetUrl = normalizeShortLinkTargetUrl(req.body?.targetUrl);
    if (!targetUrl) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid http(s) URL or Forgex platform route (starting with /# or /).',
      });
    }

    const ownerId =
      caller.isUniversalAdmin && typeof req.body?.ownerId === 'string' && req.body.ownerId.trim()
        ? req.body.ownerId.trim().slice(0, 128)
        : caller.uid;
    const category = inferShortLinkCategory(targetUrl, req.body?.category);
    const resourceId =
      typeof req.body?.resourceId === 'string' && req.body.resourceId.trim()
        ? req.body.resourceId.trim().slice(0, 128)
        : undefined;
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 200)
        : targetUrl.slice(0, 120);
    const customCodeRaw = typeof req.body?.customCode === 'string' ? req.body.customCode.trim() : '';
    const forceNew = Boolean(req.body?.forceNew);

    const allLinks = await readAllShortLinks(caller.firebaseIdToken);

    if (customCodeRaw) {
      const sanitizedCustom = sanitizeShortCodeInput(customCodeRaw);
      if (!sanitizedCustom) {
        return res.status(400).json({
          success: false,
          error: 'Custom short alias must be 3–40 characters (letters, numbers, hyphens, or underscores) and not a reserved route.',
        });
      }
      const lowerCustom = sanitizedCustom.toLowerCase();
      const collision = allLinks.find((l) => l.code.toLowerCase() === lowerCustom);
      if (collision) {
        const isSameOwner =
          collision.ownerId === caller.uid ||
          (caller.firebaseUid && collision.ownerId === caller.firebaseUid) ||
          caller.isUniversalAdmin;
        if (isSameOwner && normalizeShortLinkTargetUrl(collision.targetUrl) === targetUrl && collision.active !== false) {
          return res.status(200).json({ success: true, shortLink: collision, reused: true });
        }
        return res.status(409).json({
          success: false,
          error: `The short alias "/s/${sanitizedCustom}" is already in use. Please choose another alias.`,
        });
      }

      const now = new Date().toISOString();
      const created: ServerShortLink = {
        id: sanitizedCustom,
        code: sanitizedCustom,
        targetUrl,
        title,
        category,
        ...(resourceId ? { resourceId } : {}),
        ownerId,
        ...(caller.email ? { ownerEmail: caller.email.slice(0, 254) } : {}),
        clicks: 0,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
      serverStore.platformData.shortLinks[created.code] = created;
      serverStore.persistPlatformData();
      await syncShortLinkToFirestore(created, caller.firebaseIdToken).catch(() => {});

      return res.status(200).json({ success: true, shortLink: created, reused: false });
    }

    if (!forceNew) {
      const existing = allLinks.find(
        (l) =>
          l.active !== false &&
          (l.ownerId === ownerId ||
            (caller.firebaseUid && ownerId === caller.uid && l.ownerId === caller.firebaseUid)) &&
          normalizeShortLinkTargetUrl(l.targetUrl) === targetUrl
      );
      if (existing) {
        serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
        serverStore.platformData.shortLinks[existing.code] = existing;
        return res.status(200).json({ success: true, shortLink: existing, reused: true });
      }
    }

    const code = await generateUniqueShortCode();
    const now = new Date().toISOString();
    const created: ServerShortLink = {
      id: code,
      code,
      targetUrl,
      title,
      category,
      ...(resourceId ? { resourceId } : {}),
      ownerId,
      ...(caller.email ? { ownerEmail: caller.email.slice(0, 254) } : {}),
      clicks: 0,
      active: true,
      createdAt: now,
      updatedAt: now,
    };

    serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
    serverStore.platformData.shortLinks[created.code] = created;
    serverStore.persistPlatformData();
    await syncShortLinkToFirestore(created, caller.firebaseIdToken).catch(() => {});

    return res.status(200).json({ success: true, shortLink: created, reused: false });
  });

  // Authenticated: Bulk Generate Short Links for Existing Platform Resources
  app.post('/api/short-links/bulk-sync', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const userRec = serverStore.platformData.users?.[caller.uid] || serverStore.findUserByEmail(caller.email);
    if (userRec?.status === 'suspended' && !caller.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Suspended accounts cannot manage short links.' });
    }

    const allLinks = await readAllShortLinks(caller.firebaseIdToken);
    const existingByOwnerAndUrl = new Map<string, ServerShortLink>();
    for (const l of allLinks) {
      if (!l || l.active === false) continue;
      const norm = normalizeShortLinkTargetUrl(l.targetUrl);
      if (norm) {
        existingByOwnerAndUrl.set(`${l.ownerId}::${norm}`, l);
      }
    }

    const candidates: Array<{
      targetUrl: string;
      title: string;
      category: ServerShortLinkCategory;
      resourceId?: string;
      ownerId: string;
      ownerEmail?: string;
    }> = [];

    // Client-supplied items (forms, helpdesks, etc. fetched from Firestore)
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    for (const item of rawItems.slice(0, 300)) {
      const targetUrl = normalizeShortLinkTargetUrl(item?.targetUrl);
      if (!targetUrl) continue;
      const itemOwner =
        caller.isUniversalAdmin && typeof item?.ownerId === 'string' && item.ownerId.trim()
          ? item.ownerId.trim().slice(0, 128)
          : caller.uid;
      candidates.push({
        targetUrl,
        title: typeof item?.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 200) : targetUrl,
        category: inferShortLinkCategory(targetUrl, item?.category),
        resourceId: typeof item?.resourceId === 'string' && item.resourceId.trim() ? item.resourceId.trim().slice(0, 128) : undefined,
        ownerId: itemOwner,
        ownerEmail: caller.email,
      });
    }

    // Server-known Event Forms & Help Desks (including Universal Admin Firestore overview)
    const deletedFormIds = serverStore.platformData.deletedFormIds || {};
    const serverFormsList = Object.values(serverStore.platformData.forms || {}).filter(
      (f) => f && f.id && !deletedFormIds[f.id] && !serverStore.isFormArchivedOrDeleted(f.id)
    );
    for (const f of serverFormsList) {
      const isMine =
        f.ownerId === caller.uid || (caller.firebaseUid && f.ownerId === caller.firebaseUid);
      if (!caller.isUniversalAdmin && !isMine) continue;
      const slug = f.slug || f.id;
      const fOwner = f.ownerId || caller.uid;
      candidates.push({
        targetUrl: `/#f=${slug}`,
        title: `Event Form: ${f.title || slug}`,
        category: 'event_form',
        resourceId: f.id,
        ownerId: fOwner,
        ownerEmail: f.ownerEmail || caller.email,
      });
      candidates.push({
        targetUrl: `/#helpdesk=${slug}`,
        title: `Help Desk: ${f.title || slug}`,
        category: 'helpdesk',
        resourceId: f.id,
        ownerId: fOwner,
        ownerEmail: f.ownerEmail || caller.email,
      });
      if (f.whatsappLink && /^https?:\/\//i.test(String(f.whatsappLink).trim())) {
        candidates.push({
          targetUrl: String(f.whatsappLink).trim(),
          title: `Event WhatsApp: ${f.title || slug}`,
          category: 'whatsapp',
          resourceId: f.id,
          ownerId: fOwner,
          ownerEmail: f.ownerEmail || caller.email,
        });
      }
    }

    // Server-known Volunteer Forms & WhatsApp invite links
    const allVolForms = await readAllVolunteerCollectionDocs<ServerVolunteerForm>(
      'volunteer_forms',
      caller.firebaseIdToken
    );
    for (const vf of allVolForms) {
      if (!vf || !vf.id) continue;
      const isMine =
        vf.ownerId === caller.uid || (caller.firebaseUid && vf.ownerId === caller.firebaseUid);
      if (!caller.isUniversalAdmin && !isMine) continue;
      const vfSlug = vf.slug || vf.id;
      candidates.push({
        targetUrl: `/#v=${vfSlug}`,
        title: `Volunteer: ${vf.title || vfSlug}`,
        category: 'volunteer_form',
        resourceId: vf.id,
        ownerId: vf.ownerId || caller.uid,
        ownerEmail: vf.ownerEmail || caller.email,
      });
      if (vf.whatsappLink && /^https?:\/\//i.test(vf.whatsappLink.trim())) {
        candidates.push({
          targetUrl: vf.whatsappLink.trim(),
          title: `WhatsApp Group: ${vf.title || vfSlug}`,
          category: 'whatsapp',
          resourceId: vf.id,
          ownerId: vf.ownerId || caller.uid,
          ownerEmail: vf.ownerEmail || caller.email,
        });
      }
    }

    // Always include Registration Portal link
    candidates.push({
      targetUrl: '/#portal',
      title: 'Attendee Registration & Pass Portal',
      category: 'portal',
      resourceId: 'portal',
      ownerId: caller.uid,
      ownerEmail: caller.email,
    });

    serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
    let createdCount = 0;

    for (const c of candidates) {
      const key = `${c.ownerId}::${c.targetUrl}`;
      const altKey = caller.firebaseUid && c.ownerId === caller.uid ? `${caller.firebaseUid}::${c.targetUrl}` : '';
      if (existingByOwnerAndUrl.has(key) || (altKey && existingByOwnerAndUrl.has(altKey))) {
        continue;
      }
      const code = await generateUniqueShortCode();
      const now = new Date().toISOString();
      const record: ServerShortLink = {
        id: code,
        code,
        targetUrl: c.targetUrl,
        title: c.title,
        category: c.category,
        ...(c.resourceId ? { resourceId: c.resourceId } : {}),
        ownerId: c.ownerId,
        ...(c.ownerEmail ? { ownerEmail: c.ownerEmail.slice(0, 254) } : {}),
        clicks: 0,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      serverStore.platformData.shortLinks[record.code] = record;
      existingByOwnerAndUrl.set(key, record);
      createdCount++;
      await syncShortLinkToFirestore(record, caller.firebaseIdToken).catch(() => {});
    }

    if (createdCount > 0) {
      serverStore.persistPlatformData();
    }

    const updatedList = (await readAllShortLinks(caller.firebaseIdToken))
      .filter((item) => {
        if (!item) return false;
        if (caller.isUniversalAdmin) return true;
        return item.ownerId === caller.uid || (caller.firebaseUid && item.ownerId === caller.firebaseUid);
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    return res.status(200).json({ success: true, createdCount, links: updatedList });
  });

  // Authenticated: Update Short Link
  app.patch('/api/short-links/:code', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const rawCode = decodeURIComponent(String(req.params.code || '')).trim();
    if (!SHORT_CODE_RE.test(rawCode)) {
      return res.status(400).json({ success: false, error: 'Invalid short code.' });
    }

    const existing = await readShortLinkByCode(rawCode, caller.firebaseIdToken);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Short link not found.' });
    }

    const isOwner =
      existing.ownerId === caller.uid ||
      (caller.firebaseUid && existing.ownerId === caller.firebaseUid);
    if (!isOwner && !caller.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Cross-account short link modification is forbidden.' });
    }

    const nextTarget =
      typeof req.body?.targetUrl === 'string' ? normalizeShortLinkTargetUrl(req.body.targetUrl) : existing.targetUrl;
    if (!nextTarget) {
      return res.status(400).json({ success: false, error: 'Invalid target URL.' });
    }

    const updated: ServerShortLink = {
      ...existing,
      targetUrl: nextTarget,
      title:
        typeof req.body?.title === 'string' && req.body.title.trim()
          ? req.body.title.trim().slice(0, 200)
          : existing.title,
      category:
        typeof req.body?.category === 'string' && SHORT_LINK_CATEGORIES.has(req.body.category as ServerShortLinkCategory)
          ? (req.body.category as ServerShortLinkCategory)
          : inferShortLinkCategory(nextTarget, existing.category),
      active: typeof req.body?.active === 'boolean' ? req.body.active : existing.active,
      updatedAt: new Date().toISOString(),
    };

    serverStore.platformData.shortLinks = serverStore.platformData.shortLinks || {};
    serverStore.platformData.shortLinks[updated.code] = updated;
    serverStore.persistPlatformData();
    await syncShortLinkToFirestore(updated, caller.firebaseIdToken).catch(() => {});

    return res.status(200).json({ success: true, shortLink: updated });
  });

  // Authenticated: Delete Short Link
  app.delete('/api/short-links/:code', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }

    const rawCode = decodeURIComponent(String(req.params.code || '')).trim();
    if (!SHORT_CODE_RE.test(rawCode)) {
      return res.status(400).json({ success: false, error: 'Invalid short code.' });
    }

    const existing = await readShortLinkByCode(rawCode, caller.firebaseIdToken);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Short link not found.' });
    }

    const isOwner =
      existing.ownerId === caller.uid ||
      (caller.firebaseUid && existing.ownerId === caller.firebaseUid);
    if (!isOwner && !caller.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Cross-account short link deletion is forbidden.' });
    }

    if (serverStore.platformData.shortLinks) {
      delete serverStore.platformData.shortLinks[existing.code];
      serverStore.persistPlatformData();
    }
    await deleteShortLinkFromFirestore(existing.code, caller.firebaseIdToken).catch(() => {});

    return res.status(200).json({ success: true, code: existing.code });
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
