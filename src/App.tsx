import React, { useState, useEffect } from 'react';
import { MotionConfig, AnimatePresence, motion } from 'framer-motion';
import { onAuthStateChanged, signOut, getRedirectResult, GoogleAuthProvider, signInWithCredential, User } from 'firebase/auth';
import { auth, getSameOriginRedirectAuth, testConnection } from './lib/firebase';
import { consumePendingOAuthRoute, signInWithGoogleSmart } from './lib/googleAuth';
import { UserRole, SiteSettings, UserAccount, WebsiteVisitEntry } from './types';
import {
  dbService,
  DEFAULT_SITE_SETTINGS,
  UNIVERSAL_ADMIN_EMAIL,
  getUserWorkspaceLockedFlag,
  setUserWorkspaceLockedFlag,
  touchUserWorkspaceActivity,
  getUserWorkspaceLastActivity,
  setAdminMemoryToken,
  getAdminMemoryToken,
  setUserMemoryToken,
  scrubLegacyCredentialStorage,
} from './services/db';
import { Navbar } from './components/Navbar';
import { DashboardOverview } from './components/DashboardOverview';
import { FormsList } from './components/FormsList';
import { FormBuilder } from './components/FormBuilder';
import { ResponsesManager } from './components/ResponsesManager';
import { BulkRegistration } from './components/BulkRegistration';
import { CheckInScanner } from './components/CheckInScanner';
import { EmailCentre } from './components/EmailCentre';
import { SettingsView } from './components/SettingsView';
import { UsersManager } from './components/UsersManager';
import { PublicForm } from './components/PublicForm';
import { RegistrationPortal } from './components/RegistrationPortal';
import { PublicHelpDesk } from './components/PublicHelpDesk';
import { HelpDeskAdmin } from './components/HelpDeskAdmin';
import { NotFoundPage } from './components/NotFoundPage';
import { HomePage } from './components/HomePage';
import { SupportPage } from './components/SupportPage';
import { AuthScreen } from './components/AuthScreen';
import { UserWorkspaceLockModal } from './components/UserWorkspaceLockModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider, useToast } from './context/ToastContext';
import { AdminAppLockModal } from './components/AdminAppLockModal';
import { ShieldAlert, LogOut, ShieldCheck } from 'lucide-react';

type UnauthView = 'home' | 'signin' | 'signup';
const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

