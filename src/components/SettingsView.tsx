import React, { useState, useEffect } from 'react';
import {
  dbService,
  DEFAULT_SMTP_SETTINGS,
  DEFAULT_SITE_SETTINGS,
  UNIVERSAL_ADMIN_EMAIL,
  hashWorkspacePin,
  getAdminMemoryToken,
  setAdminMemoryToken,
} from '../services/db';
import { saveCustomAdminAppLockHash } from '../lib/adminLock';
import { UserRole, SiteSettings, SMTPSettings, UserAccount } from '../types';
import {
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  updatePassword,
} from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  ShieldCheck,
  Database,
  Download,
  Sparkles,
  Check,
  Copy,
  Globe,
  Mail,
  ToggleLeft,
  ToggleRight,
  CheckCircle2,
  AlertCircle,
  Send,
  Save,
  UploadCloud,
  Lock,
  Clock,
  KeyRound,
  Eye,
  EyeOff,
  User as UserIcon,
  Shield,
  Trash2,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';

interface SettingsViewProps {
  currentRole: UserRole;
  onRoleChange: (role: UserRole) => void;
  currentUserEmail: string;
  siteSettings: SiteSettings;
  onSaveSiteSettings: (settings: SiteSettings) => void;
  ownerId?: string;
  isUniversalAdmin?: boolean;
  userProfile?: UserAccount | null;
  onUserProfileUpdated?: (profile: UserAccount) => void;
  onLockWorkspace?: () => void;
  onAccountDeleted?: () => void;
}

const ACCENT_COLORS = [
  { name: 'Electric Green', hex: '#A3E635' },
  { name: 'Emerald', hex: '#059669' },
  { name: 'Forest Lime', hex: '#4d7c0f' },
  { name: 'Sunset Amber', hex: '#d97706' },
  { name: 'Crimson Rose', hex: '#e11d48' },
  { name: 'Ocean Cyan', hex: '#0891b2' },
  { name: 'Midnight Slate', hex: '#1e293b' },
];

