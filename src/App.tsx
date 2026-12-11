import React, { useState, useEffect, Suspense, lazy } from 'react';
import { MotionConfig, AnimatePresence, motion } from 'framer-motion';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { auth, testConnection } from './lib/firebase';
import { isAdminAppLockUnlockedSession, setAdminAppLockUnlockedSession } from './lib/adminLock';
import { UserRole, SiteSettings, UserAccount, WebsiteVisitEntry } from './types';
import {
  dbService,
  DEFAULT_SITE_SETTINGS,
  UNIVERSAL_ADMIN_EMAIL,
  ACCOUNT_NOT_FOUND_MESSAGE,
  REACTIVATION_REQUIRED_MESSAGE,
  getAuthHeaders,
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
import { AnimatedBottomNav } from './components/AnimatedBottomNav';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider, useToast } from './context/ToastContext';
import { ShieldAlert, LogOut, CheckCircle2, Send } from 'lucide-react';
import { HomePage } from './components/HomePage';
import { AuthScreen } from './components/AuthScreen';
import { DashboardOverview } from './components/DashboardOverview';
import { PublicForm } from './components/PublicForm';
import { PublicVolunteerForm } from './components/PublicVolunteerForm';

function isDynamicImportError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('chunkloaderror') ||
    msg.includes('loading chunk')
  );
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  moduleKey: string
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const reloadKey = `ef_chunk_reload_${moduleKey}`;
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const mod = await importer();
        try {
          sessionStorage.removeItem(reloadKey);
        } catch {
          // ignore storage errors
        }
        return mod;
      } catch (err) {
        lastError = err;
        if (!isDynamicImportError(err) || attempt === 2) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
      }
    }

    if (typeof window !== 'undefined' && isDynamicImportError(lastError)) {
      try {
        const lastReload = Number(sessionStorage.getItem(reloadKey) || '0');
        if (!lastReload || Date.now() - lastReload > 15_000) {
          sessionStorage.setItem(reloadKey, String(Date.now()));
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
      } catch {
        // ignore storage errors
      }
    }

    throw lastError;
  });
}
const FormsList = lazyWithRetry(() => import('./components/FormsList').then((m) => ({ default: m.FormsList })), 'FormsList');
const FormBuilder = lazyWithRetry(() => import('./components/FormBuilder').then((m) => ({ default: m.FormBuilder })), 'FormBuilder');
const ResponsesManager = lazyWithRetry(() => import('./components/ResponsesManager').then((m) => ({ default: m.ResponsesManager })), 'ResponsesManager');
const BulkRegistration = lazyWithRetry(() => import('./components/BulkRegistration').then((m) => ({ default: m.BulkRegistration })), 'BulkRegistration');
const CheckInScanner = lazyWithRetry(() => import('./components/CheckInScanner').then((m) => ({ default: m.CheckInScanner })), 'CheckInScanner');
const EmailCentre = lazyWithRetry(() => import('./components/EmailCentre').then((m) => ({ default: m.EmailCentre })), 'EmailCentre');
const SettingsView = lazyWithRetry(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })), 'SettingsView');
const UsersManager = lazyWithRetry(() => import('./components/UsersManager').then((m) => ({ default: m.UsersManager })), 'UsersManager');
const RegistrationPortal = lazyWithRetry(() => import('./components/RegistrationPortal').then((m) => ({ default: m.RegistrationPortal })), 'RegistrationPortal');
const PublicHelpDesk = lazyWithRetry(() => import('./components/PublicHelpDesk').then((m) => ({ default: m.PublicHelpDesk })), 'PublicHelpDesk');
const HelpDeskAdmin = lazyWithRetry(() => import('./components/HelpDeskAdmin').then((m) => ({ default: m.HelpDeskAdmin })), 'HelpDeskAdmin');
const NotFoundPage = lazyWithRetry(() => import('./components/NotFoundPage').then((m) => ({ default: m.NotFoundPage })), 'NotFoundPage');
const SupportPage = lazyWithRetry(() => import('./components/SupportPage').then((m) => ({ default: m.SupportPage })), 'SupportPage');
const UserWorkspaceLockModal = lazyWithRetry(() => import('./components/UserWorkspaceLockModal').then((m) => ({ default: m.UserWorkspaceLockModal })), 'UserWorkspaceLockModal');
const AdminAppLockModal = lazyWithRetry(() => import('./components/AdminAppLockModal').then((m) => ({ default: m.AdminAppLockModal })), 'AdminAppLockModal');
const VolunteerManager = lazyWithRetry(() => import('./components/VolunteerManager').then((m) => ({ default: m.VolunteerManager })), 'VolunteerManager');
const ShortLinksManager = lazyWithRetry(() => import('./components/ShortLinksManager').then((m) => ({ default: m.ShortLinksManager })), 'ShortLinksManager');

function preloadWorkspaceModules(): void {
  if (typeof window === 'undefined') return;
  const prefetch = () => {
    void import('./components/FormsList');
    void import('./components/FormBuilder');
    void import('./components/ResponsesManager');
    void import('./components/BulkRegistration');
    void import('./components/CheckInScanner');
    void import('./components/EmailCentre');
    void import('./components/SettingsView');
    void import('./components/UsersManager');
    void import('./components/VolunteerManager');
    void import('./components/ShortLinksManager');
    void import('./components/SupportPage');
  };
  if ('requestIdleCallback' in window) {
    (window as any).requestIdleCallback(prefetch, { timeout: 2500 });
  } else {
    setTimeout(prefetch, 800);
  }
}

const SESSION_HINT_KEY = 'ef_session_hint';

