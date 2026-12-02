import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signInWithCredential,
  User,
} from 'firebase/auth';
import { auth, getSameOriginRedirectAuth, FIREBASE_OAUTH_CLIENT_ID } from './firebase';

export type OAuthReturnRoute = 'signin' | 'signup' | 'admin';

const OAUTH_RETURN_KEY = 'ef_oauth_return_route';

export function isInsideIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function savePendingOAuthRoute(route: OAuthReturnRoute): void {
  try {
    sessionStorage.setItem(OAUTH_RETURN_KEY, route);
  } catch {
    // ignore storage restriction
  }
}

export function consumePendingOAuthRoute(): OAuthReturnRoute | null {
  try {
    const val = sessionStorage.getItem(OAUTH_RETURN_KEY);
    if (val === 'signin' || val === 'signup' || val === 'admin') {
      sessionStorage.removeItem(OAUTH_RETURN_KEY);
      return val;
    }
  } catch {
    // ignore
  }
  return null;
}

export function buildTopWindowAuthUrl(route: OAuthReturnRoute): string {
  if (typeof window === 'undefined') return `/#${route}`;
  try {
    const url = new URL(window.location.href);
    url.pathname = '/';
    url.search = '';
    url.hash = `#${route}`;
    return url.toString();
  } catch {
    return `/#${route}`;
  }
}

let gsiScriptPromise: Promise<boolean> | null = null;

function loadGoogleIdentityServicesScript(): Promise<boolean> {
  if (typeof window === 'undefined' || !FIREBASE_OAUTH_CLIENT_ID) {
    return Promise.resolve(false);
  }
  if ((window as any).google?.accounts?.id) {
    return Promise.resolve(true);
  }
  if (gsiScriptPromise) return gsiScriptPromise;

  gsiScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean((window as any).google?.accounts?.id)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean((window as any).google?.accounts?.id));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

async function tryGoogleIdentityServicesCredential(loginHint?: string): Promise<User | null> {
  if (!FIREBASE_OAUTH_CLIENT_ID) return null;
  const loaded = await loadGoogleIdentityServicesScript();
  const gAccountsId = (window as any).google?.accounts?.id;
  if (!loaded || !gAccountsId) return null;

  return new Promise<User | null>((resolve) => {
    let settled = false;
    const finish = (user: User | null) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeoutId);
        resolve(user);
      }
    };

    const timeoutId = setTimeout(() => finish(null), 6500);

    try {
      gAccountsId.initialize({
        client_id: FIREBASE_OAUTH_CLIENT_ID,
        use_fedcm_for_prompt: true,
        cancel_on_tap_outside: true,
        ...(loginHint ? { login_hint: loginHint } : {}),
        callback: async (response: { credential?: string }) => {
          if (!response?.credential) {
            finish(null);
            return;
          }
          try {
            const cred = GoogleAuthProvider.credential(response.credential);
            const result = await signInWithCredential(auth, cred);
            finish(result.user);
          } catch {
            finish(null);
          }
        },
      });

      gAccountsId.prompt((notification: any) => {
        try {
          if (
            notification?.isNotDisplayed?.() ||
            notification?.isSkippedMoment?.() ||
            notification?.isDismissedMoment?.()
          ) {
            const reason = notification?.getDismissedReason?.() || '';
            if (reason !== 'credential_returned') {
              finish(null);
            }
          }
        } catch {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
}

export type SmartGoogleSignInResult =
  | { status: 'success'; user: User }
  | { status: 'redirected' }
  | { status: 'needs_top_window'; message: string; code?: string }
  | { status: 'error'; message: string; code?: string };

export async function signInWithGoogleSmart(options?: {
  route?: OAuthReturnRoute;
  loginHint?: string;
}): Promise<SmartGoogleSignInResult> {
  const route = options?.route || 'signin';
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
    ...(options?.loginHint ? { login_hint: options.loginHint } : {}),
  });

  try {
    const result = await signInWithPopup(auth, provider);
    return { status: 'success', user: result.user };
  } catch (err: any) {
    const code = String(err?.code || '');
    const rawMsg = String(err?.message || '');
    const inIframe = isInsideIframe();

    const isPopupOrStorageIssue =
      /popup-blocked|popup-closed-by-user|cancelled-popup-request|internal-error|web-storage-unsupported|operation-not-supported-in-this-environment|auth\/network-request-failed/i.test(
        `${code} ${rawMsg}`
      );

    if (isPopupOrStorageIssue) {
      if (!inIframe) {
        const shouldRedirect =
          /popup-blocked|web-storage-unsupported|operation-not-supported-in-this-environment|internal-error/i.test(
            `${code} ${rawMsg}`
          );
        if (shouldRedirect) {
          try {
            savePendingOAuthRoute(route);
            const redirectAuth = getSameOriginRedirectAuth();
            await signInWithRedirect(redirectAuth, provider);
            return { status: 'redirected' };
          } catch {
            // Fall through to GIS or helpful error below
          }
        }
        if (/popup-closed-by-user|cancelled-popup-request/i.test(code)) {
          return {
            status: 'error',
            code,
            message: 'Google sign-in window was closed before completion. Please click Continue with Google again.',
          };
        }
      }

      // Try Google Identity Services FedCM prompt in-page (works in frames & browsers supporting FedCM)
      const gsiUser = await tryGoogleIdentityServicesCredential(options?.loginHint);
      if (gsiUser) {
        return { status: 'success', user: gsiUser };
      }

      if (inIframe) {
        return {
          status: 'needs_top_window',
          code,
          message:
            'Your browser blocked the Google sign-in pop-up inside this preview frame. Tap "Open Full Tab for Google Sign-In" below to complete sign-in seamlessly.',
        };
      }
    }

    if (/unauthorized-domain|operation-not-allowed/i.test(code)) {
      const gsiUser = await tryGoogleIdentityServicesCredential(options?.loginHint);
      if (gsiUser) {
        return { status: 'success', user: gsiUser };
      }
      return {
        status: inIframe ? 'needs_top_window' : 'error',
        code,
        message: inIframe
          ? 'Google sign-in requires opening in a full browser tab on this device.'
          : 'Google sign-in is not authorized for this domain yet. Please use Email & Password or open the main app URL.',
      };
    }

    return {
      status: 'error',
      code,
      message: 'Unable to complete Google sign-in right now. Please try again or use Email & Password.',
    };
  }
}
