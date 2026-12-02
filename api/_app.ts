import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express from 'express';
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { GoogleGenAI } from '@google/genai';
import { answerFromKnowledgeBaseUniversal } from '../src/services/aiHelpDeskEngine.js';

dotenv.config();

const UNIVERSAL_ADMIN_EMAIL = 'isholafelix609@gmail.com';
const UNIVERSAL_ADMIN_PASSCODE = process.env.UNIVERSAL_ADMIN_PASSCODE || 'Worship123';

interface FirebaseAppletConfig {
  projectId: string;
  appId?: string;
  firestoreDatabaseId?: string;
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

let adminApp: any = null;
let adminDb: any = null;
let adminAuth: any = null;

try {
  adminApp = getApps().length ? getApp() : initializeApp({ projectId: firebaseConfig.projectId });
  adminDb = firebaseConfig.firestoreDatabaseId
    ? getFirestore(adminApp, firebaseConfig.firestoreDatabaseId)
    : getFirestore(adminApp);
  adminAuth = getAuth(adminApp);
} catch (e) {
  console.warn('Firebase Admin init warning (falling back safely):', e);
}

// Encryption & signing keys derived safely on server
const KEY_MATERIAL =
  process.env.SMTP_ENCRYPTION_KEY ||
  process.env.SESSION_SECRET ||
  `${firebaseConfig.projectId}:${firebaseConfig.appId || 'eventform'}:forgex-network-v1`;

const AES_KEY = crypto.createHash('sha256').update(KEY_MATERIAL).digest();
const HMAC_SECRET = crypto.createHash('sha256').update(`hmac:${KEY_MATERIAL}`).digest();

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

async function getOwnerSmtpRecord(ownerId: string): Promise<StoredSmtpRecord | null> {
  const cleanOwnerId = (ownerId || 'admin-1').trim();
  const cached = memorySmtpVault.get(cleanOwnerId);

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
          passEncrypted: data.passEncrypted || '',
          fromName: data.fromName || 'Event Notifications',
          fromEmail: (data.fromEmail || data.user || '').trim(),
          enabled: data.enabled ?? true,
          updatedAt: data.updatedAt || new Date().toISOString(),
        };
        memorySmtpVault.set(cleanOwnerId, record);
        persistVaultToDisk();
        return record;
      }
    } catch {
      // IAM may restrict server Firestore on Starter Tier; fall back to local encrypted vault
    }
  }

  if (cached) return cached;

  // Platform-level ENV fallback ONLY for the universal platform owner ('admin-1')
  if (cleanOwnerId === 'admin-1' && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return {
      ownerId: 'admin-1',
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 587),
      user: process.env.SMTP_USER.trim(),
      passEncrypted: encryptSecret(process.env.SMTP_PASS.trim()),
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
  }
): Promise<StoredSmtpRecord> {
  const cleanOwnerId = ownerId.trim();
  const existing = await getOwnerSmtpRecord(cleanOwnerId);
  const incomingPass = typeof input.pass === 'string' ? input.pass.trim() : '';
  const shouldKeepExistingPass = !incomingPass || incomingPass === '********';

  const passEncrypted = shouldKeepExistingPass
    ? existing?.passEncrypted || ''
    : encryptSecret(incomingPass);

  const record: StoredSmtpRecord = {
    ownerId: cleanOwnerId,
    host: (input.host || existing?.host || 'smtp.gmail.com').trim(),
    port: Number(input.port || existing?.port || 587),
    user: (input.user !== undefined ? input.user : existing?.user || '').trim(),
    passEncrypted,
    fromName: (input.fromName || existing?.fromName || 'Event Notifications').trim(),
    fromEmail: (input.fromEmail || input.user || existing?.fromEmail || existing?.user || '').trim(),
    enabled: input.enabled ?? existing?.enabled ?? true,
    updatedAt: new Date().toISOString(),
  };

  memorySmtpVault.set(cleanOwnerId, record);
  persistVaultToDisk();

  if (adminDb) {
    try {
      await adminDb.collection('smtp_configs').doc(cleanOwnerId).set(record, { merge: true });
    } catch {
      // Safe fallback: persisted in encrypted server vault
    }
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

interface VerifiedCaller {
  uid: string;
  email: string;
  isUniversalAdmin: boolean;
}

async function verifyCaller(req: express.Request): Promise<VerifiedCaller | null> {
  const adminTokenHeader = req.headers['x-admin-token'] as string | undefined;
  if (verifyAdminSessionToken(adminTokenHeader)) {
    return {
      uid: 'admin-1',
      email: UNIVERSAL_ADMIN_EMAIL,
      isUniversalAdmin: true,
    };
  }

  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ') && adminAuth) {
    const idToken = authHeader.slice(7).trim();
    if (idToken) {
      try {
        const decoded = await adminAuth.verifyIdToken(idToken);
        const email = (decoded.email || '').toLowerCase();
        const isUniversalAdmin =
          email === UNIVERSAL_ADMIN_EMAIL.toLowerCase() && decoded.email_verified === true;
        return {
          uid: decoded.uid,
          email: decoded.email || '',
          isUniversalAdmin,
        };
      } catch {
        return null;
      }
    }
  }

  return null;
}

// Admin Security & Progressive Lockout Server State
interface SecurityLog {
  timestamp: string;
  event: string;
  ip?: string;
  details?: string;
}

interface AdminSecurityState {
  failedAttempts: number;
  lockoutUntil: number | null;
  isSuspended: boolean;
  recoveryToken: string | null;
  recoveryTokenExpires: number | null;
  logs: SecurityLog[];
}

const adminSecurityState: AdminSecurityState = {
  failedAttempts: 0,
  lockoutUntil: null,
  isSuspended: false,
  recoveryToken: null,
  recoveryTokenExpires: null,
  logs: [],
};

// Gemini Health Verification Cache
let geminiVerified = false;
let geminiAvailable = false;

async function isGeminiReady(): Promise<boolean> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return false;
  if (geminiVerified) return geminiAvailable;

  try {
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

  // 3. Admin Security Endpoints (/admin universal access gateway)
  app.get('/api/admin/status', adminRateLimit, (_req, res) => {
    const now = Date.now();
    let locked = false;
    let lockoutRemainingMs = 0;

    if (adminSecurityState.lockoutUntil) {
      if (now < adminSecurityState.lockoutUntil) {
        locked = true;
        lockoutRemainingMs = adminSecurityState.lockoutUntil - now;
      } else {
        adminSecurityState.lockoutUntil = null;
      }
    }

    return res.status(200).json({
      success: true,
      failedAttempts: adminSecurityState.failedAttempts,
      isLocked: locked,
      lockoutRemainingMs,
      isSuspended: adminSecurityState.isSuspended,
      message: adminSecurityState.isSuspended
        ? 'Admin login is suspended due to 4 cumulative failed attempts.'
        : locked
        ? `Login temporarily locked for 10 minutes.`
        : 'Admin security status OK',
    });
  });

  app.post('/api/admin/login', adminRateLimit, async (req, res) => {
    const { passcode } = req.body;
    const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || 'unknown';
    const now = Date.now();

    if (adminSecurityState.isSuspended) {
      return res.status(403).json({
        success: false,
        status: 'suspended',
        isSuspended: true,
        message: 'Admin login is suspended due to 4 cumulative failed attempts. Check your recovery link.',
      });
    }

    if (adminSecurityState.lockoutUntil && now < adminSecurityState.lockoutUntil) {
      const remainingMs = adminSecurityState.lockoutUntil - now;
      return res.status(429).json({
        success: false,
        status: 'locked',
        isLocked: true,
        lockoutRemainingMs: remainingMs,
        message: `Login temporarily locked. Please wait ${Math.ceil(remainingMs / 60000)} minute(s).`,
      });
    }

    if (passcode === UNIVERSAL_ADMIN_PASSCODE) {
      adminSecurityState.failedAttempts = 0;
      adminSecurityState.lockoutUntil = null;
      adminSecurityState.isSuspended = false;
      adminSecurityState.recoveryToken = null;
      adminSecurityState.logs.push({ timestamp: new Date().toISOString(), event: 'LOGIN_SUCCESS', ip });
      const adminToken = signAdminSessionToken();
      return res.status(200).json({
        success: true,
        adminToken,
        message: 'Admin authenticated successfully.',
      });
    }

    adminSecurityState.failedAttempts += 1;
    const attempts = adminSecurityState.failedAttempts;

    if (attempts === 2) {
      adminSecurityState.lockoutUntil = now + 10 * 60 * 1000;
      return res.status(429).json({
        success: false,
        status: 'locked',
        isLocked: true,
        failedAttempts: 2,
        lockoutRemainingMs: 10 * 60 * 1000,
        message: 'Too many incorrect attempts. Login locked for 10 minutes.',
      });
    }

    if (attempts >= 4) {
      adminSecurityState.isSuspended = true;
      adminSecurityState.lockoutUntil = null;
      const token = crypto.randomBytes(8).toString('hex');
      adminSecurityState.recoveryToken = token;
      adminSecurityState.recoveryTokenExpires = now + 15 * 60 * 1000;
      sendRecoveryEmail(token, req).catch((e) => console.error('Recovery email notice:', e));
      return res.status(403).json({
        success: false,
        status: 'suspended',
        isSuspended: true,
        failedAttempts: 4,
        message: 'Admin login suspended due to 4 cumulative failed attempts.',
      });
    }

    return res.status(401).json({
      success: false,
      status: 'incorrect',
      failedAttempts: attempts,
      message: `Incorrect passcode. Attempt ${attempts} of 4.`,
    });
  });

  app.post('/api/admin/recover', adminRateLimit, (req, res) => {
    const { token } = req.body;
    const now = Date.now();

    if (!token || typeof token !== 'string' || token.trim() !== adminSecurityState.recoveryToken) {
      return res.status(400).json({ success: false, message: 'Invalid or expired recovery token.' });
    }
    if (adminSecurityState.recoveryTokenExpires && now > adminSecurityState.recoveryTokenExpires) {
      adminSecurityState.recoveryToken = null;
      return res.status(400).json({ success: false, message: 'Recovery token expired (15-minute limit).' });
    }

    adminSecurityState.failedAttempts = 0;
    adminSecurityState.isSuspended = false;
    adminSecurityState.lockoutUntil = null;
    adminSecurityState.recoveryToken = null;
    adminSecurityState.recoveryTokenExpires = null;

    return res.status(200).json({
      success: true,
      message: 'Admin account login access restored.',
    });
  });

  // 4. Universal Admin User Management API (Best-effort Admin SDK + safe IAM fallback notice)
  app.get('/api/admin/users', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller?.isUniversalAdmin) {
      return res.status(403).json({ success: false, error: 'Universal administrator authorization required.' });
    }
    if (!adminDb) {
      return res.status(200).json({ success: true, iamAvailable: false, users: [], forms: [], responses: [] });
    }
    try {
      const [usersSnap, formsSnap, responsesSnap] = await Promise.all([
        adminDb.collection('users').get(),
        adminDb.collection('forms').get(),
        adminDb.collection('responses').get(),
      ]);
      const users = usersSnap.docs.map((d: any) => d.data());
      const forms = formsSnap.docs.map((d: any) => d.data());
      const responses = responsesSnap.docs.map((d: any) => d.data());

      // Annotate whether each owner has SMTP configured
      const usersWithSmtp = await Promise.all(
        users.map(async (u: any) => {
          const smtp = await getOwnerSmtpRecord(u.uid);
          return { ...u, smtpConfigured: Boolean(smtp?.user && smtp?.passEncrypted) };
        })
      );

      return res.status(200).json({
        success: true,
        iamAvailable: true,
        users: usersWithSmtp,
        forms,
        responses,
      });
    } catch {
      return res.status(200).json({ success: true, iamAvailable: false, users: [], forms: [], responses: [] });
    }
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

    memorySmtpVault.delete(uid);
    persistVaultToDisk();

    let dbDeleted = false;
    let authDeleted = false;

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
  app.get('/api/smtp/config', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required to view SMTP configuration.' });
    }

    const requestedOwnerId = String(req.query.ownerId || caller.uid).trim();
    if (!caller.isUniversalAdmin && requestedOwnerId !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Cross-account SMTP access is forbidden.' });
    }

    const record = await getOwnerSmtpRecord(requestedOwnerId);
    return res.status(200).json({
      success: true,
      ownerId: requestedOwnerId,
      config: toPublicSmtpConfig(record),
    });
  });

  app.post('/api/smtp/save', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required to save SMTP configuration.' });
    }

    const targetOwnerId = String(req.body?.ownerId || caller.uid).trim();
    if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
      return res.status(403).json({ success: false, error: 'You cannot modify another account’s SMTP settings.' });
    }

    const saved = await saveOwnerSmtpRecord(targetOwnerId, req.body || {});
    return res.status(200).json({
      success: true,
      message: 'SMTP configuration encrypted and saved securely.',
      config: toPublicSmtpConfig(saved),
    });
  });

  // Backward-compatible alias guarded by caller verification
  app.post('/api/save-smtp', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required.' });
    }
    const targetOwnerId = String(req.body?.ownerId || caller.uid).trim();
    if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Forbidden.' });
    }
    const saved = await saveOwnerSmtpRecord(targetOwnerId, req.body || {});
    return res.status(200).json({ success: true, config: toPublicSmtpConfig(saved) });
  });

  app.post('/api/smtp/test', async (req, res) => {
    const caller = await verifyCaller(req);
    if (!caller) {
      return res.status(401).json({ success: false, error: 'Authentication required to test SMTP connection.' });
    }

    const targetOwnerId = String(req.body?.ownerId || caller.uid).trim();
    if (!caller.isUniversalAdmin && targetOwnerId !== caller.uid) {
      return res.status(403).json({ success: false, error: 'Cross-account SMTP test is forbidden.' });
    }

    try {
      const existing = await getOwnerSmtpRecord(targetOwnerId);
      const host = String(req.body?.host || existing?.host || 'smtp.gmail.com').trim();
      const port = Number(req.body?.port || existing?.port || 587);
      const user = String(req.body?.user || existing?.user || '').trim();
      const rawPass = typeof req.body?.pass === 'string' && req.body.pass.trim() && req.body.pass.trim() !== '********'
        ? req.body.pass.trim()
        : existing?.passEncrypted
        ? decryptSecret(existing.passEncrypted)
        : '';
      const fromEmail = String(req.body?.fromEmail || existing?.fromEmail || user).trim();
      const fromName = String(req.body?.fromName || existing?.fromName || 'Event Notifications').trim();
      const recipient = String(req.body?.to || fromEmail || user || caller.email).trim();

      if (!user || !rawPass) {
        return res.status(400).json({
          success: false,
          error: 'Account Email and Password/App Password are required to test SMTP.',
        });
      }

      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass: rawPass },
        tls: { rejectUnauthorized: false },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });

      await transporter.verify();

      let messageId: string | undefined;
      if (req.body?.sendTestEmail !== false && recipient) {
        const info = await transporter.sendMail({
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
        });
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
        errorMessage = 'Email Authentication Failed (535): Verify your email and 16-character App Password.';
      } else if (error?.code === 'ETIMEDOUT' || error?.code === 'ECONNREFUSED' || error?.code === 'ESOCKET') {
        errorMessage = 'Network Connection Timeout: Verify SMTP host and port (587 or 465).';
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
      if (formId && adminDb) {
        try {
          const formSnap = await adminDb.collection('forms').doc(String(formId)).get();
          if (formSnap.exists) {
            const formData = formSnap.data();
            if (formData?.ownerId) {
              resolvedOwnerId = String(formData.ownerId);
            }
          }
        } catch {
          // Safe fallback to resolvedOwnerId
        }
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

      const ownerRecord = await getOwnerSmtpRecord(resolvedOwnerId);

      // Only allow caller-provided inline SMTP credentials when authenticated for their own account
      const allowInlineCredentials = Boolean(
        caller && (caller.isUniversalAdmin || resolvedOwnerId === caller.uid)
      );

      const host = (allowInlineCredentials && bodyHost ? bodyHost : ownerRecord?.host || 'smtp.gmail.com').trim();
      const port = Number(allowInlineCredentials && bodyPort ? bodyPort : ownerRecord?.port || 587);
      const user = (allowInlineCredentials && bodyUser ? bodyUser : ownerRecord?.user || '').trim();
      const decryptedStoredPass = ownerRecord?.passEncrypted ? decryptSecret(ownerRecord.passEncrypted) : '';
      const pass = (
        allowInlineCredentials && typeof bodyPass === 'string' && bodyPass.trim() && bodyPass.trim() !== '********'
          ? bodyPass.trim()
          : decryptedStoredPass
      ).trim();
      const fromEmail = (allowInlineCredentials && bodyFromEmail ? bodyFromEmail : ownerRecord?.fromEmail || user).trim();
      const fromName = (allowInlineCredentials && bodyFromName ? bodyFromName : ownerRecord?.fromName || 'Event Notifications').trim();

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
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });

      const info = await transporter.sendMail({
        from: `"${fromName}" <${fromEmail}>`,
        to: Array.isArray(to) ? to.join(', ') : String(to),
        subject: subject || 'Event Registration Pass',
        text: text || 'Thank you for registering.',
        html: html || `<p>${text || 'Thank you for registering.'}</p>`,
      });

      return res.status(200).json({ success: true, messageId: info.messageId });
    } catch (error: any) {
      let errorMessage = error?.message || 'Failed to deliver message.';
      if (error?.code === 'EAUTH' || errorMessage.includes('535')) {
        errorMessage = 'Email Authentication Failed (535): Invalid account email or App Password.';
      } else if (error?.code === 'ETIMEDOUT' || error?.code === 'ECONNREFUSED' || error?.code === 'ESOCKET') {
        errorMessage = 'Network Connection Timeout: Verify SMTP host and port (587 or 465).';
      }
      return res.status(500).json({ success: false, error: errorMessage });
    }
  });

  return app;
}