const AUTO_LOCK_OPTIONS = [
  { value: 0, label: 'Off (Manual lock only)' },
  { value: 1, label: 'After 1 minute of inactivity' },
  { value: 5, label: 'After 5 minutes of inactivity' },
  { value: 10, label: 'After 10 minutes of inactivity' },
  { value: 15, label: 'After 15 minutes of inactivity' },
  { value: 30, label: 'After 30 minutes of inactivity' },
  { value: 60, label: 'After 60 minutes of inactivity' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentRole,
  onRoleChange,
  currentUserEmail,
  siteSettings,
  onSaveSiteSettings,
  ownerId,
  isUniversalAdmin = false,
  userProfile,
  onUserProfileUpdated,
  onLockWorkspace,
  onAccountDeleted,
}) => {
  const { showToast } = useToast();
  const [formData, setFormData] = useState<SiteSettings>(siteSettings);
  const [displayName, setDisplayName] = useState<string>(userProfile?.displayName || '');
  const [isSaving, setIsSaving] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deleteConfirmEmailInput, setDeleteConfirmEmailInput] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Per-User Workspace PIN & Auto-Lock State
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPinFields, setShowPinFields] = useState(false);
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(
    Number(userProfile?.lockAutoMinutes ?? 0)
  );
  const [pinSaving, setPinSaving] = useState(false);
  const [confirmDisablePin, setConfirmDisablePin] = useState(false);

  // Admin Data Cleanup inline confirmation state
  const [confirmPurgeResponses, setConfirmPurgeResponses] = useState(false);
  const [confirmClearEmailLogs, setConfirmClearEmailLogs] = useState(false);

  // Universal Admin Gateway Passcode View & Update State
  const [adminCurrentPasscode, setAdminCurrentPasscode] = useState<string | null>(null);
  const [showCurrentAdminPasscode, setShowCurrentAdminPasscode] = useState(false);
  const [adminNewPasscode, setAdminNewPasscode] = useState('');
  const [adminConfirmPasscode, setAdminConfirmPasscode] = useState('');
  const [showAdminPasscodeFields, setShowAdminPasscodeFields] = useState(false);
  const [savingAdminPasscode, setSavingAdminPasscode] = useState(false);

  // Universal Admin Persistent Firebase Database Connection State
  const [adminFirebaseConnected, setAdminFirebaseConnected] = useState(false);
  const [adminFirebaseConnectedAt, setAdminFirebaseConnectedAt] = useState<string | null>(null);
  const [adminFirebasePasswordInput, setAdminFirebasePasswordInput] = useState('');
  const [showAdminFirebasePass, setShowAdminFirebasePass] = useState(false);
  const [connectingAdminFirebase, setConnectingAdminFirebase] = useState(false);

  // Account Admin Sign-In Password View & Change State
  const [accountHasPassword, setAccountHasPassword] = useState(false);
  const [currentAccountPassword, setCurrentAccountPassword] = useState<string | null>(null);
  const [showCurrentAccountPassword, setShowCurrentAccountPassword] = useState(false);
  const [loadingAccountPassword, setLoadingAccountPassword] = useState(false);
  const [inputCurrentPass, setInputCurrentPass] = useState('');
  const [inputNewPass, setInputNewPass] = useState('');
  const [inputConfirmPass, setInputConfirmPass] = useState('');
  const [showChangePassFields, setShowChangePassFields] = useState(false);
  const [savingAccountPassword, setSavingAccountPassword] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Dedicated SMTP Configuration module state
  const [smtpSettings, setSmtpSettings] = useState<SMTPSettings>({
    ...DEFAULT_SMTP_SETTINGS,
  });
  const [smtpSaving, setSmtpSaving] = useState(false);
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<
    'verified' | 'unverified' | 'failed' | 'testing'
  >('unverified');
  const [smtpStatus, setSmtpStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setFormData(siteSettings);
  }, [siteSettings]);

  useEffect(() => {
    if (userProfile) {
      setDisplayName(userProfile.displayName || '');
      setAutoLockMinutes(Number(userProfile.lockAutoMinutes ?? 0));
    }
  }, [userProfile]);

  const smtpOwnerId = isUniversalAdmin ? 'admin-1' : ownerId;

  useEffect(() => {
    dbService.getSMTPSettings(smtpOwnerId).then((settings) => {
      setSmtpSettings(settings);
      if (settings.user && (settings.pass || settings.hasPassword)) {
        setVerificationStatus('verified');
      } else {
        setVerificationStatus('unverified');
      }
    });
  }, [smtpOwnerId]);

  useEffect(() => {
    if (isUniversalAdmin) {
      dbService
        .getAdminGatewayPasscode()
        .then((res) => {
          setAdminCurrentPasscode(res.currentPasscode);
        })
        .catch(() => {});
      dbService
        .getAdminFirebaseStatus()
        .then((status) => {
          setAdminFirebaseConnected(status.connected);
          setAdminFirebaseConnectedAt(status.connectedAt);
        })
        .catch(() => {});
    } else if (ownerId || userProfile?.uid) {
      setLoadingAccountPassword(true);
      dbService
        .getCurrentAccountPassword()
        .then((res) => {
          setAccountHasPassword(res.hasPassword);
          setCurrentAccountPassword(res.password);
        })
        .catch(() => {})
        .finally(() => setLoadingAccountPassword(false));
    }
  }, [isUniversalAdmin, ownerId, userProfile?.uid]);

  const activeUid = userProfile?.uid || ownerId || '';
  const hasActivePin = Boolean(userProfile?.lockEnabled && userProfile?.lockPinHash);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const payload: SiteSettings = isUniversalAdmin
        ? formData
        : {
            ...formData,
            siteName: DEFAULT_SITE_SETTINGS.siteName,
            siteTagline: DEFAULT_SITE_SETTINGS.siteTagline,
            footerText: DEFAULT_SITE_SETTINGS.footerText,
          };

      const updated = await dbService.saveSiteSettings(payload, ownerId);

      if (!isUniversalAdmin && activeUid) {
        await dbService
          .updateUserAccountProfile(activeUid, {
            displayName: displayName.trim() || userProfile?.displayName || 'Workspace User',
            organizationName: payload.organizationName,
          })
          .catch(() => {});

        if (userProfile && onUserProfileUpdated) {
          onUserProfileUpdated({
            ...userProfile,
            displayName: displayName.trim() || userProfile.displayName,
            organizationName: payload.organizationName,
          });
        }
      }

      onSaveSiteSettings(updated);
      showToast(
        isUniversalAdmin
          ? 'Platform & website settings updated!'
          : 'Account profile and preferences updated!',
        'success'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveLockConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeUid) {
      showToast('Account ID unavailable for lock configuration.', 'error');
      return;
    }

    const trimmedPin = newPin.trim();
    const trimmedConfirm = confirmPin.trim();

    if (!hasActivePin && !trimmedPin) {
      showToast('Create a 4 to 8 character PIN to enable workspace screen lock.', 'error');
      return;
    }

    if (trimmedPin) {
      if (trimmedPin.length < 4 || trimmedPin.length > 8) {
        showToast('Lock PIN must be between 4 and 8 characters.', 'error');
        return;
      }
      if (trimmedPin !== trimmedConfirm) {
        showToast('PIN and confirmation PIN do not match.', 'error');
        return;
      }
    }

    setPinSaving(true);
    try {
      const nextHash = trimmedPin
        ? await hashWorkspacePin(activeUid, trimmedPin)
        : userProfile?.lockPinHash || null;

      await dbService.saveUserLockSettings(activeUid, {
        lockEnabled: Boolean(nextHash),
        lockPinHash: nextHash,
        lockAutoMinutes: autoLockMinutes,
      });

      if (userProfile && onUserProfileUpdated) {
        onUserProfileUpdated({
          ...userProfile,
          lockEnabled: Boolean(nextHash),
          lockPinHash: nextHash,
          lockAutoMinutes: autoLockMinutes,
        });
      }

      setNewPin('');
      setConfirmPin('');
      setConfirmDisablePin(false);
      showToast(
        trimmedPin
          ? 'Workspace PIN and lock timer saved!'
          : 'Auto-lock inactivity timer updated!',
        'success'
      );
    } catch {
      showToast('Failed to save workspace PIN lock settings.', 'error');
    } finally {
      setPinSaving(false);
    }
  };

  const handleDisablePinLock = async () => {
    if (!activeUid) return;
    setPinSaving(true);
    try {
      await dbService.saveUserLockSettings(activeUid, {
        lockEnabled: false,
        lockPinHash: null,
        lockAutoMinutes: 0,
      });
      if (userProfile && onUserProfileUpdated) {
        onUserProfileUpdated({
          ...userProfile,
          lockEnabled: false,
          lockPinHash: null,
          lockAutoMinutes: 0,
        });
      }
      setAutoLockMinutes(0);
      setNewPin('');
      setConfirmPin('');
      setConfirmDisablePin(false);
      showToast('Workspace PIN lock has been disabled.', 'info');
    } catch {
      showToast('Could not disable PIN lock.', 'error');
    } finally {
      setPinSaving(false);
    }
  };

  const handleChangeAccountPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordStatus(null);
    const effectiveCurrent = inputCurrentPass || currentAccountPassword || '';
    if (accountHasPassword && !effectiveCurrent) {
      setPasswordStatus({ type: 'error', text: 'Please enter your current account password.' });
      return;
    }
    if (!inputNewPass || inputNewPass.length < 6) {
      setPasswordStatus({ type: 'error', text: 'New password must be at least 6 characters long.' });
      return;
    }
    if (inputNewPass !== inputConfirmPass) {
      setPasswordStatus({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }

    setSavingAccountPassword(true);
    try {
      // Update Firebase Auth password if signed in with Firebase Auth
      const fbUser = auth.currentUser;
      if (fbUser && fbUser.email) {
        const hasFbPassProvider = fbUser.providerData?.some((p) => p.providerId === 'password');
        if (hasFbPassProvider && effectiveCurrent) {
          const cred = EmailAuthProvider.credential(fbUser.email, effectiveCurrent);
          await reauthenticateWithCredential(fbUser, cred);
          await updatePassword(fbUser, inputNewPass);
        } else if (!hasFbPassProvider) {
          try {
            const cred = EmailAuthProvider.credential(fbUser.email, inputNewPass);
            await linkWithCredential(fbUser, cred);
          } catch {
            // Optional if provider already linked or restricted
          }
        }
      }

      await dbService.changeCurrentAccountPassword(effectiveCurrent, inputNewPass);
      setAccountHasPassword(true);
      setCurrentAccountPassword(inputNewPass);
      setInputCurrentPass('');
      setInputNewPass('');
      setInputConfirmPass('');
      setPasswordStatus({
        type: 'success',
        text: 'Your account sign-in password has been updated securely.',
      });
      showToast('Account password updated!', 'success');
    } catch (err: any) {
      const code = String(err?.code || '');
      let msg = err?.message || 'Unable to change account password.';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        msg = 'Current password verification failed. Check your current password.';
      } else if (code === 'auth/requires-recent-login') {
        msg = 'Please sign out and sign in again to change your Firebase password.';
      }
      setPasswordStatus({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setSavingAccountPassword(false);
    }
  };

  const handleSaveSMTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setSmtpSaving(true);
    setSmtpStatus(null);
    try {
      const saved = await dbService.saveSMTPSettings(smtpSettings, smtpOwnerId);
      setSmtpSettings(saved);
      if (saved.user && (saved.pass || saved.hasPassword)) {
        setVerificationStatus('verified');
      }
      if (saved.firestorePersisted === false && !isUniversalAdmin) {
        setSmtpStatus({
          type: 'error',
          text: 'Saved for this active session, but Firestore cloud sync could not verify persistence across future deployments. Please sign in again and save once more.',
        });
      } else {
        setSmtpStatus({
          type: 'success',
          text: 'Email delivery credentials encrypted and saved securely!',
        });
      }
      showToast('Email delivery settings saved successfully!', 'success');
    } catch (err: any) {
      setVerificationStatus('failed');
      setSmtpStatus({
        type: 'error',
        text: err?.message || 'Failed to save email settings.',
      });
      showToast('Failed to save email settings', 'error');
    } finally {
      setSmtpSaving(false);
    }
  };

  const handleTestSMTP = async () => {
    setSmtpTesting(true);
    setVerificationStatus('testing');
    setSmtpStatus(null);
    const recipient = smtpSettings.fromEmail || smtpSettings.user || currentUserEmail;
    if (!recipient) {
      setVerificationStatus('failed');
      setSmtpStatus({
        type: 'error',
        text: 'Please enter an Account Email or Sender Email Address to receive test messages.',
      });
      setSmtpTesting(false);
      return;
    }

    try {
      const data = await dbService.testSMTPConnection(smtpSettings, recipient, smtpOwnerId);
      if (!data.success) {
        throw new Error(data.error || data.message || 'SMTP Connection Test Failed.');
      }

      setVerificationStatus('verified');
      setSmtpStatus({
        type: 'success',
        text: data.message || `Test message dispatched successfully to ${recipient}!`,
      });
      showToast(`Test email dispatched successfully to ${recipient}`, 'success');
    } catch (err: any) {
      setVerificationStatus('failed');
      const errMsg =
        err?.message || 'Failed to send test email. Check host, port, user, or password.';
      setSmtpStatus({ type: 'error', text: errMsg });
      showToast(errMsg, 'error');
    } finally {
      setSmtpTesting(false);
    }
  };

  const handleDownloadBackup = async () => {
    const [forms, responses, emailLogs, currentSettings] = await Promise.all([
      dbService.getForms(ownerId),
      dbService.getResponses(undefined, ownerId),
      dbService.getEmailLogs(ownerId),
      dbService.getSiteSettings(ownerId),
    ]);

    const backupData = {
      exportedAt: new Date().toISOString(),
      scope: ownerId || 'universal_admin',
      siteSettings: currentSettings,
      forms,
      responses,
      emailLogs,
    };

    const blob = new Blob([JSON.stringify(backupData, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${formData.siteName
      .toLowerCase()
      .replace(/\s+/g, '-')}-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Exported workspace data backup!', 'success');
  };

  const restoreFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [restoring, setRestoring] = useState(false);

  const handleRestoreBackupFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setRestoring(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      const text = event.target?.result as string;
      const res = await dbService.restoreFromBackup(text, ownerId);
      setRestoring(false);
      if (res.success) {
        showToast(
          `Restored ${res.formsCount} forms and ${res.responsesCount} responses successfully!`,
          'success'
        );
      } else {
        showToast(res.message, 'error');
      }
    };
    reader.onerror = () => {
      setRestoring(false);
      showToast('Error reading backup file', 'error');
    };
    reader.readAsText(file);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
          {isUniversalAdmin ? 'Platform & Website Settings' : 'Account Settings'}
        </h1>
        <p className="text-xs sm:text-sm text-zinc-300 mt-1">
          {isUniversalAdmin
            ? 'Customize platform website name, global branding, SMTP, roles, and administrative data cleanup.'
            : 'Manage your account profile, workspace lock PIN & auto-lock timer, SMTP delivery, and data backups.'}
        </p>
      </div>

      {/* SECTION 1: UNIVERSAL ADMIN PLATFORM BRANDING OR USER ACCOUNT PROFILE */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200/90 shadow-xs space-y-6 text-gray-900"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
          <div>
            <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
              {isUniversalAdmin ? (
                <Globe className="w-5 h-5 text-lime-700" />
              ) : (
                <UserIcon className="w-5 h-5 text-lime-700" />
              )}
              {isUniversalAdmin
                ? 'Website Branding & Global Content'
                : 'Account Profile & Preferences'}
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {isUniversalAdmin
                ? 'Changes update the navigation bar, headers, receipt emails, and footer automatically.'
                : 'Personalize your organizer details, contact email, accent theme, and email confirmations.'}
            </p>
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-2xl text-xs font-extrabold shadow-xs border border-lime-500/40 transition active:scale-95 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Save className="w-4 h-4" />
            {isSaving
              ? 'Saving...'
              : isUniversalAdmin
              ? 'Save Website Changes'
              : 'Save Account Settings'}
          </button>
        </div>

        {/* Account Read-Only Summary for Regular Users */}
        {!isUniversalAdmin && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-lime-50/60 border border-lime-200/80 rounded-2xl p-4 text-xs">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-500 block">
                Signed-In Account Email
              </span>
              <span className="font-bold text-gray-800 break-all">{currentUserEmail}</span>
            </div>
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-500 block">
                Platform Name (Managed by Administrator)
              </span>
              <span className="font-bold text-lime-800 inline-flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-lime-700" />
                {DEFAULT_SITE_SETTINGS.siteName}
              </span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {isUniversalAdmin ? (
            <>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Website / Platform Name
                </label>
                <input
                  type="text"
                  value={formData.siteName}
                  onChange={(e) => setFormData({ ...formData, siteName: e.target.value })}
                  className="w-full px-4 py-2.5 text-xs font-bold bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                  required
                />
                <span className="text-[10px] text-gray-400 mt-1 block">
                  Shown in navigation bar and public headers across the platform
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Website Tagline / Subtitle
                </label>
                <input
                  type="text"
                  value={formData.siteTagline}
                  onChange={(e) => setFormData({ ...formData, siteTagline: e.target.value })}
                  className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
                  required
                />
                <span className="text-[10px] text-gray-400 mt-1 block">
                  Secondary headline displayed below the platform title
                </span>
              </div>
            </>
          ) : (
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                Account Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your full name or coordinator name"
                className="w-full px-4 py-2.5 text-xs font-bold bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                required
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">
              Organization / Organizer Name
            </label>
            <input
              type="text"
              value={formData.organizationName}
              onChange={(e) => setFormData({ ...formData, organizationName: e.target.value })}
              className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">
              Contact & Support Email
            </label>
            <input
              type="email"
              value={formData.contactEmail}
              onChange={(e) => setFormData({ ...formData, contactEmail: e.target.value })}
              className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
              required
            />
          </div>
        </div>

        {/* Brand Theme Color */}
        <div className="pt-2 border-t border-gray-100">
          <label className="block text-xs font-bold text-gray-700 mb-2">
            {isUniversalAdmin ? 'Primary Brand Accent Color' : 'Workspace Accent Color'}
          </label>
          <div className="flex flex-wrap items-center gap-3">
            {ACCENT_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setFormData({ ...formData, accentColor: c.hex })}
                className={`w-9 h-9 rounded-2xl flex items-center justify-center transition cursor-pointer ${
                  formData.accentColor === c.hex
                    ? 'ring-3 ring-offset-2 ring-lime-500 scale-105'
                    : 'hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
                title={c.name}
              >
                {formData.accentColor === c.hex && (
                  <Check className={`w-4 h-4 ${c.hex.toUpperCase() === '#A3E635' ? 'text-[#050706]' : 'text-white'}`} />
                )}
              </button>
            ))}

            <div className="flex items-center gap-2 ml-2">
              <span className="text-xs text-gray-400 font-mono">Custom:</span>
              <input
                type="color"
                value={formData.accentColor}
                onChange={(e) => setFormData({ ...formData, accentColor: e.target.value })}
                className="w-8 h-8 rounded-xl cursor-pointer border-0 p-0"
              />
            </div>
          </div>
        </div>

        {/* Email Notification Trigger Toggle */}
        <div className="pt-4 border-t border-gray-100 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold text-gray-900">
              Automatic Attendee Confirmation Emails
            </div>
            <div className="text-[11px] text-gray-500">
              Dispatches a digital ticket pass confirmation email immediately upon registration.
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              setFormData({
                ...formData,
                enableEmailConfirmations: !formData.enableEmailConfirmations,
              })
            }
            className="cursor-pointer text-lime-700 p-1 shrink-0"
          >
            {formData.enableEmailConfirmations ? (
              <ToggleRight className="w-8 h-8 text-lime-600" />
            ) : (
              <ToggleLeft className="w-8 h-8 text-gray-400" />
            )}
          </button>
        </div>

        {/* Custom Footer Text (Universal Admin Only) */}
        {isUniversalAdmin && (
          <div className="pt-2 border-t border-gray-100">
            <label className="block text-xs font-bold text-gray-700 mb-1.5">
              Website Footer Notice
            </label>
            <input
              type="text"
              value={formData.footerText}
              onChange={(e) => setFormData({ ...formData, footerText: e.target.value })}
              className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
            />
          </div>
        )}
      </form>

      {/* SECTION 1.5: ACCOUNT PASSWORD VIEW & CHANGE (FOR SIGNED-IN WORKSPACE ADMINS) */}
      {!isUniversalAdmin && activeUid && (
        <form
          onSubmit={handleChangeAccountPassword}
          className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200/90 shadow-xs space-y-5 text-gray-900"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
            <div>
              <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
                <Lock className="w-5 h-5 text-lime-700" />
                Account Password & Sign-In Credentials
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                View your encrypted account password or update your workspace sign-in password at any time.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowChangePassFields((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold cursor-pointer self-start shrink-0"
            >
              {showChangePassFields ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showChangePassFields ? 'Hide Inputs' : 'Show Inputs'}
            </button>
          </div>

          {/* Current Password Reveal Box */}
          <div className="p-4 rounded-2xl bg-[#F8FAF6] border border-lime-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-500 block">
                Current Sign-In Password
              </span>
              {loadingAccountPassword ? (
                <span className="text-xs text-gray-500 font-medium">Loading encrypted credential...</span>
              ) : currentAccountPassword ? (
                <span className="font-mono text-sm font-black text-gray-900 tracking-wider select-all">
                  {showCurrentAccountPassword
                    ? currentAccountPassword
                    : '•'.repeat(Math.min(14, Math.max(8, currentAccountPassword.length)))}
                </span>
              ) : (
                <span className="text-xs text-amber-700 font-semibold">
                  {accountHasPassword
                    ? 'Password encrypted prior to vault capture — enter your current password below to update and view it.'
                    : 'Signed in via Google OAuth — set a local sign-in password below if desired.'}
                </span>
              )}
            </div>

            {currentAccountPassword && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowCurrentAccountPassword((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-lime-100 text-gray-800 border border-gray-200 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {showCurrentAccountPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showCurrentAccountPassword ? 'Hide' : 'Show Current Password'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(currentAccountPassword);
                    showToast('Current password copied to clipboard', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </button>
              </div>
            )}
          </div>

          {passwordStatus && (
            <div
              className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2 font-semibold ${
                passwordStatus.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {passwordStatus.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{passwordStatus.text}</span>
            </div>
          )}

          <div className={`grid grid-cols-1 ${accountHasPassword ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-4`}>
            {accountHasPassword && (
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Current Password
                </label>
                <input
                  type={showChangePassFields ? 'text' : 'password'}
                  value={inputCurrentPass}
                  onChange={(e) => setInputCurrentPass(e.target.value)}
                  placeholder="Enter current password"
                  className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono"
                  required={!currentAccountPassword}
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                New Password (min 6 chars)
              </label>
              <input
                type={showChangePassFields ? 'text' : 'password'}
                value={inputNewPass}
                onChange={(e) => setInputNewPass(e.target.value)}
                placeholder="Enter new password"
                className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                Confirm New Password
              </label>
              <input
                type={showChangePassFields ? 'text' : 'password'}
                value={inputConfirmPass}
                onChange={(e) => setInputConfirmPass(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono"
                required
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingAccountPassword || !inputNewPass.trim()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A3E635] hover:bg-[#96D926] disabled:opacity-50 text-[#050706] rounded-2xl text-xs font-extrabold shadow-xs border border-lime-500/40 transition cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              {savingAccountPassword ? 'Updating...' : 'Update Account Password'}
            </button>
          </div>
        </form>
      )}

      {/* SECTION 2: WORKSPACE SCREEN LOCK PIN & AUTO-LOCK TIMEOUT (FOR EVERY USER ACCOUNT) */}
      {activeUid && (
        <form
          onSubmit={handleSaveLockConfig}
          className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200/90 shadow-xs space-y-5 text-gray-900"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-lime-700" />
                  Workspace Screen Lock & Auto-Lock Timer
                </h3>
                {hasActivePin ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-lime-100 text-lime-900 border border-lime-300 rounded-full text-[11px] font-bold">
                    <Lock className="w-3 h-3 text-lime-700" />
                    Screen Lock Enabled
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#F8FAF6] text-gray-600 border border-gray-200 rounded-full text-[11px] font-bold">
                    Lock Code Not Set
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500">
                Protect your account dashboard with a private screen lock code and choose when idle sessions lock automatically.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {hasActivePin && onLockWorkspace && (
                <button
                  type="button"
                  onClick={onLockWorkspace}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-2xl text-xs font-bold transition cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Lock Workspace Now
                </button>
              )}

              <button
                type="submit"
                disabled={pinSaving}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-2xl text-xs font-extrabold shadow-xs border border-lime-500/40 transition cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {pinSaving ? 'Saving...' : 'Save Lock Settings'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                {hasActivePin ? 'Change Lock PIN (Optional)' : 'Create Lock PIN (4–8 chars)'}
              </label>
              <div className="relative">
                <input
                  type={showPinFields ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={8}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder={hasActivePin ? '•••• (leave blank to keep)' : 'e.g. 4829'}
                  className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono tracking-widest"
                />
                <button
                  type="button"
                  onClick={() => setShowPinFields((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                  aria-label={showPinFields ? 'Hide PIN' : 'Show PIN'}
                >
                  {showPinFields ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                Confirm Lock PIN
              </label>
              <input
                type={showPinFields ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={8}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                placeholder={hasActivePin ? 'Re-enter new PIN' : 'Confirm PIN'}
                className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono tracking-widest"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-lime-700" />
                Auto-Lock Timeout
              </label>
              <select
                value={autoLockMinutes}
                onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                className="w-full px-4 py-2.5 text-xs font-semibold bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 cursor-pointer"
              >
                {AUTO_LOCK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {hasActivePin && (
            <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-gray-500">
                Your workspace lock code is saved privately to your account. If you ever forget it, you can sign out and re-authenticate with your account password.
              </p>

              {!confirmDisablePin ? (
                <button
                  type="button"
                  onClick={() => setConfirmDisablePin(true)}
                  className="text-xs font-bold text-rose-600 hover:text-rose-700 cursor-pointer"
                >
                  Disable Workspace Lock
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDisablePinLock}
                    disabled={pinSaving}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    Confirm Disable
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisablePin(false)}
                    className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}
        </form>
      )}

      {/* SECTION 3: DEDICATED GMAIL / OUTGOING SMTP CONFIGURATION */}
      <form
        onSubmit={handleSaveSMTP}
        className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200/90 shadow-xs space-y-5 text-gray-900"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
                <Mail className="w-5 h-5 text-lime-700" />
                Gmail & Outgoing SMTP Server Configuration
              </h3>
              {verificationStatus === 'verified' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-lime-100 text-lime-900 border border-lime-300 rounded-full text-[11px] font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-lime-700" />
                  SMTP Active & Verified
                </span>
              )}
              {verificationStatus === 'failed' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-full text-[11px] font-bold">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                  Connection Error
                </span>
              )}
              {verificationStatus === 'testing' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-lime-50 text-lime-800 border border-lime-200 rounded-full text-[11px] font-bold">
                  <div className="w-3 h-3 border-2 border-lime-700 border-t-transparent rounded-full animate-spin" />
                  Verifying...
                </span>
              )}
              {verificationStatus === 'unverified' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-50 text-amber-700 border border-amber-200 rounded-full text-[11px] font-bold">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  Setup Required
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500">
              {isUniversalAdmin
                ? 'Securely configure administrator email delivery credentials directly in the application interface.'
                : 'Configure your account’s encrypted outgoing email delivery server so attendee passes and announcements send cleanly.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleTestSMTP}
              disabled={smtpTesting}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#F8FAF6] hover:bg-lime-50 text-gray-800 border border-lime-200 rounded-2xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              {smtpTesting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-lime-700 border-t-transparent rounded-full animate-spin" />
                  Testing...
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5 text-lime-700" />
                  Test Connection
                </>
              )}
            </button>

            <button
              type="submit"
              disabled={smtpSaving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-2xl text-xs font-extrabold shadow-xs border border-lime-500/40 transition cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {smtpSaving ? 'Saving...' : 'Save SMTP Settings'}
            </button>
          </div>
        </div>

        {smtpStatus && (
          <div
            className={`p-4 rounded-2xl border text-xs flex items-center gap-2.5 ${
              smtpStatus.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold'
                : 'bg-rose-50 border-rose-200 text-rose-900 font-semibold'
            }`}
          >
            {smtpStatus.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{smtpStatus.text}</span>
          </div>
        )}

        <div className="bg-lime-50/80 border border-lime-200/90 rounded-2xl p-4 text-xs text-gray-900 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold flex items-center gap-1.5 text-lime-800">
              <Sparkles className="w-4 h-4 text-lime-700 shrink-0" />
              Gmail Credentials Guide
            </div>
            <button
              type="button"
              onClick={() =>
                setSmtpSettings((prev) => ({
                  ...prev,
                  host: 'smtp.gmail.com',
                  port: 587,
                  user: prev.user || currentUserEmail || '',
                  fromEmail: prev.fromEmail || prev.user || currentUserEmail || '',
                }))
              }
              className="px-3 py-1 bg-white hover:bg-lime-100 text-lime-900 border border-lime-300 rounded-xl text-[11px] font-bold transition cursor-pointer"
            >
              Apply Gmail Preset (smtp.gmail.com:587)
            </button>
          </div>
          <p className="text-gray-700 leading-relaxed">
            For <strong>Gmail</strong>: Use Host{' '}
            <code className="bg-lime-100/80 px-1.5 py-0.5 rounded font-mono font-bold text-gray-900">
              smtp.gmail.com
            </code>{' '}
            and Port{' '}
            <code className="bg-lime-100/80 px-1.5 py-0.5 rounded font-mono font-bold text-gray-900">
              587
            </code>
            . Enter a <strong>16-character Google App Password</strong> as your password (spaces are trimmed automatically).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">
              Outgoing Server (Host)
            </label>
            <input
              type="text"
              placeholder="smtp.gmail.com"
              value={smtpSettings.host}
              onChange={(e) => setSmtpSettings({ ...smtpSettings, host: e.target.value })}
              className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">Server Port</label>
            <input
              type="number"
              placeholder="587"
              value={smtpSettings.port}
              onChange={(e) => setSmtpSettings({ ...smtpSettings, port: Number(e.target.value) })}
              className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">Account Email</label>
            <input
              type="email"
              placeholder="you@gmail.com"
              value={smtpSettings.user}
              onChange={(e) =>
                setSmtpSettings({
                  ...smtpSettings,
                  user: e.target.value,
                  fromEmail: smtpSettings.fromEmail || e.target.value,
                })
              }
              className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">
              Account Password (or App Password)
            </label>
            <div className="relative">
              <input
                type={showSmtpPass ? 'text' : 'password'}
                placeholder={
                  smtpSettings.hasPassword
                    ? '•••••••••••• (Saved securely — leave blank to keep)'
                    : '16-character App Password'
                }
                value={smtpSettings.pass}
                onChange={(e) => setSmtpSettings({ ...smtpSettings, pass: e.target.value })}
                className="w-full pl-4 pr-10 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono"
                required={!smtpSettings.hasPassword}
              />
              <button
                type="button"
                onClick={() => setShowSmtpPass((v) => !v)}
                aria-label={showSmtpPass ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                {showSmtpPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">
              Sender Display Name
            </label>
            <input
              type="text"
              placeholder="Event Notifications"
              value={smtpSettings.fromName}
              onChange={(e) => setSmtpSettings({ ...smtpSettings, fromName: e.target.value })}
              className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">
              Sender Email Address
            </label>
            <input
              type="email"
              placeholder="you@gmail.com"
              value={smtpSettings.fromEmail}
              onChange={(e) => setSmtpSettings({ ...smtpSettings, fromEmail: e.target.value })}
              className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
              required
            />
          </div>
        </div>
      </form>

      {/* SECTION 4: RBAC SIMULATOR (UNIVERSAL ADMIN ONLY) */}
      {isUniversalAdmin && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200/90 shadow-xs space-y-4 text-gray-900">
          <div>
            <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-lime-700" />
              Role-Based Access Control (RBAC) Simulator
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Test how different members of your event team interact with EventForm.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            {[
              {
                role: 'super_admin' as UserRole,
                title: 'Administrator',
                desc: 'Protected by administrator lock. Full access to forms, records, and configuration.',
                url: '/admin',
              },
              {
                role: 'agent' as UserRole,
                title: 'Registration Agent',
                desc: 'Dedicated rapid multi-attendee registration mode for reception agents.',
                url: '/Agent',
              },
              {
                role: 'event_officer' as UserRole,
                title: 'Event Officer',
                desc: 'Access to forms and responses; view attendee data & export CSV.',
                url: '/Eventofficer',
              },
              {
                role: 'checkin_officer' as UserRole,
                title: 'Check-In Officer',
                desc: 'Fast QR camera scanner, search by name/ref, and entry verification.',
                url: '/checkiofficer',
              },
            ].map((item) => (
              <button
                key={item.role}
                type="button"
                onClick={() => {
                  onRoleChange(item.role);
                  showToast(`Switched active role to: ${item.title}`, 'info');
                }}
                className={`p-4 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between ${
                  currentRole === item.role
                    ? 'bg-lime-50/80 border-lime-500 ring-2 ring-lime-500 shadow-xs'
                    : 'bg-gray-50 hover:bg-gray-100 border-gray-200'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-black text-xs text-gray-900">{item.title}</span>
                    {currentRole === item.role && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-lime-700" />
                    )}
                  </div>
                  <p className="text-[11px] text-gray-500 leading-relaxed">{item.desc}</p>
                  <div className="text-[10px] text-lime-700 font-mono font-semibold mt-1">
                    {item.url}
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-lime-800 mt-3 block">
                  {currentRole === item.role ? 'Active Role' : 'Switch to this'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 5: WORKSPACE DATA BACKUP & RECOVERY */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-gray-200/90 shadow-xs space-y-5 text-gray-900">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-gray-100">
          <div>
            <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
              <Save className="w-5 h-5 text-lime-700" />
              Data Backup & Recovery System
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Export or restore your workspace forms, attendee registrations, and settings.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-lime-100 text-lime-900 border border-lime-300 rounded-full text-[11px] font-bold">
              <CheckCircle2 className="w-3.5 h-3.5 text-lime-700" />
              System Active
            </span>
          </div>
        </div>

        <input
          type="file"
          ref={restoreFileInputRef}
          accept=".json"
          onChange={handleRestoreBackupFile}
          className="hidden"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 bg-[#F8FAF6] rounded-2xl border border-lime-200/80 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold text-gray-900 mb-1">
                <Download className="w-4 h-4 text-lime-700" />
                Export Workspace Data Backup
              </div>
              <p className="text-[11px] text-gray-500 leading-relaxed">
                Download a clean, structured JSON archive of your forms, attendee registrations, questions, and email logs.
              </p>
            </div>

            <button
              type="button"
              onClick={handleDownloadBackup}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 rounded-xl text-xs font-extrabold shadow-xs transition active:scale-95 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export JSON Backup
            </button>
          </div>

          <div className="p-5 bg-[#F8FAF6] rounded-2xl border border-lime-200/80 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold text-gray-900 mb-1">
                <UploadCloud className="w-4 h-4 text-lime-700" />
                Restore Data from Backup
              </div>
              <p className="text-[11px] text-gray-500 leading-relaxed">
                Restore and import your forms, questions, and delegate response records from an existing backup archive.
              </p>
            </div>

            <button
              type="button"
              disabled={restoring}
              onClick={() => restoreFileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold shadow-xs border border-lime-500/40 transition active:scale-95 cursor-pointer disabled:opacity-50"
            >
              {restoring ? (
                <>
                  <div className="w-4 h-4 border-2 border-[#050706] border-t-transparent rounded-full animate-spin" />
                  Restoring Data...
                </>
              ) : (
                <>
                  <UploadCloud className="w-4 h-4" />
                  Import / Restore Backup
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* UNIVERSAL ADMIN PERSISTENT FIREBASE DATABASE LOGIN */}
      {isUniversalAdmin && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!adminFirebasePasswordInput.trim()) {
              showToast('Please enter the Firebase password for ' + UNIVERSAL_ADMIN_EMAIL, 'error');
              return;
            }
            setConnectingAdminFirebase(true);
            try {
              const result = await dbService.connectAdminFirebase(adminFirebasePasswordInput.trim());
              setAdminFirebaseConnected(result.connected);
              setAdminFirebaseConnectedAt(result.connectedAt);
              setAdminFirebasePasswordInput('');
              showToast(result.message, 'success');
            } catch (err: any) {
              showToast(err?.message || 'Unable to connect Admin Firebase account.', 'error');
            } finally {
              setConnectingAdminFirebase(false);
            }
          }}
          className="bg-white rounded-3xl p-6 sm:p-8 border border-lime-200/80 shadow-xs space-y-5 text-gray-900"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
            <div>
              <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
                <Database className="w-5 h-5 text-lime-700" />
                Universal Admin Firebase Database Connection
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Sign in once with your Admin Firebase password ({UNIVERSAL_ADMIN_EMAIL}) so the database remains permanently connected without logging Admin out.
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border shrink-0 self-start ${
                adminFirebaseConnected
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {adminFirebaseConnected ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Connected &amp; Kept Signed In
                </>
              ) : (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  Not Linked Yet
                </>
              )}
            </span>
          </div>

          {adminFirebaseConnected && adminFirebaseConnectedAt && (
            <div className="p-3.5 rounded-2xl bg-[#F8FAF6] border border-lime-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div>
                <span className="font-bold text-gray-800">Persistent Link Active: </span>
                <span className="text-gray-600">
                  {UNIVERSAL_ADMIN_EMAIL} (linked {new Date(adminFirebaseConnectedAt).toLocaleString()})
                </span>
              </div>
              <button
                type="button"
                disabled={connectingAdminFirebase}
                onClick={async () => {
                  setConnectingAdminFirebase(true);
                  try {
                    await dbService.disconnectAdminFirebase();
                    setAdminFirebaseConnected(false);
                    setAdminFirebaseConnectedAt(null);
                    showToast('Admin Firebase link disconnected.', 'info');
                  } catch (err: any) {
                    showToast(err?.message || 'Failed to disconnect.', 'error');
                  } finally {
                    setConnectingAdminFirebase(false);
                  }
                }}
                className="px-3 py-1.5 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-xl font-bold cursor-pointer self-start"
              >
                Disconnect Link
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                Admin Firebase Email
              </label>
              <input
                type="email"
                value={UNIVERSAL_ADMIN_EMAIL}
                disabled
                className="w-full px-4 py-2.5 text-xs bg-gray-100 border border-gray-200 rounded-2xl text-gray-600 font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                Firebase Account Password
              </label>
              <div className="relative">
                <input
                  type={showAdminFirebasePass ? 'text' : 'password'}
                  value={adminFirebasePasswordInput}
                  onChange={(e) => setAdminFirebasePasswordInput(e.target.value)}
                  placeholder={adminFirebaseConnected ? 'Enter password to refresh link' : 'Enter Firebase password'}
                  disabled={connectingAdminFirebase}
                  className="w-full px-4 py-2.5 pr-10 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminFirebasePass((p) => !p)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 cursor-pointer"
                  title={showAdminFirebasePass ? 'Hide password' : 'Show password'}
                >
                  {showAdminFirebasePass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={connectingAdminFirebase || !adminFirebasePasswordInput.trim()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A3E635] hover:bg-[#96D926] disabled:opacity-50 text-[#050706] rounded-2xl text-xs font-extrabold shadow-xs border border-lime-500/40 transition cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              {connectingAdminFirebase
                ? 'Connecting Firebase DB...'
                : adminFirebaseConnected
                ? 'Update & Keep Signed In'
                : 'Connect & Stay Signed In'}
            </button>
          </div>
        </form>
      )}

      {/* UNIVERSAL ADMIN GATEWAY PASSCODE MANAGEMENT */}
      {isUniversalAdmin && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const trimmed = adminNewPasscode.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
            const confirmTrimmed = adminConfirmPasscode.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
            if (trimmed.length < 8) {
              showToast('Universal Admin passcode must be at least 8 characters.', 'error');
              return;
            }
            if (trimmed !== confirmTrimmed) {
              showToast('Passcode and confirmation do not match.', 'error');
              return;
            }
            setSavingAdminPasscode(true);
            try {
              const adminToken = getAdminMemoryToken();
              const res = await fetch('/api/admin/set-passcode', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Requested-With': 'EventForm-Client',
                  ...(adminToken ? { 'x-admin-token': adminToken } : {}),
                },
                credentials: 'include',
                body: JSON.stringify({ newPasscode: trimmed }),
              });
              const rawText = await res.text();
              let data: any = null;
              try {
                data = rawText ? JSON.parse(rawText) : null;
              } catch {
                data = null;
              }
              if (res.status === 400 && data?.message) {
                throw new Error(data.message);
              }
              if (res.ok && data?.adminToken) {
                setAdminMemoryToken(data.adminToken);
              }
              await saveCustomAdminAppLockHash(trimmed);
              setAdminCurrentPasscode(trimmed);
              setAdminNewPasscode('');
              setAdminConfirmPasscode('');
              showToast('Universal Admin App Lock passcode updated.', 'success');
            } catch (err: any) {
              showToast(err?.message || 'Unable to update gateway passcode.', 'error');
            } finally {
              setSavingAdminPasscode(false);
            }
          }}
          className="bg-white rounded-3xl p-6 sm:p-8 border border-lime-200/80 shadow-xs space-y-5 text-gray-900"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-100">
            <div>
              <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-lime-700" />
                Universal Admin Gateway Passcode
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                View or update the server-encrypted passcode required to unlock the Universal Admin portal.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAdminPasscodeFields((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold cursor-pointer self-start"
            >
              {showAdminPasscodeFields ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showAdminPasscodeFields ? 'Hide Inputs' : 'Show Inputs'}
            </button>
          </div>

          {/* Current Universal Admin Passcode Viewer */}
          <div className="p-4 rounded-2xl bg-[#F8FAF6] border border-lime-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-500 block">
                Current Gateway Passcode
              </span>
              {adminCurrentPasscode ? (
                <span className="font-mono text-sm font-black text-gray-900 tracking-wider select-all">
                  {showCurrentAdminPasscode
                    ? adminCurrentPasscode
                    : '•'.repeat(Math.min(16, Math.max(8, adminCurrentPasscode.length)))}
                </span>
              ) : (
                <span className="text-xs text-gray-500">
                  Save a new passcode below or unlock once to sync your current passcode into the encrypted viewer.
                </span>
              )}
            </div>

            {adminCurrentPasscode && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowCurrentAdminPasscode((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-lime-100 text-gray-800 border border-gray-200 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {showCurrentAdminPasscode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showCurrentAdminPasscode ? 'Hide' : 'Show Current Passcode'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(adminCurrentPasscode);
                    showToast('Current gateway passcode copied', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                New Admin Passcode (min 8 chars)
              </label>
              <input
                type={showAdminPasscodeFields ? 'text' : 'password'}
                value={adminNewPasscode}
                onChange={(e) => setAdminNewPasscode(e.target.value)}
                placeholder="Enter new admin passcode"
                className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                Confirm New Admin Passcode
              </label>
              <input
                type={showAdminPasscodeFields ? 'text' : 'password'}
                value={adminConfirmPasscode}
                onChange={(e) => setAdminConfirmPasscode(e.target.value)}
                placeholder="Re-enter new admin passcode"
                className="w-full px-4 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono"
                required
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingAdminPasscode || !adminNewPasscode.trim()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A3E635] hover:bg-[#96D926] disabled:opacity-50 text-[#050706] rounded-2xl text-xs font-extrabold shadow-xs border border-lime-500/40 transition cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              {savingAdminPasscode ? 'Updating...' : 'Save New Admin Passcode'}
            </button>
          </div>
        </form>
      )}

      {/* SECTION 6: ADMINISTRATIVE DATA CLEANUP (UNIVERSAL ADMIN ONLY) */}
      {isUniversalAdmin && (
        <div className="bg-rose-50/50 rounded-3xl p-6 sm:p-8 border border-rose-200 shadow-xs space-y-4">
          <div>
            <h3 className="text-base font-black text-rose-900 flex items-center gap-2">
              <Database className="w-5 h-5 text-rose-600" />
              Administrative Data Cleanup
            </h3>
            <p className="text-xs text-rose-700 mt-0.5">
              Universal Admin controls to purge attendee records across forms or reset transmission logs.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="p-4 bg-white rounded-2xl border border-rose-200 space-y-2.5">
              <div className="font-bold text-xs text-gray-900">Clear All Attendee Responses</div>
              <p className="text-[11px] text-gray-500">
                Purge all registrant submissions across all event forms while preserving form configurations.
              </p>
              {!confirmPurgeResponses ? (
                <button
                  type="button"
                  onClick={() => setConfirmPurgeResponses(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Purge All Responses
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const count = await dbService.clearAllResponses(ownerId);
                      setConfirmPurgeResponses(false);
                      showToast(`Purged ${count} attendee records`, 'info');
                    }}
                    className="px-3.5 py-2 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold rounded-xl transition cursor-pointer"
                  >
                    Confirm Purge All
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmPurgeResponses(false)}
                    className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            <div className="p-4 bg-white rounded-2xl border border-rose-200 space-y-2.5">
              <div className="font-bold text-xs text-gray-900">Clear Email Delivery Logs</div>
              <p className="text-[11px] text-gray-500">
                Delete all previous transmission logs and delivery history records.
              </p>
              {!confirmClearEmailLogs ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearEmailLogs(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0D110E] hover:bg-[#1a221c] text-white border border-lime-500/30 text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#A3E635]" />
                  Clear Email Logs
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await dbService.clearEmailLogs(ownerId);
                      setConfirmClearEmailLogs(false);
                      showToast('Email delivery logs cleared successfully', 'info');
                    }}
                    className="px-3.5 py-2 bg-[#0D110E] hover:bg-[#1a221c] text-[#A3E635] text-xs font-bold rounded-xl transition cursor-pointer"
                  >
                    Confirm Clear Logs
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearEmailLogs(false)}
                    className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
