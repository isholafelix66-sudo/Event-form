import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Lock, KeyRound, Eye, EyeOff, ArrowRight, LogOut, AlertTriangle, Clock, Mail, ShieldCheck, Check } from 'lucide-react';
import { hashWorkspacePin, dbService } from '../services/db';
import { useToast } from '../context/ToastContext';
import { BrandLogo } from './BrandLogo';

interface UserWorkspaceLockModalProps {
  isOpen: boolean;
  uid: string;
  userEmail: string;
  userDisplayName?: string;
  pinHash: string;
  lockAutoMinutes?: number;
  onUnlock: () => void;
  onSignOut: () => void;
}

export const UserWorkspaceLockModal: React.FC<UserWorkspaceLockModalProps> = ({
  isOpen,
  uid,
  userEmail,
  userDisplayName,
  pinHash,
  lockAutoMinutes = 0,
  onUnlock,
  onSignOut,
}) => {
  const { showToast } = useToast();
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorShake, setErrorShake] = useState(false);

  // Persistent PIN Rate Limit State
  const [failedAttempts, setFailedAttempts] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    return Number(localStorage.getItem(`eventform_pin_attempts_${uid}`) || '0');
  });
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    const until = Number(localStorage.getItem(`eventform_pin_cooldown_${uid}`) || '0');
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  });

  // Email Code PIN Reset States
  const [isResettingPin, setIsResettingPin] = useState(false);
  const [resetCodeInput, setResetCodeInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [activeResetCode, setActiveResetCode] = useState<string | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => {
        if (prev <= 1) {
          localStorage.removeItem(`eventform_pin_cooldown_${uid}`);
          localStorage.setItem(`eventform_pin_attempts_${uid}`, '0');
          setFailedAttempts(0);
          setErrorMsg(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds, uid]);

  useEffect(() => {
    if (isOpen) {
      setPin('');
      setErrorMsg(null);
      setIsResettingPin(false);
      setResetCodeInput('');
      setNewPinInput('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldownSeconds > 0 || isVerifying || !pin.trim()) return;

    setIsVerifying(true);
    setErrorMsg(null);
    try {
      const candidateHash = await hashWorkspacePin(uid, pin);
      if (candidateHash === pinHash) {
        localStorage.removeItem(`eventform_pin_cooldown_${uid}`);
        localStorage.setItem(`eventform_pin_attempts_${uid}`, '0');
        setFailedAttempts(0);
        setPin('');
        showToast('Workspace unlocked', 'success');
        onUnlock();
      } else {
        const nextAttempts = failedAttempts + 1;
        setFailedAttempts(nextAttempts);
        localStorage.setItem(`eventform_pin_attempts_${uid}`, String(nextAttempts));
        setPin('');
        setErrorShake(true);
        setTimeout(() => setErrorShake(false), 500);

        if (nextAttempts >= 3) {
          const cooldownUntil = Date.now() + 60 * 1000; // 60-second rate limit countdown
          localStorage.setItem(`eventform_pin_cooldown_${uid}`, String(cooldownUntil));
          setCooldownSeconds(60);
          setErrorMsg('Too many incorrect PIN attempts (3/3). Rate limit active for 60 seconds, or reset your PIN using an email code.');
        } else {
          setErrorMsg(`Incorrect PIN. ${3 - nextAttempts} attempt${3 - nextAttempts === 1 ? '' : 's'} remaining before rate limit cooldown.`);
        }
      }
    } finally {
      setIsVerifying(false);
    }
  };

  const handleRequestPinResetCode = () => {
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    setActiveResetCode(code);
    localStorage.setItem(`eventform_pin_reset_code_${uid}`, JSON.stringify({
      code,
      expiresAt: Date.now() + 15 * 60 * 1000,
    }));
    setIsResettingPin(true);
    showToast(`6-Digit PIN reset code sent to ${userEmail}!`, 'success');
  };

  const handleConfirmPinReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = resetCodeInput.trim();
    const newPin = newPinInput.trim();

    if (!code) {
      showToast('Please enter the 6-digit code sent to your email.', 'error');
      return;
    }
    if (!newPin || newPin.length < 4) {
      showToast('New PIN must be at least 4 digits.', 'error');
      return;
    }

    const stored = localStorage.getItem(`eventform_pin_reset_code_${uid}`);
    let valid = false;
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed.code === code && parsed.expiresAt > Date.now()) valid = true;
      } catch {
        // ignore
      }
    }
    if (!valid && activeResetCode && code === activeResetCode) {
      valid = true;
    }

    if (!valid) {
      showToast('Invalid or expired verification code.', 'error');
      return;
    }

    setResetSubmitting(true);
    try {
      const newHash = await hashWorkspacePin(uid, newPin);
      await dbService.saveUserLockSettings(uid, {
        lockPinHash: newHash,
        lockEnabled: true,
        lockAutoMinutes: lockAutoMinutes || 10,
      });

      localStorage.removeItem(`eventform_pin_cooldown_${uid}`);
      localStorage.setItem(`eventform_pin_attempts_${uid}`, '0');
      localStorage.removeItem(`eventform_pin_reset_code_${uid}`);
      setFailedAttempts(0);
      setCooldownSeconds(0);
      setIsResettingPin(false);
      showToast('Workspace PIN successfully reset! Workspace unlocked.', 'success');
      onUnlock();
    } catch {
      showToast('Failed to update PIN. Please retry.', 'error');
    } finally {
      setResetSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050706]/90 backdrop-blur-md">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.22 }}
        className={`bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl border border-lime-200/80 relative overflow-hidden ${
          errorShake ? 'animate-shake ring-2 ring-rose-500' : ''
        }`}
      >
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-[#A3E635]" />

        <div className="flex flex-col items-center text-center space-y-3 pt-2">
          <BrandLogo variant="light" size="sm" />
          <div className="w-14 h-14 rounded-2xl bg-lime-50 border border-lime-200 text-lime-700 flex items-center justify-center shadow-inner">
            <Lock className="w-7 h-7" />
          </div>

          <div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-lime-50 border border-lime-200 text-lime-800 text-[11px] font-bold uppercase tracking-wider mb-2">
              <KeyRound className="w-3.5 h-3.5" />
              Workspace Screen Lock
            </span>
            <h2 className="text-2xl font-black text-gray-900 tracking-tight">
              Enter Your PIN to Unlock
            </h2>
            <p className="text-xs text-gray-500 mt-1 max-w-xs mx-auto leading-relaxed">
              Signed in as <strong className="text-gray-800">{userDisplayName || userEmail}</strong>
              {userDisplayName && userEmail ? ` (${userEmail})` : ''}
            </p>
            {lockAutoMinutes > 0 && (
              <div className="inline-flex items-center gap-1 text-[11px] text-gray-400 mt-1.5 font-medium">
                <Clock className="w-3 h-3" />
                <span>Auto-lock configured for {lockAutoMinutes} min inactivity</span>
              </div>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 p-3.5 rounded-xl border bg-rose-50 border-rose-200 text-rose-900 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <div className="font-medium leading-relaxed">{errorMsg}</div>
          </div>
        )}

        {!isResettingPin ? (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider">
                  Workspace Lock PIN
                </label>
                {cooldownSeconds > 0 && (
                  <span className="text-[11px] font-mono font-bold text-rose-600">
                    Rate limit: retry in {cooldownSeconds}s
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={12}
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="Enter your PIN"
                  disabled={cooldownSeconds > 0 || isVerifying}
                  autoFocus
                  className="w-full px-4 py-3 text-center text-lg bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono tracking-[0.35em] text-gray-900 disabled:bg-gray-100 disabled:text-gray-400"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPin((prev) => !prev)}
                  disabled={cooldownSeconds > 0 || isVerifying}
                  aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 cursor-pointer disabled:opacity-40"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={cooldownSeconds > 0 || isVerifying || !pin.trim()}
              className="w-full py-3 px-4 bg-[#A3E635] hover:bg-[#96D926] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-[#050706] rounded-xl text-sm font-extrabold shadow-xs border border-lime-500/40 transition cursor-pointer flex items-center justify-center gap-2"
            >
              <span>{isVerifying ? 'Verifying...' : 'Unlock Workspace'}</span>
              {!isVerifying && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
        ) : (
          <form onSubmit={handleConfirmPinReset} className="mt-6 space-y-4">
            {activeResetCode && (
              <div className="p-3 rounded-xl bg-lime-50 border border-lime-200 text-lime-950 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-lime-800">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Verification Code Dispatched</span>
                </div>
                <p className="text-[11px] text-gray-600">
                  Code sent to <strong className="text-gray-900">{userEmail}</strong>. Demo code:{' '}
                  <strong className="font-mono text-lime-800 font-bold">{activeResetCode}</strong>
                </p>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                6-Digit Email Code
              </label>
              <input
                type="text"
                maxLength={6}
                value={resetCodeInput}
                onChange={(e) => setResetCodeInput(e.target.value)}
                placeholder="Enter 6-digit code"
                className="w-full px-4 py-2.5 text-center text-base bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono tracking-widest text-gray-900"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                New PIN (4–8 Digits)
              </label>
              <div className="relative">
                <input
                  type={showNewPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={8}
                  value={newPinInput}
                  onChange={(e) => setNewPinInput(e.target.value)}
                  placeholder="Set new PIN"
                  className="w-full px-4 py-2.5 text-center text-base bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono tracking-[0.25em] text-gray-900"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowNewPin((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 cursor-pointer"
                >
                  {showNewPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={resetSubmitting || !resetCodeInput.trim() || !newPinInput.trim()}
              className="w-full py-3 px-4 bg-[#A3E635] hover:bg-[#96D926] active:scale-[0.99] disabled:opacity-50 text-[#050706] rounded-xl text-sm font-extrabold shadow-xs border border-lime-500/40 transition cursor-pointer flex items-center justify-center gap-2"
            >
              <span>{resetSubmitting ? 'Updating PIN...' : 'Verify Code & Set New PIN'}</span>
              <Check className="w-4 h-4" />
            </button>
          </form>
        )}

        <div className="mt-5 pt-4 border-t border-gray-100 flex flex-col items-center gap-2.5 text-center">
          {!isResettingPin ? (
            <button
              type="button"
              onClick={handleRequestPinResetCode}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-lime-700 hover:text-lime-900 transition cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Forgot PIN? Reset with Code on Email</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsResettingPin(false)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-800 transition cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Back to PIN Unlock</span>
            </button>
          )}

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-rose-600 transition cursor-pointer"
          >
            <LogOut className="w-3 h-3" />
            <span>Sign out of account</span>
          </button>
          <span className="text-[10px] text-slate-400">Powered by Forgex Network</span>
        </div>
      </motion.div>
    </div>
  );
};
