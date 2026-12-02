import React, { useState, useEffect } from 'react';
import {
  Lock,
  KeyRound,
  ShieldAlert,
  ArrowRight,
  Eye,
  EyeOff,
  AlertTriangle,
  RefreshCw,
  Mail,
  Key,
  ShieldCheck,
  ExternalLink,
  ArrowLeft,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { signInWithGoogleSmart, buildTopWindowAuthUrl } from '../lib/googleAuth';
import { useToast } from '../context/ToastContext';
import { setAdminMemoryToken, UNIVERSAL_ADMIN_EMAIL } from '../services/db';

async function safeReadJson(res: Response): Promise<{ okJson: boolean; data: Record<string, any> }> {
  try {
    const text = await res.text();
    if (!text) return { okJson: false, data: {} };
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') {
      return { okJson: true, data: parsed as Record<string, any> };
    }
    return { okJson: false, data: {} };
  } catch {
    return { okJson: false, data: {} };
  }
}

interface AdminAppLockModalProps {
  isOpen: boolean;
  onSuccess: () => void;
  onCancelToRole?: (role: string) => void;
}

export const AdminAppLockModal: React.FC<AdminAppLockModalProps> = ({
  isOpen,
  onSuccess,
  onCancelToRole,
}) => {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorShake, setErrorShake] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [serverMessage, setServerMessage] = useState<string | null>(null);

  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [isSetPasscodeMode, setIsSetPasscodeMode] = useState(false);
  const [verifiedGoogleToken, setVerifiedGoogleToken] = useState<string | null>(null);
  const [pendingAdminToken, setPendingAdminToken] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [lockoutRemainingMs, setLockoutRemainingMs] = useState<number>(0);
  const [isSuspended, setIsSuspended] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState<number>(0);
  const [showRecoveryForm, setShowRecoveryForm] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [googleTopWindowUrl, setGoogleTopWindowUrl] = useState<string | null>(null);

  const { showToast } = useToast();

  const currentGoogleAdmin =
    auth.currentUser &&
    (auth.currentUser.email || '').toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase() &&
    auth.currentUser.emailVerified;

  const fetchSecurityStatus = async () => {
    try {
      const res = await fetch('/api/admin/status', { credentials: 'include' });
      const { okJson, data } = await safeReadJson(res);
      if (res.ok && okJson) {
        setNeedsBootstrap(Boolean(data.needsBootstrap));
        setFailedAttempts(data.failedAttempts || 0);
        setIsSuspended(Boolean(data.isSuspended));
        setIsLocked(Boolean(data.isLocked));
        if (data.lockoutRemainingMs && data.lockoutRemainingMs > 0) {
          setLockoutRemainingMs(data.lockoutRemainingMs);
        } else {
          setLockoutRemainingMs(0);
        }
        if (data.message && (data.isLocked || data.isSuspended)) {
          setServerMessage(data.message);
        }
      }
    } catch {
      setServerMessage('Authentication service is currently unreachable. Please retry shortly.');
    }
  };

  const handleRecoveryWithToken = async (tokenToUse: string) => {
    setIsSubmitting(true);
    setServerMessage(null);
    try {
      const res = await fetch('/api/admin/recover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EventForm-Client',
        },
        credentials: 'include',
        body: JSON.stringify({ token: tokenToUse.trim() }),
      });
      const { okJson, data } = await safeReadJson(res);
      if (res.ok && okJson && data.success) {
        showToast('Administrator access restored. You may now sign in.', 'success');
        setIsSuspended(false);
        setIsLocked(false);
        setLockoutRemainingMs(0);
        setFailedAttempts(0);
        setServerMessage(null);
        setShowRecoveryForm(false);
        setManualToken('');

        if (window.history && window.history.replaceState) {
          const cleanUrl = window.location.pathname + (window.location.hash || '#admin');
          window.history.replaceState(null, '', cleanUrl);
        }
      } else {
        setServerMessage(data.message || 'Invalid or expired recovery token.');
        showToast(data.message || 'Recovery failed.', 'error');
      }
    } catch {
      setServerMessage('Failed to verify recovery token with security server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const checkUrlRecoveryToken = async () => {
    const urlParams = new URLSearchParams(window.location.search);
    let token = urlParams.get('recovery_token') || urlParams.get('token');

    if (!token && window.location.hash.includes('recovery_token=')) {
      const match = window.location.hash.match(/recovery_token=([^&]+)/);
      if (match) token = match[1];
    }

    if (token) {
      await handleRecoveryWithToken(token);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setPasscode('');
      setConfirmPasscode('');
      setServerMessage(null);
      setGoogleTopWindowUrl(null);
      setIsSetPasscodeMode(false);
      setVerifiedGoogleToken(null);
      setPendingAdminToken(null);
      fetchSecurityStatus();
      checkUrlRecoveryToken();
    }
  }, [isOpen]);

  useEffect(() => {
    if (lockoutRemainingMs <= 0) {
      if (isLocked) {
        setIsLocked(false);
        setServerMessage(null);
        fetchSecurityStatus();
      }
      return;
    }

    const interval = setInterval(() => {
      setLockoutRemainingMs((prev) => {
        if (prev <= 1000) {
          clearInterval(interval);
          setIsLocked(false);
          setServerMessage(null);
          return 0;
        }
        return prev - 1000;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [lockoutRemainingMs, isLocked]);

  if (!isOpen) return null;

  const isCreatingPasscode = needsBootstrap || isSetPasscodeMode;

  const handleSetPasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPass = passcode.trim();
    const trimmedConfirm = confirmPasscode.trim();

    if (trimmedPass.length < 8) {
      setServerMessage('Administrator passcode must be at least 8 characters long.');
      showToast('Passcode must be at least 8 characters.', 'error');
      return;
    }
    if (trimmedPass !== trimmedConfirm) {
      setServerMessage('Passcode and confirmation do not match.');
      showToast('Passcodes do not match.', 'error');
      return;
    }

    setIsSubmitting(true);
    setServerMessage(null);

    try {
      if (needsBootstrap && !verifiedGoogleToken) {
        const res = await fetch('/api/admin/bootstrap', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'EventForm-Client',
          },
          credentials: 'include',
          body: JSON.stringify({ passcode: trimmedPass }),
        });
        const { okJson, data } = await safeReadJson(res);
        if (res.ok && okJson && data.success && data.adminToken) {
          setAdminMemoryToken(data.adminToken);
          setNeedsBootstrap(false);
          setPasscode('');
          setConfirmPasscode('');
          showToast('Administrator passcode configured and unlocked.', 'success');
          onSuccess();
        } else {
          setServerMessage(data.message || 'Unable to configure administrator passcode.');
          if (res.status === 409) {
            setNeedsBootstrap(false);
          }
        }
        return;
      }

      let idToken = verifiedGoogleToken;
      if (!idToken && currentGoogleAdmin && auth.currentUser) {
        idToken = await auth.currentUser.getIdToken(true);
      }
      if (!idToken && !pendingAdminToken) {
        setServerMessage('Administrator Google verification is required to set a new passcode.');
        return;
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'EventForm-Client',
      };
      if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
      if (pendingAdminToken) headers['x-admin-token'] = pendingAdminToken;

      const res = await fetch('/api/admin/set-passcode', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ newPasscode: trimmedPass }),
      });
      const { okJson, data } = await safeReadJson(res);
      if (res.ok && okJson && data.success) {
        if (data.adminToken) {
          setAdminMemoryToken(data.adminToken);
        } else if (pendingAdminToken) {
          setAdminMemoryToken(pendingAdminToken);
        }
        setIsSetPasscodeMode(false);
        setVerifiedGoogleToken(null);
        setPendingAdminToken(null);
        setIsSuspended(false);
        setIsLocked(false);
        setFailedAttempts(0);
        setPasscode('');
        setConfirmPasscode('');
        showToast('New administrator passcode saved and gateway unlocked.', 'success');
        onSuccess();
      } else {
        setServerMessage(data.message || 'Unable to save new administrator passcode.');
      }
    } catch {
      setServerMessage('Unable to reach authentication server. Please retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingPasscode) {
      await handleSetPasscodeSubmit(e);
      return;
    }
    if (isLocked || isSuspended) return;

    const trimmedPass = passcode.trim();
    if (!trimmedPass) return;

    setIsSubmitting(true);
    setServerMessage(null);
    setGoogleTopWindowUrl(null);

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EventForm-Client',
        },
        credentials: 'include',
        body: JSON.stringify({ passcode: trimmedPass }),
      });

      const { okJson, data } = await safeReadJson(res);

      if (res.ok && okJson && data.success && data.adminToken) {
        setAdminMemoryToken(data.adminToken);
        showToast('Universal Admin session verified and unlocked.', 'success');
        setPasscode('');
        onSuccess();
      } else if (okJson && data?.needsBootstrap) {
        setNeedsBootstrap(true);
        setPasscode('');
        setServerMessage('First-time setup: create a secure Universal Administrator passcode.');
      } else if (!okJson) {
        setServerMessage('Security gateway could not be reached cleanly. Refresh the page and try again.');
        showToast('Authentication service returned an unexpected response.', 'error');
      } else {
        setErrorShake(true);
        setTimeout(() => setErrorShake(false), 500);
        setPasscode('');
        setFailedAttempts(data.failedAttempts || failedAttempts + 1);

        if (data.status === 'locked' || data.isLocked) {
          setIsLocked(true);
          setLockoutRemainingMs(data.lockoutRemainingMs || 10 * 60 * 1000);
          setServerMessage(data.message || 'Login temporarily locked due to repeated failed attempts.');
          showToast('Account temporarily locked for security.', 'error');
        } else if (data.status === 'suspended' || data.isSuspended) {
          setIsSuspended(true);
          setServerMessage(data.message || 'Admin login suspended due to repeated failed attempts.');
          showToast('Administrator login suspended for security.', 'error');
        } else {
          setServerMessage(data.message || 'Incorrect passcode. Access denied.');
          showToast(data.message || 'Incorrect passcode.', 'error');
        }
      }
    } catch {
      setServerMessage('Authentication service temporarily unavailable. Please try again.');
      showToast('Authentication request failed.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const verifyWithGoogle = async (intent: 'unlock' | 'set_passcode') => {
    setIsGoogleLoading(true);
    setServerMessage(null);
    setGoogleTopWindowUrl(null);
    try {
      let idToken = '';

      if (currentGoogleAdmin && auth.currentUser) {
        idToken = await auth.currentUser.getIdToken(true);
      } else {
        const outcome = await signInWithGoogleSmart({
          route: 'admin',
          loginHint: UNIVERSAL_ADMIN_EMAIL,
        });

        if (outcome.status === 'redirected') {
          setServerMessage('Redirecting to Google sign-in...');
          return;
        }
        if (outcome.status === 'needs_top_window') {
          setGoogleTopWindowUrl(buildTopWindowAuthUrl('admin'));
          setServerMessage(outcome.message);
          showToast('Tap Open Full Tab below to verify with Google.', 'info');
          return;
        }
        if (outcome.status === 'error') {
          setServerMessage(outcome.message);
          showToast(outcome.message, 'error');
          return;
        }
        idToken = await outcome.user.getIdToken(true);
      }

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

      const { okJson, data } = await safeReadJson(res);
      if (res.ok && okJson && data.success && data.adminToken) {
        if (intent === 'set_passcode') {
          setVerifiedGoogleToken(idToken);
          setPendingAdminToken(data.adminToken);
          setIsSetPasscodeMode(true);
          setIsSuspended(false);
          setIsLocked(false);
          setPasscode('');
          setConfirmPasscode('');
          setServerMessage(null);
          showToast('Google Administrator verified. Enter your new gateway passcode below.', 'success');
        } else {
          setAdminMemoryToken(data.adminToken);
          showToast('Universal Administrator verified with Google.', 'success');
          onSuccess();
        }
      } else {
        setServerMessage(data.message || 'This Google account is not authorized as Universal Administrator.');
        showToast(data.message || 'Administrator verification failed.', 'error');
      }
    } catch {
      setServerMessage('Unable to verify administrator Google sign-in right now.');
      showToast('Google verification was not completed.', 'error');
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const formatCountdown = (ms: number) => {
    const totalSec = Math.ceil(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto bg-slate-950/90 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className={`bg-white rounded-3xl max-w-md w-full my-auto p-6 sm:p-8 shadow-2xl border border-slate-100 relative overflow-hidden transition-all ${
          errorShake ? 'animate-shake ring-2 ring-rose-500' : ''
        }`}
      >
        <div
          className={`absolute top-0 left-0 right-0 h-2 bg-gradient-to-r ${
            isSuspended && !isSetPasscodeMode
              ? 'from-rose-600 via-rose-500 to-red-600'
              : isLocked && !isSetPasscodeMode
              ? 'from-amber-600 via-amber-500 to-yellow-500'
              : 'from-indigo-600 via-purple-600 to-amber-500'
          }`}
        />

        <div className="flex flex-col items-center text-center space-y-3 pt-2">
          <div
            className={`w-16 h-16 rounded-2xl border flex items-center justify-center shadow-inner transition-colors ${
              isSuspended && !isSetPasscodeMode
                ? 'bg-rose-50 border-rose-200 text-rose-600'
                : isLocked && !isSetPasscodeMode
                ? 'bg-amber-50 border-amber-200 text-amber-600'
                : 'bg-indigo-50 border-indigo-100 text-indigo-600'
            }`}
          >
            {isSuspended && !isSetPasscodeMode ? (
              <ShieldAlert className="w-8 h-8 animate-pulse text-rose-600" />
            ) : isLocked && !isSetPasscodeMode ? (
              <AlertTriangle className="w-8 h-8 text-amber-600" />
            ) : (
              <Lock className="w-8 h-8" />
            )}
          </div>

          <div>
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider mb-2 border ${
                isSuspended && !isSetPasscodeMode
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : isLocked && !isSetPasscodeMode
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-800'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              {isSetPasscodeMode
                ? 'Set New Admin Passcode'
                : isSuspended
                ? 'Gateway Suspended'
                : isLocked
                ? 'Security Lockout Active'
                : needsBootstrap
                ? 'First-Time Admin Setup'
                : 'Protected Admin Gateway'}
            </div>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              Universal Admin Gateway
            </h2>
            <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto leading-relaxed">
              {isSetPasscodeMode
                ? 'Choose a private passcode for the Universal Admin gateway. It is hashed with salted scrypt on the server and never exposed.'
                : isSuspended
                ? 'Passcode login was suspended after repeated invalid attempts. Verify with your Administrator Google Account or recovery token.'
                : isLocked
                ? 'Server passcode cooldown active due to repeated invalid attempts. You can still verify with Administrator Google Sign-In.'
                : needsBootstrap
                ? 'Set the private Universal Administrator passcode stored encrypted on the server.'
                : 'Server-verified administrator authentication is required before accessing overall management controls.'}
            </p>
          </div>
        </div>

        {serverMessage && (
          <div
            className={`mt-4 p-3.5 rounded-xl border text-xs leading-relaxed space-y-2 ${
              isSuspended && !isSetPasscodeMode
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : isLocked && !isSetPasscodeMode
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-slate-100 border-slate-200 text-slate-800'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex-1 font-medium">{serverMessage}</div>
            </div>
            {googleTopWindowUrl && (
              <div>
                <a
                  href={googleTopWindowUrl}
                  target="_top"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white font-bold text-xs hover:bg-slate-800 transition shadow-sm"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>Open Full Tab to Verify with Google</span>
                </a>
              </div>
            )}
          </div>
        )}

        {isLocked && !isSetPasscodeMode && lockoutRemainingMs > 0 && (
          <div className="mt-4 p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-center">
            <p className="text-xs font-bold text-amber-700 uppercase tracking-wider mb-1">
              Passcode Cooldown Expires In
            </p>
            <div className="text-3xl font-mono font-black text-amber-900 tracking-widest">
              {formatCountdown(lockoutRemainingMs)}
            </div>
          </div>
        )}

        {isSuspended && !isSetPasscodeMode && (
          <div className="mt-4 p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-900 space-y-2">
            <div className="flex items-center gap-2 font-bold text-rose-800">
              <Mail className="w-4 h-4 text-rose-600" />
              <span>Recovery Token Option</span>
            </div>
            {showRecoveryForm ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (manualToken) handleRecoveryWithToken(manualToken);
                }}
                className="space-y-3 pt-1"
              >
                <input
                  type="text"
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value)}
                  placeholder="Paste single-use recovery token"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full px-4 py-2.5 text-xs bg-white border border-slate-300 rounded-xl font-mono tracking-wider text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
                <button
                  type="submit"
                  disabled={isSubmitting || !manualToken.trim()}
                  className="w-full py-2.5 px-4 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-md transition cursor-pointer flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Key className="w-4 h-4" />}
                  <span>Verify Recovery Token</span>
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowRecoveryForm(true)}
                className="text-xs text-indigo-600 hover:text-indigo-800 font-bold underline cursor-pointer"
              >
                Enter recovery token to restore access
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                {isCreatingPasscode ? 'New Administrator Passcode' : 'Administrator Passcode'}
              </label>
              {!isCreatingPasscode && failedAttempts > 0 && !isSuspended && (
                <span className="text-[11px] font-semibold text-amber-600 font-mono">
                  Attempt {failedAttempts} of 5
                </span>
              )}
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={isCreatingPasscode ? 'Minimum 8 characters' : 'Enter administrator passcode'}
                disabled={isSubmitting || ((isLocked || isSuspended) && !isSetPasscodeMode)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete={isCreatingPasscode ? 'new-password' : 'current-password'}
                autoFocus
                className="w-full px-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono tracking-widest text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                disabled={isSubmitting || ((isLocked || isSuspended) && !isSetPasscodeMode)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer disabled:opacity-40"
                title={showPassword ? 'Hide passcode' : 'Show passcode'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {isCreatingPasscode && (
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Confirm Admin Passcode
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Re-enter new passcode"
                disabled={isSubmitting}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="new-password"
                className="w-full px-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono tracking-widest text-slate-900"
                required
              />
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || ((isLocked || isSuspended) && !isSetPasscodeMode) || !passcode.trim()}
            className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-sm font-bold shadow-md shadow-indigo-600/20 transition cursor-pointer flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>{isCreatingPasscode ? 'Save Passcode & Unlock' : 'Verify & Unlock Gateway'}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          {isSetPasscodeMode && (
            <button
              type="button"
              onClick={() => {
                setIsSetPasscodeMode(false);
                setVerifiedGoogleToken(null);
                setPendingAdminToken(null);
                setPasscode('');
                setConfirmPasscode('');
                setServerMessage(null);
              }}
              className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Passcode Login</span>
            </button>
          )}
        </form>

        {!isCreatingPasscode && (
          <>
            <div className="my-4 flex items-center gap-3 text-[11px] text-slate-400 font-semibold">
              <div className="flex-1 h-px bg-slate-200" />
              <span>OR VERIFY VIA GOOGLE</span>
              <div className="flex-1 h-px bg-slate-200" />
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => verifyWithGoogle('unlock')}
                disabled={isGoogleLoading || isSubmitting}
                className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2"
              >
                {isGoogleLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                )}
                <span>
                  {currentGoogleAdmin
                    ? 'Unlock Instantly with Verified Google'
                    : 'Sign In with Administrator Google Account'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => verifyWithGoogle('set_passcode')}
                disabled={isGoogleLoading || isSubmitting}
                className="w-full py-2 px-4 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 disabled:opacity-50 text-indigo-800 rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>
                  {currentGoogleAdmin
                    ? 'Set New Gateway Passcode (Google Verified)'
                    : 'Verify Google & Set New Passcode'}
                </span>
              </button>
            </div>
          </>
        )}

        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col items-center gap-3 text-center">
          <button
            type="button"
            onClick={() => {
              if (onCancelToRole) {
                onCancelToRole('user_portal');
              } else {
                window.location.hash = '';
                window.history.pushState(null, '', '/');
                window.dispatchEvent(new PopStateEvent('popstate'));
              }
            }}
            className="text-xs font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
          >
            Return to Standard Organizer Portal
          </button>

          {onCancelToRole && (
            <div className="w-full pt-2 border-t border-slate-100">
              <p className="text-[11px] text-slate-400 mb-2">Staff role portals</p>
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => onCancelToRole('agent')}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold transition cursor-pointer"
                >
                  /Agent Portal
                </button>
                <button
                  type="button"
                  onClick={() => onCancelToRole('event_officer')}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold transition cursor-pointer"
                >
                  /Eventofficer Portal
                </button>
                <button
                  type="button"
                  onClick={() => onCancelToRole('checkin_officer')}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold transition cursor-pointer"
                >
                  /checkiofficer Desk
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