function readSessionHint(): boolean {
  try {
    return typeof window !== 'undefined' && localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionHint(active: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    if (active) localStorage.setItem(SESSION_HINT_KEY, '1');
    else localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // ignore storage errors
  }
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const RouteFallback: React.FC<{ variant?: 'main' | 'workspace' | 'form' }> = ({ variant = 'workspace' }) => {
  if (variant === 'form') {
    return (
      <div className="min-h-screen bg-[#0A140F] py-12 px-4 font-sans text-[#E8E8E8]">
        <div className="max-w-xl mx-auto text-center space-y-6">
          <div className="inline-flex items-center gap-3 px-5 py-2.5 rounded-2xl bg-[#0F1B15] border border-[#C0FD02]/30 shadow-xl">
            <div className="w-4 h-4 border-2 border-[#C0FD02]/30 border-t-[#C0FD02] rounded-full animate-spin" />
            <span className="font-sans font-black text-xs uppercase tracking-wider text-[#C0FD02]">
              Loading Form Securely...
            </span>
          </div>
          <div className="bg-[#0F1B15] rounded-3xl border border-white/10 p-8 space-y-4">
            <div className="w-24 h-5 rounded-full bg-white/10 animate-pulse mx-auto" />
            <div className="w-3/4 h-8 rounded-xl bg-white/10 animate-pulse mx-auto" />
            <div className="w-full h-4 rounded-lg bg-white/10 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }
  if (variant === 'main') {
    return (
      <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="w-6 h-6 border-2 border-[#C0FD02]/30 border-t-[#C0FD02] rounded-full animate-spin" />
          <span className="font-sans font-black text-sm tracking-tight text-[#E8E8E8]">
            Event<span className="text-[#C0FD02]">Form</span>
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className="min-h-[45vh] bg-transparent text-[#E8E8E8] flex flex-col items-center justify-center p-6 gap-3">
      <div className="w-6 h-6 border-[3px] border-[#C0FD02]/30 border-t-[#C0FD02] rounded-full animate-spin" />
      <p className="font-sans font-black text-xs text-[#E8E8E8]/70 tracking-wider uppercase">
        Loading Workspace...
      </p>
    </div>
  );
};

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

  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deleteConfirmEmailInput, setDeleteConfirmEmailInput] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [accountTerminationBanner, setAccountTerminationBanner] = useState<string | null>(null);
  const [authInitialMode, setAuthInitialMode] = useState<'signin' | 'signup' | 'reactivate' | null>(null);
  const [authPrefillEmail, setAuthPrefillEmail] = useState<string>('');
  const terminationInProgressRef = React.useRef<boolean>(false);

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

  const [publicVolunteerSlug, setPublicVolunteerSlug] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const rawHash = window.location.hash;
    const rawPath = window.location.pathname;
    if (rawHash.startsWith('#v=')) {
      return rawHash.replace('#v=', '').split('&')[0].split('?')[0].trim() || null;
    }
    if (rawPath.startsWith('/v/')) {
      return rawPath.replace('/v/', '').split('/')[0].split('?')[0].trim() || null;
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

  const [shortLinkCode, setShortLinkCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const rawHash = window.location.hash;
    const rawPath = window.location.pathname;
    if (rawHash.startsWith('#s=')) {
      return rawHash.replace('#s=', '').split('&')[0].split('?')[0].trim() || null;
    }
    if (rawPath.startsWith('/s/')) {
      return rawPath.replace('/s/', '').split('/')[0].split('?')[0].trim() || null;
    }
    return null;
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

    // -1. Short Link SPA Fallback (/s/:code or #s=:code)
    if (rawHash.startsWith('#s=')) {
      const code = rawHash.replace('#s=', '').trim().split('&')[0].split('?')[0];
      if (code) {
        setShortLinkCode(code);
        return;
      }
    }
    if (rawPath.startsWith('/s/')) {
      const code = rawPath.replace('/s/', '').trim().split('/')[0].split('?')[0];
      if (code) {
        setShortLinkCode(code);
        return;
      }
    }
    setShortLinkCode(null);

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

    // 1.2 Direct Public Volunteer Form Link
    if (rawHash.startsWith('#v=')) {
      const slug = rawHash.replace('#v=', '').split('&')[0].split('?')[0].trim();
      if (slug) {
        setPublicVolunteerSlug(slug);
        setPublicFormSlug(null);
        setParentCode(null);
        return;
      }
    }
    if (rawPath.startsWith('/v/')) {
      const slug = rawPath.replace('/v/', '').split('/')[0].split('?')[0].trim();
      if (slug) {
        setPublicVolunteerSlug(slug);
        setPublicFormSlug(null);
        setParentCode(null);
        return;
      }
    }

    setPublicFormSlug(null);
    setPublicVolunteerSlug(null);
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
        else if (hash === '#support') setCurrentTab('support');
        else if (hash === '#email' || hash.startsWith('#email')) setCurrentTab('email');
        else if (hash === '#links' || hash.startsWith('#links')) setCurrentTab('links');
        else if (hash === '#responses' || hash.startsWith('#responses')) setCurrentTab('responses');
        else if (hash === '#volunteers' || hash.startsWith('#volunteers')) setCurrentTab('volunteers');
        else if (hash === '#forms' || hash.startsWith('#forms')) setCurrentTab('forms');
        else if (hash === '#bulk') setCurrentTab('bulk');
        else if (hash === '#checkin') setCurrentTab('checkin');
        else if (hash === '#support') setCurrentTab('support');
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
    else if (hash === '#support') setCurrentTab('support');
    else if (hash === '#helpdesk' && stayUniversal) setCurrentTab('helpdesk');
    else if (hash === '#email' || hash.startsWith('#email')) setCurrentTab('email');
    else if (hash === '#links' || hash.startsWith('#links')) setCurrentTab('links');
    else if (hash === '#responses' || hash.startsWith('#responses')) setCurrentTab('responses');
    else if (hash === '#volunteers' || hash.startsWith('#volunteers')) setCurrentTab('volunteers');
    else if (hash === '#forms' || hash.startsWith('#forms')) setCurrentTab('forms');
    else if (hash === '#bulk') setCurrentTab('bulk');
    else if (hash === '#checkin') setCurrentTab('checkin');
    else if (hash === '#users' && stayUniversal) setCurrentTab('users');
    else if (hash === '#support') setCurrentTab('support');
    else setCurrentTab('overview');
  };

  // Initial connection check (deferred), Server Admin Session verification & Auth listener
  useEffect(() => {
    scrubLegacyCredentialStorage();
    const connTimer = setTimeout(() => {
      void testConnection();
    }, 1800);

    // Check server-issued HttpOnly admin session or tab App Lock session on startup
    (async () => {
      try {
        const headers: Record<string, string> = {};
        const memToken = getAdminMemoryToken();
        if (memToken) headers['x-admin-token'] = memToken;
        const res = await fetchWithTimeout('/api/admin/session', { headers, credentials: 'include' }, 2500);
        const rawText = await res.text();
        let data: any = null;
        try {
          data = rawText ? JSON.parse(rawText) : null;
        } catch {
          data = null;
        }

        if (res.ok && data?.authenticated) {
          if (data.adminToken) {
            setAdminMemoryToken(data.adminToken);
          }
          setAdminAppLockUnlockedSession(true);
          updateAdminUnlocked(true);
          if (isUniversalAdminRef.current) {
            setShowAdminLockModal(false);
            setCurrentRole('super_admin');
            dbService.syncTombstonesFromServer(true).then(() => dbService.getAdminOverview()).catch(() => {});
          }
        } else if (res.ok) {
          // Server explicitly reported not authenticated — require App Lock so a real adminToken is issued
          setAdminMemoryToken(null);
          setAdminAppLockUnlockedSession(false);
          updateAdminUnlocked(false);
        } else if (isAdminAppLockUnlockedSession() && getAdminMemoryToken()) {
          updateAdminUnlocked(true);
          if (isUniversalAdminRef.current) {
            setShowAdminLockModal(false);
            setCurrentRole('super_admin');
            dbService.syncTombstonesFromServer(true).then(() => dbService.getAdminOverview()).catch(() => {});
          }
        } else {
          updateAdminUnlocked(false);
        }
      } catch {
        if (isAdminAppLockUnlockedSession() && getAdminMemoryToken()) {
          updateAdminUnlocked(true);
          if (isUniversalAdminRef.current) {
            setShowAdminLockModal(false);
            setCurrentRole('super_admin');
            dbService.syncTombstonesFromServer(true).then(() => dbService.getAdminOverview()).catch(() => {});
          }
        } else {
          updateAdminUnlocked(false);
        }
      } finally {
        setAdminSessionChecked(true);
      }
    })();

    const handleTerminatedRedirect = (params: {
      reason: 'deleted' | 'requires_reactivation' | 'suspended';
      message?: string;
      email?: string;
    }) => {
      if (terminationInProgressRef.current) return;
      terminationInProgressRef.current = true;
      const msg =
        params.message ||
        (params.reason === 'requires_reactivation' ? REACTIVATION_REQUIRED_MESSAGE : ACCOUNT_NOT_FOUND_MESSAGE);
      fetch('/api/auth/signout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'EventForm-Client' },
        credentials: 'include',
      }).catch(() => {});
      signOut(auth).catch(() => {});
      writeSessionHint(false);
      setUserMemoryToken(null);
      dbService.clearClientSessionCaches();
      setIsWorkspaceLocked(false);
      sessionStorage.removeItem('eventform_editing_form_id');
      setAuthUser(null);
      setUserProfile(null);
      setFormsList([]);
      setEditingFormId(null);
      setAccountTerminationBanner(msg);
      setAuthInitialMode(params.reason === 'requires_reactivation' ? 'reactivate' : 'signin');
      setAuthPrefillEmail(params.email || '');
      setUnauthView('signin');
      window.location.hash = 'signin';
      showToast(msg, 'error');
      setTimeout(() => {
        terminationInProgressRef.current = false;
      }, 1500);
    };

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const profile = await dbService.syncUserProfile(user);
          if (profile?.requiresReactivation) {
            await signOut(auth).catch(() => {});
            handleTerminatedRedirect({
              reason: 'requires_reactivation',
              message: REACTIVATION_REQUIRED_MESSAGE,
              email: profile.email || user.email || '',
            });
            setAuthReady(true);
            return;
          }
          writeSessionHint(true);
          setAuthUser(user);
          setUserProfile(profile);
          dbService.syncWorkspaceSnapshot(user.uid).catch(() => {});
        } catch (syncErr: any) {
          await signOut(auth).catch(() => {});
          if (syncErr?.code === 'auth/account-deleted') {
            handleTerminatedRedirect({
              reason: 'deleted',
              message: syncErr?.message || ACCOUNT_NOT_FOUND_MESSAGE,
              email: user.email || '',
            });
            setAuthReady(true);
            return;
          }
          if (syncErr?.code === 'auth/requires-reactivation') {
            handleTerminatedRedirect({
              reason: 'requires_reactivation',
              message: syncErr?.message || REACTIVATION_REQUIRED_MESSAGE,
              email: syncErr?.email || user.email || '',
            });
            setAuthReady(true);
            return;
          }
          writeSessionHint(false);
          setUserMemoryToken(null);
          dbService.clearClientSessionCaches();
          setAuthUser(null);
          setUserProfile(null);
        }
      } else {
        // Fast-path: only check HttpOnly server session cookie if user previously logged in
        let restoredUser: UserAccount | null = null;
        if (readSessionHint() || unauthView !== 'home') {
          try {
            const headers = await getAuthHeaders();
            const res = await fetchWithTimeout('/api/auth/session', { headers, credentials: 'include' }, 2500);
            if (res.ok) {
              const data = await res.json();
              if (data?.accountDeleted) {
                handleTerminatedRedirect({
                  reason: 'deleted',
                  message: data?.message || ACCOUNT_NOT_FOUND_MESSAGE,
                });
                setAuthReady(true);
                return;
              }
              if (data?.requiresReactivation) {
                handleTerminatedRedirect({
                  reason: 'requires_reactivation',
                  message: data?.message || REACTIVATION_REQUIRED_MESSAGE,
                  email: data?.email || '',
                });
                setAuthReady(true);
                return;
              }
              if (data?.authenticated && data.user) {
                if (data.userToken) {
                  setUserMemoryToken(data.userToken);
                }
                restoredUser = data.user as UserAccount;
              }
            }
          } catch {
            // ignore timeout or offline error
          }
        }

        if (restoredUser && restoredUser.uid) {
          writeSessionHint(true);
          setAuthUser({
            uid: restoredUser.uid,
            email: restoredUser.email,
            displayName: restoredUser.displayName || restoredUser.email.split('@')[0],
          } as any);
          setUserProfile(restoredUser);
          dbService.syncWorkspaceSnapshot(restoredUser.uid).catch(() => {});
        } else {
          writeSessionHint(false);
          setAuthUser(null);
          setUserProfile(null);
        }
      }
      setAuthReady(true);
    });

    return () => {
      clearTimeout(connTimer);
      unsubAuth();
    };
  }, []);

  // Preload workspace modules in background once authenticated or admin unlocked
  useEffect(() => {
    if (authUser || (isUniversalAdminRoute && isAdminUnlocked)) {
      preloadWorkspaceModules();
    }
  }, [authUser?.uid, isUniversalAdminRoute, isAdminUnlocked]);

  const terminateUserSession = React.useCallback(
    (params: { reason: 'deleted' | 'requires_reactivation' | 'suspended'; message?: string; email?: string }) => {
      if (terminationInProgressRef.current) return;
      terminationInProgressRef.current = true;
      const msg =
        params.message ||
        (params.reason === 'requires_reactivation' ? REACTIVATION_REQUIRED_MESSAGE : ACCOUNT_NOT_FOUND_MESSAGE);
      const uid = authUser?.uid;
      fetch('/api/auth/signout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'EventForm-Client' },
        credentials: 'include',
      }).catch(() => {});
      signOut(auth).catch(() => {});
      writeSessionHint(false);
      setUserMemoryToken(null);
      dbService.clearClientSessionCaches();
      setUserWorkspaceLockedFlag(uid, false);
      setIsWorkspaceLocked(false);
      sessionStorage.removeItem('eventform_editing_form_id');
      setAuthUser(null);
      setUserProfile(null);
      setFormsList([]);
      setEditingFormId(null);
      setAccountTerminationBanner(msg);
      setAuthInitialMode(params.reason === 'requires_reactivation' ? 'reactivate' : 'signin');
      setAuthPrefillEmail(params.email || authUser?.email || '');
      setUnauthView('signin');
      window.location.hash = 'signin';
      showToast(msg, 'error');
      setTimeout(() => {
        terminationInProgressRef.current = false;
      }, 1500);
    },
    [authUser?.uid, authUser?.email, showToast]
  );

  // Listen for immediate termination events from API calls + periodic/focus backend session verification
  useEffect(() => {
    const handleTermEvent = (ev: Event) => {
      const detail = (ev as CustomEvent).detail || {};
      terminateUserSession({
        reason: detail.reason || 'deleted',
        message: detail.message || ACCOUNT_NOT_FOUND_MESSAGE,
        email: detail.email,
      });
    };
    window.addEventListener('ef-account-terminated', handleTermEvent);
    return () => {
      window.removeEventListener('ef-account-terminated', handleTermEvent);
    };
  }, [terminateUserSession]);

  // Subscribe to real-time user account status updates (deletion, reactivation, suspension enforcement)
  useEffect(() => {
    if (!authUser || (isUniversalAdminRoute && isAdminUnlocked)) return;
    const unsubProfile = dbService.subscribeUserProfile(
      authUser.uid,
      (profile) => {
        if (profile) {
          if (profile.requiresReactivation) {
            terminateUserSession({
              reason: 'requires_reactivation',
              message: REACTIVATION_REQUIRED_MESSAGE,
              email: profile.email || authUser.email || '',
            });
            return;
          }
          setUserProfile(profile);
        }
      },
      (termInfo) => {
        terminateUserSession({
          reason: termInfo.reason,
          message: termInfo.message,
          email: termInfo.email || authUser.email || '',
        });
      }
    );

    const verifyActiveBackendSession = async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetchWithTimeout('/api/auth/session', { headers, credentials: 'include' }, 3000);
        if (res.status === 403) {
          const data = await res.json().catch(() => ({}));
          terminateUserSession({
            reason: data?.requiresReactivation ? 'requires_reactivation' : 'deleted',
            message: data?.message || ACCOUNT_NOT_FOUND_MESSAGE,
            email: data?.email || authUser.email || '',
          });
          return;
        }
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.accountDeleted) {
            terminateUserSession({
              reason: 'deleted',
              message: data?.message || ACCOUNT_NOT_FOUND_MESSAGE,
              email: authUser.email || '',
            });
          } else if (data?.requiresReactivation) {
            terminateUserSession({
              reason: 'requires_reactivation',
              message: data?.message || REACTIVATION_REQUIRED_MESSAGE,
              email: data?.email || authUser.email || '',
            });
          } else if (data?.suspended) {
            setUserProfile((prev) => (prev ? { ...prev, status: 'suspended' } : prev));
          } else if (data?.authenticated && data.userToken && !auth.currentUser) {
            setUserMemoryToken(data.userToken);
          }
        }
      } catch {
        // non-blocking network check
      }
    };

    verifyActiveBackendSession();
    const pollId = setInterval(verifyActiveBackendSession, 8000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        verifyActiveBackendSession();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      unsubProfile();
      clearInterval(pollId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [authUser?.uid, isUniversalAdminRoute, isAdminUnlocked, terminateUserSession]);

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
    if (!isUniversalAdminRoute && !publicFormSlug && !publicVolunteerSlug && !publicHelpDeskSlug && !isPortalRoute && !authReady) return;

    let routeType: WebsiteVisitEntry['routeType'] = 'home';
    let pathStr = window.location.pathname + (window.location.hash || '');
    let eventSlug: string | undefined;

    if (publicHelpDeskSlug) {
      routeType = 'helpdesk';
      eventSlug = publicHelpDeskSlug;
    } else if (publicVolunteerSlug) {
      routeType = 'volunteer_form';
      eventSlug = publicVolunteerSlug;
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
    publicVolunteerSlug,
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
    !publicVolunteerSlug &&
    !publicHelpDeskSlug &&
    (isUniversalAdmin || (authReady && !!authUser && userProfile?.status !== 'suspended'));

  // Evaluate initial/profile lock state and inactivity auto-lock timer
  useEffect(() => {
    if (!hasUserLockPin || !authUser?.uid || publicFormSlug || publicVolunteerSlug || publicHelpDeskSlug) {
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
    publicVolunteerSlug,
    publicHelpDeskSlug,
  ]);

  useEffect(() => {
    if (!hasUserLockPin || !authUser?.uid || isWorkspaceLocked || publicFormSlug || publicVolunteerSlug || publicHelpDeskSlug) {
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
    publicVolunteerSlug,
    publicHelpDeskSlug,
  ]);

  // Scoped Firestore listeners for active workspace / Universal Admin
  useEffect(() => {
    if (!isDashboardAuthorized) return;

    // Warm server SMTP cache from Firestore on dashboard boot so fresh deployments have credentials ready
    dbService.getSMTPSettings(isUniversalAdmin ? 'admin-1' : workspaceOwnerId).catch(() => {});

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
    setPublicVolunteerSlug(null);
    setParentCode(null);
    setIsNotFound(false);
  };

  const handleOpenPublicVolunteerLink = (slug: string) => {
    window.location.hash = `v=${slug}`;
    setPublicVolunteerSlug(slug);
    setPublicFormSlug(null);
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
    setAdminAppLockUnlockedSession(false);
    updateAdminUnlocked(false);
    fetch('/api/admin/logout', {
      method: 'POST',
      headers: { 'X-Requested-With': 'EventForm-Client' },
      credentials: 'include',
    }).catch(() => {});
    window.location.hash = 'admin';
    setShowAdminLockModal(true);
    showToast('Universal Administrator App Lock enabled', 'info');
  };

  const handleAdminUnlockSuccess = () => {
    setAdminAppLockUnlockedSession(true);
    updateUniversalAdminRoute(true);
    updateAdminUnlocked(true);
    setShowAdminLockModal(false);
    setCurrentRole('super_admin');
    dbService.syncTombstonesFromServer(true).then(() => dbService.getAdminOverview()).catch(() => {});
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
      setAdminAppLockUnlockedSession(false);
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
      writeSessionHint(false);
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
    setAccountTerminationBanner(null);
    setAuthInitialMode(null);
    setAuthPrefillEmail('');
    setUnauthView(nextView);
    window.location.hash = nextView === 'home' ? '' : nextView;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // =========================================================================
  // 0. PUBLIC ROUTES (STRICTLY ISOLATED - NO ADMIN CHROME OR SIDEBAR)
  // =========================================================================

  if (shortLinkCode) {
    return (
      <ShortLinkRedirectView
        code={shortLinkCode}
        onResolvedInternal={(hashFragment) => {
          setShortLinkCode(null);
          if (window.location.pathname.startsWith('/s/')) {
            window.history.replaceState({}, '', '/');
          }
          window.location.hash = hashFragment.replace(/^#/, '');
          checkUrlRouting();
        }}
        onGoHome={() => {
          setShortLinkCode(null);
          if (window.location.pathname.startsWith('/s/')) {
            window.history.replaceState({}, '', '/');
          }
          window.location.hash = '';
          checkUrlRouting();
        }}
      />
    );
  }

  if (publicHelpDeskSlug) {
    return (
      <Suspense fallback={<RouteFallback variant="form" />}>
        <PublicHelpDesk slugOrId={publicHelpDeskSlug} />
      </Suspense>
    );
  }

  if (publicVolunteerSlug) {
    return (
      <Suspense fallback={<RouteFallback variant="form" />}>
        <PublicVolunteerForm slugOrId={publicVolunteerSlug} />
      </Suspense>
    );
  }

  if (publicFormSlug) {
    return <PublicForm slugOrId={publicFormSlug} parentCode={parentCode} />;
  }

  if (isPortalRoute) {
    return (
      <Suspense fallback={<RouteFallback variant="form" />}>
        <RegistrationPortal
          onBackToHome={() => {
            setIsPortalRoute(false);
            if (window.location.pathname.toLowerCase() === '/portal') {
              window.history.replaceState({}, '', '/');
            }
            window.location.hash = '';
          }}
        />
      </Suspense>
    );
  }

  if (isNotFound) {
    return (
      <Suspense fallback={<RouteFallback />}>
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
      </Suspense>
    );
  }

  // =========================================================================
  // 1. UNIVERSAL ADMIN GATEWAY (/admin or #admin or #users)
  // =========================================================================
  if (isUniversalAdminRoute && !adminSessionChecked) {
    return (
      <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex flex-col items-center justify-center p-6 gap-3.5">
        <div className="w-7 h-7 border-[3px] border-[#C0FD02]/25 border-t-[#C0FD02] rounded-full animate-spin" />
        <p className="font-display text-xs font-bold text-[#A5B2AC] tracking-wider uppercase">
          Opening Universal Admin...
        </p>
      </div>
    );
  }

  if (isUniversalAdminRoute && !isAdminUnlocked) {
    return (
      <Suspense fallback={<RouteFallback variant="workspace" />}>
        <div className="min-h-screen bg-[#0A140F] flex flex-col items-center justify-center p-4">
          <AdminAppLockModal
            isOpen={true}
            onSuccess={handleAdminUnlockSuccess}
            onCancelToRole={handleCancelToRole}
          />
        </div>
      </Suspense>
    );
  }

  // =========================================================================
  // 2. NORMAL APPLICATION URL ("/") ACCOUNT AUTH & SUSPENSION GATE
  // =========================================================================
  if (!isUniversalAdminRoute) {
    const shouldHoldForSessionCheck = !authReady && (readSessionHint() || unauthView !== 'home');
    if (shouldHoldForSessionCheck) {
      return (
        <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex flex-col items-center justify-center p-6 gap-3.5">
          <div className="w-7 h-7 border-[3px] border-[#C0FD02]/25 border-t-[#C0FD02] rounded-full animate-spin" />
          <p className="font-display text-xs font-bold text-[#A5B2AC] tracking-wider uppercase">
            {unauthView !== 'home' ? 'Opening Account Sign In...' : 'Restoring Dashboard...'}
          </p>
        </div>
      );
    }

    if (!authUser) {
      return (
        <MotionConfig reducedMotion="user">
          <div className="min-h-screen bg-[#0A140F]">
            <Suspense fallback={<RouteFallback variant="main" />}>
              <AnimatePresence mode="wait">
                {unauthView === 'home' ? (
                  <motion.div
                    key="home-page"
                    initial={false}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                    transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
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
                      initialMode={authInitialMode || unauthView}
                      initialEmail={authPrefillEmail}
                      suspendedMessage={accountTerminationBanner}
                      onBackToHome={() => navigateUnauthView('home')}
                      onSuccess={async (signedInUser) => {
                        setAccountTerminationBanner(null);
                        setAuthInitialMode(null);
                        setAuthPrefillEmail('');
                        if (signedInUser && !auth.currentUser) {
                          try {
                            const profile = await dbService.syncUserProfile(signedInUser);
                            writeSessionHint(true);
                            setAuthUser({
                              uid: signedInUser.uid,
                              email: signedInUser.email || '',
                              displayName: signedInUser.displayName || 'Workspace User',
                            } as any);
                            setUserProfile(profile);
                            setAuthReady(true);
                            dbService.syncWorkspaceSnapshot(signedInUser.uid).catch(() => {});
                          } catch (err: any) {
                            if (err?.code === 'auth/account-deleted') {
                              terminateUserSession({
                                reason: 'deleted',
                                message: err?.message || ACCOUNT_NOT_FOUND_MESSAGE,
                                email: signedInUser.email || '',
                              });
                              return;
                            }
                            if (err?.code === 'auth/requires-reactivation') {
                              terminateUserSession({
                                reason: 'requires_reactivation',
                                message: err?.message || REACTIVATION_REQUIRED_MESSAGE,
                                email: err?.email || signedInUser.email || '',
                              });
                              return;
                            }
                            terminateUserSession({
                              reason: 'deleted',
                              message: err?.message || ACCOUNT_NOT_FOUND_MESSAGE,
                              email: signedInUser.email || '',
                            });
                            return;
                          }
                        } else {
                          writeSessionHint(true);
                        }
                        setCurrentRole('admin');
                        setCurrentTab('overview');
                      }}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </Suspense>
          </div>
        </MotionConfig>
      );
    }

    if (userProfile?.status === 'suspended') {
      return <SuspendedWorkspaceView authUser={authUser} userProfile={userProfile} onSignOut={handleSignOut} />;
    }
  }

  // =========================================================================
  // 3. DASHBOARD VIEW (Universal Admin OR Scoped User Workspace)
  // =========================================================================
  const isRoleRestricted = currentRole !== 'super_admin' && currentRole !== 'admin';

  return (
    <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex flex-col font-sans selection:bg-[#C0FD02] selection:text-[#0A140F]">
      <Suspense fallback={null}>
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
      </Suspense>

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
        notificationUid={isUniversalAdmin ? 'admin-1' : workspaceOwnerId || authUser?.uid || workspaceOwnerEmail}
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
        onDeleteAccount={() => {
          setDeleteConfirmEmailInput('');
          setShowDeleteAccountModal(true);
        }}
      />

      {showDeleteAccountModal && !isUniversalAdmin && workspaceOwnerId && workspaceOwnerId !== 'admin-1' && (
        <div className="fixed inset-0 z-[90] bg-[#0A140F]/80 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Confirm Account Deletion">
          <div className="bg-[#0F1B15] border border-red-500/40 rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 text-[#E8E8E8]">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-red-500/15 text-red-400 border border-red-500/30 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-sans font-black text-base text-white">Permanently Delete Account?</h4>
                <p className="text-xs text-[#E8E8E8]/70 mt-1 leading-relaxed">
                  This permanently erases your account (<strong className="text-white">{workspaceOwnerEmail}</strong>), published forms, attendee records, and SMTP credentials.
                </p>
              </div>
            </div>
            <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-3 text-[11px] text-red-200">
              To confirm, enter your account email address: <strong className="font-mono select-all text-white">{workspaceOwnerEmail}</strong>
            </div>
            <input
              type="email"
              value={deleteConfirmEmailInput}
              onChange={(e) => setDeleteConfirmEmailInput(e.target.value)}
              placeholder={workspaceOwnerEmail}
              autoFocus
              className="w-full px-4 py-2.5 text-xs bg-[#0A140F] border border-white/15 rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#C0FD02] text-white"
            />
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setShowDeleteAccountModal(false)}
                className="px-4 py-2 bg-white/10 hover:bg-white/15 text-[#E8E8E8] text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingAccount || deleteConfirmEmailInput.trim().toLowerCase() !== workspaceOwnerEmail.trim().toLowerCase()}
                onClick={async () => {
                  if (!workspaceOwnerId) return;
                  setDeletingAccount(true);
                  try {
                    await dbService.deleteOwnAccount({
                      uid: workspaceOwnerId,
                      email: workspaceOwnerEmail,
                      confirmEmail: deleteConfirmEmailInput.trim(),
                    });
                    setShowDeleteAccountModal(false);
                    showToast('Your account and workspace data have been permanently deleted.', 'info');
                    await handleSignOut();
                  } catch (err: any) {
                    showToast(err?.message || 'Could not delete account.', 'error');
                  } finally {
                    setDeletingAccount(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-45 text-white text-xs font-black rounded-xl transition cursor-pointer"
              >
                <span>{deletingAccount ? 'Deleting Account...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 pb-24 md:pb-12">
        <ErrorBoundary>
          <Suspense fallback={<RouteFallback variant="workspace" />}>
          {currentRole === 'agent' && (
            <>
              {currentTab === 'support' ? (
                <SupportPage
                  ownerId={workspaceOwnerId || 'admin-1'}
                  ownerEmail={workspaceOwnerEmail}
                  ownerDisplayName={userProfile?.displayName || ''}
                  isUniversalAdmin={isUniversalAdmin}
                />
              ) : currentTab === 'responses' ? (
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
            <>
              {currentTab === 'support' ? (
                <SupportPage
                  ownerId={workspaceOwnerId || 'admin-1'}
                  ownerEmail={workspaceOwnerEmail}
                  ownerDisplayName={userProfile?.displayName || ''}
                  isUniversalAdmin={isUniversalAdmin}
                />
              ) : (
                <CheckInScanner
                  currentOfficerName={userProfile?.displayName || 'Check-In Officer'}
                  ownerId={workspaceOwnerId}
                />
              )}
            </>
          )}

          {currentRole === 'event_officer' && (
            <>
              {currentTab === 'support' ? (
                <SupportPage
                  ownerId={workspaceOwnerId || 'admin-1'}
                  ownerEmail={workspaceOwnerEmail}
                  ownerDisplayName={userProfile?.displayName || ''}
                  isUniversalAdmin={isUniversalAdmin}
                />
              ) : currentTab === 'responses' ? (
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
                  userDisplayName={userProfile?.displayName || authUser?.displayName || ''}
                  userEmail={workspaceOwnerEmail}
                />
              )}

              {currentTab === 'users' && isUniversalAdmin && (
                <UsersManager
                  onOpenPublicLink={handleOpenPublicLink}
                  onOpenPublicVolunteerLink={handleOpenPublicVolunteerLink}
                />
              )}

              {currentTab === 'volunteers' && (
                <VolunteerManager
                  ownerId={workspaceOwnerId}
                  ownerEmail={workspaceOwnerEmail}
                  ownerName={userProfile?.displayName || authUser?.displayName || ''}
                  isUniversalAdmin={isUniversalAdmin}
                  onOpenPublicVolunteerLink={handleOpenPublicVolunteerLink}
                />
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

              {currentTab === 'links' && (
                <ShortLinksManager
                  ownerId={workspaceOwnerId}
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
                  onAccountDeleted={() => {
                    writeSessionHint(false);
                    setUserMemoryToken(null);
                    setIsWorkspaceLocked(false);
                    setAuthUser(null);
                    setUserProfile(null);
                    setFormsList([]);
                    setEditingFormId(null);
                    setUnauthView('home');
                    window.location.hash = '';
                  }}
                />
              )}
            </>
          )}
          </Suspense>
        </ErrorBoundary>
      </main>

      <footer className="hidden md:block bg-[#0F1B15] border-t border-[#C0FD02]/20 py-4 px-6 text-center text-xs text-[#E8E8E8]/65">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <div>
            <strong className="text-[#E8E8E8]">{effectiveSiteSettings.siteName}</strong> • Powered by{' '}
            <strong className="text-[#C0FD02]">Forgex Network</strong>
          </div>
          <div className="flex items-center gap-3 text-[#E8E8E8]/65">
            <span>
              Account: <strong className="text-[#E8E8E8]">{workspaceOwnerEmail}</strong>
            </span>
            <span>•</span>
            <span>
              Mode:{' '}
              <strong className="text-[#C0FD02] capitalize">
                {isUniversalAdmin ? 'Universal Admin' : currentRole.replace('_', ' ')}
              </strong>
            </span>
          </div>
        </div>
      </footer>
      <AnimatedBottomNav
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
        isUniversalAdmin={isUniversalAdmin}
      />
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

interface SuspendedWorkspaceViewProps {
  authUser: any;
  userProfile: any;
  onSignOut: () => void;
}

const SuspendedWorkspaceView: React.FC<SuspendedWorkspaceViewProps> = ({
  authUser,
  userProfile,
  onSignOut,
}) => {
  const [appealMessage, setAppealMessage] = useState('');
  const [submittingAppeal, setSubmittingAppeal] = useState(false);
  const [appealSubmitted, setAppealSubmitted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appealMessage.trim() || appealMessage.trim().length < 10) {
      setErrorMessage('Please provide a detailed explanation of at least 10 characters.');
      return;
    }
    setSubmittingAppeal(true);
    setErrorMessage(null);
    try {
      await dbService.submitSuspensionAppeal({
        email: authUser.email,
        message: appealMessage.trim(),
        name: userProfile?.displayName || authUser.displayName || '',
      });
      setAppealSubmitted(true);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to submit appeal to Support Team.');
    } finally {
      setSubmittingAppeal(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex flex-col items-center justify-center p-4 sm:p-6 font-sans">
      <div className="max-w-lg w-full bg-[#0F1B15] border border-red-400/35 rounded-3xl p-6 sm:p-8 text-center shadow-2xl space-y-6">
        <div className="w-16 h-16 rounded-2xl bg-red-500/15 border border-red-400/35 text-red-400 flex items-center justify-center mx-auto shadow-lg shadow-red-500/10">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <span className="inline-block px-3 py-1 rounded-full bg-red-500/20 text-red-300 text-[10px] font-black uppercase tracking-wider">
            Account Suspended
          </span>
          <h1 className="text-2xl font-black text-[#E8E8E8]">Workspace Access Restricted</h1>
          <p className="text-xs text-[#E8E8E8]/70 leading-relaxed">
            Your account (<strong className="text-[#E8E8E8]">{authUser.email}</strong>) is currently suspended. If you believe this restriction was made in error, submit an appeal below to our Support Team for review.
          </p>
        </div>

        {appealSubmitted ? (
          <div className="p-5 bg-[#C0FD02]/10 border border-[#C0FD02]/30 rounded-2xl text-left space-y-2">
            <div className="flex items-center gap-2 text-[#C0FD02] font-black text-sm">
              <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
              <span>Appeal Submitted Successfully</span>
            </div>
            <p className="text-xs text-[#E8E8E8]/80 leading-relaxed">
              Your appeal has been submitted to the Support Team. Our team will review your account status and respond directly to your email address (<strong className="text-[#E8E8E8]">{authUser.email}</strong>).
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmitAppeal} className="space-y-4 text-left">
            <div>
              <label className="block text-[11px] font-bold text-[#E8E8E8]/70 mb-1.5 uppercase tracking-wider">
                Reason for Reinstatement Appeal
              </label>
              <textarea
                value={appealMessage}
                onChange={(e) => setAppealMessage(e.target.value)}
                placeholder="Explain why your account should be reactivated (minimum 10 characters)..."
                rows={4}
                className="w-full bg-[#162920] border border-emerald-500/20 rounded-xl p-3 text-xs text-[#E8E8E8] placeholder-[#E8E8E8]/30 focus:outline-none focus:border-[#C0FD02] transition resize-none"
                required
              />
            </div>
            {errorMessage && (
              <p className="text-[11px] text-red-400 font-medium bg-red-500/10 p-2.5 rounded-xl border border-red-500/20">
                {errorMessage}
              </p>
            )}
            <button
              type="submit"
              disabled={submittingAppeal}
              className="w-full py-3 bg-[#C0FD02] hover:bg-[#C0FD02]/90 disabled:opacity-50 text-[#0A140F] rounded-xl text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer shadow-lg shadow-[#C0FD02]/20"
            >
              {submittingAppeal ? (
                <span>Submitting to Support Team...</span>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Submit Appeal to Support Team</span>
                </>
              )}
            </button>
          </form>
        )}

        <div className="pt-2 border-t border-emerald-500/15 flex flex-col sm:flex-row items-center justify-between gap-3">
          <button
            onClick={onSignOut}
            className="w-full py-2.5 bg-[#162920] hover:bg-[#162920]/80 text-[#E8E8E8] border border-emerald-500/20 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out & Return to Login</span>
          </button>
        </div>
        <p className="text-[11px] text-[#E8E8E8]/45">EventForm Support Operations</p>
      </div>
    </div>
  );
};

interface ShortLinkRedirectViewProps {
  code: string;
  onResolvedInternal: (hashFragment: string) => void;
  onGoHome: () => void;
}

const ShortLinkRedirectView: React.FC<ShortLinkRedirectViewProps> = ({
  code,
  onResolvedInternal,
  onGoHome,
}) => {
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    setNotFound(false);
    dbService
      .resolveShortLink(code)
      .then((resolved) => {
        if (!active) return;
        if (!resolved?.targetUrl) {
          setNotFound(true);
          return;
        }
        const target = resolved.targetUrl.trim();
        if (target.startsWith('/#')) {
          onResolvedInternal(target.slice(1));
        } else if (target.startsWith('#')) {
          onResolvedInternal(target);
        } else {
          window.location.replace(target);
        }
      })
      .catch(() => {
        if (active) setNotFound(true);
      });
    return () => {
      active = false;
    };
  }, [code]);

  if (notFound) {
    return (
      <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex items-center justify-center p-6 font-sans">
        <div className="max-w-md w-full bg-[#0F1B15] border border-white/10 rounded-3xl p-8 text-center space-y-5 shadow-2xl">
          <span className="inline-block px-3 py-1 rounded-full bg-[#C0FD02]/15 text-[#C0FD02] text-[11px] font-black uppercase tracking-wider">
            Forgex Short Link
          </span>
          <h1 className="text-xl font-black text-white">Short Link Unavailable</h1>
          <p className="text-xs text-[#E8E8E8]/70 leading-relaxed">
            The short link <code className="px-1.5 py-0.5 rounded bg-white/10 text-white font-mono">/s/{code}</code> could not be found, has expired, or was paused by its owner.
          </p>
          <button
            type="button"
            onClick={onGoHome}
            className="w-full py-3 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-xl text-xs font-extrabold transition cursor-pointer"
          >
            Return to Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex flex-col items-center justify-center p-6 gap-3.5 font-sans">
      <div className="w-8 h-8 border-[3px] border-[#C0FD02]/25 border-t-[#C0FD02] rounded-full animate-spin" />
      <p className="text-xs font-bold text-[#C0FD02] tracking-wider uppercase">
        Redirecting /s/{code}...
      </p>
    </div>
  );
};

