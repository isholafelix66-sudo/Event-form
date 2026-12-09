import React, { useState, useMemo, useEffect } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
} from 'firebase/auth';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { auth } from '../lib/firebase';
import {
  dbService,
  setUserMemoryToken,
  scrubLegacyCredentialStorage,
  ACCOUNT_NOT_FOUND_MESSAGE,
  REACTIVATION_REQUIRED_MESSAGE,
} from '../services/db';
import { useToast } from '../context/ToastContext';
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
  Send,
  CheckCircle2,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface AuthScreenProps {
  onSuccess: (user?: any) => void;
  suspendedMessage?: string | null;
  initialMode?: 'signin' | 'signup' | 'reactivate';
  initialEmail?: string;
  onBackToHome?: () => void;
}

type AuthMode = 'signin' | 'signup' | 'forgot' | 'reactivate';

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

function formatAuthErrorMessage(err: any, isSignUp: boolean): string {
  const raw = String(err?.code || err?.message || err || '');
  if (/account-deleted|account not found\. your account is no longer available/i.test(raw)) {
    return ACCOUNT_NOT_FOUND_MESSAGE;
  }
  if (/requires-reactivation|restored from the universal admin archive/i.test(raw)) {
    return REACTIVATION_REQUIRED_MESSAGE;
  }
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
  if (/operation-not-allowed/i.test(raw)) {
    return 'Email & Password sign-in is temporarily unavailable. Please try again shortly.';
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
  initialEmail = '',
  onBackToHome,
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [isQueuing, setIsQueuing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(suspendedMessage);
  const [isSuspendedAccount, setIsSuspendedAccount] = useState<boolean>(
    Boolean(suspendedMessage && /suspended/i.test(suspendedMessage))
  );
  const [showAppealForm, setShowAppealForm] = useState(false);
  const [appealName, setAppealName] = useState('');
  const [appealMessage, setAppealMessage] = useState('');
  const [appealSubmitting, setAppealSubmitting] = useState(false);
  const [appealSubmittedMsg, setAppealSubmittedMsg] = useState<string | null>(null);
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
  const [resetInstructionsSent, setResetInstructionsSent] = useState(false);

  // Restored Account Reactivation States
  const [reactivateMethod, setReactivateMethod] = useState<'password' | 'code'>('password');
  const [reactivateCurrentPassword, setReactivateCurrentPassword] = useState('');
  const [reactivateCode, setReactivateCode] = useState('');
  const [reactivateNewPassword, setReactivateNewPassword] = useState('');
  const [reactivateCodeSent, setReactivateCodeSent] = useState(false);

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
    if (initialEmail) {
      setEmail(initialEmail);
    }
    setErrorBanner(suspendedMessage);
    setIsSuspendedAccount(Boolean(suspendedMessage && /suspended/i.test(suspendedMessage)));
  }, [initialMode, initialEmail, suspendedMessage]);

  const isSignUp = mode === 'signup';
  const isForgotPassword = mode === 'forgot';
  const isReactivate = mode === 'reactivate';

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
    setErrorBanner(nextMode === 'reactivate' ? REACTIVATION_REQUIRED_MESSAGE : null);
    setIsSuspendedAccount(false);
    setShowAppealForm(false);
    setAppealMessage('');
    setAppealSubmittedMsg(null);
    setResetStep('request');
    setResetCodeInput('');
    setNewResetPassword('');
    setResetInstructionsSent(false);
    setReactivateCurrentPassword('');
    setReactivateCode('');
    setReactivateNewPassword('');
    setReactivateCodeSent(false);
  };

  const recordClientLockoutAttempt = () => {
    const nextAttempts = failedAttempts + 1;
    setFailedAttempts(nextAttempts);
    localStorage.setItem('eventform_auth_failed_attempts', String(nextAttempts));
    if (nextAttempts >= 5) {
      const lockoutUntil = Date.now() + 5 * 60 * 1000;
      localStorage.setItem('eventform_auth_lockout_until', String(lockoutUntil));
      setLockoutRemaining(300);
      return 'Too many failed attempts (5/5). Account temporarily locked for 5 minutes.';
    }
    return `Invalid email or password. Attempt ${nextAttempts} of 5 before a 5-minute security cooldown.`;
  };

  const finalizeSignedInUser = async (
    user: any,
    customName?: string,
    provider: 'google' | 'email' = 'email',
    syncCredential?: string
  ) => {
    localStorage.removeItem('eventform_auth_lockout_until');
    localStorage.setItem('eventform_auth_failed_attempts', '0');
    setFailedAttempts(0);
    setLockoutRemaining(0);

    const profile = await dbService.syncUserProfile(user, customName, {
      provider,
      isLoginEvent: true,
      ...(syncCredential ? { syncCredential } : {}),
    });
    if (profile.status === 'suspended') {
      await signOut(auth).catch(() => {});
      setUserMemoryToken(null);
      dbService.clearClientSessionCaches();
      const msg =
        'Your Forgex Network account is currently suspended. You can submit a review appeal to our Support Team below.';
      setIsSuspendedAccount(true);
      setErrorBanner(msg);
      showToast(msg, 'error');
      return false;
    }
    return true;
  };

  const handleRequestPasswordResetCode = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      showToast('Please enter your email address to receive verification instructions.', 'error');
      return;
    }

    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/auth/reset-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EventForm-Client',
        },
        credentials: 'include',
        body: JSON.stringify({ email: trimmedEmail }),
      });
      const data = await safeParseAuthJson(res);
      if (!res.ok || !data?.success || !data?.emailDelivered) {
        const errMsg = data?.message || 'Unable to send 6-digit verification code right now.';
        setErrorBanner(errMsg);
        showToast(errMsg, 'error');
        return;
      }

      setResetInstructionsSent(true);
      setResetStep('verify');
      showToast(
        data.message || `6-digit verification code sent to ${trimmedEmail}!`,
        'success'
      );
    } catch {
      const msg = 'Failed to dispatch password reset instructions. Please retry.';
      setErrorBanner(msg);
      showToast(msg, 'error');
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

    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EventForm-Client',
        },
        credentials: 'include',
        body: JSON.stringify({
          email: trimmedEmail,
          code: trimmedCode,
          newPassword: trimmedNewPass,
        }),
      });
      const data = await safeParseAuthJson(res);
      if (!res.ok || !data?.success) {
        const errMsg = data?.message || 'Invalid or expired verification code. Please request a new code.';
        setErrorBanner(errMsg);
        showToast(errMsg, 'error');
        return;
      }

      localStorage.removeItem('eventform_auth_lockout_until');
      localStorage.setItem('eventform_auth_failed_attempts', '0');
      setFailedAttempts(0);
      setLockoutRemaining(0);

      switchMode('signin');
      setPassword(trimmedNewPass);
      showToast('Password updated! Please sign in with your new password.', 'success');
    } catch {
      const msg = 'Unable to verify reset code right now. Please try again.';
      setErrorBanner(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const safeParseAuthJson = async (res: Response): Promise<Record<string, any> | null> => {
    try {
      const text = await res.text();
      if (!text) return null;
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : null;
    } catch {
      return null;
    }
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
    const data = await safeParseAuthJson(res);
    if (!res.ok || !data?.success) {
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
    const data = await safeParseAuthJson(res);
    if (!res.ok || !data?.success) {
      if (data?.suspended || /suspended/i.test(String(data?.code || data?.message || ''))) {
        throw {
          code: 'auth/account-suspended',
          message:
            data?.message ||
            'Your Forgex Network account is currently suspended. Submit an appeal below to our Support Team.',
        };
      }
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
    setIsSuspendedAccount(false);
    setShowAppealForm(false);
    setAppealSubmittedMsg(null);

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
      if (isReactivate) {
        if (!reactivateNewPassword || reactivateNewPassword.length < 6) {
          const msg = 'Please choose a new password of at least 6 characters.';
          setErrorBanner(msg);
          showToast(msg, 'error');
          setLoading(false);
          return;
        }
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EventForm-Client',
        };
        if (auth.currentUser) {
          const idTok = await auth.currentUser.getIdToken().catch(() => '');
          if (idTok) {
            headers['Authorization'] = `Bearer ${idTok}`;
            headers['X-Firebase-Id-Token'] = idTok;
          }
        }
        const res = await fetch('/api/auth/reactivate', {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({
            email: trimmedEmail,
            ...(reactivateMethod === 'password'
              ? { currentPassword: reactivateCurrentPassword }
              : { code: reactivateCode.trim() }),
            newPassword: reactivateNewPassword,
          }),
        });
        const data = await safeParseAuthJson(res);
        if (!res.ok || !data?.success) {
          const errMsg = data?.message || 'Unable to reactivate account. Verify your identity and try again.';
          setErrorBanner(errMsg);
          showToast(errMsg, 'error');
          setLoading(false);
          return;
        }
        if (data.userToken) {
          setUserMemoryToken(data.userToken);
        }
        const ok = await finalizeSignedInUser(data.user, undefined, 'email', reactivateNewPassword);
        if (ok) {
          showToast('Account reactivated successfully! Welcome back.', 'success');
          onSuccess(data.user);
        }
        setLoading(false);
        return;
      }

      if (isSignUp) {
        dbService.setPendingSignupDisplayName(trimmedName || trimmedEmail.split('@')[0]);
        let user: any = null;
        try {
          const userCredential = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
          user = userCredential.user;
          if (trimmedName) {
            await updateProfile(user, { displayName: trimmedName }).catch(() => {});
          }
          const idToken = await user.getIdToken().catch(() => '');
          // Record encrypted credential metadata on server linked directly to the Firebase UID
          const signupRes = await fetch('/api/auth/signup', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'EventForm-Client',
              ...(idToken
                ? {
                    Authorization: `Bearer ${idToken}`,
                    'X-Firebase-Id-Token': idToken,
                  }
                : {}),
            },
            credentials: 'include',
            body: JSON.stringify({
              email: trimmedEmail,
              password,
              displayName: trimmedName || trimmedEmail.split('@')[0],
            }),
          }).catch(() => null);
          if (!signupRes) {
            await signOut(auth).catch(() => {});
            throw {
              code: 'auth/server-verification-failed',
              message: 'Unable to reach the server to verify your registration. Please try again.',
            };
          }
          const signupData = await safeParseAuthJson(signupRes);
          if (!signupRes.ok || signupData?.success === false) {
            if (signupRes.status === 403 || signupData?.accountDeleted || signupData?.requiresReactivation) {
              await user.delete().catch(() => {});
              await signOut(auth).catch(() => {});
              throw {
                code: signupData?.code || 'auth/account-deleted',
                message: signupData?.message || ACCOUNT_NOT_FOUND_MESSAGE,
              };
            }
          } else if (signupData?.userToken) {
            setUserMemoryToken(signupData.userToken);
          }
        } catch (err: any) {
          const code = err?.code || '';
          if (code === 'auth/email-already-in-use') {
            // Check if this was a deleted account being reopened
            try {
              user = await handleServerSignup(trimmedEmail, password, trimmedName);
              try {
                const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
                user = cred.user;
              } catch {
                try {
                  const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
                  user = cred.user;
                } catch {
                  // Use server-authenticated user
                }
              }
            } catch (serverErr: any) {
              throw serverErr;
            }
          } else if (
            code === 'auth/invalid-email' ||
            code === 'auth/weak-password' ||
            code === 'auth/account-deleted' ||
            code === 'auth/requires-reactivation' ||
            code === 'auth/server-verification-failed'
          ) {
            throw err;
          } else {
            user = await handleServerSignup(trimmedEmail, password, trimmedName);
          }
        }

        const ok = await finalizeSignedInUser(user, trimmedName, 'email', password);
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
              if (serverErr?.code === 'auth/account-suspended') {
                throw {
                  code: 'auth/account-suspended',
                  message:
                    serverErr?.message ||
                    'Your Forgex Network account is currently suspended. Submit an appeal below to our Support Team.',
                };
              }
              if (serverErr?.code === 'auth/account-deleted') {
                throw {
                  code: 'auth/account-deleted',
                  message: serverErr?.message || ACCOUNT_NOT_FOUND_MESSAGE,
                };
              }
              if (serverErr?.code === 'auth/requires-reactivation') {
                setMode('reactivate');
                setReactivateMethod('password');
                setReactivateCurrentPassword(password);
                setErrorBanner(serverErr?.message || REACTIVATION_REQUIRED_MESSAGE);
                setLoading(false);
                return;
              }
              const lockoutMsg = recordClientLockoutAttempt();
              throw new Error(serverErr?.message && code === 'auth/operation-not-allowed' ? serverErr.message : lockoutMsg);
            }
          } else {
            throw err;
          }
        }

        const ok = await finalizeSignedInUser(user, undefined, 'email', password);
        if (ok) {
          showToast('Signed in successfully!', 'success');
          onSuccess(user);
        }
      }
    } catch (error: any) {
      dbService.setPendingSignupDisplayName(null);
      if (error?.code === 'auth/account-suspended') {
        await signOut(auth).catch(() => {});
        setUserMemoryToken(null);
        setIsSuspendedAccount(true);
        setErrorBanner(
          error?.message ||
            'Your Forgex Network account is currently suspended. Submit an appeal below to our Support Team.'
        );
        return;
      }
      if (error?.code === 'auth/requires-reactivation') {
        await signOut(auth).catch(() => {});
        setUserMemoryToken(null);
        setMode('reactivate');
        if (error?.email) setEmail(error.email);
        setErrorBanner(error?.message || REACTIVATION_REQUIRED_MESSAGE);
        return;
      }
      if (
        error?.code === 'auth/account-deleted' ||
        error?.code === 'auth/server-verification-failed' ||
        auth.currentUser
      ) {
        await signOut(auth).catch(() => {});
        setUserMemoryToken(null);
      }
      const msg = formatAuthErrorMessage(error, isSignUp);
      setErrorBanner(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#050706] text-zinc-100 flex flex-col justify-between relative overflow-x-hidden font-sans selection:bg-[#A3E635] selection:text-[#050706]">
        {/* Atmospheric Obsidian & Electric Lime Glows */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_65%_50%_at_75%_14%,_rgba(163,230,53,0.16),_transparent_62%),radial-gradient(ellipse_50%_40%_at_12%_82%,_rgba(132,204,22,0.10),_transparent_55%)] pointer-events-none" />
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 640"
          fill="none"
          className="pointer-events-none absolute top-0 left-0 w-full h-[520px] opacity-30"
          preserveAspectRatio="none"
        >
          <path
            d="M-80 140C220 200 380 40 680 110C980 180 1200 380 1520 240"
            stroke="url(#auth-lime-arc)"
            strokeWidth="2"
          />
          <defs>
            <linearGradient id="auth-lime-arc" x1="0" y1="0" x2="1440" y2="300" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#A3E635" stopOpacity="0.4" />
              <stop offset="50%" stopColor="#A3E635" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#A3E635" stopOpacity="0.5" />
            </linearGradient>
          </defs>
        </svg>

        {/* Clean Top Navigation Bar */}
        <motion.header
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
          className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-4 flex items-center justify-between gap-4 z-10 border-b border-white/10"
        >
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            {onBackToHome && (
              <button
                type="button"
                onClick={onBackToHome}
                className="min-h-[38px] px-3 py-1.5 rounded-full bg-[#0D110E] hover:bg-white/10 border border-white/15 text-xs font-semibold text-zinc-200 hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#A3E635] shrink-0" />
                <span>Home</span>
              </button>
            )}
            <BrandLogo variant="dark" size="sm" />
          </div>

          <div className="flex items-center gap-2 text-xs text-zinc-400 font-medium whitespace-nowrap shrink-0">
            <ShieldCheck className="w-4 h-4 text-[#A3E635] shrink-0" />
            <span className="hidden sm:inline">
              Powered by <span className="italic font-bold text-[#A3E635]">ForgeX</span> Network
            </span>
            <span className="sm:hidden">
              <span className="italic font-bold text-[#A3E635]">ForgeX</span> Network
            </span>
          </div>
        </motion.header>

        {/* Main Centered Auth Card Layout */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-12 z-10 flex items-center justify-center">
          <motion.section
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
            className="w-full max-w-md mx-auto"
          >
            <div className="bg-[#0D110E]/95 border border-lime-400/25 rounded-[28px] p-6 sm:p-8 shadow-2xl shadow-black/90 backdrop-blur-xl relative overflow-hidden">
              <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-lime-500/40 via-[#A3E635] to-lime-500/40" />

              {!isForgotPassword && !isReactivate && (
                <div className="grid grid-cols-2 p-1 rounded-xl bg-[#050706] border border-white/10 mb-6 relative">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className={`relative z-10 py-2.5 text-xs font-extrabold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      !isSignUp ? 'text-[#050706]' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Sign In
                    {!isSignUp && (
                      <motion.div
                        layoutId="authModeHighlight"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 bg-[#A3E635] rounded-lg -z-10 shadow-sm shadow-lime-400/25"
                      />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className={`relative z-10 py-2.5 text-xs font-extrabold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      isSignUp ? 'text-[#050706]' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Create Account
                    {isSignUp && (
                      <motion.div
                        layoutId="authModeHighlight"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 bg-[#A3E635] rounded-lg -z-10 shadow-sm shadow-lime-400/25"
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
                    {isReactivate
                      ? 'Reactivate Restored Account'
                      : isForgotPassword
                      ? 'Reset your password'
                      : isSignUp
                      ? 'Create your workspace'
                      : 'Welcome back'}
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                    {isReactivate
                      ? 'Verify your identity and set a new password to complete secure account reactivation.'
                      : isForgotPassword
                      ? 'Enter the email linked to your ForgeX account and we will send reset instructions.'
                      : isSignUp
                      ? 'Provision your private EventForm workspace with isolated events and email settings.'
                      : 'Sign in to manage your event registration forms, attendees, and announcements.'}
                  </p>
                </motion.div>
              </AnimatePresence>

              {lockoutRemaining > 0 && !isForgotPassword && !isReactivate && (
                <div className="mb-4 p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-amber-300">
                    <Clock className="w-4 h-4 text-amber-400" />
                    <span>Security Lockout: 5 Failed Attempts</span>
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
                <div className="mb-4 p-2.5 rounded-xl bg-lime-400/15 border border-lime-400/30 text-[#A3E635] text-xs flex items-center justify-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#A3E635]" />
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

                      {isSuspendedAccount && !appealSubmittedMsg && !showAppealForm && (
                        <button
                          type="button"
                          onClick={() => setShowAppealForm(true)}
                          className="w-full py-2 px-3 rounded-lg bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Appeal Account Status to Support Team
                        </button>
                      )}

                      {isSuspendedAccount && appealSubmittedMsg && (
                        <div className="p-2.5 rounded-lg bg-lime-400/15 border border-lime-400/35 text-lime-200 text-[11px] flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-[#A3E635] shrink-0 mt-0.5" />
                          <span>{appealSubmittedMsg}</span>
                        </div>
                      )}

                      {isSuspendedAccount && showAppealForm && !appealSubmittedMsg && (
                        <div className="pt-2 border-t border-rose-500/30 space-y-2.5">
                          <div className="text-[11px] font-bold text-white">
                            Submit Appeal to Support Team
                          </div>
                          <input
                            type="text"
                            value={appealName}
                            onChange={(e) => setAppealName(e.target.value)}
                            placeholder="Your name (optional)"
                            className="w-full bg-[#050706] border border-white/15 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635]"
                          />
                          <textarea
                            rows={3}
                            value={appealMessage}
                            onChange={(e) => setAppealMessage(e.target.value)}
                            placeholder="Explain why your workspace should be reinstated (min 10 chars)..."
                            className="w-full bg-[#050706] border border-white/15 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] resize-none"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={appealSubmitting}
                              onClick={async () => {
                                const trimmedEmail = email.trim();
                                const trimmedMsg = appealMessage.trim();
                                if (!trimmedEmail) {
                                  showToast('Enter your suspended account email first.', 'error');
                                  return;
                                }
                                if (trimmedMsg.length < 10) {
                                  showToast('Please provide at least 10 characters explaining your appeal.', 'error');
                                  return;
                                }
                                setAppealSubmitting(true);
                                try {
                                  const res = await dbService.submitSuspensionAppeal({
                                    email: trimmedEmail,
                                    name: appealName.trim() || undefined,
                                    message: trimmedMsg,
                                  });
                                  setAppealSubmittedMsg(
                                    res.message ||
                                      'Your appeal has been submitted to our Support Team for review.'
                                  );
                                  setShowAppealForm(false);
                                  showToast('Appeal submitted to Support Team.', 'success');
                                } catch (err: any) {
                                  showToast(err?.message || 'Failed to submit appeal to Support Team.', 'error');
                                } finally {
                                  setAppealSubmitting(false);
                                }
                              }}
                              className="flex-1 py-2 px-3 rounded-lg bg-[#A3E635] hover:bg-[#B4F71E] disabled:opacity-50 text-[#050706] font-extrabold text-xs inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              {appealSubmitting ? 'Submitting...' : 'Send Appeal to Support Team'}
                            </button>
                            <button
                              type="button"
                              disabled={appealSubmitting}
                              onClick={() => setShowAppealForm(false)}
                              className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 font-bold text-xs cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <form onSubmit={handleSubmit} className="space-y-4">
                <AnimatePresence initial={false}>
                  {isSignUp && !isForgotPassword && !isReactivate && (
                    <motion.div
                      key="displayNameField"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                      className="overflow-hidden"
                    >
                      <div className="pb-1">
                        <label className="block text-[11px] font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                          Full Name or Organization
                        </label>
                        <div className="relative">
                          <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                          <input
                            type="text"
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            placeholder="e.g. Alex Morgan or Horizon Events"
                            className="w-full min-h-[46px] bg-[#050706] border border-white/10 rounded-xl px-4 py-2.5 pl-10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] focus:ring-2 focus:ring-lime-400/25 transition"
                            required={isSignUp}
                          />
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div>
                  <label className="block text-[11px] font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com"
                      disabled={isForgotPassword && resetStep === 'verify'}
                      className="w-full min-h-[46px] bg-[#050706] border border-white/10 rounded-xl px-4 py-2.5 pl-10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] focus:ring-2 focus:ring-lime-400/25 transition disabled:opacity-60"
                      required
                    />
                  </div>
                </div>

                {isReactivate && (
                  <div className="space-y-4 pt-1">
                    <div className="grid grid-cols-2 p-1 rounded-xl bg-[#050706] border border-white/10">
                      <button
                        type="button"
                        onClick={() => setReactivateMethod('password')}
                        className={`py-2 text-xs font-bold rounded-lg transition cursor-pointer ${
                          reactivateMethod === 'password'
                            ? 'bg-[#A3E635] text-[#050706]'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Prior Password
                      </button>
                      <button
                        type="button"
                        onClick={() => setReactivateMethod('code')}
                        className={`py-2 text-xs font-bold rounded-lg transition cursor-pointer ${
                          reactivateMethod === 'code'
                            ? 'bg-[#A3E635] text-[#050706]'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        6-Digit Email Code
                      </button>
                    </div>

                    {reactivateMethod === 'password' ? (
                      <div>
                        <label className="block text-[11px] font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                          Prior Account Password
                        </label>
                        <div className="relative">
                          <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={reactivateCurrentPassword}
                            onChange={(e) => setReactivateCurrentPassword(e.target.value)}
                            placeholder="Enter previous password"
                            className="w-full min-h-[46px] bg-[#050706] border border-white/10 rounded-xl px-4 py-2.5 pl-10 pr-11 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] focus:ring-2 focus:ring-lime-400/25 transition"
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 p-1.5 rounded-lg cursor-pointer transition"
                            title={showPassword ? 'Hide password' : 'Show password'}
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-[11px] font-bold text-zinc-300 uppercase tracking-wider">
                            6-Digit Verification Code
                          </label>
                          <button
                            type="button"
                            onClick={async () => {
                              const trimmed = email.trim();
                              if (!trimmed) {
                                showToast('Enter your account email first.', 'error');
                                return;
                              }
                              setLoading(true);
                              try {
                                const res = await fetch('/api/auth/reset-code', {
                                  method: 'POST',
                                  headers: {
                                    'Content-Type': 'application/json',
                                    'X-Requested-With': 'EventForm-Client',
                                  },
                                  credentials: 'include',
                                  body: JSON.stringify({ email: trimmed }),
                                });
                                const data = await safeParseAuthJson(res);
                                if (!res.ok || !data?.success) {
                                  showToast(data?.message || 'Unable to send verification code.', 'error');
                                } else {
                                  setReactivateCodeSent(true);
                                  showToast(`Verification code sent to ${trimmed}.`, 'success');
                                }
                              } catch {
                                showToast('Failed to send verification code.', 'error');
                              } finally {
                                setLoading(false);
                              }
                            }}
                            className="text-[11px] font-bold text-[#A3E635] hover:text-lime-300 cursor-pointer"
                          >
                            {reactivateCodeSent ? 'Resend Code' : 'Send Code to Email'}
                          </button>
                        </div>
                        <input
                          type="text"
                          maxLength={6}
                          value={reactivateCode}
                          onChange={(e) => setReactivateCode(e.target.value)}
                          placeholder="Enter 6-digit code"
                          className="w-full min-h-[46px] bg-[#050706] border border-white/10 rounded-xl px-4 py-2.5 text-sm font-mono tracking-widest text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] focus:ring-2 focus:ring-lime-400/25 transition"
                          required
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                        New Active Password
                      </label>
                      <div className="relative">
                        <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={reactivateNewPassword}
                          onChange={(e) => setReactivateNewPassword(e.target.value)}
                          placeholder="Choose new password (min. 6 characters)"
                          className="w-full min-h-[46px] bg-[#050706] border border-white/10 rounded-xl px-4 py-2.5 pl-10 pr-11 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] focus:ring-2 focus:ring-lime-400/25 transition"
                          required
                        />
                      </div>
                    </div>
                  </div>
                )}

                {isForgotPassword && resetStep === 'verify' && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="space-y-4 pt-1"
                  >
                    {resetInstructionsSent && (
                      <div className="p-3 rounded-xl bg-lime-400/10 border border-lime-400/30 text-lime-200 text-xs space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-bold text-white">
                            <ShieldCheck className="w-4 h-4 text-[#A3E635]" />
                            <span>Reset Instructions Sent</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setResetStep('request');
                              setResetCodeInput('');
                            }}
                            className="text-[11px] font-bold text-[#A3E635] hover:text-lime-300 cursor-pointer"
                          >
                            Resend
                          </button>
                        </div>
                        <p className="text-[11px] text-zinc-300">
                          Check <strong className="text-white">{email}</strong> for your 6-digit verification code and enter it below with your new password.
                        </p>
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                        6-Digit Email Verification Code
                      </label>
                      <div className="relative">
                        <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                        <input
                          type="text"
                          maxLength={6}
                          value={resetCodeInput}
                          onChange={(e) => setResetCodeInput(e.target.value)}
                          placeholder="Enter 6-digit code"
                          className="w-full min-h-[46px] bg-[#050706] border border-white/10 rounded-xl px-4 py-2.5 pl-10 text-sm font-mono tracking-widest text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] focus:ring-2 focus:ring-lime-400/25 transition"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                        New Password
                      </label>
                      <div className="relative">
                        <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={newResetPassword}
                          onChange={(e) => setNewResetPassword(e.target.value)}
                          placeholder="Choose new password (min. 6 characters)"
                          className="w-full min-h-[46px] bg-[#050706] border border-white/10 rounded-xl px-4 py-2.5 pl-10 pr-11 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] focus:ring-2 focus:ring-lime-400/25 transition"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 p-1.5 rounded-lg cursor-pointer transition"
                          title={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}

                {!isForgotPassword && !isReactivate && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[11px] font-bold text-zinc-300 uppercase tracking-wider">
                        Password
                      </label>
                      {!isSignUp && (
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-[11px] font-semibold text-[#A3E635] hover:text-lime-300 transition cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        disabled={lockoutRemaining > 0 && !isSignUp}
                        className="w-full min-h-[46px] bg-[#050706] border border-white/10 rounded-xl px-4 py-2.5 pl-10 pr-11 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] focus:ring-2 focus:ring-lime-400/25 transition disabled:opacity-50"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 p-1.5 rounded-lg cursor-pointer transition"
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
                                  ? step >= 3
                                    ? 'bg-[#A3E635]'
                                    : passwordStrength.colorClass
                                  : 'bg-zinc-800'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-zinc-400">
                          <span>{passwordStrength.label}</span>
                          {password.length >= 6 && (
                            <span className="inline-flex items-center gap-1 text-[#A3E635] font-medium">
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
                  disabled={loading || (lockoutRemaining > 0 && !isForgotPassword && !isReactivate)}
                  whileHover={loading || lockoutRemaining > 0 ? undefined : { y: -1 }}
                  whileTap={loading || lockoutRemaining > 0 ? undefined : { scale: 0.985 }}
                  transition={{ duration: 0.15 }}
                  className="w-full min-h-[46px] py-3 px-4 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] rounded-full text-sm font-extrabold shadow-lg shadow-lime-400/20 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer mt-2 whitespace-nowrap"
                >
                  <span>
                    {loading
                      ? isQueuing
                        ? 'Verifying security credentials...'
                        : 'Processing...'
                      : isReactivate
                      ? 'Reactivate Account'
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

              {(isForgotPassword || isReactivate) && (
                <div className="mt-6 pt-5 border-t border-white/10 text-center">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#A3E635] hover:text-lime-300 transition cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Sign In
                  </button>
                </div>
              )}
            </div>
          </motion.section>
        </main>

        {/* Footer Branding */}
        <footer className="w-full max-w-6xl mx-auto px-5 sm:px-8 py-4 text-xs text-zinc-500 z-10 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div>
            EventForm · Powered by{' '}
            <strong className="italic text-[#A3E635]">ForgeX</strong>{' '}
            <span className="text-zinc-300 font-semibold">Network</span>
          </div>
          <div className="text-zinc-400 font-medium">
            Isolated Multi-User Event Management
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
};