function AppContent() {
  const { showToast } = useToast();
  const [currentTab, setCurrentTab] = useState<string>('overview');
  const [unauthView, setUnauthView] = useState<UnauthView>(() => {
    if (typeof window === 'undefined') return 'home';
    const hash = window.location.hash.toLowerCase();
    if (hash === '#signin') return 'signin';
    if (hash === '#signup') return 'signup';
    return 'home';
  });

  // Firebase Auth & Account Profile State
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserAccount | null>(null);

  // Universal Admin Route & Unlock State (/admin or #admin)
  const initialMasterRoute =
    typeof window !== 'undefined' &&
    (window.location.pathname.toLowerCase() === '/admin' ||
      window.location.pathname.toLowerCase().startsWith('/admin/') ||
      window.location.hash.toLowerCase() === '#admin' ||
      window.location.hash.toLowerCase().startsWith('#admin') ||
      window.location.hash.toLowerCase() === '#users');
  const [isUniversalAdminRoute, setIsUniversalAdminRoute] = useState<boolean>(initialMasterRoute);
  const isUniversalAdminRef = React.useRef<boolean>(initialMasterRoute);
  const updateUniversalAdminRoute = (val: boolean) => {
    isUniversalAdminRef.current = val;
    setIsUniversalAdminRoute(val);
  };
  const [showAdminLockModal, setShowAdminLockModal] = useState(false);
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [adminSessionChecked, setAdminSessionChecked] = useState(false);
  const isAdminUnlockedRef = React.useRef<boolean>(false);
  const updateAdminUnlocked = (val: boolean) => {
    isAdminUnlockedRef.current = val;
    setIsAdminUnlocked(val);
  };
  const [isWorkspaceLocked, setIsWorkspaceLocked] = useState(false);

  // Public Routes State
  const [publicHelpDeskSlug, setPublicHelpDeskSlug] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const rawHash = window.location.hash;
    const rawPath = window.location.pathname;
    if (rawHash.startsWith('#helpdesk=')) {
      return rawHash.replace('#helpdesk=', '').trim().split('&')[0].split('?')[0] || null;
    }
    if (rawPath.startsWith('/helpdesk/')) {
      return rawPath.replace('/helpdesk/', '').trim().split('/')[0].split('?')[0] || null;
    }
    return null;
  });

  const [publicFormSlug, setPublicFormSlug] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const rawHash = window.location.hash;
    const rawPath = window.location.pathname;
    if (rawHash.startsWith('#f=')) {
      const fullQuery = rawHash.replace('#f=', '').trim();
      return fullQuery.split('&')[0].split('?')[0].trim() || null;
    }
    if (rawPath.startsWith('/f/')) {
      return rawPath.replace('/f/', '').split('/')[0].split('?')[0].trim() || null;
    }
    return null;
  });

  const [parentCode, setParentCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const rawHash = window.location.hash;
    const rawPath = window.location.pathname;
    if (rawHash.startsWith('#f=')) {
      const fullQuery = rawHash.replace('#f=', '').trim();
      const parentMatch = fullQuery.match(/[?&]parent=([^&]+)/i);
      return parentMatch ? decodeURIComponent(parentMatch[1]).trim().toUpperCase() : null;
    }
    if (rawPath.startsWith('/f/')) {
      const parentMatch = window.location.search.match(/[?&]parent=([^&]+)/i);
      return parentMatch ? decodeURIComponent(parentMatch[1]).trim().toUpperCase() : null;
    }
    return null;
  });

  const [isPortalRoute, setIsPortalRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.location.hash.toLowerCase() === '#portal' ||
      window.location.pathname.toLowerCase() === '/portal'
    );
  });

  const [isNotFound, setIsNotFound] = useState<boolean>(false);
  const [editingFormId, setEditingFormId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const rawHash = window.location.hash;
    if (rawHash.startsWith('#builder')) {
      const match = rawHash.match(/id=([^&]+)/);
      if (match) return match[1];
    }
    return sessionStorage.getItem('eventform_editing_form_id');
  });
  const [filterResponseFormId, setFilterResponseFormId] = useState<string | null>(null);
  const [emailInitialFormId, setEmailInitialFormId] = useState<string | null>(null);
  const [emailInitialTemplate, setEmailInitialTemplate] = useState<string | null>(null);
  const [formsList, setFormsList] = useState<{ id: string; slug: string; title: string }[]>([]);
  const [currentRole, setCurrentRole] = useState<UserRole>('admin');
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);

  // Strict route isolation & routing check
  const checkUrlRouting = () => {
    const rawHash = window.location.hash;
    const hash = rawHash.toLowerCase();
    const rawPath = window.location.pathname;
    const path = rawPath.toLowerCase();

    setIsNotFound(false);

    // 0. Direct Public Help Desk Link
    if (rawHash.startsWith('#helpdesk=')) {
      const slug = rawHash.replace('#helpdesk=', '').trim().split('&')[0].split('?')[0];
      if (slug) {
        setPublicHelpDeskSlug(slug);
        return;
      }
    }
    if (rawPath.startsWith('/helpdesk/')) {
      const slug = rawPath.replace('/helpdesk/', '').trim().split('/')[0].split('?')[0];
      if (slug) {
        setPublicHelpDeskSlug(slug);
        return;
      }
    }
    setPublicHelpDeskSlug(null);

    // 1. Direct Public Form Link
    if (rawHash.startsWith('#f=')) {
      const fullQuery = rawHash.replace('#f=', '').trim();
      const slug = fullQuery.split('&')[0].split('?')[0].trim();
      const parentMatch = fullQuery.match(/[?&]parent=([^&]+)/i);
      const extractedParent = parentMatch ? decodeURIComponent(parentMatch[1]).trim().toUpperCase() : null;

      if (slug) {
        setPublicFormSlug(slug);
        setParentCode(extractedParent);
        return;
      }
    }
    if (rawPath.startsWith('/f/')) {
      const slug = rawPath.replace('/f/', '').split('/')[0].split('?')[0].trim();
      const parentMatch = window.location.search.match(/[?&]parent=([^&]+)/i);
      const extractedParent = parentMatch ? decodeURIComponent(parentMatch[1]).trim().toUpperCase() : null;

      if (slug) {
        setPublicFormSlug(slug);
        setParentCode(extractedParent);
        return;
      }
    }

    setPublicFormSlug(null);
    setParentCode(null);

    // 1.5 Portal Route
    if (path === '/portal' || hash === '#portal') {
      setIsPortalRoute(true);
      return;
    }
    setIsPortalRoute(false);

    // 2. Staff Role Routes
    if (path === '/agent' || hash === '#agent') {
      updateUniversalAdminRoute(isAdminUnlockedRef.current);
      setCurrentRole('agent');
      setCurrentTab('bulk');
      return;
    }
    if (path === '/eventofficer' || hash === '#eventofficer') {
      updateUniversalAdminRoute(isAdminUnlockedRef.current);
      setCurrentRole('event_officer');
      setCurrentTab('forms');
      return;
    }
    if (path === '/checkiofficer' || hash === '#checkiofficer') {
      updateUniversalAdminRoute(isAdminUnlockedRef.current);
      setCurrentRole('checkin_officer');
      setCurrentTab('checkin');
      return;
    }

    // 3. Universal Admin Route (/admin or #admin or #users)
    const isMasterAdminUrl =
      path === '/admin' ||
      path.startsWith('/admin/') ||
      hash === '#admin' ||
      hash.startsWith('#admin') ||
      hash === '#users';

    if (isMasterAdminUrl) {
      updateUniversalAdminRoute(true);
      if (!isAdminUnlockedRef.current) {
        setShowAdminLockModal(true);
      } else {
        setShowAdminLockModal(false);
        setCurrentRole('super_admin');
        dbService.restoreWorshipEncounterData().catch(() => {});
        if (hash === '#users') setCurrentTab('users');
        else if (hash === '#settings') setCurrentTab('settings');
        else if (hash === '#helpdesk') setCurrentTab('helpdesk');
        else if (hash === '#email' || hash.startsWith('#email')) setCurrentTab('email');
        else if (hash === '#responses' || hash.startsWith('#responses')) setCurrentTab('responses');
        else if (hash === '#forms' || hash.startsWith('#forms')) setCurrentTab('forms');
        else if (hash === '#bulk') setCurrentTab('bulk');
        else if (hash === '#checkin') setCurrentTab('checkin');
        else if (hash.startsWith('#builder')) {
          const match = rawHash.match(/id=([^&]+)/);
          if (match) setEditingFormId(match[1]);
          setCurrentTab('builder');
        } else {
          setCurrentTab('overview');
        }
      }
      return;
    }

    // Standard account workspace routes on normal URL "/"
    const stayUniversal =
      path === '/admin' ||
      path.startsWith('/admin/') ||
      (isUniversalAdminRef.current && isAdminUnlockedRef.current);
    if (!stayUniversal) {
      updateUniversalAdminRoute(false);
      setShowAdminLockModal(false);
      setCurrentRole('admin');
    }

    if (hash === '#signin') {
      setUnauthView('signin');
    } else if (hash === '#signup') {
      setUnauthView('signup');
    } else if (hash === '#home' || hash === '') {
      setUnauthView('home');
    }

    if (hash.startsWith('#builder')) {
      const match = rawHash.match(/id=([^&]+)/);
      if (match) {
        setEditingFormId(match[1]);
      } else if (!hash.includes('id=')) {
        setEditingFormId(null);
      }
      setCurrentTab('builder');
    } else if (hash === '#settings') setCurrentTab('settings');
    else if (hash === '#helpdesk' && stayUniversal) setCurrentTab('helpdesk');
    else if (hash === '#email' || hash.startsWith('#email')) setCurrentTab('email');
    else if (hash === '#responses' || hash.startsWith('#responses')) setCurrentTab('responses');
    else if (hash === '#forms' || hash.startsWith('#forms')) setCurrentTab('forms');
    else if (hash === '#bulk') setCurrentTab('bulk');
    else if (hash === '#checkin') setCurrentTab('checkin');
    else if (hash === '#users' && stayUniversal) setCurrentTab('users');
    else setCurrentTab('overview');
  };

  // Initial connection check, Server Admin Session verification & Auth listener
  useEffect(() => {
    scrubLegacyCredentialStorage();
    testConnection();

    // Check server-issued HttpOnly admin session on startup
    (async () => {
      try {
        const headers: Record<string, string> = {};
        const memToken = getAdminMemoryToken();
        if (memToken) headers['x-admin-token'] = memToken;
        const res = await fetch('/api/admin/session', { headers, credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          if (data?.authenticated) {
            updateAdminUnlocked(true);
            if (isUniversalAdminRef.current) {
              setShowAdminLockModal(false);
              setCurrentRole('super_admin');
              dbService.restoreWorshipEncounterData().catch(() => {});
              dbService.syncWorkspaceSnapshot().catch(() => {});
            }
          } else {
            updateAdminUnlocked(false);
          }
        }
      } catch {
        updateAdminUnlocked(false);
      } finally {
        setAdminSessionChecked(true);
      }
    })();

    // Complete Google redirect sign-in if returning from redirect flow (and restore lost hash route)
    const pendingOAuthRoute = consumePendingOAuthRoute();
    if (pendingOAuthRoute === 'admin' && !isUniversalAdminRef.current) {
      updateUniversalAdminRoute(true);
      window.location.hash = 'admin';
    } else if (pendingOAuthRoute === 'signin' || pendingOAuthRoute === 'signup') {
      setUnauthView(pendingOAuthRoute);
    }

    const redirectAuth = getSameOriginRedirectAuth();
    const resolveRedirectResults = async () => {
      let redirRes = await getRedirectResult(auth).catch(() => null);
      if (!redirRes && redirectAuth !== auth) {
        const sameOriginRes = await getRedirectResult(redirectAuth).catch(() => null);
        if (sameOriginRes?.user) {
          const cred = GoogleAuthProvider.credentialFromResult(sameOriginRes);
          if (cred) {
            redirRes = await signInWithCredential(auth, cred).catch(() => sameOriginRes);
          } else {
            redirRes = sameOriginRes;
          }
        }
      }
      return redirRes;
    };

    resolveRedirectResults()
      .then(async (redirRes) => {
        if (redirRes?.user) {
          await dbService.syncUserProfile(redirRes.user, redirRes.user.displayName || undefined, {
            provider: 'google',
            isLoginEvent: true,
          });
          if (
            (isUniversalAdminRef.current || pendingOAuthRoute === 'admin') &&
            (redirRes.user.email || '').toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase()
          ) {
            try {
              const idToken = await redirRes.user.getIdToken();
              const res = await fetch('/api/admin/login-google', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${idToken}`,
                  'X-Requested-With': 'EventForm-Client',
                },
                credentials: 'include',
                body: JSON.stringify({ idToken }),
              });
              const data = await res.json();
              if (res.ok && data?.success && data?.adminToken) {
                setAdminMemoryToken(data.adminToken);
                updateUniversalAdminRoute(true);
                updateAdminUnlocked(true);
                setShowAdminLockModal(false);
                setCurrentRole('super_admin');
                dbService.restoreWorshipEncounterData().catch(() => {});
                dbService.syncWorkspaceSnapshot().catch(() => {});
                showToast('Universal Administrator verified with Google.', 'success');
              }
            } catch {
              showToast('Could not complete Universal Admin Google verification.', 'error');
            }
          } else {
            showToast('Signed in with Google successfully!', 'success');
          }
        }
      })
      .catch((err) => {
        const msg = String(err?.code || err?.message || '');
        if (msg && !/null|no-auth-event/i.test(msg)) {
          showToast('Google sign-in redirect did not complete. Please try again.', 'error');
        }
      });

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setAuthUser(user);
        try {
          const profile = await dbService.syncUserProfile(user);
          setUserProfile(profile);
          dbService.syncWorkspaceSnapshot(user.uid).catch(() => {});
        } catch {
          setUserProfile({
            uid: user.uid,
            email: user.email || '',
            displayName: user.displayName || user.email?.split('@')[0] || 'Workspace User',
            status: 'active',
            role: 'user',
            createdAt: new Date().toISOString(),
          });
        }
      } else {
        // Check HttpOnly server session cookie for email/password accounts
        let restoredUser: UserAccount | null = null;
        try {
          const res = await fetch('/api/auth/session', { credentials: 'include' });
          if (res.ok) {
            const data = await res.json();
            if (data?.authenticated && data.user) {
              if (data.userToken) {
                setUserMemoryToken(data.userToken);
              }
              restoredUser = data.user as UserAccount;
            }
          }
        } catch {
          // ignore
        }

        if (restoredUser && restoredUser.uid) {
          setAuthUser({
            uid: restoredUser.uid,
            email: restoredUser.email,
            displayName: restoredUser.displayName || restoredUser.email.split('@')[0],
          } as any);
          setUserProfile(restoredUser);
          dbService.syncWorkspaceSnapshot(restoredUser.uid).catch(() => {});
        } else {
          setAuthUser(null);
          setUserProfile(null);
        }
      }
      setAuthReady(true);
    });

    return () => unsubAuth();
  }, []);

  // Subscribe to real-time user account status updates (suspension enforcement)
  useEffect(() => {
    if (!authUser) return;
    const unsubProfile = dbService.subscribeUserProfile(authUser.uid, (profile) => {
      if (profile) {
        setUserProfile(profile);
      }
    });
    return () => unsubProfile();
  }, [authUser?.uid]);

  // URL listener
  useEffect(() => {
    checkUrlRouting();
    window.addEventListener('hashchange', checkUrlRouting);
    window.addEventListener('popstate', checkUrlRouting);
    return () => {
      window.removeEventListener('hashchange', checkUrlRouting);
      window.removeEventListener('popstate', checkUrlRouting);
    };
  }, []);

  // Real Website Visit Tracking (no demo/mock traffic)
  useEffect(() => {
    if (isUniversalAdminRoute && !adminSessionChecked) return;
    if (!isUniversalAdminRoute && !publicFormSlug && !publicHelpDeskSlug && !isPortalRoute && !authReady) return;

    let routeType: WebsiteVisitEntry['routeType'] = 'home';
    let pathStr = window.location.pathname + (window.location.hash || '');
    let eventSlug: string | undefined;

    if (publicHelpDeskSlug) {
      routeType = 'helpdesk';
      eventSlug = publicHelpDeskSlug;
    } else if (publicFormSlug) {
      routeType = 'public_form';
      eventSlug = publicFormSlug;
    } else if (isPortalRoute) {
      routeType = 'portal';
    } else if (isUniversalAdminRoute) {
      routeType = 'admin';
    } else if (authUser) {
      routeType = 'dashboard';
      pathStr = `/dashboard#${currentTab}`;
    } else if (unauthView === 'signin' || unauthView === 'signup') {
      routeType = 'auth';
      pathStr = `/#${unauthView}`;
    } else {
      routeType = 'home';
      pathStr = '/';
    }

    dbService.recordWebsiteVisit({ path: pathStr, routeType, eventSlug });
  }, [
    publicHelpDeskSlug,
    publicFormSlug,
    isPortalRoute,
    isUniversalAdminRoute,
    isAdminUnlocked,
    adminSessionChecked,
    currentTab,
    unauthView,
    authUser?.uid,
    authReady,
  ]);

  const isUniversalAdmin = isUniversalAdminRoute && isAdminUnlocked;
  const workspaceOwnerId = isUniversalAdmin ? undefined : authUser?.uid;
  const workspaceOwnerEmail = isUniversalAdmin
    ? UNIVERSAL_ADMIN_EMAIL
    : authUser?.email || '';

  const effectiveSiteSettings: SiteSettings = isUniversalAdmin
    ? siteSettings
    : {
        ...siteSettings,
        siteName: DEFAULT_SITE_SETTINGS.siteName,
        siteTagline: DEFAULT_SITE_SETTINGS.siteTagline,
        footerText: DEFAULT_SITE_SETTINGS.footerText,
      };

  const hasUserLockPin = Boolean(
    !isUniversalAdmin && authUser && userProfile?.lockEnabled && userProfile?.lockPinHash
  );

  const isDashboardAuthorized =
    !publicFormSlug &&
    !publicHelpDeskSlug &&
    (isUniversalAdmin || (authReady && !!authUser && userProfile?.status !== 'suspended'));

  // Evaluate initial/profile lock state and inactivity auto-lock timer
  useEffect(() => {
    if (!hasUserLockPin || !authUser?.uid || publicFormSlug || publicHelpDeskSlug) {
      setIsWorkspaceLocked(false);
      return;
    }

    const uid = authUser.uid;
    const autoMinutes = Number(userProfile?.lockAutoMinutes || 0);

    if (getUserWorkspaceLockedFlag(uid)) {
      setIsWorkspaceLocked(true);
      return;
    }

    if (autoMinutes > 0) {
      const elapsed = Date.now() - getUserWorkspaceLastActivity(uid);
      if (elapsed >= autoMinutes * 60_000) {
        setUserWorkspaceLockedFlag(uid, true);
        setIsWorkspaceLocked(true);
        return;
      }
    }

    touchUserWorkspaceActivity(uid);
  }, [
    hasUserLockPin,
    authUser?.uid,
    userProfile?.lockAutoMinutes,
    publicFormSlug,
    publicHelpDeskSlug,
  ]);

  useEffect(() => {
    if (!hasUserLockPin || !authUser?.uid || isWorkspaceLocked || publicFormSlug || publicHelpDeskSlug) {
      return;
    }

    const uid = authUser.uid;
    const autoMinutes = Number(userProfile?.lockAutoMinutes || 0);
    let lastRecorded = 0;

    const recordActivity = () => {
      const now = Date.now();
      if (now - lastRecorded > 3000) {
        lastRecorded = now;
        touchUserWorkspaceActivity(uid);
      }
    };

    const events: (keyof WindowEventMap)[] = [
      'mousemove',
      'keydown',
      'pointerdown',
      'touchstart',
      'scroll',
    ];
    events.forEach((ev) => window.addEventListener(ev, recordActivity, { passive: true }));

    let intervalId: ReturnType<typeof setInterval> | null = null;
    if (autoMinutes > 0) {
      intervalId = setInterval(() => {
        if (Date.now() - getUserWorkspaceLastActivity(uid) >= autoMinutes * 60_000) {
          setUserWorkspaceLockedFlag(uid, true);
          setIsWorkspaceLocked(true);
        }
      }, 10_000);
    }

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, recordActivity));
      if (intervalId) clearInterval(intervalId);
    };
  }, [
    hasUserLockPin,
    authUser?.uid,
    isWorkspaceLocked,
    userProfile?.lockAutoMinutes,
    publicFormSlug,
    publicHelpDeskSlug,
  ]);

  // Scoped Firestore listeners for active workspace / Universal Admin
  useEffect(() => {
    if (!isDashboardAuthorized) return;

    const unsubForms = dbService.subscribeForms((forms) => {
      setFormsList(forms.map((f) => ({ id: f.id, slug: f.slug, title: f.title })));
    }, workspaceOwnerId);

    const unsubSettings = dbService.subscribeSiteSettings((settings) => {
      setSiteSettings(settings);
      const docSiteName = isUniversalAdmin ? settings.siteName : DEFAULT_SITE_SETTINGS.siteName;
      const docTagline = isUniversalAdmin ? settings.siteTagline : DEFAULT_SITE_SETTINGS.siteTagline;
      document.title = `${docSiteName} – ${docTagline}`;
    }, workspaceOwnerId);

    return () => {
      unsubForms();
      unsubSettings();
    };
  }, [isDashboardAuthorized, workspaceOwnerId, isUniversalAdmin]);

  const handleOpenPublicLink = (slug: string) => {
    window.location.hash = `f=${slug}`;
    setPublicFormSlug(slug);
    setParentCode(null);
    setIsNotFound(false);
  };

  const handleEditForm = (formId: string) => {
    setEditingFormId(formId);
    sessionStorage.setItem('eventform_editing_form_id', formId);
    window.location.hash = `builder&id=${formId}`;
    setCurrentTab('builder');
  };

  const handleCreateNewForm = () => {
    setEditingFormId(null);
    sessionStorage.removeItem('eventform_editing_form_id');
    window.location.hash = 'builder';
    setCurrentTab('builder');
  };

  const handleViewResponsesForForm = (formId: string) => {
    setFilterResponseFormId(formId);
    setCurrentTab('responses');
    window.location.hash = 'responses';
  };

  const handleSendReminderForForm = (
    formId: string,
    template?: 'reminder_2days' | 'reminder_1day' | 'reminder_dday'
  ) => {
    setEmailInitialFormId(formId);
    setEmailInitialTemplate(template || 'reminder_2days');
    setCurrentTab('email');
    window.location.hash = `email?form=${encodeURIComponent(formId)}&template=${template || 'reminder_2days'}`;
  };

  const handleSaveSiteSettings = (newSettings: SiteSettings) => {
    const applied = isUniversalAdmin
      ? newSettings
      : {
          ...newSettings,
          siteName: DEFAULT_SITE_SETTINGS.siteName,
          siteTagline: DEFAULT_SITE_SETTINGS.siteTagline,
          footerText: DEFAULT_SITE_SETTINGS.footerText,
        };
    setSiteSettings(applied);
    document.title = `${applied.siteName} – ${applied.siteTagline}`;
  };

  const handleRoleChange = (role: UserRole) => {
    if (role === 'super_admin' || role === 'admin') {
      if (isUniversalAdminRoute || role === 'super_admin') {
        updateUniversalAdminRoute(true);
        window.location.hash = 'admin';
        if (!isAdminUnlockedRef.current) {
          setShowAdminLockModal(true);
          return;
        }
        setCurrentRole('super_admin');
        setCurrentTab('overview');
      } else {
        setCurrentRole('admin');
        setCurrentTab('overview');
        window.location.hash = 'overview';
      }
    } else if (role === 'agent') {
      setCurrentRole('agent');
      setCurrentTab('bulk');
      window.location.hash = 'agent';
    } else if (role === 'event_officer') {
      setCurrentRole('event_officer');
      setCurrentTab('forms');
      window.location.hash = 'eventofficer';
    } else if (role === 'checkin_officer') {
      setCurrentRole('checkin_officer');
      setCurrentTab('checkin');
      window.location.hash = 'checkiofficer';
    }
  };

  const handleLockAdmin = () => {
    setAdminMemoryToken(null);
    updateAdminUnlocked(false);
    fetch('/api/admin/logout', {
      method: 'POST',
      headers: { 'X-Requested-With': 'EventForm-Client' },
      credentials: 'include',
    }).catch(() => {});
    window.location.hash = 'admin';
    setShowAdminLockModal(true);
    showToast('Universal Administrator session locked', 'info');
  };

  const handleAdminUnlockSuccess = () => {
    updateUniversalAdminRoute(true);
    updateAdminUnlocked(true);
    setShowAdminLockModal(false);
    setCurrentRole('super_admin');
    dbService.restoreWorshipEncounterData().catch(() => {});
    dbService.syncWorkspaceSnapshot().catch(() => {});
    if (window.location.hash.toLowerCase() === '#users') {
      setCurrentTab('users');
    } else {
      setCurrentTab('overview');
    }
    setIsNotFound(false);
  };

  const handleCancelToRole = (role: string) => {
    setShowAdminLockModal(false);
    if (role === 'user_portal') {
      updateUniversalAdminRoute(false);
      setAdminMemoryToken(null);
      updateAdminUnlocked(false);
      fetch('/api/admin/logout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'EventForm-Client' },
        credentials: 'include',
      }).catch(() => {});
      if (window.location.pathname.toLowerCase() === '/admin') {
        window.history.replaceState({}, '', '/');
      }
      window.location.hash = '';
      setCurrentRole('admin');
      return;
    }
    handleRoleChange(role as UserRole);
  };

  const handleLockWorkspace = () => {
    if (!authUser?.uid || !userProfile?.lockEnabled || !userProfile?.lockPinHash) return;
    setUserWorkspaceLockedFlag(authUser.uid, true);
    setIsWorkspaceLocked(true);
    showToast('Workspace locked with your security PIN', 'info');
  };

  const handleUnlockWorkspace = () => {
    setUserWorkspaceLockedFlag(authUser?.uid, false);
    setIsWorkspaceLocked(false);
  };

  const handleSignOut = async () => {
    try {
      const uid = authUser?.uid;
      await fetch('/api/auth/signout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'EventForm-Client' },
        credentials: 'include',
      }).catch(() => {});
      await signOut(auth).catch(() => {});
      setUserMemoryToken(null);
      dbService.clearClientSessionCaches();
      setUserWorkspaceLockedFlag(uid, false);
      setIsWorkspaceLocked(false);
      sessionStorage.removeItem('eventform_editing_form_id');
      setAuthUser(null);
      setUserProfile(null);
      setFormsList([]);
      setEditingFormId(null);
      setUnauthView('home');
      window.location.hash = '';
      showToast('Signed out of your Forgex Network workspace', 'info');
    } catch {
      showToast('Failed to sign out cleanly', 'error');
    }
  };

  const navigateUnauthView = (nextView: UnauthView) => {
    setUnauthView(nextView);
    window.location.hash = nextView === 'home' ? '' : nextView;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLinkUniversalGoogle = async () => {
    const outcome = await signInWithGoogleSmart({
      route: 'admin',
      loginHint: UNIVERSAL_ADMIN_EMAIL,
    });
    if (outcome.status === 'success') {
      if (outcome.user.email?.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase()) {
        showToast('Administrator Google account linked successfully!', 'success');
      } else {
        showToast(`Signed in as ${outcome.user.email}.`, 'info');
      }
    } else if (outcome.status === 'needs_top_window' || outcome.status === 'error') {
      showToast(outcome.message, 'error');
    }
  };

  // =========================================================================
  // 0. PUBLIC ROUTES (STRICTLY ISOLATED - NO ADMIN CHROME OR SIDEBAR)
  // =========================================================================

  if (publicHelpDeskSlug) {
    return <PublicHelpDesk slugOrId={publicHelpDeskSlug} />;
  }

  if (publicFormSlug) {
    return <PublicForm slugOrId={publicFormSlug} parentCode={parentCode} />;
  }

  if (isPortalRoute) {
    return (
      <RegistrationPortal
        onBackToHome={() => {
          setIsPortalRoute(false);
          if (window.location.pathname.toLowerCase() === '/portal') {
            window.history.replaceState({}, '', '/');
          }
          window.location.hash = '';
        }}
      />
    );
  }

  if (isNotFound) {
    return (
      <div className="relative min-h-screen">
        <NotFoundPage />
        {showAdminLockModal && (
          <AdminAppLockModal
            isOpen={showAdminLockModal}
            onSuccess={handleAdminUnlockSuccess}
            onCancelToRole={handleCancelToRole}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // 1. UNIVERSAL ADMIN GATEWAY (/admin or #admin or #users)
  // =========================================================================
  if (isUniversalAdminRoute && !adminSessionChecked) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6">
        <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-xs font-bold text-slate-300">Verifying security session...</p>
      </div>
    );
  }

  if (isUniversalAdminRoute && !isAdminUnlocked) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
        <AdminAppLockModal
          isOpen={true}
          onSuccess={handleAdminUnlockSuccess}
          onCancelToRole={handleCancelToRole}
        />
      </div>
    );
  }

  // =========================================================================
  // 2. NORMAL APPLICATION URL ("/") ACCOUNT AUTH & SUSPENSION GATE
  // =========================================================================
  if (!isUniversalAdminRoute) {
    if (!authReady) {
      return (
        <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6">
          <div className="w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-sm font-bold text-slate-200">Loading EventForm Workspace...</p>
          <p className="text-xs text-slate-400 mt-1">Powered by Forgex Network</p>
        </div>
      );
    }

    if (!authUser) {
      return (
        <MotionConfig reducedMotion="user">
          <div className="min-h-screen bg-[#070B14]">
            <AnimatePresence mode="wait">
              {unauthView === 'home' ? (
                <motion.div
                  key="home-page"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
                >
                  <HomePage
                    onSignIn={() => navigateUnauthView('signin')}
                    onCreateAccount={() => navigateUnauthView('signup')}
                    onOpenPortal={() => {
                      setIsPortalRoute(true);
                      window.location.hash = 'portal';
                    }}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="auth-screen"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
                >
                  <AuthScreen
                    initialMode={unauthView}
                    onBackToHome={() => navigateUnauthView('home')}
                    onSuccess={async (signedInUser) => {
                      if (signedInUser && !auth.currentUser) {
                        setAuthUser({
                          uid: signedInUser.uid,
                          email: signedInUser.email || '',
                          displayName: signedInUser.displayName || 'Workspace User',
                        } as any);
                        setAuthReady(true);
                        try {
                          const profile = await dbService.syncUserProfile(signedInUser);
                          setUserProfile(profile);
                          dbService.syncWorkspaceSnapshot(signedInUser.uid).catch(() => {});
                        } catch {
                          setUserProfile({
                            uid: signedInUser.uid,
                            email: signedInUser.email || '',
                            displayName: signedInUser.displayName || 'Workspace User',
                            status: 'active',
                            role: 'user',
                            createdAt: new Date().toISOString(),
                          });
                        }
                      }
                      setCurrentRole('admin');
                      setCurrentTab('overview');
                    }}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </MotionConfig>
      );
    }

    if (userProfile?.status === 'suspended') {
      return (
        <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-4 sm:p-6">
          <div className="max-w-md w-full bg-slate-900 border border-rose-500/40 rounded-3xl p-8 text-center shadow-2xl space-y-5">
            <div className="w-16 h-16 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <span className="inline-block px-3 py-1 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-black uppercase tracking-wider">
                Account Suspended
              </span>
              <h1 className="text-2xl font-black text-white">Workspace Access Restricted</h1>
              <p className="text-xs text-slate-400 leading-relaxed">
                Your account (<strong className="text-slate-200">{authUser.email}</strong>) has been suspended by a Universal Administrator on Forgex Network. You cannot access your event dashboard while suspended.
              </p>
            </div>
            <button
              onClick={handleSignOut}
              className="w-full py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out & Return to Login</span>
            </button>
            <p className="text-[11px] text-slate-500">Powered by Forgex Network</p>
          </div>
        </div>
      );
    }
  }

  // =========================================================================
  // 3. DASHBOARD VIEW (Universal Admin OR Scoped User Workspace)
  // =========================================================================
  const isRoleRestricted = currentRole !== 'super_admin' && currentRole !== 'admin';
  const needsUniversalCloudSync =
    isUniversalAdmin &&
    (!authUser || authUser.email?.toLowerCase() !== UNIVERSAL_ADMIN_EMAIL.toLowerCase());

  return (
    <div className="min-h-screen bg-slate-50 text-gray-900 flex flex-col font-sans">
      {showAdminLockModal && (
        <AdminAppLockModal
          isOpen={showAdminLockModal}
          onSuccess={handleAdminUnlockSuccess}
          onCancelToRole={handleCancelToRole}
        />
      )}

      {!isUniversalAdmin && isWorkspaceLocked && authUser && userProfile?.lockPinHash && (
        <UserWorkspaceLockModal
          isOpen={true}
          uid={authUser.uid}
          userEmail={authUser.email || workspaceOwnerEmail}
          userDisplayName={userProfile.displayName}
          pinHash={userProfile.lockPinHash}
          lockAutoMinutes={userProfile.lockAutoMinutes}
          onUnlock={handleUnlockWorkspace}
          onSignOut={handleSignOut}
        />
      )}

      <Navbar
        activeTab={currentTab}
        onTabChange={(tab) => {
          if ((tab === 'users' || tab === 'helpdesk') && !isUniversalAdmin) {
            setCurrentTab('overview');
            window.location.hash = 'overview';
            return;
          }
          if (tab === 'builder' && currentTab !== 'builder') {
            setEditingFormId(null);
            sessionStorage.removeItem('eventform_editing_form_id');
          }
          setCurrentTab(tab);
          window.location.hash = tab === 'overview' ? (isUniversalAdmin ? 'admin' : 'overview') : tab;
        }}
        currentRole={currentRole}
        onRoleChange={handleRoleChange}
        userEmail={workspaceOwnerEmail}
        userDisplayName={userProfile?.displayName || authUser?.displayName || undefined}
        onOpenPublicLink={handleOpenPublicLink}
        forms={formsList}
        siteSettings={effectiveSiteSettings}
        isUniversalAdmin={isUniversalAdmin}
        isAdminLocked={!isAdminUnlocked}
        onLockAdmin={handleLockAdmin}
        onRequestAdminUnlock={() => {
          updateUniversalAdminRoute(true);
          window.location.hash = 'admin';
          setShowAdminLockModal(true);
        }}
        hasUserLockPin={hasUserLockPin}
        onLockWorkspace={handleLockWorkspace}
        onSignOut={handleSignOut}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 pb-12">
        {needsUniversalCloudSync && (
          <div className="mb-6 bg-indigo-950 text-white rounded-2xl p-4 border border-indigo-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
            <div className="flex items-start sm:items-center gap-3">
              <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <div className="text-xs leading-relaxed">
                <strong className="font-bold text-white">Cloud Sync Recommended:</strong>{' '}
                <span className="text-indigo-200">
                  Link your verified administrator Google session to enable live cross-workspace inspection and deletion.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLinkUniversalGoogle}
              className="px-4 py-2 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black rounded-xl text-xs transition shrink-0 cursor-pointer"
            >
              Link Google Cloud Session
            </button>
          </div>
        )}

        <ErrorBoundary>
          {currentRole === 'agent' && (
            <>
              {currentTab === 'responses' ? (
                <ResponsesManager
                  initialFormId={filterResponseFormId}
                  currentRole={currentRole}
                  ownerId={workspaceOwnerId}
                />
              ) : (
                <BulkRegistration
                  currentAgentName={userProfile?.displayName || 'Registration Agent'}
                  currentAgentId={workspaceOwnerId || 'agent-1'}
                  ownerId={workspaceOwnerId}
                  onViewResponses={handleViewResponsesForForm}
                />
              )}
            </>
          )}

          {currentRole === 'checkin_officer' && (
            <CheckInScanner
              currentOfficerName={userProfile?.displayName || 'Check-In Officer'}
              ownerId={workspaceOwnerId}
            />
          )}

          {currentRole === 'event_officer' && (
            <>
              {currentTab === 'responses' ? (
                <ResponsesManager
                  initialFormId={filterResponseFormId}
                  currentRole={currentRole}
                  ownerId={workspaceOwnerId}
                />
              ) : (
                <FormsList
                  onCreateNew={() => {}}
                  onEditForm={() => {}}
                  onViewResponses={handleViewResponsesForForm}
                  onOpenPublicLink={handleOpenPublicLink}
                  currentRole={currentRole}
                  ownerId={workspaceOwnerId}
                />
              )}
            </>
          )}

          {!isRoleRestricted && (
            <>
              {currentTab === 'overview' && (
                <DashboardOverview
                  onCreateForm={handleCreateNewForm}
                  onNavigateTab={(tab) => {
                    if ((tab === 'users' || tab === 'helpdesk') && !isUniversalAdmin) {
                      setCurrentTab('overview');
                      return;
                    }
                    setCurrentTab(tab);
                    window.location.hash = tab;
                  }}
                  onOpenPublicLink={handleOpenPublicLink}
                  onViewResponses={handleViewResponsesForForm}
                  siteSettings={effectiveSiteSettings}
                  ownerId={workspaceOwnerId}
                  isUniversalAdmin={isUniversalAdmin}
                />
              )}

              {currentTab === 'users' && isUniversalAdmin && (
                <UsersManager onOpenPublicLink={handleOpenPublicLink} />
              )}

              {currentTab === 'forms' && (
                <FormsList
                  onCreateNew={handleCreateNewForm}
                  onEditForm={handleEditForm}
                  onViewResponses={handleViewResponsesForForm}
                  onOpenPublicLink={handleOpenPublicLink}
                  onSendReminder={isUniversalAdmin ? handleSendReminderForForm : undefined}
                  currentRole={currentRole}
                  ownerId={workspaceOwnerId}
                  isUniversalAdmin={isUniversalAdmin}
                />
              )}

              {currentTab === 'builder' && (
                <FormBuilder
                  initialFormId={editingFormId}
                  ownerId={workspaceOwnerId}
                  ownerEmail={workspaceOwnerEmail}
                  onFormSaved={() => {
                    dbService.getForms(workspaceOwnerId).then((forms) => {
                      setFormsList(forms.map((f) => ({ id: f.id, slug: f.slug, title: f.title })));
                    });
                  }}
                  onOpenPublicLink={handleOpenPublicLink}
                />
              )}

              {currentTab === 'responses' && (
                <ResponsesManager
                  initialFormId={filterResponseFormId}
                  currentRole={currentRole}
                  ownerId={workspaceOwnerId}
                />
              )}

              {currentTab === 'bulk' && (
                <BulkRegistration
                  currentAgentName={userProfile?.displayName || (isUniversalAdmin ? 'Admin Agent' : 'Workspace Owner')}
                  currentAgentId={workspaceOwnerId || 'admin-1'}
                  ownerId={workspaceOwnerId}
                  onViewResponses={handleViewResponsesForForm}
                />
              )}

              {currentTab === 'checkin' && (
                <CheckInScanner
                  currentOfficerName={userProfile?.displayName || 'Check-In Officer'}
                  ownerId={workspaceOwnerId}
                />
              )}

              {currentTab === 'helpdesk' && isUniversalAdmin && (
                <HelpDeskAdmin
                  ownerId={workspaceOwnerId}
                  ownerEmail={workspaceOwnerEmail}
                  onOpenPublicHelpDesk={(slug) => {
                    window.location.hash = `helpdesk=${slug}`;
                    setPublicHelpDeskSlug(slug);
                  }}
                />
              )}

              {currentTab === 'email' && (
                <EmailCentre
                  initialFormId={emailInitialFormId}
                  initialTemplate={emailInitialTemplate}
                  ownerId={workspaceOwnerId}
                  ownerEmail={workspaceOwnerEmail}
                  isUniversalAdmin={isUniversalAdmin}
                />
              )}

              {currentTab === 'support' && (
                <SupportPage
                  ownerId={workspaceOwnerId || 'admin-1'}
                  ownerEmail={workspaceOwnerEmail}
                  ownerDisplayName={userProfile?.displayName || ''}
                  isUniversalAdmin={isUniversalAdmin}
                />
              )}

              {currentTab === 'settings' && (
                <SettingsView
                  currentRole={currentRole}
                  onRoleChange={handleRoleChange}
                  currentUserEmail={workspaceOwnerEmail}
                  siteSettings={effectiveSiteSettings}
                  onSaveSiteSettings={handleSaveSiteSettings}
                  ownerId={workspaceOwnerId}
                  isUniversalAdmin={isUniversalAdmin}
                  userProfile={userProfile}
                  onUserProfileUpdated={(updated) => setUserProfile(updated)}
                  onLockWorkspace={handleLockWorkspace}
                />
              )}
            </>
          )}
        </ErrorBoundary>
      </main>

      <footer className="hidden md:block bg-white border-t border-gray-200 py-4 px-6 text-center text-xs text-gray-500">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <div>
            <strong className="text-gray-700">{effectiveSiteSettings.siteName}</strong> • Powered by{' '}
            <strong className="text-indigo-600">Forgex Network</strong>
          </div>
          <div className="flex items-center gap-3 text-gray-400">
            <span>
              Account: <strong className="text-gray-600">{workspaceOwnerEmail}</strong>
            </span>
            <span>•</span>
            <span>
              Mode:{' '}
              <strong className="text-indigo-600 capitalize">
                {isUniversalAdmin ? 'Universal Admin' : currentRole.replace('_', ' ')}
              </strong>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  );
}
