export const ADMIN_APPLOCK_SESSION_KEY = 'ef_admin_applock_session';
export const ADMIN_APPLOCK_CUSTOM_HASH_KEY = 'ef_admin_applock_hash';

// One-way SHA-256 digest of salted initial Admin App Lock passcode (never plaintext)
const INITIAL_ADMIN_APPLOCK_SHA256 =
  '40ca4b04137ac68fc108746660532fa693abe1ecbeb0036f061cdd1274ba3ab5';

function sha256PureJs(ascii: string): string {
  const utf8 = unescape(encodeURIComponent(ascii));
  const words: number[] = [];
  for (let i = 0; i < utf8.length; i++) {
    words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
  }
  const bitLen = utf8.length * 8;
  words[bitLen >> 5] |= 0x80 << (24 - (bitLen % 32));
  words[(((bitLen + 64) >> 9) << 4) + 15] = bitLen;

  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const w = new Array<number>(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < words.length; i += 16) {
    let [a, b, c, d, e, f, g, hh] = h;
    for (let j = 0; j < 64; j++) {
      if (j < 16) {
        w[j] = words[i + j] | 0;
      } else {
        const s0 = rotr(7, w[j - 15]) ^ rotr(18, w[j - 15]) ^ (w[j - 15] >>> 3);
        const s1 = rotr(17, w[j - 2]) ^ rotr(19, w[j - 2]) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + (rotr(6, e) ^ rotr(11, e) ^ rotr(25, e)) + ch + k[j] + w[j]) | 0;
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = ((rotr(2, a) ^ rotr(13, a) ^ rotr(22, a)) + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
    h[5] = (h[5] + f) | 0;
    h[6] = (h[6] + g) | 0;
    h[7] = (h[7] + hh) | 0;
  }

  return h.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}

export async function hashAdminAppLockPasscode(passcode: string): Promise<string> {
  const cleaned = passcode.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  const payload = `forgex-admin-applock-v1:${cleaned}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    try {
      const encoded = new TextEncoder().encode(payload);
      const digest = await window.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // fall back to deterministic SHA-256 implementation
    }
  }
  return sha256PureJs(payload);
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyAdminAppLockLocal(passcode: string): Promise<boolean> {
  const candidateHash = await hashAdminAppLockPasscode(passcode);
  let customHash: string | null = null;
  try {
    customHash = localStorage.getItem(ADMIN_APPLOCK_CUSTOM_HASH_KEY);
  } catch {
    customHash = null;
  }
  const targetHash = customHash && /^[a-f0-9]{64}$/i.test(customHash)
    ? customHash
    : INITIAL_ADMIN_APPLOCK_SHA256;
  return timingSafeHexEqual(candidateHash, targetHash);
}

export async function saveCustomAdminAppLockHash(passcode: string): Promise<void> {
  try {
    const hash = await hashAdminAppLockPasscode(passcode);
    localStorage.setItem(ADMIN_APPLOCK_CUSTOM_HASH_KEY, hash);
  } catch {
    // ignore storage errors
  }
}

export const ADMIN_APPLOCK_PERSISTENT_KEY = 'ef_admin_applock_persistent';

export function setAdminAppLockUnlockedSession(unlocked: boolean): void {
  try {
    if (unlocked) {
      sessionStorage.setItem(ADMIN_APPLOCK_SESSION_KEY, 'unlocked');
      localStorage.setItem(ADMIN_APPLOCK_PERSISTENT_KEY, 'unlocked');
    } else {
      sessionStorage.removeItem(ADMIN_APPLOCK_SESSION_KEY);
      localStorage.removeItem(ADMIN_APPLOCK_PERSISTENT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function isAdminAppLockUnlockedSession(): boolean {
  try {
    return (
      sessionStorage.getItem(ADMIN_APPLOCK_SESSION_KEY) === 'unlocked' ||
      localStorage.getItem(ADMIN_APPLOCK_PERSISTENT_KEY) === 'unlocked'
    );
  } catch {
    return false;
  }
}
