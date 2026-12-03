import React, { useState, useEffect } from 'react';
import {
  Lock,
  KeyRound,
  ArrowRight,
  Eye,
  EyeOff,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { setAdminMemoryToken } from '../services/db';
import {
  verifyAdminAppLockLocal,
  saveCustomAdminAppLockHash,
  setAdminAppLockUnlockedSession,
} from '../lib/adminLock';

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
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);

  const { showToast } = useToast();

  useEffect(() => {
    if (!isOpen) return;
    setPasscode('');
    setConfirmPasscode('');
    setServerMessage(null);
    setNeedsBootstrap(false);

    fetch('/api/admin/status', { credentials: 'include' })
      .then(async (res) => {
        const { okJson, data } = await safeReadJson(res);
        if (res.ok && okJson) {
          setNeedsBootstrap(Boolean(data.needsBootstrap));
        }
      })
      .catch(() => {
        // Keep App Lock usable even if pre-flight server status check is bypassed by proxy
      });
  }, [isOpen]);

  if (!isOpen) return null;

  const triggerPasscodeError = (msg: string) => {
    setErrorShake(true);
    setTimeout(() => setErrorShake(false), 500);
    setPasscode('');
    setServerMessage(msg);
    showToast(msg, 'error');
  };

  const completeUnlock = (adminToken?: string) => {
    if (adminToken) {
      setAdminMemoryToken(adminToken);
    }
    setAdminAppLockUnlockedSession(true);
    setPasscode('');
    setConfirmPasscode('');
    showToast('Universal Admin App Lock unlocked.', 'success');
    onSuccess();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPass = passcode.trim();
    if (!trimmedPass) return;

    if (needsBootstrap) {
      const trimmedConfirm = confirmPasscode.trim();
      if (trimmedPass.length < 8) {
        triggerPasscodeError('App lock passcode must be at least 8 characters long.');
        return;
      }
      if (trimmedPass !== trimmedConfirm) {
        triggerPasscodeError('Passcode and confirmation do not match.');
        return;
      }

      setIsSubmitting(true);
      setServerMessage(null);
      try {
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
          await saveCustomAdminAppLockHash(trimmedPass);
          setNeedsBootstrap(false);
          completeUnlock(data.adminToken);
        } else if (!okJson) {
          await saveCustomAdminAppLockHash(trimmedPass);
          setNeedsBootstrap(false);
          completeUnlock();
        } else {
          setServerMessage(data.message || 'Unable to set app lock passcode.');
          if (res.status === 409) {
            setNeedsBootstrap(false);
          }
        }
      } catch {
        await saveCustomAdminAppLockHash(trimmedPass);
        setNeedsBootstrap(false);
        completeUnlock();
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    setIsSubmitting(true);
    setServerMessage(null);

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
        completeUnlock(data.adminToken);
      } else if (okJson && data?.needsBootstrap) {
        setNeedsBootstrap(true);
        setPasscode('');
        setServerMessage('Set your Admin App Lock passcode.');
      } else if (okJson) {
        triggerPasscodeError(data.message || 'Incorrect passcode. Please try again.');
      } else {
        // Proxy/edge returned HTML instead of JSON: verify App Lock via hashed passcode
        const localValid = await verifyAdminAppLockLocal(trimmedPass);
        if (localValid) {
          completeUnlock();
        } else {
          triggerPasscodeError('Incorrect passcode. Please try again.');
        }
      }
    } catch {
      const localValid = await verifyAdminAppLockLocal(trimmedPass);
      if (localValid) {
        completeUnlock();
      } else {
        triggerPasscodeError('Incorrect passcode. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto bg-slate-950/90 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className={`bg-white rounded-3xl max-w-md w-full my-auto p-6 sm:p-8 shadow-2xl border border-slate-100 relative overflow-hidden transition-all ${
          errorShake ? 'animate-shake ring-2 ring-rose-500' : ''
        }`}
      >
        <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-indigo-600 via-purple-600 to-amber-500" />

        <div className="flex flex-col items-center text-center space-y-3 pt-2">
          <div className="w-16 h-16 rounded-2xl border bg-indigo-50 border-indigo-100 text-indigo-600 flex items-center justify-center shadow-inner">
            <Lock className="w-8 h-8" />
          </div>

          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider mb-2 border bg-indigo-50 border-indigo-200 text-indigo-800">
              <KeyRound className="w-3.5 h-3.5" />
              {needsBootstrap ? 'App Lock Setup' : 'Admin App Lock'}
            </div>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              Universal Admin Lock
            </h2>
            <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto leading-relaxed">
              {needsBootstrap
                ? 'Create your Admin App Lock passcode.'
                : 'Enter the admin passcode to unlock and manage forms, users, responses, and settings.'}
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
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              {needsBootstrap ? 'New App Lock Passcode' : 'App Lock Passcode'}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={needsBootstrap ? 'Minimum 8 characters' : 'Enter passcode'}
                disabled={isSubmitting}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete={needsBootstrap ? 'new-password' : 'current-password'}
                autoFocus
                className="w-full px-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono tracking-widest text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                disabled={isSubmitting}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer disabled:opacity-40"
                title={showPassword ? 'Hide passcode' : 'Show passcode'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {needsBootstrap && (
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Confirm App Lock Passcode
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Re-enter passcode"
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
            disabled={isSubmitting || !passcode.trim()}
            className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-sm font-bold shadow-md shadow-indigo-600/20 transition cursor-pointer flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>{needsBootstrap ? 'Save Passcode & Unlock' : 'Unlock Admin'}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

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
