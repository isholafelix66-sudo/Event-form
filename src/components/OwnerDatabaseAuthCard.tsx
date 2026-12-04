import React, { useState, useEffect } from 'react';
import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { auth } from '../lib/firebase';
import { dbService, UNIVERSAL_ADMIN_EMAIL } from '../services/db';
import { useToast } from '../context/ToastContext';
import {
  Lock,
  Mail,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  LogOut,
  ArrowRight,
  Database,
} from 'lucide-react';

interface OwnerDatabaseAuthCardProps {
  onSynced?: (count: number) => void;
  compact?: boolean;
}

export const OwnerDatabaseAuthCard: React.FC<OwnerDatabaseAuthCardProps> = ({
  onSynced,
  compact = false,
}) => {
  const { showToast } = useToast();
  const [firebaseUser, setFirebaseUser] = useState<User | null>(auth.currentUser);
  const [email, setEmail] = useState(UNIVERSAL_ADMIN_EMAIL);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetSending, setResetSending] = useState(false);
  const [verifySending, setVerifySending] = useState(false);
  const [statusNote, setStatusNote] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
    });
    return () => unsub();
  }, []);

  const isOwnerEmail =
    Boolean(firebaseUser?.email) &&
    firebaseUser!.email!.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase();

  const refreshAndPull = async () => {
    setLoading(true);
    setStatusNote(null);
    try {
      if (auth.currentUser) {
        await auth.currentUser.reload();
        await auth.currentUser.getIdToken(true);
      }
      dbService.notifyAuthRefreshed();
      const result = await dbService.restoreWorshipEncounterData();
      if (result.permissionDenied) {
        if (auth.currentUser && !auth.currentUser.emailVerified) {
          setStatusNote({
            type: 'info',
            text: 'Your owner email is signed in, but Firebase requires a verified email to read attendee details.',
          });
        } else {
          setStatusNote({
            type: 'error',
            text: `Signed in as ${auth.currentUser?.email || 'unknown'}, which does not have owner read access on protected responses.`,
          });
        }
      } else {
        showToast(
          `Database connected! Loaded ${result.count} registration(s) for ${result.form?.title || 'Worship Encounter 2026'}.`,
          'success'
        );
        onSynced?.(result.count);
      }
    } catch (err: any) {
      setStatusNote({
        type: 'error',
        text: err?.message || 'Could not refresh database session.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = email.trim();
    if (!targetEmail || !password) {
      setStatusNote({ type: 'error', text: 'Enter both your owner email and password.' });
      return;
    }

    setLoading(true);
    setStatusNote(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, targetEmail, password);
      await cred.user.getIdToken(true);
      if (!cred.user.emailVerified) {
        setStatusNote({
          type: 'info',
          text: 'Signed in! Click "Send Verification Email" below so Firestore unlocks all attendee records.',
        });
        setLoading(false);
        return;
      }
      await refreshAndPull();
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/user-not-found') {
        setStatusNote({
          type: 'error',
          text: 'Incorrect password or password not yet set for this email. Click "Send Password Setup / Reset Email" below to set your password.',
        });
      } else if (code === 'auth/too-many-requests') {
        setStatusNote({
          type: 'error',
          text: 'Too many sign-in attempts. Wait a moment or reset your password via email.',
        });
      } else {
        setStatusNote({
          type: 'error',
          text: err?.message || 'Unable to sign in with Email & Password.',
        });
      }
      setLoading(false);
    }
  };

  const handleSendPasswordReset = async () => {
    const targetEmail = email.trim() || UNIVERSAL_ADMIN_EMAIL;
    setResetSending(true);
    setStatusNote(null);
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      setStatusNote({
        type: 'success',
        text: `Password setup/reset link sent to ${targetEmail}. Open your inbox, set your password, and sign in above.`,
      });
      showToast(`Password setup email sent to ${targetEmail}`, 'success');
    } catch (err: any) {
      setStatusNote({
        type: 'error',
        text: err?.message || 'Failed to send password setup email.',
      });
    } finally {
      setResetSending(false);
    }
  };

  const handleSendVerification = async () => {
    if (!auth.currentUser) return;
    setVerifySending(true);
    setStatusNote(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setStatusNote({
        type: 'success',
        text: `Verification email sent to ${auth.currentUser.email}. Click the link in your email, then click "I Verified — Load Registrations".`,
      });
    } catch (err: any) {
      setStatusNote({
        type: 'error',
        text: err?.message || 'Failed to send verification email.',
      });
    } finally {
      setVerifySending(false);
    }
  };

  return (
    <div
      className={`bg-white border border-lime-200 rounded-3xl shadow-sm ${
        compact ? 'p-4 sm:p-5' : 'p-5 sm:p-7'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start gap-4">
        <div className="w-11 h-11 rounded-2xl bg-lime-50 border border-lime-200 flex items-center justify-center shrink-0">
          <Database className="w-5 h-5 text-lime-700" />
        </div>

        <div className="flex-1 space-y-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-gray-900">
                Connect Owner Email to Load Protected Attendee Registrations
              </h3>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                <Lock className="w-3 h-3" /> Security Rule Gate
              </span>
            </div>
            <p className="text-xs text-gray-600 mt-1 leading-relaxed">
              Your event form and banner image are loaded from Firestore, while attendee emails and phone numbers require an authenticated{' '}
              <strong className="text-gray-900">{UNIVERSAL_ADMIN_EMAIL}</strong> session under Firestore security rules.
            </p>
          </div>

          {statusNote && (
            <div
              className={`p-3 rounded-2xl text-xs font-medium flex items-start gap-2 border ${
                statusNote.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : statusNote.type === 'info'
                  ? 'bg-lime-50 border-lime-300 text-lime-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {statusNote.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{statusNote.text}</span>
            </div>
          )}

          {firebaseUser && isOwnerEmail && !firebaseUser.emailVerified ? (
            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3">
              <p className="text-xs font-semibold text-amber-900">
                Signed in as <strong>{firebaseUser.email}</strong>, awaiting email verification.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSendVerification}
                  disabled={verifySending}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  {verifySending ? 'Sending...' : 'Send Verification Email'}
                </button>
                <button
                  type="button"
                  onClick={refreshAndPull}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 rounded-xl text-xs font-extrabold transition disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  {loading ? 'Refreshing...' : 'I Verified — Load Registrations'}
                </button>
              </div>
            </div>
          ) : firebaseUser && !isOwnerEmail ? (
            <div className="p-4 rounded-2xl bg-[#F8FAF6] border border-gray-200 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-gray-700">
                Currently signed in to Firebase as <strong>{firebaseUser.email}</strong>. Sign out to connect{' '}
                <strong>{UNIVERSAL_ADMIN_EMAIL}</strong>.
              </p>
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-lime-50 border border-lime-200 rounded-xl text-xs font-bold text-gray-700 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Switch Account
              </button>
            </div>
          ) : (
            <form onSubmit={handleSignIn} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">Owner Email</label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium text-gray-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">Firebase Account Password</label>
                  <div className="relative">
                    <KeyRound className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter account password"
                      required
                      className="w-full pl-9 pr-9 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium text-gray-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 rounded-xl text-xs font-extrabold shadow-xs transition disabled:opacity-50 cursor-pointer"
                >
                  <span>{loading ? 'Connecting...' : 'Sign In & Load Registrations'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleSendPasswordReset}
                  disabled={resetSending}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#F8FAF6] hover:bg-lime-50 border border-lime-200 text-gray-700 rounded-xl text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{resetSending ? 'Sending...' : 'Send Password Setup / Reset Email'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
