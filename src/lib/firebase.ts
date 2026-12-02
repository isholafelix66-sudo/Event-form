import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getAuth, Auth } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

function isAuthorizedSameOriginHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host.startsWith('ais-shared-')) return false;
  return (
    host.endsWith('.run.app') ||
    host.endsWith('.web.app') ||
    host.endsWith('.firebaseapp.com') ||
    host.endsWith('.vercel.app') ||
    host.endsWith('.ai.studio')
  );
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const FIREBASE_OAUTH_CLIENT_ID = (firebaseConfig as any).oAuthClientId || '';

let redirectApp: FirebaseApp | null = null;
let redirectAuthInstance: Auth | null = null;

export function getSameOriginRedirectAuth(): Auth {
  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    isAuthorizedSameOriginHost(window.location.hostname)
  ) {
    try {
      const existing = getApps().find((a) => a.name === 'ef-same-origin-redirect');
      redirectApp =
        existing ||
        initializeApp(
          {
            ...firebaseConfig,
            authDomain: window.location.host,
          },
          'ef-same-origin-redirect'
        );
      redirectAuthInstance = getAuth(redirectApp);
      return redirectAuthInstance;
    } catch {
      return auth;
    }
  }
  return auth;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch {
    return false;
  }
}

void testConnection();
