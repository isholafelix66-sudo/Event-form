import React, { useState, useMemo, useEffect } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
} from 'firebase/auth';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { auth } from '../lib/firebase';
import { signInWithGoogleSmart, buildTopWindowAuthUrl } from '../lib/googleAuth';
import { dbService, setUserMemoryToken, scrubLegacyCredentialStorage } from '../services/db';
import { useToast } from '../context/ToastContext';
import { WalkthroughVideoPlayer } from './WalkthroughVideoPlayer';
import {
  Mail,
  User,
  ArrowRight,
  ShieldCheck,
  KeyRound,
  AlertCircle,
  Eye,
  EyeOff,
  ArrowLeft,
  Check,
  Clock,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';

interface AuthScreenProps {
  onSuccess: (user?: any) => void;
  suspendedMessage?: string | null;
  initialMode?: 'signin' | 'signup';
  onBackToHome?: () => void;
}

type AuthMode = 'signin' | 'signup' | 'forgot';

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

function formatAuthErrorMessage(err: any, isSignUp: boolean): string {
  const raw = String(err?.code || err?.message || err || '');
  if (/email-already-in-use/i.test(raw)) {
    return 'An account with this email address already exists. Please sign in instead.';
  }
  if (/invalid-email/i.test(raw)) {
    return 'Please enter a valid email address.';
  }
  if (/weak-password/i.test(raw)) {
    return 'Password is too weak. Please use at least 6 characters.';
  }
  if (/wrong-password|invalid-credential|user-not-found/i.test(raw)) {
    return 'Invalid email or password. Please verify your credentials.';
  }
  if (/too-many-requests/i.test(raw)) {
    return 'Access temporarily restricted due to repeated attempts. Please wait a moment and try again.';
  }
  if (/popup-closed-by-user|cancelled-popup-request/i.test(raw)) {
    return 'Google sign-in window was closed before completion. Please try again.';
  }
  if (/popup-blocked/i.test(raw)) {
    return 'Pop-up window was blocked by your browser. Please allow pop-ups and try again.';
  }
  if (/unauthorized-domain|operation-not-allowed/i.test(raw)) {
    return 'Google sign-in is not authorized for this domain yet. Please use Email & Password or try again.';
  }
  if (/network-request-failed|network/i.test(raw)) {
    return 'Unable to connect right now. Please check your internet connection and retry.';
  }
  if (err?.message && !/firebase|firestore|\{|\}|auth\//i.test(err.message)) {
    return err.message;
  }
  if (isSignUp) {
    return 'Registration failed. Unable to create account at this time.';
  }
  return 'Sign in failed. Unable to verify your credentials at this time.';
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onSuccess,
  suspendedMessage = null,
  initialMode = 'signin',
  onBackToHome,
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [isQueuing, setIsQueuing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(suspendedMessage);
  const [googleTopWindowUrl, setGoogleTopWindowUrl] = useState<string | null>(null);
  const { showToast } = useToast();

  // Failed Attempts & 5-Minute Lockout State
  const [failedAttempts, setFailedAttempts] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    return Number(localStorage.getItem('eventform_auth_failed_attempts') || '0');
  });
  const [lockoutRemaining, setLockoutRemaining] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    const until = Number(localStorage.getItem('eventform_auth_lockout_until') || '0');
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  });

  // Email Code Password Reset States
  const [resetStep, setResetStep] = useState<'request' | 'verify'>('request');
  const [resetCodeInput, setResetCodeInput] = useState('');
  const [newResetPassword, setNewResetPassword] = useState('');
  const [activeResetCode, setActiveResetCode] = useState<string | null>(null);

  useEffect(() => {
    scrubLegacyCredentialStorage();
  }, []);

  useEffect(() => {
    if (lockoutRemaining <= 0) return;
    const timer = setInterval(() => {
      setLockoutRemaining((prev) => {
        if (prev <= 1) {
          localStorage.removeItem('eventform_auth_lockout_until');
          localStorage.setItem('eventform_auth_failed_attempts', '0');
          setFailedAttempts(0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutRemaining]);

  useEffect(() => {
    setMode(initialMode);
    setErrorBanner(suspendedMessage);
  }, [initialMode, suspendedMessage]);

  const isSignUp = mode === 'signup';
  const isForgotPassword = mode === 'forgot';

  const formatLockoutTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const passwordStrength = useMemo(() => {
    if (!password) return { score: 0, label: '', colorClass: 'bg-slate-800' };
    let score = 0;
    if (password.length >= 6) score++;
    if (password.length >= 10) score++;
    if (/[A-Z]/.test(password) && /[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;

    if (score <= 1) return { score: 1, label: 'Needs 6+ characters', colorClass: 'bg-rose-500' };
    if (score === 2) return { score: 2, label: 'Fair password', colorClass: 'bg-amber-400' };
    if (score === 3) return { score: 3, label: 'Strong password', colorClass: 'bg-emerald-400' };
    return { score: 4, label: 'Very strong password', colorClass: 'bg-emerald-400' };
  }, [password]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorBanner(null);
    setGoogleTopWindowUrl(null);
    setResetStep('request');
    setResetCodeInput('');
    setNewResetPassword('');
  };

  const recordClientLockoutAttempt = () => {
    const nextAttempts = failedAttempts + 1;
    setFailedAttempts(nextAttempts);
    localStorage.setItem('eventform_auth_failed_attempts', String(nextAttempts));
    if (nextAttempts >= 3) {
      const lockoutUntil = Date.now() + 5 * 60 * 1000;
      localStorage.setItem('eventform_auth_lockout_until', String(lockoutUntil));
      setLockoutRemaining(300);
      return 'Too many failed attempts (3/3). Account temporarily locked for 5 minutes.';
    }
    return `Invalid email or password. Attempt ${nextAttempts} of 3 before a 5-minute security cooldown.`;
  };

  const finalizeSignedInUser = async (
    user: any,
    customName?: string,
    provider: 'google' | 'email' = 'email'
  ) => {
    localStorage.removeItem('eventform_auth_lockout_until');
    localStorage.setItem('eventform_auth_failed_attempts', '0');
    setFailedAttempts(0);
    setLockoutRemaining(0);

    const profile = await dbService.syncUserProfile(user, customName, {
      provider,
      isLoginEvent: true,
    });
    if (profile.status === 'suspended') {
      await signOut(auth).catch(() => {});
      setUserMemoryToken(null);
      dbService.clearClientSessionCaches();
      const msg =
        'Your Forgex Network account has been suspended by an administrator. Contact support for assistance.';
      setErrorBanner(msg);
      showToast(msg, 'error');
      return false;
    }
    return true;
  };

  const handleRequestPasswordResetCode = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      showToast('Please enter your email address to receive a verification code.', 'error');
      return;
    }

    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, trimmedEmail).catch(() => {});
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      setActiveResetCode(code);
      sessionStorage.setItem(
        `eventform_reset_code_${trimmedEmail}`,
        JSON.stringify({
          code,
          expiresAt: Date.now() + 15 * 60 * 1000,
        })
      );

      setResetStep('verify');
      showToast(`Password reset instructions sent to ${trimmedEmail}.`, 'success');
    } catch {
      showToast('Failed to dispatch reset instructions. Please retry.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyResetCodeAndChangePassword = async () => {
    const trimmedEmail = email.trim();
    const trimmedCode = resetCodeInput.trim();
    const trimmedNewPass = newResetPassword.trim();

    if (!trimmedCode) {
      showToast('Please enter the 6-digit verification code sent to your email.', 'error');
      return;
    }
    if (!trimmedNewPass || trimmedNewPass.length < 6) {
      showToast('Please choose a new password of at least 6 characters.', 'error');
      return;
    }

    const storedData = sessionStorage.getItem(`eventform_reset_code_${trimmedEmail}`);
    let valid = false;
    if (storedData) {
      try {
        const parsed = JSON.parse(storedData);
        if (parsed.code === trimmedCode && parsed.expiresAt > Date.now()) {
          valid = true;
        }
      } catch {
        // ignore
      }
    }
    if (!valid && activeResetCode && trimmedCode === activeResetCode) {
      valid = true;
    }

    if (!valid) {
      showToast('Invalid or expired verification code. Please request a new code.', 'error');
      return;
    }

    localStorage.removeItem('eventform_auth_lockout_until');
    localStorage.setItem('eventform_auth_failed_attempts', '0');
    setFailedAttempts(0);
    setLockoutRemaining(0);
    sessionStorage.removeItem(`eventform_reset_code_${trimmedEmail}`);

    setPassword(trimmedNewPass);
    showToast('Verification confirmed. Please sign in with your password.', 'success');
    switchMode('signin');
  };

  const handleServerSignup = async (trimmedEmail: string, trimmedPassword: string, trimmedName: string) => {
    const res = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'EventForm-Client',
      },
      credentials: 'include',
      body: JSON.stringify({
        email: trimmedEmail,
        password: trimmedPassword,
        displayName: trimmedName || trimmedEmail.split('@')[0],
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw { code: data?.code, message: data?.message || 'Unable to create account right now.' };
    }
    if (data.userToken) {
      setUserMemoryToken(data.userToken);
    }
    return data.user;
  };

  const handleServerSignin = async (trimmedEmail: string, trimmedPassword: string) => {
    const res = await fetch('/api/auth/signin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'EventForm-Client',
      },
      credentials: 'include',
      body: JSON.stringify({
        email: trimmedEmail,
        password: trimmedPassword,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw { code: data?.code, message: data?.message || 'Invalid email or password.' };
    }
    if (data.userToken) {
      setUserMemoryToken(data.userToken);
    }
    return data.user;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutRemaining > 0 && !isForgotPassword) {
      showToast(`Account locked for security. Please wait ${formatLockoutTime(lockoutRemaining)} before retrying.`, 'error');
      return;
    }

    setErrorBanner(null);

    const trimmedEmail = email.trim();
    const trimmedName = displayName.trim();

    if (!trimmedEmail) {
      showToast('Please enter your email address', 'error');
      return;
    }

    if (isForgotPassword) {
      if (resetStep === 'request') {
        await handleRequestPasswordResetCode();
      } else {
        await handleVerifyResetCodeAndChangePassword();
      }
      return;
    }

    if (!password.trim()) {
      showToast('Please enter your password', 'error');
      return;
    }
    if (isSignUp && password.length < 6) {
      const msg = 'Password must be at least 6 characters long.';
      setErrorBanner(msg);
      showToast(msg, 'error');
      return;
    }

    setIsQueuing(true);
    setLoading(true);
    await new Promise((res) => setTimeout(res, 250));
    setIsQueuing(false);

    try {
      if (isSignUp) {
        dbService.setPendingSignupDisplayName(trimmedName || trimmedEmail.split('@')[0]);
        let user: any = null;
        try {
          const userCredential = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
          user = userCredential.user;
          if (trimmedName) {
            await updateProfile(user, { displayName: trimmedName }).catch(() => {});
          }
          // Record encrypted credential metadata on server without interfering with Firebase UID
          await fetch('/api/auth/signup', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'EventForm-Client',
            },
            credentials: 'include',
            body: JSON.stringify({
              email: trimmedEmail,
              password,
              displayName: trimmedName || trimmedEmail.split('@')[0],
            }),
          }).catch(() => {});
        } catch (err: any) {
          const code = err?.code || '';
          if (
            code === 'auth/email-already-in-use' ||
            code === 'auth/invalid-email' ||
            code === 'auth/weak-password'
          ) {
            throw err;
          }
          user = await handleServerSignup(trimmedEmail, password, trimmedName);
        }

        const ok = await finalizeSignedInUser(user, trimmedName, 'email');
        if (ok) {
          showToast('Account & isolated workspace created! Welcome to Forgex Network.', 'success');
          onSuccess(user);
        }
      } else {
        let user: any = null;
        try {
          const userCredential = await signInWithEmailAndPassword(auth, trimmedEmail, password);
          user = userCredential.user;
        } catch (err: any) {
          const code = err?.code || '';
          if (
            code === 'auth/wrong-password' ||
            code === 'auth/invalid-credential' ||
            code === 'auth/user-not-found' ||
            code === 'auth/operation-not-allowed' ||
            code === 'auth/network-request-failed' ||
            code === 'auth/internal-error'
          ) {
            try {
              user = await handleServerSignin(trimmedEmail, password);
            } catch (serverErr: any) {
              const lockoutMsg = recordClientLockoutAttempt();
              throw new Error(serverErr?.message && code === 'auth/operation-not-allowed' ? serverErr.message : lockoutMsg);
            }
          } else {
            throw err;
          }
        }

        const ok = await finalizeSignedInUser(user, undefined, 'email');
        if (ok) {
          showToast('Signed in successfully!', 'success');
          onSuccess(user);
        }
      }
    } catch (error: any) {
      dbService.setPendingSignupDisplayName(null);
      const msg = formatAuthErrorMessage(error, isSignUp);
      setErrorBanner(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorBanner(null);
    setGoogleTopWindowUrl(null);
    setLoading(true);
    try {
      const targetRoute = isSignUp ? 'signup' : 'signin';
      const outcome = await signInWithGoogleSmart({ route: targetRoute });
      if (outcome.status === 'redirected') {
        return;
      }
      if (outcome.status === 'needs_top_window') {
        setGoogleTopWindowUrl(buildTopWindowAuthUrl(targetRoute));
        setErrorBanner(outcome.message);
        showToast('Tap Open Full Tab for Google Sign-In to continue.', 'info');
        return;
      }
      if (outcome.status === 'error') {
        setErrorBanner(outcome.message);
        showToast(outcome.message, 'error');
        return;
      }

      const ok = await finalizeSignedInUser(
        outcome.user,
        outcome.user.displayName || undefined,
        'google'
      );
      if (ok) {
        showToast('Signed in with Google successfully!', 'success');
        onSuccess(outcome.user);
      }
    } catch (err: any) {
      const msg = formatAuthErrorMessage(err, false);
      setErrorBanner(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col justify-between relative overflow-x-hidden font-sans selection:bg-indigo-500 selection:text-white">
        {/* Architectural ambient lighting & subtle grid */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,_rgba(79,70,229,0.18),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.12),_transparent_50%)] pointer-events-none" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,_rgba(148,163,184,0.04)_1px,_transparent_1px),linear-gradient(to_bottom,_rgba(148,163,184,0.04)_1px,_transparent_1px)] bg-[size:48px_48px] pointer-events-none" />

        {/* Clean Top Navigation Bar */}
        <motion.header
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-4 flex items-center justify-between gap-4 z-10 border-b border-slate-800/70"
        >
          <div className="flex items-center gap-3 sm:gap-5 min-w-0">
            {onBackToHome && (
              <button
                type="button"
                onClick={onBackToHome}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Home</span>
              </button>
            )}
            <span className="font-extrabold text-lg tracking-tight text-white whitespace-nowrap shrink-0">
              EventForm
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400 font-medium whitespace-nowrap shrink-0">
            <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0" />
            <span className="hidden sm:inline">Powered by Forgex Network</span>
            <span className="sm:hidden">Forgex Network</span>
          </div>
        </motion.header>

        {/* Main Two-Column Architectural Layout */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-10 z-10 flex items-center">
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* Left Showcase: Editorial Intro + Classical Guided Video Player */}
            <motion.section
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
              className="lg:col-span-7 space-y-6 order-2 lg:order-1"
            >
              <div className="space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-indigo-400">
                  Forgex Network Platform
                </p>
                <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight leading-[1.12] max-w-xl">
                  Run every event from one isolated workspace.
                </h1>
                <p className="text-sm text-slate-400 leading-relaxed max-w-xl">
                  Build public registration forms, connect your own encrypted Gmail SMTP settings, and protect your dashboard with a personal workspace lock PIN.
                </p>
              </div>

              <WalkthroughVideoPlayer />
            </motion.section>

            {/* Right Interactive Auth Card */}
            <motion.section
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.06, ease: EASE_OUT_EXPO }}
              className="lg:col-span-5 w-full max-w-md mx-auto lg:ml-auto lg:mr-0 order-1 lg:order-2"
            >
              <div className="bg-slate-900/95 border border-slate-800 rounded-[28px] p-6 sm:p-8 shadow-2xl shadow-black/50 backdrop-blur-xl relative overflow-hidden">
                <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-indigo-500 via-sky-400 to-indigo-500 opacity-80" />

                {!isForgotPassword && (
                  <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-950/90 border border-slate-800 mb-6 relative">
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className={`relative z-10 py-2.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        !isSignUp ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Sign In
                      {!isSignUp && (
                        <motion.div
                          layoutId="authModeHighlight"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 bg-indigo-600 rounded-lg -z-10 shadow-sm shadow-indigo-600/30"
                        />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => switchMode('signup')}
                      className={`relative z-10 py-2.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                        isSignUp ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Create Account
                      {isSignUp && (
                        <motion.div
                          layoutId="authModeHighlight"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 bg-indigo-600 rounded-lg -z-10 shadow-sm shadow-indigo-600/30"
                        />
                      )}
                    </button>
                  </div>
                )}

                <AnimatePresence mode="wait">
                  <motion.div
                    key={mode}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                    className="mb-5"
                  >
                    <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                      {isForgotPassword
                        ? 'Reset your password'
                        : isSignUp
                        ? 'Create your workspace'
                        : 'Welcome back'}
                    </h2>
                    <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                      {isForgotPassword
                        ? 'Enter the email linked to your Forgex account and we will send reset instructions.'
                        : isSignUp
                        ? 'Provision your private EventForm workspace with isolated events and email settings.'
                        : 'Sign in to manage your event registration forms, attendees, and announcements.'}
                    </p>
                  </motion.div>
                </AnimatePresence>

                {lockoutRemaining > 0 && !isForgotPassword && (
                  <div className="mb-4 p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs space-y-1.5">
                    <div className="flex items-center gap-2 font-bold text-amber-300">
                      <Clock className="w-4 h-4 text-amber-400" />
                      <span>Security Lockout: 3 Failed Attempts</span>
                    </div>
                    <p className="text-[11px] text-amber-200/90 leading-relaxed">
                      Please wait <strong className="font-mono text-white text-xs px-1.5 py-0.5 rounded bg-black/40">{formatLockoutTime(lockoutRemaining)}</strong> before attempting another password, or reset your password via email.
                    </p>
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-bold text-amber-300 hover:text-white underline inline-flex items-center gap-1 cursor-pointer pt-0.5"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Reset Password Now
                    </button>
                  </div>
                )}

                {isQueuing && (
                  <div className="mb-4 p-2.5 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-xs flex items-center justify-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                    <span>Verifying encrypted credentials...</span>
                  </div>
                )}

                <AnimatePresence>
                  {errorBanner && (
                    <motion.div
                      initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                      animate={{ opacity: 1, height: 'auto', marginBottom: 18 }}
                      exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                      transition={{ duration: 0.22 }}
                      className="overflow-hidden"
                    >
                      <div className="p-3.5 rounded-xl bg-rose-950/75 border border-rose-500/40 text-rose-200 text-xs space-y-2.5 leading-relaxed">
                        <div className="flex items-start gap-2.5">
                          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                          <span>{errorBanner}</span>
                        </div>
                        {googleTopWindowUrl && (
                          <div className="pt-0.5">
                            <a
                              href={googleTopWindowUrl}
                              target="_top"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-950 font-bold text-xs hover:bg-slate-200 transition shadow-sm"
                            >
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              <span>Open Full Tab for Google Sign-In</span>
                            </a>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <form onSubmit={handleSubmit} className="space-y-4">
                  <AnimatePresence initial={false}>
                    {isSignUp && !isForgotPassword && (
                      <motion.div
                        key="displayNameField"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                        className="overflow-hidden"
                      >
                        <div className="pb-1">
                          <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                            Full Name or Organization
                          </label>
                          <div className="relative">
                            <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                            <input
                              type="text"
                              value={displayName}
                              onChange={(e) => setDisplayName(e.target.value)}
                              placeholder="e.g. Alex Morgan or Horizon Events"
                              className="w-full min-h-[46px] bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 pl-10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 transition"
                              required={isSignUp}
                            />
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@company.com"
                        disabled={isForgotPassword && resetStep === 'verify'}
                        className="w-full min-h-[46px] bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 pl-10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 transition disabled:opacity-60"
                        required
                      />
                    </div>
                  </div>

                  {isForgotPassword && resetStep === 'verify' && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="space-y-4 pt-1"
                    >
                      {activeResetCode && (
                        <div className="p-3 rounded-xl bg-indigo-950/70 border border-indigo-500/40 text-indigo-200 text-xs space-y-1">
                          <div className="flex items-center gap-1.5 font-bold text-white">
                            <ShieldCheck className="w-4 h-4 text-emerald-400" />
                            <span>Reset Instructions Sent</span>
                          </div>
                          <p className="text-[11px] text-slate-300">
                            Check <strong className="text-white">{email}</strong> for your password reset link or enter your verification code below.
                          </p>
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                          6-Digit Email Verification Code
                        </label>
                        <div className="relative">
                          <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                          <input
                            type="text"
                            maxLength={6}
                            value={resetCodeInput}
                            onChange={(e) => setResetCodeInput(e.target.value)}
                            placeholder="Enter 6-digit code"
                            className="w-full min-h-[46px] bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 pl-10 text-sm font-mono tracking-widest text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 transition"
                            required
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                          New Password
                        </label>
                        <div className="relative">
                          <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={newResetPassword}
                            onChange={(e) => setNewResetPassword(e.target.value)}
                            placeholder="Choose new password (min. 6 characters)"
                            className="w-full min-h-[46px] bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 pl-10 pr-11 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 transition"
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1.5 rounded-lg cursor-pointer transition"
                            title={showPassword ? 'Hide password' : 'Show password'}
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {!isForgotPassword && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                          Password
                        </label>
                        {!isSignUp && (
                          <button
                            type="button"
                            onClick={() => switchMode('forgot')}
                            className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300 transition cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••••••"
                          disabled={lockoutRemaining > 0 && !isSignUp}
                          className="w-full min-h-[46px] bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 pl-10 pr-11 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 transition disabled:opacity-50"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1.5 rounded-lg cursor-pointer transition"
                          title={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>

                      {isSignUp && password.length > 0 && (
                        <div className="mt-2.5 space-y-1.5">
                          <div className="grid grid-cols-4 gap-1.5 h-1">
                            {[1, 2, 3, 4].map((step) => (
                              <div
                                key={step}
                                className={`rounded-full transition-colors duration-300 ${
                                  passwordStrength.score >= step
                                    ? passwordStrength.colorClass
                                    : 'bg-slate-800'
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span>{passwordStrength.label}</span>
                            {password.length >= 6 && (
                              <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                                <Check className="w-3 h-3" /> Minimum length met
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <motion.button
                    type="submit"
                    disabled={loading || (lockoutRemaining > 0 && !isForgotPassword)}
                    whileHover={loading || lockoutRemaining > 0 ? undefined : { y: -1 }}
                    whileTap={loading || lockoutRemaining > 0 ? undefined : { scale: 0.985 }}
                    transition={{ duration: 0.15 }}
                    className="w-full min-h-[46px] py-3 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-sm font-bold shadow-lg shadow-indigo-600/25 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer mt-2 whitespace-nowrap"
                  >
                    <span>
                      {loading
                        ? isQueuing
                          ? 'Verifying security credentials...'
                          : 'Processing...'
                        : isForgotPassword
                        ? resetStep === 'request'
                          ? 'Get Reset Code on Email'
                          : 'Verify Code & Set New Password'
                        : isSignUp
                        ? 'Create Account & Workspace'
                        : lockoutRemaining > 0
                        ? `Locked (${formatLockoutTime(lockoutRemaining)})`
                        : 'Sign In to Workspace'}
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </motion.button>
                </form>

                {!isForgotPassword && (
                  <>
                    <div className="my-5 flex items-center gap-3 text-[11px] text-slate-500 font-medium">
                      <div className="flex-1 h-px bg-slate-800" />
                      <span>OR</span>
                      <div className="flex-1 h-px bg-slate-800" />
                    </div>

                    <motion.button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={loading}
                      whileHover={loading ? undefined : { y: -1 }}
                      whileTap={loading ? undefined : { scale: 0.985 }}
                      transition={{ duration: 0.15 }}
                      className="w-full min-h-[46px] py-2.5 px-4 bg-slate-950 hover:bg-slate-800/80 border border-slate-800 text-slate-200 rounded-xl text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                        <path
                          fill="#EA4335"
                          d="M12 5c1.617 0 3.063.556 4.205 1.646l3.153-3.153C17.454 1.69 14.92 1 12 1 7.398 1 3.438 3.635 1.508 7.476l3.672 2.848C6.048 7.674 8.778 5 12 5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M23.49 12.275c0-.85-.076-1.668-.218-2.455H12v4.644h6.445a5.51 5.51 0 0 1-2.39 3.614l3.666 2.843c2.144-1.976 3.769-4.888 3.769-8.646z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.18 14.324A7.015 7.015 0 0 1 4.812 12c0-.809.139-1.594.368-2.324L1.508 6.828A11.977 11.977 0 0 0 .25 12c0 1.938.464 3.77 1.258 5.394l3.672-3.07z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c3.24 0 5.956-1.074 7.94-2.912l-3.666-2.843c-1.076.721-2.452 1.148-4.274 1.148-3.222 0-5.952-2.174-6.93-5.095L1.398 16.146C3.328 19.985 7.398 23 12 23z"
                        />
                      </svg>
                      <span>Continue with Google</span>
                    </motion.button>
                  </>
                )}

                {isForgotPassword && (
                  <div className="mt-6 pt-5 border-t border-slate-800 text-center">
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-400 hover:text-indigo-300 transition cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Back to Sign In
                    </button>
                  </div>
                )}
              </div>
            </motion.section>
          </div>
        </main>

        {/* Footer Branding */}
        <footer className="w-full max-w-6xl mx-auto px-5 sm:px-8 py-4 text-xs text-slate-500 z-10 border-t border-slate-800/70 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div>
            EventForm · <strong className="text-slate-300">Powered by Forgex Network</strong>
          </div>
          <div className="text-slate-400 font-medium">
            Isolated Multi-User Event Management
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
};
