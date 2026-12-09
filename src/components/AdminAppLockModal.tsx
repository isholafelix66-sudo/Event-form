import React, { useState, useEffect } from 'react';
import {
  Lock,
  KeyRound,
  ArrowRight,
  Eye,
  EyeOff,
  AlertTriangle,
  RefreshCw,
  Database,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { setAdminMemoryToken, dbService, UNIVERSAL_ADMIN_EMAIL } from '../services/db';
import {
  verifyAdminAppLockLocal,
  saveCustomAdminAppLockHash,
  setAdminAppLockUnlockedSession,
} from '../lib/adminLock';
import { BrandLogo } from './BrandLogo';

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
  const [showPassword, setShowPassword] = useState(false);
  const [showFirebaseInput, setShowFirebaseInput] = useState(false);
  const [firebasePassword, setFirebasePassword] = useState('');
  const [showFirebasePass, setShowFirebasePass] = useState(false);
  const [errorShake, setErrorShake] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverMessage, setServerMessage] = useState<string | null>(null);

  const { showToast } = useToast();

  useEffect(() => {
    if (!isOpen) return;
    setPasscode('');
    setFirebasePassword('');
    setServerMessage(null);

    // Warm up status endpoint without blocking or overriding App Lock UI
    fetch('/api/admin/status', { credentials: 'include' }).catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const triggerPasscodeError = (msg: string) => {
    setErrorShake(true);
    setTimeout(() => setErrorShake(false), 500);
    setPasscode('');
    setServerMessage(msg);
    showToast(msg, 'error');
  };

  const completeUnlock = async (adminToken?: string) => {
    if (adminToken) {
      setAdminMemoryToken(adminToken);
    }
    setAdminAppLockUnlockedSession(true);
    setPasscode('');
    setServerMessage(null);

    const fbPass = firebasePassword.trim();
    if (fbPass) {
      try {
        await dbService.connectAdminFirebase(fbPass);
        showToast('Universal Admin unlocked & Admin Firebase Database permanently linked.', 'success');
      } catch (fbErr: any) {
        showToast(
          fbErr?.message || 'Admin unlocked, but Admin Firebase password was incorrect. Link it in Settings.',
          'info'
        );
      }
      setFirebasePassword('');
    } else {
      showToast('Universal Admin App Lock unlocked.', 'success');
    }

    onSuccess();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPass = passcode.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    if (!cleanedPass) return;

    setIsSubmitting(true);
    setServerMessage(null);

    const localValid = await verifyAdminAppLockLocal(cleanedPass);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EventForm-Client',
        },
        credentials: 'include',
        body: JSON.stringify({ passcode: cleanedPass }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const { okJson, data } = await safeReadJson(res);

      if (res.ok && okJson && data.success) {
        if (!localValid) {
          await saveCustomAdminAppLockHash(cleanedPass);
        }
        await completeUnlock(data.adminToken);
        return;
      }

      triggerPasscodeError(
        (okJson && typeof data.message === 'string' && data.message) ||
          'Incorrect passcode. Please try again.'
      );
    } catch {
      clearTimeout(timeoutId);
      if (localValid && typeof navigator !== 'undefined' && !navigator.onLine) {
        await completeUnlock();
        showToast('Unlocked offline; credential vault requires server connection.', 'info');
      } else {
        triggerPasscodeError('Unable to verify admin passcode with server. Please retry.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto bg-[#050706]/90 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className={`bg-white rounded-3xl max-w-md w-full my-auto p-6 sm:p-8 shadow-2xl border border-lime-200/80 relative overflow-hidden transition-all ${
          errorShake ? 'animate-shake ring-2 ring-rose-500' : ''
        }`}
      >
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-[#A3E635]" />

        <div className="flex flex-col items-center text-center space-y-3 pt-2">
          <BrandLogo variant="light" size="sm" />
          <div className="w-14 h-14 rounded-2xl border bg-lime-50 border-lime-200 text-lime-700 flex items-center justify-center shadow-inner">
            <Lock className="w-7 h-7" />
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider mb-2 border bg-lime-50 border-lime-200 text-lime-800">
              <KeyRound className="w-3.5 h-3.5" />
              Admin App Lock
            </div>
            <h2 className="text-2xl font-black text-gray-900 tracking-tight">
              Universal Admin Lock
            </h2>
            <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto leading-relaxed">
              Enter the admin passcode to unlock and manage forms, users, responses, and settings.
            </p>
          </div>
        </div>

        {serverMessage && (
          <div className="mt-4 p-3.5 rounded-xl border bg-rose-50 border-rose-200 text-rose-900 text-xs leading-relaxed flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <div className="flex-1 font-medium">{serverMessage}</div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
              App Lock Passcode
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter passcode"
                disabled={isSubmitting}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                autoComplete="current-password"
                autoFocus
                className="w-full px-4 py-3 text-sm bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono tracking-widest text-gray-900 disabled:bg-gray-100 disabled:text-gray-400"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                disabled={isSubmitting}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 cursor-pointer disabled:opacity-40"
                title={showPassword ? 'Hide passcode' : 'Show passcode'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-gray-50/70 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowFirebaseInput((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-left text-[11px] font-bold text-gray-700 hover:bg-gray-100/70 transition cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-lime-700" />
                Link Persistent Admin Firebase DB Password (Optional)
              </span>
              {showFirebaseInput ? (
                <ChevronUp className="w-3.5 h-3.5 text-gray-400" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
              )}
            </button>
            {showFirebaseInput && (
              <div className="px-3.5 pb-3.5 pt-1 space-y-2 border-t border-gray-200/80 bg-white">
                <p className="text-[11px] text-gray-500 leading-relaxed">
                  Enter the Firebase password for <strong className="text-gray-800">{UNIVERSAL_ADMIN_EMAIL}</strong> once so the Admin Firebase database stays permanently signed in without re-entering credentials.
                </p>
                <div className="relative">
                  <input
                    type={showFirebasePass ? 'text' : 'password'}
                    value={firebasePassword}
                    onChange={(e) => setFirebasePassword(e.target.value)}
                    placeholder="Admin Firebase account password"
                    disabled={isSubmitting}
                    autoComplete="off"
                    className="w-full px-3.5 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 text-gray-900 pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowFirebasePass((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 cursor-pointer"
                    title={showFirebasePass ? 'Hide password' : 'Show password'}
                  >
                    {showFirebasePass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !passcode.replace(/[\u200B-\u200D\uFEFF]/g, '').trim()}
            className="w-full py-3 px-4 bg-[#A3E635] hover:bg-[#96D926] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-[#050706] rounded-xl text-sm font-extrabold shadow-xs border border-lime-500/40 transition cursor-pointer flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>Unlock Admin</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-gray-100 flex flex-col items-center gap-3 text-center">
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
            className="text-xs font-bold text-lime-700 hover:text-lime-900 cursor-pointer"
          >
            Return to Standard Organizer Portal
          </button>

          {onCancelToRole && (
            <div className="w-full pt-2 border-t border-gray-100">
              <p className="text-[11px] text-gray-400 mb-2">Staff role portals</p>
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => onCancelToRole('agent')}
                  className="px-2.5 py-1 bg-[#F8FAF6] hover:bg-lime-50 text-gray-700 border border-gray-200 rounded-lg font-semibold transition cursor-pointer"
                >
                  /Agent Portal
                </button>
                <button
                  type="button"
                  onClick={() => onCancelToRole('event_officer')}
                  className="px-2.5 py-1 bg-[#F8FAF6] hover:bg-lime-50 text-gray-700 border border-gray-200 rounded-lg font-semibold transition cursor-pointer"
                >
                  /Eventofficer Portal
                </button>
                <button
                  type="button"
                  onClick={() => onCancelToRole('checkin_officer')}
                  className="px-2.5 py-1 bg-[#F8FAF6] hover:bg-lime-50 text-gray-700 border border-gray-200 rounded-lg font-semibold transition cursor-pointer"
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
