import { useState, useEffect, useCallback } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

declare global {
  interface Window {
    __efDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
    __efAppInstalled?: boolean;
  }
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const matchStandalone =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = Boolean(
      (window.navigator as Navigator & { standalone?: boolean })?.standalone
    );
    return Boolean(matchStandalone || iosStandalone || window.__efAppInstalled);
  } catch {
    return Boolean(window.__efAppInstalled);
  }
}

function detectIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  try {
    const ua = navigator.userAgent || '';
    const isTouch = typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
    return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && isTouch);
  } catch {
    return false;
  }
}

function detectEmbedded(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    try {
      return typeof window !== 'undefined' ? window.__efDeferredInstallPrompt || null : null;
    } catch {
      return null;
    }
  });
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandalone());
  const [isIOS] = useState<boolean>(() => detectIOS());
  const [isEmbedded] = useState<boolean>(() => detectEmbedded());

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const syncFromWindow = () => {
      try {
        setDeferredPrompt(window.__efDeferredInstallPrompt || null);
        if (detectStandalone()) {
          setIsInstalled(true);
        }
      } catch {
        // safe fallback
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      try {
        e.preventDefault();
        const promptEvent = e as BeforeInstallPromptEvent;
        window.__efDeferredInstallPrompt = promptEvent;
        setDeferredPrompt(promptEvent);
      } catch {
        // safe fallback
      }
    };

    const handleAppInstalled = () => {
      try {
        window.__efDeferredInstallPrompt = null;
        window.__efAppInstalled = true;
        setDeferredPrompt(null);
        setIsInstalled(true);
      } catch {
        // safe fallback
      }
    };

    let media: MediaQueryList | null = null;
    const handleMediaChange = () => {
      setIsInstalled(detectStandalone());
    };

    syncFromWindow();

    try {
      window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.addEventListener('ef:install-available', syncFromWindow);
      window.addEventListener('appinstalled', handleAppInstalled);
      window.addEventListener('ef:app-installed', handleAppInstalled);
    } catch {
      // safe fallback
    }

    try {
      if (typeof window.matchMedia === 'function') {
        media = window.matchMedia('(display-mode: standalone)');
        if (media) {
          if (typeof media.addEventListener === 'function') {
            media.addEventListener('change', handleMediaChange);
          } else if (typeof (media as any).addListener === 'function') {
            (media as any).addListener(handleMediaChange);
          }
        }
      }
    } catch {
      // safe fallback
    }

    return () => {
      try {
        window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        window.removeEventListener('ef:install-available', syncFromWindow);
        window.removeEventListener('appinstalled', handleAppInstalled);
        window.removeEventListener('ef:app-installed', handleAppInstalled);
      } catch {
        // safe fallback
      }

      try {
        if (media) {
          if (typeof media.removeEventListener === 'function') {
            media.removeEventListener('change', handleMediaChange);
          } else if (typeof (media as any).removeListener === 'function') {
            (media as any).removeListener(handleMediaChange);
          }
        }
      } catch {
        // safe fallback
      }
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<InstallOutcome> => {
    try {
      const promptEvent =
        deferredPrompt || (typeof window !== 'undefined' ? window.__efDeferredInstallPrompt : null);

      if (!promptEvent || typeof promptEvent.prompt !== 'function') {
        return 'unavailable';
      }

      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      window.__efDeferredInstallPrompt = null;
      setDeferredPrompt(null);
      if (choice?.outcome === 'accepted') {
        setIsInstalled(true);
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isEmbedded,
    promptInstall,
  };
}
