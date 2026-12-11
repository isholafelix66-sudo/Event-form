import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ActivityLogEntry,
  AdminUserCredentialsBundle,
  AdminVaultEntry,
  ArchivedFormItem,
  ArchivedUserItem,
  EventForm,
  FormResponse,
  GlobalNotification,
  GlobalNotificationType,
  UserAccount,
  WebsiteVisitEntry,
  AccountAppeal,
  ShortLink,
} from '../types';
import { dbService, UNIVERSAL_ADMIN_EMAIL, formatShortUrl, normalizeShortTargetUrl } from '../services/db';
import { useToast } from '../context/ToastContext';
import {
  Users,
  UserCheck,
  UserX,
  Trash2,
  Eye,
  EyeOff,
  Mail,
  Search,
  RefreshCw,
  Lock,
  ShieldCheck,
  X,
  ChevronDown,
  ChevronUp,
  Database,
  Layers,
  ClipboardList,
  Activity,
  Globe,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Smartphone,
  Monitor,
  Tablet,
  Filter,
  Bell,
  Plus,
  Edit3,
  Send,
  Megaphone,
  Unlock,
  ExternalLink,
  Copy,
  Archive,
  RotateCcw,
  MessageSquare,
  HeartHandshake,
} from 'lucide-react';
import { VolunteerManager } from './VolunteerManager';

interface UsersManagerProps {
  onOpenPublicLink?: (slug: string) => void;
  onOpenPublicVolunteerLink?: (slug: string) => void;
}

type AdminSectionTab =
  | 'users'
  | 'appeals'
  | 'vault'
  | 'forms'
  | 'responses'
  | 'volunteers'
  | 'activity'
  | 'visits'
  | 'notifications'
  | 'archive';

export const UsersManager: React.FC<UsersManagerProps> = ({
  onOpenPublicLink,
  onOpenPublicVolunteerLink,
}) => {
  const { showToast } = useToast();
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [forms, setForms] = useState<EventForm[]>([]);
  const [responses, setResponses] = useState<FormResponse[]>([]);
  const [activities, setActivities] = useState<ActivityLogEntry[]>([]);
  const [visits, setVisits] = useState<WebsiteVisitEntry[]>([]);
  const [notifications, setNotifications] = useState<GlobalNotification[]>([]);
  const [volunteerFormsCount, setVolunteerFormsCount] = useState(0);
  const [volunteerRegsCount, setVolunteerRegsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [migrating, setMigrating] = useState(false);

  const [activeSection, setActiveSection] = useState<AdminSectionTab>('users');
  const [searchTerm, setSearchTerm] = useState('');
  const [providerFilter, setProviderFilter] = useState<'all' | 'google' | 'email'>('all');
  const [formStatusFilter, setFormStatusFilter] = useState<string>('all');
  const [selectedFormFilter, setSelectedFormFilter] = useState<string>('all');
  const [activityCategoryFilter, setActivityCategoryFilter] = useState<string>('all');
  const [visitRouteFilter, setVisitRouteFilter] = useState<string>('all');
  const [visitVisitorFilter, setVisitVisitorFilter] = useState<'all' | 'guest' | 'authenticated'>('all');
  const [notificationStatusFilter, setNotificationStatusFilter] = useState<'all' | 'published' | 'draft'>('all');

  // Notification CRUD form state
  const [editingNotification, setEditingNotification] = useState<GlobalNotification | null>(null);
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');
  const [notifType, setNotifType] = useState<GlobalNotificationType>('announcement');
  const [notifPublished, setNotifPublished] = useState(true);
  const [notifSaving, setNotifSaving] = useState(false);
  const [notificationToDelete, setNotificationToDelete] = useState<GlobalNotification | null>(null);

  const [shortLinksByTarget, setShortLinksByTarget] = useState<Record<string, ShortLink>>({});

  const handleCopyShortFormLink = async (form: EventForm) => {
    const targetUrl = `/#f=${form.slug}`;
    const existing = shortLinksByTarget[targetUrl];
    let linkToCopy = existing ? formatShortUrl(existing.code) : `${window.location.origin}/#f=${form.slug}`;
    if (!existing) {
      try {
        const sl = await dbService.getOrCreateShortLink(
          {
            targetUrl,
            title: `Event Form: ${form.title || form.slug}`,
            category: 'event_form',
            resourceId: form.id,
            ownerId: form.ownerId,
          },
          true
        );
        setShortLinksByTarget((prev) => ({ ...prev, [targetUrl]: sl }));
        linkToCopy = formatShortUrl(sl.code);
      } catch {
        // fallback cleanly
      }
    }
    try {
      await navigator.clipboard.writeText(linkToCopy);
      showToast(
        linkToCopy.includes('/s/')
          ? `Short link copied: ${linkToCopy}`
          : 'Form link copied to clipboard!',
        'success'
      );
    } catch {
      showToast(`Link ready: ${linkToCopy}`, 'info');
    }
  };

  const [selectedUser, setSelectedUser] = useState<UserAccount | null>(null);
  const [selectedUserCreds, setSelectedUserCreds] = useState<AdminUserCredentialsBundle | null>(null);
  const [selectedUserPassword, setSelectedUserPassword] = useState<string | null>(null);
  const [selectedUserHasPassword, setSelectedUserHasPassword] = useState(false);
  const [loadingSelectedUserCreds, setLoadingSelectedUserCreds] = useState(false);
  const [selectedUserCredsError, setSelectedUserCredsError] = useState<string | null>(null);
  const [showSelectedUserPassword, setShowSelectedUserPassword] = useState(false);
  const [showSelectedSmtpPassword, setShowSelectedSmtpPassword] = useState(false);
  const [adminSetUserPassInput, setAdminSetUserPassInput] = useState('');
  const [savingUserPassByAdmin, setSavingUserPassByAdmin] = useState(false);
  const [togglingVerifyUid, setTogglingVerifyUid] = useState<string | null>(null);
  const [expandedResponseId, setExpandedResponseId] = useState<string | null>(null);
  const [userToDelete, setUserToDelete] = useState<UserAccount | null>(null);
  const [formToDelete, setFormToDelete] = useState<EventForm | null>(null);
  const [responseToDelete, setResponseToDelete] = useState<FormResponse | null>(null);

  // Centralized Archive State
  const [archivedUsers, setArchivedUsers] = useState<ArchivedUserItem[]>([]);
  const [archivedForms, setArchivedForms] = useState<ArchivedFormItem[]>([]);
  const [archiveTypeFilter, setArchiveTypeFilter] = useState<'all' | 'users' | 'forms'>('all');
  const [archiveActionLoadingId, setArchiveActionLoadingId] = useState<string | null>(null);
  const [archiveConfirmTarget, setArchiveConfirmTarget] = useState<{
    kind: 'user' | 'form';
    action: 'restore' | 'permanent_delete';
    userItem?: ArchivedUserItem;
    formItem?: ArchivedFormItem;
  } | null>(null);

  // Credential Vault State (strictly locked in memory by Vault passcode)
  const [vaultUnlocked, setVaultUnlocked] = useState<boolean>(() => dbService.isAdminVaultUnlocked());
  const [accountAppeals, setAccountAppeals] = useState<AccountAppeal[]>([]);
  const [appealAdminNotes, setAppealAdminNotes] = useState<Record<string, string>>({});
  const [appealActionLoadingId, setAppealActionLoadingId] = useState<string | null>(null);
  const [adminFbConnected, setAdminFbConnected] = useState<boolean>(false);
  const [showAdminFbModal, setShowAdminFbModal] = useState<boolean>(false);
  const [adminFbPassInput, setAdminFbPassInput] = useState<string>('');
  const [showAdminFbPass, setShowAdminFbPass] = useState<boolean>(false);
  const [connectingAdminFb, setConnectingAdminFb] = useState<boolean>(false);
  const [vaultEntries, setVaultEntries] = useState<AdminVaultEntry[]>([]);
  const [vaultLoading, setVaultLoading] = useState(false);
  const [vaultPasscodeInput, setVaultPasscodeInput] = useState('');
  const [vaultShowPassInput, setVaultShowPassInput] = useState(false);
  const [vaultUnlocking, setVaultUnlocking] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [vaultRevealAll, setVaultRevealAll] = useState(false);
  const [vaultRevealedUids, setVaultRevealedUids] = useState<Record<string, boolean>>({});
  const [vaultFilterMode, setVaultFilterMode] = useState<'all' | 'reset_live'>('all');
  const [vaultLastSyncedAt, setVaultLastSyncedAt] = useState<string | null>(null);

  const loadAllSeqRef = useRef(0);
  const loadAllInFlightRef = useRef(false);
  const vaultSeqRef = useRef(0);
  const selectedCredsSeqRef = useRef(0);

  const selectedUserUid = selectedUser?.uid || '';
  const selectedUserEmail = (selectedUser?.email || '').trim().toLowerCase();

  useEffect(() => {
    if (!selectedUserUid) {
      selectedCredsSeqRef.current++;
      setSelectedUserCreds(null);
      setSelectedUserPassword(null);
      setSelectedUserHasPassword(false);
      setSelectedUserCredsError(null);
      setShowSelectedUserPassword(false);
      setShowSelectedSmtpPassword(false);
      setAdminSetUserPassInput('');
      return;
    }
    const seq = ++selectedCredsSeqRef.current;
    let cancelled = false;
    setLoadingSelectedUserCreds(true);
    setSelectedUserCredsError(null);
    setShowSelectedUserPassword(false);
    setShowSelectedSmtpPassword(false);
    setAdminSetUserPassInput('');
    dbService
      .getUserCredentialsForAdmin(selectedUserUid, selectedUserEmail)
      .then((creds) => {
        if (cancelled || seq !== selectedCredsSeqRef.current) return;
        setSelectedUserCreds(creds);
        setSelectedUserPassword(creds.password);
        setSelectedUserHasPassword(Boolean(creds.hasPassword));
        setSelectedUserCredsError(null);
      })
      .catch((err: any) => {
        if (cancelled || seq !== selectedCredsSeqRef.current) return;
        if (err?.status === 401 || err?.status === 403) {
          setSelectedUserCreds(null);
          setSelectedUserPassword(null);
          setSelectedUserHasPassword(Boolean(selectedUser?.hasPassword));
          setSelectedUserCredsError(
            'Universal Admin session is not verified. Please re-unlock Universal Admin App Lock to view credentials.'
          );
        } else {
          setSelectedUserHasPassword((prev) => prev || Boolean(selectedUser?.hasPassword));
          setSelectedUserCredsError(err?.message || 'Unable to inspect user credential vault right now.');
        }
      })
      .finally(() => {
        if (!cancelled && seq === selectedCredsSeqRef.current) {
          setLoadingSelectedUserCreds(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedUserUid, selectedUserEmail]);

  const loadVaultEntries = async (silent = false) => {
    if (!dbService.isAdminVaultUnlocked()) {
      vaultSeqRef.current++;
      setVaultUnlocked(false);
      setVaultEntries([]);
      return;
    }
    const seq = ++vaultSeqRef.current;
    if (!silent) {
      setVaultLoading(true);
    }
    try {
      const entries = await dbService.getAdminVaultEntries();
      if (seq !== vaultSeqRef.current) return;
      setVaultEntries(entries);
      setVaultUnlocked(true);
      setVaultError(null);
      setVaultLastSyncedAt(new Date().toISOString());
    } catch (err: any) {
      if (seq !== vaultSeqRef.current) return;
      if (err?.vaultLocked || err?.status === 401) {
        setVaultUnlocked(false);
        setVaultEntries([]);
        setVaultError(err?.message || 'Credential Vault session expired. Enter Vault passcode to unlock.');
      } else if (!silent) {
        setVaultError(err?.message || 'Unable to load Credential Vault entries.');
      }
    } finally {
      if (!silent && seq === vaultSeqRef.current) {
        setVaultLoading(false);
      }
    }
  };

  const handleUnlockVault = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultPasscodeInput) {
      setVaultError('Please enter the Credential Vault passcode.');
      return;
    }
    setVaultUnlocking(true);
    setVaultError(null);
    try {
      await dbService.unlockAdminVault(vaultPasscodeInput);
      setVaultUnlocked(true);
      setVaultPasscodeInput('');
      setVaultShowPassInput(false);
      await loadVaultEntries(false);
      showToast('Credential Vault unlocked.', 'success');
    } catch (err: any) {
      setVaultUnlocked(false);
      setVaultError(err?.message || 'Incorrect Vault passcode. Access denied.');
    } finally {
      setVaultUnlocking(false);
    }
  };

  const handleLockVault = () => {
    vaultSeqRef.current++;
    dbService.lockAdminVault();
    setVaultUnlocked(false);
    setVaultEntries([]);
    setVaultRevealAll(false);
    setVaultRevealedUids({});
    setVaultPasscodeInput('');
    setVaultError(null);
    showToast('Credential Vault locked.', 'info');
  };

  const loadAllData = async (silent = false, force = false) => {
    if (silent && !force && loadAllInFlightRef.current) {
      return;
    }
    const seq = ++loadAllSeqRef.current;
    loadAllInFlightRef.current = true;
    if (!silent) {
      setLoading(true);
    }
    try {
      const [overview, allNotifications, archiveData, appealsData, fbStatus, vForms, vRegs, existingLinks] = await Promise.all([
        dbService.getAdminOverview(),
        dbService.getGlobalNotifications(true),
        dbService.getAdminArchive().catch(() => null),
        dbService.getAdminAppeals().catch(() => []),
        dbService.getAdminFirebaseStatus().catch(() => null),
        dbService.getVolunteerForms({ isUniversalAdmin: true }).catch(() => []),
        dbService.getVolunteerRegistrations(undefined, true).catch(() => []),
        dbService.getShortLinks(undefined, true).catch(() => []),
      ]);
      if (seq !== loadAllSeqRef.current) return;
      setUsers(overview.users);
      setForms(overview.forms);
      setResponses(overview.responses);
      setActivities(overview.activities);
      setVisits(overview.visits);
      setNotifications(allNotifications);
      setAccountAppeals(appealsData);
      setVolunteerFormsCount(vForms.length);
      setVolunteerRegsCount(vRegs.length);
      const initialLinkMap: Record<string, ShortLink> = {};
      (existingLinks || []).forEach((sl) => {
        if (sl.active !== false) {
          initialLinkMap[normalizeShortTargetUrl(sl.targetUrl)] = sl;
        }
      });
      setShortLinksByTarget(initialLinkMap);
      if (overview.forms.length > 0 || vForms.length > 0) {
        dbService
          .ensureFormShortLinks(
            {
              eventForms: overview.forms,
              volunteerForms: vForms,
              includeHelpdesk: true,
              existingLinks,
            },
            true
          )
          .then((synced) => {
            const refreshed: Record<string, ShortLink> = {};
            synced.forEach((sl) => {
              if (sl.active !== false) {
                refreshed[normalizeShortTargetUrl(sl.targetUrl)] = sl;
              }
            });
            setShortLinksByTarget(refreshed);
          })
          .catch(() => {});
      }
      if (fbStatus) {
        setAdminFbConnected(fbStatus.connected);
      }
      if (archiveData) {
        setArchivedUsers(archiveData.archivedUsers);
        setArchivedForms(archiveData.archivedForms);
      }
      setSelectedUser((prev) => {
        if (!prev) return null;
        return (
          overview.users.find(
            (u) =>
              u.uid === prev.uid ||
              (prev.email && u.email?.toLowerCase() === prev.email.toLowerCase())
          ) || prev
        );
      });
      if (dbService.isAdminVaultUnlocked()) {
        await loadVaultEntries(true);
      } else {
        setVaultUnlocked(false);
        setVaultEntries([]);
      }
    } catch (err) {
      console.error('Failed to load Universal Admin overview:', err);
      if (!silent && seq === loadAllSeqRef.current) {
        showToast('Failed to load Universal Admin overview data', 'error');
      }
    } finally {
      if (seq === loadAllSeqRef.current) {
        loadAllInFlightRef.current = false;
        if (!silent) {
          setLoading(false);
        }
      }
    }
  };

  useEffect(() => {
    void loadAllData(false, true);
    const unsub = dbService.subscribeAdminOverview(() => {
      void loadAllData(true, false);
    });
    return () => {
      loadAllSeqRef.current++;
      vaultSeqRef.current++;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (activeSection === 'vault' && dbService.isAdminVaultUnlocked()) {
      void loadVaultEntries(vaultEntries.length > 0);
    } else if (activeSection === 'archive') {
      void loadAllData(true, false);
    }
  }, [activeSection]);

  const handleToggleSuspend = async (user: UserAccount) => {
    if (user.uid === 'admin-1' || user.email.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase()) {
      showToast('Cannot suspend the primary Universal Administrator.', 'error');
      return;
    }

    const newStatus = user.status === 'active' ? 'suspended' : 'active';
    try {
      setUsers((prev) => prev.map((u) => (u.uid === user.uid ? { ...u, status: newStatus } : u)));
      await dbService.updateUserStatus(user.uid, newStatus);
      showToast(`User ${user.email} is now ${newStatus}`, 'success');
    } catch {
      showToast('Failed to update user status', 'error');
      void loadAllData(false, true);
    }
  };

  const handleToggleVerify = async (user: UserAccount) => {
    const nextVerified = !user.emailVerified;
    setTogglingVerifyUid(user.uid);
    try {
      await dbService.setUserVerificationByAdmin(user.uid, nextVerified, user.email, user.displayName);
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === user.uid || (user.email && u.email?.toLowerCase() === user.email.toLowerCase())
            ? { ...u, emailVerified: nextVerified, emailVerificationOverriddenByAdmin: true }
            : u
        )
      );
      setSelectedUser((prev) =>
        prev && (prev.uid === user.uid || (user.email && prev.email?.toLowerCase() === user.email.toLowerCase()))
          ? { ...prev, emailVerified: nextVerified, emailVerificationOverriddenByAdmin: true }
          : prev
      );
      showToast(`${user.email} marked as ${nextVerified ? 'Verified' : 'Unverified'}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to update account verification status.', 'error');
    } finally {
      setTogglingVerifyUid(null);
    }
  };

  const confirmDeleteUser = async () => {
    if (!userToDelete) return;
    if (
      userToDelete.uid === 'admin-1' ||
      userToDelete.email.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase()
    ) {
      showToast('Cannot delete the primary Universal Administrator.', 'error');
      setUserToDelete(null);
      return;
    }

    try {
      await dbService.deleteUserAccountWorkspace(userToDelete);
      setUsers((prev) => prev.filter((u) => u.uid !== userToDelete.uid));
      setForms((prev) =>
        prev.filter(
          (f) => f.ownerId !== userToDelete.uid && f.ownerEmail?.toLowerCase() !== userToDelete.email.toLowerCase()
        )
      );
      setResponses((prev) =>
        prev.filter(
          (r) => r.ownerId !== userToDelete.uid && r.ownerEmail?.toLowerCase() !== userToDelete.email.toLowerCase()
        )
      );
      showToast(`Deleted user ${userToDelete.email} and moved records to Archive.`, 'success');
      if (selectedUser?.uid === userToDelete.uid) {
        setSelectedUser(null);
      }
      await loadAllData(true, true);
    } catch {
      showToast('Failed to remove user account', 'error');
    } finally {
      setUserToDelete(null);
    }
  };

  const confirmDeleteForm = async () => {
    if (!formToDelete) return;
    const target = formToDelete;
    setFormToDelete(null);
    try {
      await dbService.deleteForm(target.id, true, target.ownerId);
      setForms((prev) => prev.filter((f) => f.id !== target.id));
      setResponses((prev) => prev.filter((r) => r.formId !== target.id));
      showToast(`Form "${target.title}" moved to Universal Admin Archive.`, 'success');
      await loadAllData(true, true);
    } catch {
      showToast('Failed to delete form.', 'error');
    }
  };

  const executeArchiveAction = async () => {
    if (!archiveConfirmTarget) return;
    const target = archiveConfirmTarget;
    const loadingKey =
      target.kind === 'user'
        ? target.userItem?.user.uid || 'user'
        : target.formItem?.form.id || 'form';

    setArchiveActionLoadingId(loadingKey);
    try {
      if (target.kind === 'user' && target.userItem) {
        const uid = target.userItem.user.uid;
        if (target.action === 'restore') {
          const result = await dbService.restoreArchivedUser(uid);
          showToast(
            `Restored ${result.restoredUser.email} (${result.restoredFormsCount} forms). Secure reactivation required on sign-in.`,
            'success'
          );
        } else {
          await dbService.permanentlyDeleteArchivedUser(uid);
          showToast(
            `Permanently deleted archived account ${target.userItem.user.email} and all stored records.`,
            'success'
          );
        }
      } else if (target.kind === 'form' && target.formItem) {
        const formId = target.formItem.form.id;
        if (target.action === 'restore') {
          const result = await dbService.restoreArchivedForm(formId);
          showToast(
            `Restored form "${result.form.title}" and ${result.restoredResponsesCount} responses.`,
            'success'
          );
        } else {
          await dbService.permanentlyDeleteArchivedForm(formId);
          showToast(
            `Permanently deleted archived form "${target.formItem.form.title}".`,
            'success'
          );
        }
      }
      setArchiveConfirmTarget(null);
      await loadAllData(true, true);
    } catch (err: any) {
      showToast(err?.message || 'Archive operation failed.', 'error');
    } finally {
      setArchiveActionLoadingId(null);
    }
  };

  const confirmDeleteResponse = async () => {
    if (!responseToDelete) return;
    const target = responseToDelete;
    setResponseToDelete(null);
    try {
      await dbService.deleteResponse(target.id, target.ownerId);
      setResponses((prev) => prev.filter((r) => r.id !== target.id));
      showToast(`Response ${target.reference} permanently deleted.`, 'success');
    } catch {
      showToast('Failed to delete response.', 'error');
    }
  };

  const handleRunMigration = async () => {
    setMigrating(true);
    try {
      const result = await dbService.runOwnershipMigration('admin-1', UNIVERSAL_ADMIN_EMAIL);
      showToast(
        `Migration complete: ${result.formsUpdated} forms, ${result.responsesUpdated} responses, ${result.lookupsCreated} lookups synced safely.`,
        'success'
      );
      await loadAllData(false, true);
    } catch (e: any) {
      showToast(e?.message || 'Ownership migration encountered a permissions warning.', 'error');
    } finally {
      setMigrating(false);
    }
  };

  const getFormsForUser = (u: UserAccount) =>
    forms.filter(
      (f) => f.ownerId === u.uid || (u.email && f.ownerEmail?.toLowerCase() === u.email.toLowerCase())
    );

  const getResponsesForUser = (u: UserAccount) => {
    const userFormIds = new Set(getFormsForUser(u).map((f) => f.id));
    return responses.filter(
      (r) =>
        userFormIds.has(r.formId) ||
        r.ownerId === u.uid ||
        (u.email && r.ownerEmail?.toLowerCase() === u.email.toLowerCase())
    );
  };

  const stats = useMemo(() => {
    const googleUsers = users.filter(
      (u) => u.authProvider === 'google' || u.authProvider === 'google+email'
    ).length;
    const emailUsers = users.filter(
      (u) => !u.authProvider || u.authProvider === 'email' || u.authProvider === 'google+email'
    ).length;
    const checkedInCount = responses.filter((r) => r.checkedIn || r.status === 'attended').length;
    const uniqueSessions = new Set(visits.map((v) => v.sessionId).filter(Boolean)).size;
    return { googleUsers, emailUsers, checkedInCount, uniqueSessions };
  }, [users, responses, visits]);

  const query = searchTerm.trim().toLowerCase();

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (providerFilter === 'google' && u.authProvider !== 'google' && u.authProvider !== 'google+email') {
        return false;
      }
      if (providerFilter === 'email' && u.authProvider === 'google') {
        return false;
      }
      if (!query) return true;
      return (
        u.email.toLowerCase().includes(query) ||
        (u.displayName && u.displayName.toLowerCase().includes(query)) ||
        (u.organizationName && u.organizationName.toLowerCase().includes(query)) ||
        (u.uid && u.uid.toLowerCase().includes(query))
      );
    });
  }, [users, providerFilter, query]);

  const filteredVaultEntries = useMemo(() => {
    return vaultEntries.filter((entry) => {
      if (vaultFilterMode === 'reset_live' && !entry.isResetLive) return false;
      if (!query) return true;
      return (
        entry.email.toLowerCase().includes(query) ||
        (entry.displayName && entry.displayName.toLowerCase().includes(query)) ||
        (entry.uid && entry.uid.toLowerCase().includes(query))
      );
    });
  }, [vaultEntries, vaultFilterMode, query]);

  const vaultResetLiveCount = useMemo(
    () => vaultEntries.filter((entry) => entry.isResetLive).length,
    [vaultEntries]
  );

  const filteredForms = useMemo(() => {
    return forms.filter((f) => {
      if (formStatusFilter !== 'all' && f.status !== formStatusFilter) return false;
      if (!query) return true;
      return (
        f.title.toLowerCase().includes(query) ||
        f.slug.toLowerCase().includes(query) ||
        (f.ownerEmail && f.ownerEmail.toLowerCase().includes(query)) ||
        (f.ownerId && f.ownerId.toLowerCase().includes(query))
      );
    });
  }, [forms, formStatusFilter, query]);

  const filteredResponses = useMemo(() => {
    return responses.filter((r) => {
      if (selectedFormFilter !== 'all' && r.formId !== selectedFormFilter) return false;
      if (!query) return true;
      return (
        r.fullName.toLowerCase().includes(query) ||
        r.email.toLowerCase().includes(query) ||
        r.reference.toLowerCase().includes(query) ||
        (r.formTitle && r.formTitle.toLowerCase().includes(query)) ||
        (r.ownerEmail && r.ownerEmail.toLowerCase().includes(query))
      );
    });
  }, [responses, selectedFormFilter, query]);

  const filteredActivities = useMemo(() => {
    return activities.filter((a) => {
      if (activityCategoryFilter !== 'all' && a.category !== activityCategoryFilter) return false;
      if (!query) return true;
      return (
        a.action.toLowerCase().includes(query) ||
        a.details.toLowerCase().includes(query) ||
        (a.actorEmail && a.actorEmail.toLowerCase().includes(query)) ||
        (a.actorName && a.actorName.toLowerCase().includes(query))
      );
    });
  }, [activities, activityCategoryFilter, query]);

  const filteredVisits = useMemo(() => {
    return visits.filter((v) => {
      if (visitRouteFilter !== 'all' && v.routeType !== visitRouteFilter) return false;
      if (visitVisitorFilter !== 'all' && v.visitorType !== visitVisitorFilter) return false;
      if (!query) return true;
      return (
        v.path.toLowerCase().includes(query) ||
        (v.eventSlug && v.eventSlug.toLowerCase().includes(query)) ||
        (v.userEmail && v.userEmail.toLowerCase().includes(query)) ||
        v.sessionId.toLowerCase().includes(query)
      );
    });
  }, [visits, visitRouteFilter, visitVisitorFilter, query]);

  const resetNotificationForm = () => {
    setEditingNotification(null);
    setNotifTitle('');
    setNotifMessage('');
    setNotifType('announcement');
    setNotifPublished(true);
  };

  const handleSaveNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifMessage.trim()) {
      showToast('Please enter both a notification title and message.', 'error');
      return;
    }
    setNotifSaving(true);
    try {
      const saved = await dbService.saveGlobalNotification({
        id: editingNotification?.id,
        title: notifTitle.trim(),
        message: notifMessage.trim(),
        type: notifType,
        published: notifPublished,
      });
      setNotifications((prev) => {
        const exists = prev.some((item) => item.id === saved.id);
        return exists
          ? prev.map((item) => (item.id === saved.id ? saved : item))
          : [saved, ...prev];
      });
      showToast(
        editingNotification
          ? 'Global notification updated.'
          : notifPublished
          ? 'Global notification published to all users.'
          : 'Global notification saved as draft.',
        'success'
      );
      resetNotificationForm();
    } catch (err: any) {
      showToast(err?.message || 'Failed to save global notification.', 'error');
    } finally {
      setNotifSaving(false);
    }
  };

  const handleToggleNotificationPublish = async (item: GlobalNotification) => {
    try {
      const updated = await dbService.saveGlobalNotification({
        id: item.id,
        title: item.title,
        message: item.message,
        type: item.type,
        published: !item.published,
      });
      setNotifications((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
      showToast(
        updated.published
          ? 'Notification published to all users.'
          : 'Notification moved back to drafts.',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to update notification publish state.', 'error');
    }
  };

  const handleEditNotificationClick = (item: GlobalNotification) => {
    setEditingNotification(item);
    setNotifTitle(item.title);
    setNotifMessage(item.message);
    setNotifType(item.type);
    setNotifPublished(item.published);
  };

  const confirmDeleteNotification = async () => {
    if (!notificationToDelete) return;
    try {
      await dbService.deleteGlobalNotification(notificationToDelete.id);
      setNotifications((prev) => prev.filter((n) => n.id !== notificationToDelete.id));
      if (editingNotification?.id === notificationToDelete.id) {
        resetNotificationForm();
      }
      showToast('Global notification deleted.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete notification.', 'error');
    } finally {
      setNotificationToDelete(null);
    }
  };

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (notificationStatusFilter === 'published' && !n.published) return false;
      if (notificationStatusFilter === 'draft' && n.published) return false;
      if (!query) return true;
      return (
        n.title.toLowerCase().includes(query) ||
        n.message.toLowerCase().includes(query) ||
        n.type.toLowerCase().includes(query)
      );
    });
  }, [notifications, notificationStatusFilter, query]);

  const filteredArchivedUsers = useMemo(() => {
    return archivedUsers.filter((item) => {
      if (!query) return true;
      return (
        (item.user.email || '').toLowerCase().includes(query) ||
        (item.user.displayName || '').toLowerCase().includes(query) ||
        (item.user.uid || '').toLowerCase().includes(query) ||
        (item.deletedByEmail || '').toLowerCase().includes(query) ||
        item.deletionSource.toLowerCase().includes(query)
      );
    });
  }, [archivedUsers, query]);

  const filteredArchivedForms = useMemo(() => {
    return archivedForms.filter((item) => {
      if (!query) return true;
      return (
        (item.form.title || '').toLowerCase().includes(query) ||
        (item.form.slug || '').toLowerCase().includes(query) ||
        (item.ownerEmail || '').toLowerCase().includes(query) ||
        (item.ownerName || '').toLowerCase().includes(query) ||
        (item.ownerUid || '').toLowerCase().includes(query) ||
        (item.deletedByEmail || '').toLowerCase().includes(query) ||
        item.deletionSource.toLowerCase().includes(query)
      );
    });
  }, [archivedForms, query]);

  const pendingAppealsCount = useMemo(
    () => accountAppeals.filter((a) => a.status === 'pending').length,
    [accountAppeals]
  );

  const filteredAppeals = useMemo(() => {
    return accountAppeals.filter((a) => {
      if (!query) return true;
      return (
        (a.email || '').toLowerCase().includes(query) ||
        (a.name || '').toLowerCase().includes(query) ||
        (a.message || '').toLowerCase().includes(query) ||
        (a.status || '').toLowerCase().includes(query)
      );
    });
  }, [accountAppeals, query]);

  const handleResolveAppeal = async (appeal: AccountAppeal, action: 'activate' | 'reviewed' | 'resolved') => {
    setAppealActionLoadingId(appeal.id);
    try {
      const notes = (appealAdminNotes[appeal.id] || '').trim() || undefined;
      const result = await dbService.resolveAdminAppeal(appeal.id, action, notes);
      setAccountAppeals((prev) =>
        prev.map((item) => (item.id === appeal.id ? result.appeal : item))
      );
      showToast(
        action === 'activate'
          ? `Appeal approved and account activated (${appeal.email}).`
          : `Appeal marked as ${action}.`,
        'success'
      );
      if (action === 'activate') {
        void loadAllData(true, true);
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to update appeal status.', 'error');
    } finally {
      setAppealActionLoadingId(null);
    }
  };

  const selectedUserForms = selectedUser ? getFormsForUser(selectedUser) : [];
  const selectedUserResponses = selectedUser ? getResponsesForUser(selectedUser) : [];

  const renderProviderBadge = (u: UserAccount) => {
    const provider = u.authProvider || 'email';
    if (provider === 'google+email') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-lime-50 text-lime-800 border border-lime-200 text-[11px] font-bold">
          Google + Email
        </span>
      );
    }
    if (provider === 'google') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-lime-50 text-lime-900 border border-lime-300 text-[11px] font-bold">
          Google / Gmail
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#F8FAF6] text-gray-700 border border-gray-200 text-[11px] font-bold">
        Email & Password
      </span>
    );
  };

  const renderDeviceIcon = (deviceType: WebsiteVisitEntry['deviceType']) => {
    if (deviceType === 'mobile') return <Smartphone className="w-3.5 h-3.5 text-lime-700" />;
    if (deviceType === 'tablet') return <Tablet className="w-3.5 h-3.5 text-lime-700" />;
    return <Monitor className="w-3.5 h-3.5 text-lime-700" />;
  };

  const switchSection = (tab: AdminSectionTab) => {
    setActiveSection(tab);
    setExpandedResponseId(null);
  };

  if (loading) {
    return (
      <div className="p-12 text-center">
        <div className="w-10 h-10 border-4 border-lime-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-gray-500 text-sm">
          Loading Universal Admin overall console (users, credentials, forms, responses, activities & visits)...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Header Banner */}
      <div className="bg-[#0D110E] rounded-3xl p-6 border border-lime-500/30 text-white shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-[#A3E635]" />
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-[#A3E635]">
              Forgex Network Universal Control
            </span>
          </div>
          <h1 className="text-2xl font-black text-white flex items-center gap-2.5 tracking-tight">
            <span className="w-9 h-9 rounded-xl bg-lime-400/15 border border-lime-400/30 text-[#A3E635] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            Admin Manager Overall
          </h1>
          <p className="text-zinc-300 text-sm mt-1 max-w-2xl">
            Inspect every Gmail and Email user account, verified sign-in credential protection, real user activity, website visits, and all forms and attendee responses across the platform.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowAdminFbModal(true)}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-2xs cursor-pointer border ${
              adminFbConnected
                ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-400/35'
                : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border-amber-400/35'
            }`}
            title="Manage persistent Admin Firebase database connection"
          >
            <Database className="w-4 h-4" />
            {adminFbConnected ? 'Firebase DB: Kept Signed In' : 'Connect Admin Firebase DB'}
          </button>

          <button
            onClick={handleRunMigration}
            disabled={migrating}
            className="px-4 py-2.5 bg-white hover:bg-lime-50 text-gray-800 border border-lime-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-2xs cursor-pointer disabled:opacity-50"
            title="Safely assign legacy unowned records to Universal Admin without overwriting existing data"
          >
            <Database className="w-4 h-4 text-lime-700" />
            {migrating ? 'Syncing...' : 'Sync Legacy Ownership'}
          </button>

          <button
            onClick={() => void loadAllData(false, true)}
            className="px-4 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition shadow-xs cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" /> Refresh All Data
          </button>
        </div>
      </div>

      {pendingAppealsCount > 0 && activeSection !== 'appeals' && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950 shadow-xs">
          <div className="flex items-start gap-2.5 text-xs">
            <MessageSquare className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <strong className="font-extrabold">
                {pendingAppealsCount} Pending Account Suspension {pendingAppealsCount === 1 ? 'Appeal' : 'Appeals'}
              </strong>
              <p className="text-amber-800 mt-0.5">
                Suspended users have submitted reinstatement appeals awaiting Universal Admin review.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => switchSection('appeals')}
            className="px-4 py-2 bg-[#050706] hover:bg-zinc-800 text-[#A3E635] rounded-xl text-xs font-extrabold shrink-0 cursor-pointer transition"
          >
            Review Appeals ({pendingAppealsCount})
          </button>
        </div>
      )}

      {/* KPI Summary Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-3.5">
        <button
          type="button"
          onClick={() => switchSection('users')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition cursor-pointer ${
            activeSection === 'users' ? 'border-lime-500 ring-2 ring-lime-100' : 'border-gray-200 hover:border-lime-300'
          }`}
        >
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Total Users</span>
          <div className="text-2xl font-black text-lime-700 tabular-nums mt-1">{users.length}</div>
          <div className="text-[11px] text-gray-500 mt-1">
            {stats.googleUsers} Google • {stats.emailUsers} Email
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchSection('vault')}
          className={`text-left p-5 rounded-2xl border shadow-xs transition cursor-pointer ${
            activeSection === 'vault'
              ? 'bg-[#0D110E] text-white border-lime-400 ring-2 ring-lime-300/40'
              : 'bg-[#0D110E] text-white border-lime-500/30 hover:border-lime-400'
          }`}
        >
          <span className="text-[11px] font-bold text-[#A3E635] uppercase tracking-wider flex items-center gap-1">
            {vaultUnlocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
            Credential Vault
          </span>
          <div className="text-2xl font-black text-white tabular-nums mt-1">
            {vaultUnlocked ? vaultEntries.length : 'Locked'}
          </div>
          <div className="text-[11px] text-zinc-400 mt-1">
            {vaultUnlocked ? `${vaultResetLiveCount} Reset Live` : 'Passcode Protected'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchSection('forms')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition cursor-pointer ${
            activeSection === 'forms' ? 'border-emerald-500 ring-2 ring-emerald-100' : 'border-gray-200 hover:border-lime-300'
          }`}
        >
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">All Created Forms</span>
          <div className="text-2xl font-black text-emerald-700 tabular-nums mt-1">{forms.length}</div>
          <div className="text-[11px] text-gray-500 mt-1">
            {forms.filter((f) => f.status === 'published').length} Published
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchSection('responses')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition cursor-pointer ${
            activeSection === 'responses' ? 'border-lime-500 ring-2 ring-lime-100' : 'border-gray-200 hover:border-lime-300'
          }`}
        >
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">All Responses</span>
          <div className="text-2xl font-black text-gray-900 tabular-nums mt-1">{responses.length}</div>
          <div className="text-[11px] text-gray-500 mt-1">
            {stats.checkedInCount} Checked-In
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchSection('volunteers')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition cursor-pointer ${
            activeSection === 'volunteers' ? 'border-lime-500 ring-2 ring-lime-100' : 'border-gray-200 hover:border-lime-300'
          }`}
        >
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Volunteers</span>
          <div className="text-2xl font-black text-lime-700 tabular-nums mt-1">{volunteerRegsCount}</div>
          <div className="text-[11px] text-gray-500 mt-1">
            {volunteerFormsCount} Volunteer Forms
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchSection('activity')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition cursor-pointer ${
            activeSection === 'activity' ? 'border-amber-500 ring-2 ring-amber-100' : 'border-gray-200 hover:border-lime-300'
          }`}
        >
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">User Activity</span>
          <div className="text-2xl font-black text-amber-600 tabular-nums mt-1">{activities.length}</div>
          <div className="text-[11px] text-gray-500 mt-1">Verified audit actions</div>
        </button>

        <button
          type="button"
          onClick={() => switchSection('visits')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition cursor-pointer ${
            activeSection === 'visits' ? 'border-lime-500 ring-2 ring-lime-100' : 'border-gray-200 hover:border-lime-300'
          }`}
        >
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Website Visits</span>
          <div className="text-2xl font-black text-lime-800 tabular-nums mt-1">{visits.length}</div>
          <div className="text-[11px] text-gray-500 mt-1">
            {stats.uniqueSessions} Unique Sessions
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchSection('notifications')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition cursor-pointer ${
            activeSection === 'notifications' ? 'border-lime-500 ring-2 ring-lime-100' : 'border-gray-200 hover:border-lime-300'
          }`}
        >
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Notifications</span>
          <div className="text-2xl font-black text-lime-700 tabular-nums mt-1">{notifications.length}</div>
          <div className="text-[11px] text-gray-500 mt-1">
            {notifications.filter((n) => n.published).length} Published
          </div>
        </button>

        <button
          type="button"
          onClick={() => switchSection('archive')}
          className={`text-left bg-white p-5 rounded-2xl border shadow-xs transition cursor-pointer ${
            activeSection === 'archive' ? 'border-rose-500 ring-2 ring-rose-100' : 'border-gray-200 hover:border-lime-300'
          }`}
        >
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Archive</span>
          <div className="text-2xl font-black text-rose-600 tabular-nums mt-1">
            {archivedUsers.length + archivedForms.length}
          </div>
          <div className="text-[11px] text-gray-500 mt-1">
            {archivedUsers.length} Users • {archivedForms.length} Forms
          </div>
        </button>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="bg-white p-2 rounded-2xl border border-lime-200/80 shadow-xs flex flex-wrap gap-1.5">
        {[
          { id: 'users' as const, label: 'Users & Sign-In Credentials', count: users.length, icon: Users },
          { id: 'appeals' as const, label: 'Support Appeals', count: pendingAppealsCount || accountAppeals.length, icon: MessageSquare },
          {
            id: 'vault' as const,
            label: vaultUnlocked ? 'Credential Vault (Unlocked)' : 'Credential Vault',
            count: vaultUnlocked ? vaultEntries.length : users.length,
            icon: vaultUnlocked ? Unlock : Lock,
          },
          { id: 'forms' as const, label: 'All Created Forms', count: forms.length, icon: Layers },
          { id: 'responses' as const, label: 'All Responses', count: responses.length, icon: ClipboardList },
          { id: 'volunteers' as const, label: 'Volunteer Registration', count: volunteerRegsCount, icon: HeartHandshake },
          { id: 'activity' as const, label: 'User Activity Log', count: activities.length, icon: Activity },
          { id: 'visits' as const, label: 'Website Visits', count: visits.length, icon: Globe },
          { id: 'notifications' as const, label: 'Global Notifications', count: notifications.length, icon: Bell },
          { id: 'archive' as const, label: 'Archive', count: archivedUsers.length + archivedForms.length, icon: Archive },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => switchSection(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 transition cursor-pointer ${
                active
                  ? 'bg-[#A3E635] text-[#050706] font-extrabold border border-lime-500/40 shadow-xs'
                  : 'text-gray-600 font-bold hover:bg-lime-50 hover:text-gray-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                  active ? 'bg-[#050706]/10 text-[#050706]' : 'bg-gray-100 text-gray-600'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Contextual Search & Filter Bar */}
      {activeSection !== 'volunteers' && (
      <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3 text-gray-900">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={
              activeSection === 'users'
                ? 'Search users by email, name, workspace, or UID...'
                : activeSection === 'appeals'
                ? 'Search appeals by user email, name, status, or statement...'
                : activeSection === 'vault'
                ? 'Search vault by email, account name, or UID...'
                : activeSection === 'forms'
                ? 'Search forms by title, slug, or creator email...'
                : activeSection === 'responses'
                ? 'Search attendees by name, email, reference, or form...'
                : activeSection === 'activity'
                ? 'Search activity logs by actor, action, or details...'
                : activeSection === 'notifications'
                ? 'Search notifications by title, message, or type...'
                : activeSection === 'archive'
                ? 'Search archive by email, name, UID, form title, slug, or deletion source...'
                : 'Search website visits by path, event slug, email, or session...'
            }
            className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSection === 'vault' && vaultUnlocked && (
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-gray-400" />
              {([
                { id: 'all' as const, label: `All Accounts (${vaultEntries.length})` },
                { id: 'reset_live' as const, label: `Reset Live (${vaultResetLiveCount})` },
              ]).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setVaultFilterMode(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    vaultFilterMode === f.id
                      ? 'bg-lime-50 text-lime-800 border-lime-300'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {activeSection === 'users' && (
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-gray-400" />
              {(['all', 'google', 'email'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setProviderFilter(p)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    providerFilter === p
                      ? 'bg-lime-50 text-lime-800 border-lime-300'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  {p === 'all' ? 'All Providers' : p === 'google' ? 'Google / Gmail' : 'Email / Password'}
                </button>
              ))}
            </div>
          )}

          {activeSection === 'forms' && (
            <select
              value={formStatusFilter}
              onChange={(e) => setFormStatusFilter(e.target.value)}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-2 focus:ring-lime-500"
            >
              <option value="all">All Statuses</option>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="closed">Closed</option>
              <option value="archived">Archived</option>
            </select>
          )}

          {activeSection === 'responses' && (
            <select
              value={selectedFormFilter}
              onChange={(e) => setSelectedFormFilter(e.target.value)}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-2 focus:ring-lime-500 max-w-xs"
            >
              <option value="all">All Forms ({forms.length})</option>
              {forms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title} ({f.ownerEmail || f.ownerId})
                </option>
              ))}
            </select>
          )}

          {activeSection === 'activity' && (
            <select
              value={activityCategoryFilter}
              onChange={(e) => setActivityCategoryFilter(e.target.value)}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-2 focus:ring-lime-500"
            >
              <option value="all">All Categories</option>
              <option value="auth">Sign-In & Auth</option>
              <option value="form">Forms</option>
              <option value="registration">Registrations</option>
              <option value="volunteer">Volunteer Registration</option>
              <option value="checkin">Check-Ins</option>
              <option value="security">Security</option>
            </select>
          )}

          {activeSection === 'visits' && (
            <>
              <select
                value={visitRouteFilter}
                onChange={(e) => setVisitRouteFilter(e.target.value)}
                className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-2 focus:ring-lime-500"
              >
                <option value="all">All Routes</option>
                <option value="home">Home</option>
                <option value="auth">Auth</option>
                <option value="public_form">Public Forms</option>
                <option value="volunteer_form">Volunteer Forms</option>
                <option value="portal">Attendee Portal</option>
                <option value="helpdesk">Help Desk</option>
                <option value="dashboard">Organizer Dashboard</option>
                <option value="admin">Universal Admin</option>
              </select>
              <select
                value={visitVisitorFilter}
                onChange={(e) => setVisitVisitorFilter(e.target.value as 'all' | 'guest' | 'authenticated')}
                className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-2 focus:ring-lime-500"
              >
                <option value="all">All Visitors</option>
                <option value="authenticated">Signed-In Users</option>
                <option value="guest">Public Guests</option>
              </select>
            </>
          )}

          {activeSection === 'notifications' && (
            <select
              value={notificationStatusFilter}
              onChange={(e) =>
                setNotificationStatusFilter(e.target.value as 'all' | 'published' | 'draft')
              }
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-2 focus:ring-lime-500"
            >
              <option value="all">All Notifications</option>
              <option value="published">Published Only</option>
              <option value="draft">Drafts Only</option>
            </select>
          )}

          {activeSection === 'archive' && (
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-gray-400" />
              {([
                { id: 'all' as const, label: `All (${archivedUsers.length + archivedForms.length})` },
                { id: 'users' as const, label: `Deleted Accounts (${archivedUsers.length})` },
                { id: 'forms' as const, label: `Deleted Forms (${archivedForms.length})` },
              ]).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setArchiveTypeFilter(f.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    archiveTypeFilter === f.id
                      ? 'bg-rose-50 text-rose-800 border-rose-300'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      )}

      {/* TAB: INDEPENDENT VOLUNTEER REGISTRATION PRODUCT (UNIVERSAL ADMIN) */}
      {activeSection === 'volunteers' && (
        <VolunteerManager
          isUniversalAdmin={true}
          users={users}
          onOpenPublicVolunteerLink={onOpenPublicVolunteerLink || onOpenPublicLink}
          embeddedInAdmin={true}
        />
      )}

      {/* TAB 1: USERS & SIGN-IN CREDENTIALS */}
      {activeSection === 'users' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-lime-50/70 border-b border-lime-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-lime-950">
            <span className="font-semibold flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-lime-700" />
              Universal Credential Vault: Inspect decrypted sign-in passwords, SMTP email credentials, verification status, and live workspace records per user.
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold uppercase tracking-wider text-[11px]">
                  <th className="p-4">User Account</th>
                  <th className="p-4">Sign-In Credentials</th>
                  <th className="p-4">Security & SMTP</th>
                  <th className="p-4">Forms / Resp</th>
                  <th className="p-4">Logins & Activity</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredUsers.length > 0 ? (
                  filteredUsers.map((u) => {
                    const userFormsCount = getFormsForUser(u).length;
                    const userResponsesCount = getResponsesForUser(u).length;
                    const isMaster =
                      u.uid === 'admin-1' || u.email.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase();

                    return (
                      <tr key={u.uid || u.email} className="hover:bg-lime-50/30 transition">
                        <td className="p-4">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-gray-900">
                              {u.displayName || u.email.split('@')[0]}
                            </span>
                            {isMaster && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-lime-100 text-lime-900 border border-lime-300 text-[10px] font-bold">
                                <ShieldCheck className="w-3 h-3" /> UNIVERSAL ADMIN
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                u.status === 'suspended'
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}
                            >
                              {u.status === 'suspended' ? (
                                <UserX className="w-3 h-3" />
                              ) : (
                                <UserCheck className="w-3 h-3" />
                              )}
                              <span className="capitalize">{u.status || 'active'}</span>
                            </span>
                          </div>
                          <div className="text-xs text-gray-700 font-medium mt-0.5">{u.email}</div>
                          <div className="text-[10px] text-gray-400 font-mono">UID: {u.uid}</div>
                        </td>

                        <td className="p-4">
                          <div className="flex flex-col items-start gap-1">
                            {renderProviderBadge(u)}
                            <div className="flex items-center gap-1.5 text-[11px] text-gray-600 mt-0.5">
                              {u.emailVerified ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                  <CheckCircle2 className="w-3 h-3" /> Verified
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                                  <AlertCircle className="w-3 h-3" /> Unverified
                                </span>
                              )}
                              <span>•</span>
                              <span className="text-gray-500">
                                {u.credentialLabel || (u.hasPassword ? 'Password Protected' : 'OAuth Token')}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td className="p-4 text-xs">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <Lock className="w-3 h-3 text-gray-400" />
                              <span>Workspace Lock:</span>
                              <strong className={u.lockEnabled ? 'text-emerald-700' : 'text-gray-500'}>
                                {u.lockEnabled ? 'Enabled' : 'Off'}
                              </strong>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Mail className="w-3 h-3 text-gray-400" />
                              <span>SMTP:</span>
                              <strong className={u.smtpConfigured ? 'text-emerald-700' : 'text-amber-600'}>
                                {u.smtpConfigured ? u.smtpEmail || 'Configured' : 'Not Configured'}
                              </strong>
                            </div>
                          </div>
                        </td>

                        <td className="p-4 font-semibold text-gray-800 whitespace-nowrap">
                          <div>{userFormsCount} forms</div>
                          <div className="text-xs text-gray-500 font-normal">{userResponsesCount} responses</div>
                        </td>

                        <td className="p-4 text-gray-500 text-xs">
                          <div className="font-semibold text-gray-700">
                            {u.loginCount ?? 1} sign-in{(u.loginCount ?? 1) === 1 ? '' : 's'}
                            {u.lastLoginProvider ? ` (${u.lastLoginProvider})` : ''}
                          </div>
                          <div>Created: {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : 'N/A'}</div>
                          {u.lastLogin && (
                            <div className="text-[10px] text-gray-400">
                              Last: {new Date(u.lastLogin).toLocaleString()}
                            </div>
                          )}
                        </td>

                        <td className="p-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => {
                              setSelectedUser(u);
                              setExpandedResponseId(null);
                            }}
                            className="px-3 py-1.5 bg-lime-50 hover:bg-lime-100 text-lime-800 border border-lime-200 font-semibold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" /> Inspect & Creds
                          </button>
                          <button
                            onClick={() => handleToggleVerify(u)}
                            disabled={togglingVerifyUid === u.uid}
                            className={`px-2.5 py-1.5 font-semibold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1 border disabled:opacity-50 ${
                              u.emailVerified
                                ? 'bg-white hover:bg-amber-50 text-gray-700 border-gray-200'
                                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                            }`}
                            title={u.emailVerified ? 'Mark account unverified' : 'Verify user account'}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{u.emailVerified ? 'Unverify' : 'Verify'}</span>
                          </button>
                          {!isMaster && (
                            <>
                              <button
                                onClick={() => handleToggleSuspend(u)}
                                className={`px-3 py-1.5 font-medium rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1 ${
                                  u.status === 'suspended'
                                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                                    : 'bg-amber-50 hover:bg-amber-100 text-amber-700'
                                }`}
                              >
                                {u.status === 'suspended' ? (
                                  <Unlock className="w-3.5 h-3.5" />
                                ) : (
                                  <Lock className="w-3.5 h-3.5" />
                                )}
                                <span>{u.status === 'suspended' ? 'Activate' : 'Suspend'}</span>
                              </button>
                              <button
                                onClick={() => setUserToDelete(u)}
                                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-medium rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="p-10 text-center text-gray-500">
                      No user accounts found matching your current search or provider filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 1B: PASSCODE-LOCKED CREDENTIAL VAULT */}
      {activeSection === 'vault' && (
        <div className="space-y-4">
          {!vaultUnlocked ? (
            <div className="bg-[#0D110E] text-white rounded-3xl border border-lime-400/30 p-6 sm:p-10 shadow-2xl relative overflow-hidden max-w-xl mx-auto my-4">
              <div className="absolute top-0 left-0 right-0 h-1 bg-[#A3E635]" />
              <div className="flex flex-col items-center text-center space-y-3 mb-6">
                <div className="w-14 h-14 rounded-2xl bg-[#A3E635]/15 border border-[#A3E635]/40 text-[#A3E635] flex items-center justify-center shadow-inner">
                  <Lock className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] font-black uppercase tracking-widest text-[#A3E635]">
                    Encrypted Master Credential Store
                  </span>
                  <h2 className="text-xl sm:text-2xl font-black text-white">
                    Unlock Credential Vault
                  </h2>
                  <p className="text-xs sm:text-sm text-zinc-400 max-w-md leading-relaxed">
                    Enter the Vault passcode to inspect every account&apos;s registration email, original password created during sign-up, and live updated password across password resets.
                  </p>
                </div>
              </div>

              {vaultError && (
                <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{vaultError}</span>
                </div>
              )}

              <form onSubmit={handleUnlockVault} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                    Vault Passcode
                  </label>
                  <div className="relative">
                    <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                    <input
                      type={vaultShowPassInput ? 'text' : 'password'}
                      value={vaultPasscodeInput}
                      onChange={(e) => {
                        setVaultPasscodeInput(e.target.value);
                        if (vaultError) setVaultError(null);
                      }}
                      placeholder="Enter Credential Vault passcode..."
                      autoComplete="off"
                      className="w-full min-h-[46px] bg-[#050706] border border-white/15 rounded-xl px-4 py-2.5 pl-10 pr-11 text-sm font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] focus:ring-2 focus:ring-lime-400/25 transition"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setVaultShowPassInput((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 p-1.5 rounded-lg cursor-pointer"
                      title={vaultShowPassInput ? 'Hide passcode' : 'Show passcode'}
                    >
                      {vaultShowPassInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={vaultUnlocking || !vaultPasscodeInput}
                  className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-[#A3E635] hover:bg-[#96D926] disabled:opacity-50 text-[#050706] text-xs sm:text-sm font-extrabold transition flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-lime-400/20"
                >
                  <Unlock className="w-4 h-4" />
                  <span>{vaultUnlocking ? 'Verifying Vault Passcode...' : 'Unlock Credential Vault'}</span>
                </button>
              </form>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
              {/* Unlocked Vault Dark Toolbar */}
              <div className="bg-[#0D110E] text-white px-5 py-4 border-b border-lime-400/25 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#A3E635]/15 border border-[#A3E635]/40 text-[#A3E635] text-[10px] font-black uppercase tracking-wider">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#A3E635] animate-pulse" />
                      Vault Unlocked Live
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-zinc-200 text-[10px] font-bold">
                      {vaultEntries.length} Account{vaultEntries.length === 1 ? '' : 's'}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-300 text-[10px] font-bold">
                      {vaultResetLiveCount} Password Reset Live
                    </span>
                    {vaultLastSyncedAt && (
                      <span className="text-[11px] text-zinc-400 font-mono">
                        Synced {new Date(vaultLastSyncedAt).toLocaleTimeString()}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-300">
                    Displays every account&apos;s registration email, original password used at account creation, and live current password updated automatically on resets.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setVaultRevealAll((prev) => !prev)}
                    className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    {vaultRevealAll ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{vaultRevealAll ? 'Mask All' : 'Reveal All'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void loadVaultEntries(false)}
                    disabled={vaultLoading}
                    className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${vaultLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh Live</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleLockVault}
                    className="px-3.5 py-2 rounded-xl bg-[#A3E635] hover:bg-[#96D926] text-[#050706] text-xs font-extrabold inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Lock Vault</span>
                  </button>
                </div>
              </div>

              {vaultLoading && vaultEntries.length === 0 ? (
                <div className="p-10 text-center text-gray-500 text-xs">
                  Loading encrypted credential records...
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold uppercase tracking-wider text-[11px]">
                        <th className="p-4">Account &amp; Registration Email</th>
                        <th className="p-4">Registration Password (Created With)</th>
                        <th className="p-4">Live Current Password</th>
                        <th className="p-4">Update History</th>
                        <th className="p-4 text-right">Visibility</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {filteredVaultEntries.length > 0 ? (
                        filteredVaultEntries.map((entry) => {
                          const isRevealed = vaultRevealAll || Boolean(vaultRevealedUids[entry.uid]);
                          const regPass = entry.registrationPassword;
                          const livePass = entry.livePassword;
                          return (
                            <tr
                              key={entry.uid || entry.email}
                              className={`transition ${
                                entry.isResetLive ? 'bg-lime-50/35 hover:bg-lime-50/60' : 'hover:bg-gray-50/80'
                              }`}
                            >
                              <td className="p-4 align-top">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-gray-900">
                                    {entry.displayName || entry.email.split('@')[0]}
                                  </span>
                                  {entry.emailVerified ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                      <CheckCircle2 className="w-3 h-3" /> Verified
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                                      <AlertCircle className="w-3 h-3" /> Unverified
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 mt-1">
                                  <span className="font-mono text-xs font-semibold text-gray-800 select-all">
                                    {entry.email}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(entry.email);
                                      showToast(`Copied ${entry.email}`, 'success');
                                    }}
                                    className="p-1 rounded-md text-gray-400 hover:text-gray-800 hover:bg-gray-100 cursor-pointer"
                                    title="Copy email"
                                  >
                                    <Copy className="w-3 h-3" />
                                  </button>
                                </div>
                                <div className="text-[10px] text-gray-400 font-mono mt-0.5">
                                  Provider: {entry.authProvider || 'email'} • UID: {entry.uid}
                                </div>
                              </td>

                              <td className="p-4 align-top">
                                {regPass ? (
                                  <div className="space-y-1">
                                    <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-gray-100 border border-gray-200 font-mono text-xs font-bold text-gray-900">
                                      <span className={isRevealed ? 'select-all' : 'tracking-widest text-gray-500'}>
                                        {isRevealed ? regPass : '••••••••••••'}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          navigator.clipboard.writeText(regPass);
                                          showToast('Registration password copied to clipboard', 'success');
                                        }}
                                        className="p-1 rounded-md text-gray-500 hover:text-gray-900 hover:bg-white cursor-pointer"
                                        title="Copy registration password"
                                      >
                                        <Copy className="w-3 h-3" />
                                      </button>
                                    </div>
                                    <div className="text-[10px] text-gray-500">
                                      Created: {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : 'Recorded'}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-gray-50 border border-gray-200 text-[11px] font-medium text-gray-500">
                                    {entry.hasPassword ? 'Pre-vault account (reset to capture)' : 'Google OAuth (no password)'}
                                  </span>
                                )}
                              </td>

                              <td className="p-4 align-top">
                                {livePass ? (
                                  <div className="space-y-1">
                                    <div
                                      className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border font-mono text-xs font-extrabold ${
                                        entry.isResetLive
                                          ? 'bg-[#0D110E] text-[#A3E635] border-lime-500/40'
                                          : 'bg-lime-50 text-lime-950 border-lime-300'
                                      }`}
                                    >
                                      <span className={isRevealed ? 'select-all' : 'tracking-widest'}>
                                        {isRevealed ? livePass : '••••••••••••'}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          navigator.clipboard.writeText(livePass);
                                          showToast('Live password copied to clipboard', 'success');
                                        }}
                                        className={`p-1 rounded-md cursor-pointer ${
                                          entry.isResetLive
                                            ? 'text-lime-200 hover:text-white hover:bg-white/10'
                                            : 'text-lime-800 hover:bg-lime-100'
                                        }`}
                                        title="Copy live password"
                                      >
                                        <Copy className="w-3 h-3" />
                                      </button>
                                    </div>
                                    {entry.isResetLive && (
                                      <div>
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#A3E635] text-[#050706] text-[10px] font-black uppercase tracking-wider">
                                          RESET LIVE
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-gray-50 border border-gray-200 text-[11px] font-medium text-gray-500">
                                    {entry.hasPassword ? 'Pending next sign-in / reset' : 'Google OAuth (no password)'}
                                  </span>
                                )}
                              </td>

                              <td className="p-4 align-top text-xs">
                                <div className="font-bold text-gray-800">
                                  {entry.isResetLive
                                    ? entry.passwordUpdatedReason === 'admin_reset'
                                      ? `Admin Reset (${entry.passwordResetCount || 1} live)`
                                      : `Password Reset (${entry.passwordResetCount || 1} live)`
                                    : entry.passwordUpdatedReason === 'signin'
                                    ? 'Synced at Sign-In'
                                    : 'At Registration'}
                                </div>
                                {entry.passwordUpdatedAt && (
                                  <div className="text-[11px] text-gray-500 mt-0.5">
                                    {new Date(entry.passwordUpdatedAt).toLocaleString()}
                                  </div>
                                )}
                              </td>

                              <td className="p-4 align-top text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setVaultRevealedUids((prev) => ({
                                      ...prev,
                                      [entry.uid]: !prev[entry.uid],
                                    }))
                                  }
                                  className="px-3 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
                                >
                                  {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                  <span>{isRevealed ? 'Hide' : 'Reveal'}</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={5} className="p-10 text-center text-gray-500">
                            No Credential Vault entries match your current filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ALL CREATED FORMS */}
      {activeSection === 'forms' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold uppercase tracking-wider text-[11px]">
                  <th className="p-4">Form Title & Slug</th>
                  <th className="p-4">Creator / Owner</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Fields & Responses</th>
                  <th className="p-4">Updated</th>
                  <th className="p-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredForms.length > 0 ? (
                  filteredForms.map((f) => {
                    const formResponsesCount = responses.filter((r) => r.formId === f.id).length;
                    const countToShow = formResponsesCount;
                    return (
                      <tr key={f.id} className="hover:bg-lime-50/30 transition">
                        <td className="p-4">
                          <div className="font-bold text-gray-900">{f.title}</div>
                          <div className="text-[11px] text-lime-700 font-mono font-semibold">
                            {shortLinksByTarget[`/#f=${f.slug}`]
                              ? `/s/${shortLinksByTarget[`/#f=${f.slug}`].code}`
                              : `/f/${f.slug}`}
                          </div>
                        </td>
                        <td className="p-4">
                          <div className="text-xs font-semibold text-gray-800">
                            {f.ownerEmail || 'Owner Account'}
                          </div>
                          <div className="text-[10px] text-gray-400 font-mono">UID: {f.ownerId || 'admin-1'}</div>
                        </td>
                        <td className="p-4">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                              f.status === 'published'
                                ? 'bg-[#A3E635] text-[#050706]'
                                : f.status === 'draft'
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-gray-100 text-gray-700'
                            }`}
                          >
                            {f.status}
                          </span>
                        </td>
                        <td className="p-4 text-xs">
                          <div className="font-semibold text-gray-900">{countToShow} responses</div>
                          <div className="text-gray-500">{f.questions?.length || 0} fields</div>
                        </td>
                        <td className="p-4 text-xs text-gray-500">
                          {f.updatedAt ? new Date(f.updatedAt).toLocaleString() : 'N/A'}
                        </td>
                        <td className="p-4 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedFormFilter(f.id);
                              switchSection('responses');
                            }}
                            className="px-3 py-1.5 bg-lime-50 hover:bg-lime-100 text-lime-800 border border-lime-200 font-semibold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
                          >
                            <ClipboardList className="w-3.5 h-3.5" /> Responses ({countToShow})
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyShortFormLink(f)}
                            className="px-3 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 border border-zinc-200 font-semibold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
                            title="Generate & Copy Short Link"
                          >
                            <Copy className="w-3.5 h-3.5" /> Short Link
                          </button>
                          {onOpenPublicLink && (
                            <button
                              type="button"
                              onClick={() => onOpenPublicLink(f.slug)}
                              className="px-3 py-1.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 font-extrabold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
                            >
                              <ExternalLink className="w-3.5 h-3.5" /> Open Live
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setFormToDelete(f)}
                            className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Delete
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="p-10 text-center text-gray-500">
                      No forms found matching your search or filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: ALL RESPONSES */}
      {activeSection === 'responses' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5 space-y-3">
          {filteredResponses.length > 0 ? (
            filteredResponses.map((r, idx) => {
              const isExpanded = expandedResponseId === r.id;
              return (
                <div key={`${r.id}-${idx}`} className="bg-gray-50 rounded-2xl border border-gray-200 overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setExpandedResponseId(isExpanded ? null : r.id)}
                    className="w-full p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-lime-50/40 transition cursor-pointer"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-sm text-gray-900 truncate">
                        {r.fullName}{' '}
                        <span className="font-normal text-xs text-gray-500">({r.email})</span>
                      </div>
                      <div className="text-[11px] text-gray-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-semibold text-lime-800">{r.formTitle}</span>
                        <span>•</span>
                        <span className="font-mono">Ref: {r.reference}</span>
                        {r.ownerEmail && (
                          <>
                            <span>•</span>
                            <span>Creator: {r.ownerEmail}</span>
                          </>
                        )}
                        <span>•</span>
                        <span>{new Date(r.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          r.checkedIn || r.status === 'attended'
                            ? 'bg-lime-100 text-lime-900'
                            : 'bg-gray-200 text-gray-700'
                        }`}
                      >
                        {r.checkedIn ? 'Checked In' : r.status}
                      </span>
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="px-4 pb-4 pt-3 border-t border-gray-200 bg-white space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                          Submitted Answers & Pass Details
                        </div>
                        <button
                          type="button"
                          onClick={() => setResponseToDelete(r)}
                          className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" /> Delete Response
                        </button>
                      </div>
                      {r.phone && (
                        <div className="flex justify-between text-xs border-b border-gray-100 pb-1">
                          <span className="text-gray-500">Phone:</span>
                          <span className="font-semibold text-gray-900">{r.phone}</span>
                        </div>
                      )}
                      {Object.entries(r.answers || {}).map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-4 text-xs border-b border-gray-100 pb-1">
                          <span className="text-gray-500">{k}:</span>
                          <span className="font-medium text-gray-900 text-right break-all">
                            {Array.isArray(v) ? v.join(', ') : String(v ?? '')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="p-10 text-center text-gray-500 text-sm">
              No registration responses found matching your search or form filter.
            </div>
          )}
        </div>
      )}

      {/* TAB 4: REAL USER ACTIVITY LOG */}
      {activeSection === 'activity' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold uppercase tracking-wider text-[11px]">
                  <th className="p-4">Timestamp</th>
                  <th className="p-4">Actor / User</th>
                  <th className="p-4">Category</th>
                  <th className="p-4">Action</th>
                  <th className="p-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredActivities.length > 0 ? (
                  filteredActivities.map((a) => (
                    <tr key={a.id} className="hover:bg-gray-50/80 transition">
                      <td className="p-4 text-xs text-gray-500 whitespace-nowrap">
                        {new Date(a.timestamp).toLocaleString()}
                      </td>
                      <td className="p-4">
                        <div className="font-semibold text-gray-900">
                          {a.actorName || a.actorEmail || 'Visitor'}
                        </div>
                        {a.actorEmail && <div className="text-[11px] text-gray-500">{a.actorEmail}</div>}
                      </td>
                      <td className="p-4">
                        <span className="px-2 py-0.5 rounded-md bg-[#F8FAF6] border border-gray-200 text-gray-700 text-[10px] font-bold uppercase">
                          {a.category}
                        </span>
                      </td>
                      <td className="p-4 font-semibold text-gray-800">{a.action}</td>
                      <td className="p-4 text-xs text-gray-600">{a.details}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="p-10 text-center text-gray-500">
                      No real user activity recorded yet. Sign-ins, form updates, registrations, and security actions will appear here automatically.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: REAL WEBSITE VISITS */}
      {activeSection === 'visits' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold uppercase tracking-wider text-[11px]">
                  <th className="p-4">Visited At</th>
                  <th className="p-4">Route & Path</th>
                  <th className="p-4">Visitor</th>
                  <th className="p-4">Device</th>
                  <th className="p-4">Session ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredVisits.length > 0 ? (
                  filteredVisits.map((v) => (
                    <tr key={v.id} className="hover:bg-gray-50/80 transition">
                      <td className="p-4 text-xs text-gray-500 whitespace-nowrap">
                        {new Date(v.timestamp).toLocaleString()}
                      </td>
                      <td className="p-4">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-lime-50 text-lime-800 border border-lime-200 text-[10px] font-bold uppercase">
                            {v.routeType.replace('_', ' ')}
                          </span>
                          <span className="font-mono text-xs text-gray-800">{v.path}</span>
                        </div>
                        {v.eventSlug && (
                          <div className="text-[11px] text-gray-500 mt-0.5">Event: /f/{v.eventSlug}</div>
                        )}
                      </td>
                      <td className="p-4">
                        {v.visitorType === 'authenticated' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                              Signed-In User
                            </span>
                            <div className="text-xs text-gray-700 mt-0.5">{v.userEmail || v.userUid}</div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gray-100 text-gray-600 text-[10px] font-bold">
                            Public Guest
                          </span>
                        )}
                      </td>
                      <td className="p-4">
                        <span className="inline-flex items-center gap-1.5 text-xs text-gray-700 capitalize">
                          {renderDeviceIcon(v.deviceType)}
                          {v.deviceType}
                        </span>
                      </td>
                      <td className="p-4 text-[11px] font-mono text-gray-500">{v.sessionId}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="p-10 text-center text-gray-500">
                      No real website visits recorded yet. Public and workspace page visits will appear here automatically.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: GLOBAL NOTIFICATIONS MANAGEMENT */}
      {activeSection === 'notifications' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Create / Edit Notification Panel */}
          <form
            onSubmit={handleSaveNotification}
            className="lg:col-span-5 bg-[#0D110E] text-white rounded-2xl border border-lime-400/25 p-5 sm:p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-[#A3E635]/15 border border-[#A3E635]/35 text-[#A3E635] flex items-center justify-center shrink-0">
                  {editingNotification ? <Edit3 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                </span>
                <div>
                  <h3 className="text-sm font-black text-white">
                    {editingNotification ? 'Edit Global Notification' : 'Create Global Notification'}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Broadcast updates to all organizer notification bells
                  </p>
                </div>
              </div>
              {editingNotification && (
                <button
                  type="button"
                  onClick={resetNotificationForm}
                  className="text-xs font-bold text-zinc-300 hover:text-white px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                Title <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                value={notifTitle}
                onChange={(e) => setNotifTitle(e.target.value)}
                placeholder="e.g. Scheduled System Upgrade"
                required
                maxLength={140}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050706] border border-white/15 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Notification Type
                </label>
                <select
                  value={notifType}
                  onChange={(e) => setNotifType(e.target.value as GlobalNotificationType)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050706] border border-white/15 text-xs text-white focus:outline-none focus:border-[#A3E635]"
                >
                  <option value="announcement">Announcement</option>
                  <option value="feature">New Feature</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="alert">Alert</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                  Visibility
                </label>
                <button
                  type="button"
                  onClick={() => setNotifPublished((prev) => !prev)}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-bold border transition flex items-center justify-between cursor-pointer ${
                    notifPublished
                      ? 'bg-[#A3E635]/15 text-[#A3E635] border-[#A3E635]/40'
                      : 'bg-white/5 text-zinc-300 border-white/15'
                  }`}
                >
                  <span>{notifPublished ? 'Published Live' : 'Saved as Draft'}</span>
                  {notifPublished ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-300 mb-1.5">
                Message <span className="text-rose-400">*</span>
              </label>
              <textarea
                value={notifMessage}
                onChange={(e) => setNotifMessage(e.target.value)}
                rows={4}
                required
                maxLength={1200}
                placeholder="Write clear instructions or update details for users..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050706] border border-white/15 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] leading-relaxed"
              />
            </div>

            <button
              type="submit"
              disabled={notifSaving}
              className="w-full py-2.5 px-4 rounded-xl bg-[#A3E635] hover:bg-[#96D926] text-[#050706] text-xs font-extrabold transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {notifSaving
                  ? 'Saving...'
                  : editingNotification
                  ? 'Update Notification'
                  : notifPublished
                  ? 'Create & Publish Notification'
                  : 'Save Draft Notification'}
              </span>
            </button>
          </form>

          {/* Existing Notifications List */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-gray-800 flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-lime-700" />
                <span>All Global Notifications ({filteredNotifications.length})</span>
              </span>
              <span className="text-[11px] text-gray-500">
                Published alerts appear in user notification bells
              </span>
            </div>

            <div className="divide-y divide-gray-100">
              {filteredNotifications.length > 0 ? (
                filteredNotifications.map((item) => (
                  <div
                    key={item.id}
                    className="p-4 sm:p-5 hover:bg-lime-50/25 transition space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-gray-900">{item.title}</h4>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                              item.published
                                ? 'bg-lime-100 text-lime-900 border border-lime-300'
                                : 'bg-gray-100 text-gray-600 border border-gray-200'
                            }`}
                          >
                            {item.published ? 'Published' : 'Draft'}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-[#0D110E] text-[#A3E635] text-[10px] font-bold uppercase">
                            {item.type}
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 leading-relaxed whitespace-pre-line">
                          {item.message}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-100 text-[11px] text-gray-500">
                      <span>
                        Updated {new Date(item.updatedAt || item.createdAt).toLocaleString()}
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleNotificationPublish(item)}
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer inline-flex items-center gap-1 ${
                            item.published
                              ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                              : 'bg-lime-50 hover:bg-lime-100 text-lime-900 border-lime-300'
                          }`}
                        >
                          {item.published ? (
                            <>
                              <EyeOff className="w-3 h-3" />
                              <span>Unpublish</span>
                            </>
                          ) : (
                            <>
                              <Eye className="w-3 h-3" />
                              <span>Publish</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleEditNotificationClick(item)}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-[#A3E635] hover:bg-[#96D926] text-[#050706] transition cursor-pointer inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setNotificationToDelete(item)}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition cursor-pointer inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-10 text-center text-gray-500 text-xs">
                  No global notifications match your filter. Use the form on the left to publish an announcement.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: CENTRALIZED UNIVERSAL ADMIN ARCHIVE */}
      {activeSection === 'archive' && (
        <div className="space-y-6">
          <div className="bg-[#0D110E] text-white rounded-2xl p-5 border border-lime-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Archive className="w-4 h-4 text-[#A3E635]" />
                <h2 className="text-sm font-black uppercase tracking-wider text-[#A3E635]">
                  Universal Admin Centralized Archive
                </h2>
              </div>
              <p className="text-xs text-zinc-300 max-w-3xl leading-relaxed">
                Deleted user accounts and forms are immediately revoked from active access and preserved here with deletion metadata. Restored accounts require secure reactivation before sign-in; permanently deleting an item irreversibly erases retained snapshots while keeping old credentials blocked.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 text-xs font-bold">
              <span className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-zinc-200">
                {archivedUsers.length} Archived Accounts
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-zinc-200">
                {archivedForms.length} Archived Forms
              </span>
            </div>
          </div>

          {(archiveTypeFilter === 'all' || archiveTypeFilter === 'users') && (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
              <div className="px-5 py-3.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserX className="w-4 h-4 text-rose-600" />
                  <h3 className="text-sm font-extrabold text-gray-900">
                    Archived User Accounts ({filteredArchivedUsers.length})
                  </h3>
                </div>
                <span className="text-[11px] font-semibold text-gray-500">
                  Revoked Sessions & Retained Historical Snapshots
                </span>
              </div>

              {filteredArchivedUsers.length > 0 ? (
                <div className="divide-y divide-gray-100">
                  {filteredArchivedUsers.map((item) => {
                    const isBusy = archiveActionLoadingId === item.user.uid;
                    return (
                      <div
                        key={`arch-user-${item.user.uid}`}
                        className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-gray-50/70 transition"
                      >
                        <div className="space-y-2 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-black text-gray-900 text-sm">
                              {item.user.displayName || item.user.email}
                            </span>
                            <span className="text-xs font-mono text-gray-600 bg-gray-100 px-2 py-0.5 rounded-md">
                              {item.user.email}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border ${
                                item.deletionSource === 'universal_admin'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {item.deletionSource === 'universal_admin'
                                ? 'Deleted by Universal Admin'
                                : 'Deleted by Account Owner'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
                            <span>
                              UID: <span className="font-mono text-gray-800">{item.user.uid}</span>
                            </span>
                            <span>
                              Deleted:{' '}
                              <strong className="text-gray-800">
                                {new Date(item.archivedAt).toLocaleString()}
                              </strong>
                            </span>
                            {item.deletedByEmail && (
                              <span>
                                Initiated By: <strong className="text-gray-800">{item.deletedByEmail}</strong>
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-600">
                            <span className="px-2 py-0.5 rounded-lg bg-lime-50 border border-lime-200 font-bold text-lime-900">
                              {item.archivedForms.length} Forms Retained
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 font-bold text-emerald-900">
                              {item.archivedResponses.length} Responses Retained
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-gray-100 border border-gray-200 font-semibold text-gray-700">
                              {item.emailLogsCount} Email Logs
                            </span>
                            {item.smtpSnapshot?.host && (
                              <span className="px-2 py-0.5 rounded-lg bg-gray-100 border border-gray-200 font-semibold text-gray-700">
                                SMTP: {item.smtpSnapshot.user || item.smtpSnapshot.host}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setArchiveConfirmTarget({
                                kind: 'user',
                                action: 'restore',
                                userItem: item,
                              })
                            }
                            className="px-3.5 py-2 rounded-xl text-xs font-extrabold bg-lime-50 hover:bg-lime-100 text-lime-900 border border-lime-300 inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restore Account
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setArchiveConfirmTarget({
                                kind: 'user',
                                action: 'permanent_delete',
                                userItem: item,
                              })
                            }
                            className="px-3.5 py-2 rounded-xl text-xs font-extrabold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Permanently Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-10 text-center text-xs text-gray-500">
                  No deleted user accounts in the Archive.
                </div>
              )}
            </div>
          )}

          {(archiveTypeFilter === 'all' || archiveTypeFilter === 'forms') && (
            <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
              <div className="px-5 py-3.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-rose-600" />
                  <h3 className="text-sm font-extrabold text-gray-900">
                    Archived Forms ({filteredArchivedForms.length})
                  </h3>
                </div>
                <span className="text-[11px] font-semibold text-gray-500">
                  Public Links Blocked & Submissions Disabled
                </span>
              </div>

              {filteredArchivedForms.length > 0 ? (
                <div className="divide-y divide-gray-100">
                  {filteredArchivedForms.map((item) => {
                    const isBusy = archiveActionLoadingId === item.form.id;
                    return (
                      <div
                        key={`arch-form-${item.form.id}`}
                        className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-gray-50/70 transition"
                      >
                        <div className="space-y-2 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-black text-gray-900 text-sm">
                              {item.form.title}
                            </span>
                            <span className="text-xs font-mono text-gray-600 bg-gray-100 px-2 py-0.5 rounded-md">
                              /{item.form.slug}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border ${
                                item.deletionSource === 'universal_admin'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {item.deletionSource === 'universal_admin'
                                ? 'Deleted by Universal Admin'
                                : 'Deleted by Account Owner'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
                            <span>
                              Owner:{' '}
                              <strong className="text-gray-800">
                                {item.ownerName || item.ownerEmail || item.ownerUid}
                              </strong>
                              {item.ownerEmail && item.ownerName ? ` (${item.ownerEmail})` : ''}
                            </span>
                            <span>
                              Owner UID: <span className="font-mono text-gray-800">{item.ownerUid}</span>
                            </span>
                            <span>
                              Deleted:{' '}
                              <strong className="text-gray-800">
                                {new Date(item.archivedAt).toLocaleString()}
                              </strong>
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-600">
                            <span className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 font-bold text-emerald-900">
                              {item.responseCount} Preserved Responses
                            </span>
                            {item.deletedByEmail && (
                              <span className="px-2 py-0.5 rounded-lg bg-gray-100 border border-gray-200 font-semibold text-gray-700">
                                Deleted By: {item.deletedByEmail}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setArchiveConfirmTarget({
                                kind: 'form',
                                action: 'restore',
                                formItem: item,
                              })
                            }
                            className="px-3.5 py-2 rounded-xl text-xs font-extrabold bg-lime-50 hover:bg-lime-100 text-lime-900 border border-lime-300 inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restore Form
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setArchiveConfirmTarget({
                                kind: 'form',
                                action: 'permanent_delete',
                                formItem: item,
                              })
                            }
                            className="px-3.5 py-2 rounded-xl text-xs font-extrabold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Permanently Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-10 text-center text-xs text-gray-500">
                  No deleted forms in the Archive.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB: SUSPENSION APPEALS INBOX */}
      {activeSection === 'appeals' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-amber-50/70 border-b border-amber-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
            <span className="font-semibold flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4 text-amber-700" />
              Account Suspension Appeals: Review user reinstatement requests routed silently from the Support Team interface.
            </span>
            <span className="font-extrabold text-amber-900">
              {pendingAppealsCount} Pending • {accountAppeals.length} Total
            </span>
          </div>

          {filteredAppeals.length > 0 ? (
            <div className="divide-y divide-gray-100">
              {filteredAppeals.map((appeal) => {
                const isBusy = appealActionLoadingId === appeal.id;
                const badgeClass =
                  appeal.status === 'resolved'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                    : appeal.status === 'reviewed'
                    ? 'bg-lime-100 text-lime-800 border-lime-200'
                    : 'bg-amber-100 text-amber-800 border-amber-300';
                return (
                  <div key={appeal.id} className="p-5 space-y-3 hover:bg-lime-50/20 transition">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-sm text-gray-900">
                          {appeal.name || appeal.email}
                        </span>
                        <span className="text-xs font-mono text-gray-600">({appeal.email})</span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${badgeClass}`}
                        >
                          {appeal.status}
                        </span>
                      </div>
                      <span className="text-[11px] text-gray-400">
                        Submitted: {new Date(appeal.submittedAt).toLocaleString()}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-800 leading-relaxed whitespace-pre-wrap">
                      {appeal.message}
                    </div>

                    {appeal.adminNotes && (
                      <div className="text-[11px] text-gray-600 bg-lime-50/60 border border-lime-200 rounded-lg px-3 py-2">
                        <strong>Admin Notes:</strong> {appeal.adminNotes}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={appealAdminNotes[appeal.id] ?? ''}
                        onChange={(e) =>
                          setAppealAdminNotes((prev) => ({ ...prev, [appeal.id]: e.target.value }))
                        }
                        placeholder="Optional review note..."
                        disabled={isBusy}
                        className="flex-1 px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleResolveAppeal(appeal, 'activate')}
                          className="px-3.5 py-2 rounded-xl bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isBusy ? 'Processing...' : 'Approve & Activate Account'}
                        </button>
                        {appeal.status === 'pending' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleResolveAppeal(appeal, 'reviewed')}
                            className="px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 border border-gray-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            Mark Reviewed
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-12 text-center text-xs text-gray-500">
              No support suspension appeals found.
            </div>
          )}
        </div>
      )}

      {/* Persistent Admin Firebase Database Connection Modal */}
      {showAdminFbModal && (
        <div className="fixed inset-0 z-50 bg-[#050706]/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white text-gray-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-lime-300 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-black text-gray-900 flex items-center gap-2">
                  <Database className="w-5 h-5 text-lime-700" />
                  Admin Firebase DB Link
                </h3>
                <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                  Enter the Firebase password for <strong>{UNIVERSAL_ADMIN_EMAIL}</strong> once so Admin stays permanently signed into Firebase across restarts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdminFbModal(false)}
                className="p-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!adminFbPassInput.trim()) return;
                setConnectingAdminFb(true);
                try {
                  const res = await dbService.connectAdminFirebase(adminFbPassInput.trim());
                  setAdminFbConnected(res.connected);
                  setAdminFbPassInput('');
                  setShowAdminFbModal(false);
                  showToast(res.message, 'success');
                  void loadAllData(true, true);
                } catch (err: any) {
                  showToast(err?.message || 'Failed to connect Admin Firebase DB.', 'error');
                } finally {
                  setConnectingAdminFb(false);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Admin Firebase Email
                </label>
                <input
                  type="email"
                  value={UNIVERSAL_ADMIN_EMAIL}
                  disabled
                  className="w-full px-3.5 py-2.5 text-xs bg-gray-100 border border-gray-200 rounded-xl text-gray-600 font-semibold"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Firebase Account Password
                </label>
                <div className="relative">
                  <input
                    type={showAdminFbPass ? 'text' : 'password'}
                    value={adminFbPassInput}
                    onChange={(e) => setAdminFbPassInput(e.target.value)}
                    placeholder="Enter password for isholafelix609@gmail.com"
                    autoFocus
                    className="w-full px-3.5 py-2.5 pr-10 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminFbPass((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1 cursor-pointer"
                  >
                    {showAdminFbPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={connectingAdminFb || !adminFbPassInput.trim()}
                  className="flex-1 py-2.5 px-4 bg-[#A3E635] hover:bg-[#96D926] disabled:opacity-50 text-[#050706] rounded-xl text-xs font-extrabold cursor-pointer"
                >
                  {connectingAdminFb ? 'Connecting...' : 'Connect & Keep Signed In'}
                </button>
                {adminFbConnected && (
                  <button
                    type="button"
                    disabled={connectingAdminFb}
                    onClick={async () => {
                      setConnectingAdminFb(true);
                      try {
                        await dbService.disconnectAdminFirebase();
                        setAdminFbConnected(false);
                        setShowAdminFbModal(false);
                        showToast('Admin Firebase link disconnected.', 'info');
                      } catch (err: any) {
                        showToast(err?.message || 'Failed to disconnect.', 'error');
                      } finally {
                        setConnectingAdminFb(false);
                      }
                    }}
                    className="py-2.5 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Disconnect
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* User Account & Sign-In Credential Inspector Modal */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 bg-[#050706]/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D110E] text-white border border-lime-400/25 rounded-3xl max-w-4xl w-full p-6 shadow-2xl max-h-[88vh] overflow-y-auto space-y-6">
            <div className="flex items-start justify-between border-b border-white/10 pb-4 gap-4">
              <div>
                <h3 className="text-lg font-black text-white">
                  Account & Credential Inspector: {selectedUser.displayName || selectedUser.email}
                </h3>
                <div className="text-xs text-zinc-400 space-y-1.5 mt-1.5">
                  <div>
                    Email: <strong className="text-[#A3E635]">{selectedUser.email}</strong> • UID:{' '}
                    <span className="font-mono text-zinc-300">{selectedUser.uid}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {renderProviderBadge(selectedUser)}
                    <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-zinc-200 font-semibold">
                      Credential: {selectedUser.credentialLabel || 'Protected'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleVerify(selectedUser)}
                      disabled={togglingVerifyUid === selectedUser.uid}
                      className={`px-2.5 py-0.5 rounded-md border text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition disabled:opacity-50 ${
                        selectedUser.emailVerified
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300 hover:bg-emerald-500/25'
                          : 'bg-amber-500/15 border-amber-400/35 text-amber-300 hover:bg-amber-500/25'
                      }`}
                    >
                      {selectedUser.emailVerified ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" /> Verified (Click to Unverify)
                        </>
                      ) : (
                        <>
                          <AlertCircle className="w-3 h-3" /> Unverified (Click to Verify)
                        </>
                      )}
                    </button>
                    <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-zinc-200 font-semibold">
                      Logins: {selectedUser.loginCount ?? 1}
                    </span>
                  </div>
                  <div>
                    Organization: <strong className="text-white">{selectedUser.organizationName || 'Personal Workspace'}</strong> • Status:{' '}
                    <span className="uppercase font-bold text-[#A3E635]">{selectedUser.status}</span> • Workspace Lock:{' '}
                    <strong className="text-white">{selectedUser.lockEnabled ? 'Enabled' : 'Disabled'}</strong>
                    <span>
                      {' '}
                      • SMTP:{' '}
                      <strong className={selectedUserCreds?.smtp?.configured || selectedUser.smtpConfigured ? 'text-[#A3E635]' : 'text-amber-400'}>
                        {selectedUserCreds?.smtp?.configured || selectedUser.smtpConfigured
                          ? `Configured (${selectedUserCreds?.smtp?.user || selectedUser.smtpEmail || 'Active'})`
                          : 'Not Configured'}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedUser(null)}
                className="p-2 bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-200 rounded-xl cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Universal Admin Sign-In Credentials Vault */}
            <div className="p-4 rounded-2xl bg-[#050706] border border-lime-400/25 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2.5 border-b border-white/10">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-zinc-400 block">
                    Sign-In Login Email
                  </span>
                  <span className="font-mono text-sm font-bold text-white select-all">
                    {selectedUser.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(selectedUser.email);
                    showToast('User email copied to clipboard', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-white/10 hover:bg-white/15 text-white border border-white/15 rounded-xl text-xs font-bold cursor-pointer shrink-0 self-start sm:self-center"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Email
                </button>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-zinc-400 block">
                    User Sign-In Password Details
                  </span>
                  {loadingSelectedUserCreds ? (
                    <span className="text-xs text-zinc-400">Loading credential vault...</span>
                  ) : selectedUserCredsError ? (
                    <span className="text-xs text-rose-300 font-semibold mt-1 block">
                      {selectedUserCredsError}
                    </span>
                  ) : selectedUserPassword ? (
                    <div className="flex items-center gap-2 mt-1">
                      <span className="font-mono text-sm font-black text-[#A3E635] tracking-wider select-all">
                        {showSelectedUserPassword
                          ? selectedUserPassword
                          : '•'.repeat(Math.min(16, Math.max(8, selectedUserPassword.length)))}
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-amber-300 font-semibold mt-1 block">
                      {selectedUserHasPassword
                        ? 'Password encrypted before vault capture — reset/assign below to view.'
                        : 'Google OAuth account (no local sign-in password set).'}
                    </span>
                  )}
                </div>

                {selectedUserPassword && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowSelectedUserPassword((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/15 text-white border border-white/15 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {showSelectedUserPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {showSelectedUserPassword ? 'Hide Password' : 'Reveal Password'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(selectedUserPassword);
                        showToast('User password copied to clipboard', 'success');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </button>
                  </div>
                )}
              </div>

              <div className="pt-2.5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center gap-2">
                <input
                  type="text"
                  value={adminSetUserPassInput}
                  onChange={(e) => setAdminSetUserPassInput(e.target.value)}
                  placeholder="Set or reset user sign-in password (min 6 chars)..."
                  className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-xs text-white placeholder-zinc-500 font-mono focus:outline-none focus:border-[#A3E635]"
                />
                <button
                  type="button"
                  disabled={savingUserPassByAdmin || adminSetUserPassInput.trim().length < 6}
                  onClick={async () => {
                    const nextPass = adminSetUserPassInput.trim();
                    if (nextPass.length < 6) {
                      showToast('Password must be at least 6 characters.', 'error');
                      return;
                    }
                    setSavingUserPassByAdmin(true);
                    try {
                      await dbService.setUserPasswordByAdmin(selectedUser.uid, nextPass, selectedUser.email);
                      setSelectedUserPassword(nextPass);
                      setSelectedUserHasPassword(true);
                      setSelectedUserCredsError(null);
                      setShowSelectedUserPassword(true);
                      setAdminSetUserPassInput('');
                      if (dbService.isAdminVaultUnlocked()) {
                        void loadVaultEntries(true);
                      }
                      showToast(`Updated password for ${selectedUser.email}`, 'success');
                    } catch (err: any) {
                      showToast(err?.message || 'Unable to update user password.', 'error');
                    } finally {
                      setSavingUserPassByAdmin(false);
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#A3E635] hover:bg-[#96D926] disabled:opacity-50 text-[#050706] text-xs font-extrabold transition cursor-pointer shrink-0"
                >
                  {savingUserPassByAdmin ? 'Saving...' : 'Save User Password'}
                </button>
              </div>
            </div>

            {/* Universal Admin SMTP Email Credentials Vault */}
            <div className="p-4 rounded-2xl bg-[#050706] border border-lime-400/25 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#A3E635]" />
                  <span className="text-xs font-black uppercase tracking-wider text-white">
                    SMTP Email Credentials Vault
                  </span>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                    selectedUserCreds?.smtp?.configured
                      ? 'bg-[#A3E635]/15 text-[#A3E635] border border-[#A3E635]/35'
                      : selectedUserCreds?.smtp?.user
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                      : 'bg-white/5 text-zinc-400 border border-white/10'
                  }`}
                >
                  {selectedUserCreds?.smtp?.configured
                    ? 'Configured & Active'
                    : selectedUserCreds?.smtp?.user
                    ? 'Saved (Disabled)'
                    : 'Not Configured'}
                </span>
              </div>

              {loadingSelectedUserCreds ? (
                <p className="text-xs text-zinc-400">Loading SMTP credential vault...</p>
              ) : selectedUserCredsError ? (
                <p className="text-xs text-rose-300 font-semibold">{selectedUserCredsError}</p>
              ) : selectedUserCreds?.smtp &&
                (selectedUserCreds.smtp.user || selectedUserCreds.smtp.host || selectedUserCreds.smtp.password) ? (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1">
                      <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold block">
                        SMTP Host & Port
                      </span>
                      <span className="font-mono text-white font-semibold select-all">
                        {selectedUserCreds.smtp.host || 'smtp.gmail.com'}:{selectedUserCreds.smtp.port || 587}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1">
                      <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold block">
                        From Display & Reply Email
                      </span>
                      <span className="text-white font-semibold block truncate">
                        {selectedUserCreds.smtp.fromName || 'Event Notifications'}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-300 block truncate select-all">
                        {selectedUserCreds.smtp.fromEmail || selectedUserCreds.smtp.user || 'Not set'}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold block">
                        SMTP Username / Email
                      </span>
                      <span className="font-mono text-white font-bold select-all break-all">
                        {selectedUserCreds.smtp.user || 'Not set'}
                      </span>
                    </div>
                    {selectedUserCreds.smtp.user && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(selectedUserCreds.smtp!.user);
                          showToast('SMTP username copied to clipboard', 'success');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-white/10 hover:bg-white/15 text-white border border-white/15 rounded-xl text-xs font-bold cursor-pointer shrink-0 self-start sm:self-center"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy User
                      </button>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-white/5 border border-lime-400/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold block">
                        SMTP App Password / Password
                      </span>
                      {selectedUserCreds.smtp.password ? (
                        <span className="font-mono text-sm font-black text-[#A3E635] tracking-wider select-all break-all">
                          {showSelectedSmtpPassword
                            ? selectedUserCreds.smtp.password
                            : '•'.repeat(Math.min(16, Math.max(8, selectedUserCreds.smtp.password.length)))}
                        </span>
                      ) : (
                        <span className="text-xs text-amber-300 font-semibold">No SMTP password stored.</span>
                      )}
                    </div>
                    {selectedUserCreds.smtp.password && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setShowSelectedSmtpPassword((prev) => !prev)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/15 text-white border border-white/15 rounded-xl text-xs font-bold cursor-pointer"
                        >
                          {showSelectedSmtpPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          {showSelectedSmtpPassword ? 'Hide' : 'Reveal'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(selectedUserCreds.smtp!.password!);
                            showToast('SMTP password copied to clipboard', 'success');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-zinc-400">
                  This user has not saved custom SMTP credentials in Email Settings yet.
                </p>
              )}
            </div>

            {/* User Forms Section */}
            <div className="space-y-3">
              <h4 className="font-bold text-sm text-[#A3E635]">
                Forms Created by User ({selectedUserForms.length})
              </h4>
              {selectedUserForms.length > 0 ? (
                <div className="space-y-2">
                  {selectedUserForms.map((f) => {
                    const count = selectedUserResponses.filter((r) => r.formId === f.id).length;
                    return (
                      <div
                        key={f.id}
                        className="p-3.5 bg-[#050706] rounded-2xl border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-bold text-white">{f.title}</div>
                          <div className="text-[11px] text-zinc-400 font-mono">
                            <span className="text-[#A3E635]">
                              {shortLinksByTarget[`/#f=${f.slug}`]
                                ? `/s/${shortLinksByTarget[`/#f=${f.slug}`].code}`
                                : `/f/${f.slug}`}
                            </span>{' '}
                            • {f.questions?.length || 0} fields • {count} responses
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                              f.status === 'published'
                                ? 'bg-[#A3E635]/15 text-[#A3E635] border border-[#A3E635]/35'
                                : 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                            }`}
                          >
                            {f.status}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyShortFormLink(f)}
                            className="px-2.5 py-1 bg-white/10 hover:bg-white/20 text-white border border-white/15 font-bold rounded-lg cursor-pointer inline-flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" /> Short Link
                          </button>
                          {onOpenPublicLink && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedUser(null);
                                onOpenPublicLink(f.slug);
                              }}
                              className="px-2.5 py-1 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] font-extrabold rounded-lg cursor-pointer"
                            >
                              Open Form
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-zinc-400">No forms created by this user.</p>
              )}
            </div>

            {/* User Form Submissions Section */}
            <div className="space-y-3">
              <h4 className="font-bold text-sm text-[#A3E635]">
                Form Responses Received ({selectedUserResponses.length})
              </h4>
              {selectedUserResponses.length > 0 ? (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {selectedUserResponses.map((r, idx) => {
                    const isExpanded = expandedResponseId === r.id;
                    return (
                      <div key={`${r.id}-${idx}`} className="bg-[#050706] rounded-2xl border border-white/10 overflow-hidden text-xs">
                        <button
                          type="button"
                          onClick={() => setExpandedResponseId(isExpanded ? null : r.id)}
                          className="w-full p-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/5 transition cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-white truncate">
                              {r.fullName} <span className="font-normal text-zinc-400">({r.email})</span>
                            </div>
                            <div className="text-[11px] text-zinc-400 font-mono">
                              Event: {r.formTitle} • Ref: {r.reference} • {new Date(r.createdAt).toLocaleString()}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                r.checkedIn ? 'bg-[#A3E635]/20 text-[#A3E635]' : 'bg-white/10 text-zinc-300'
                              }`}
                            >
                              {r.checkedIn ? 'Checked In' : r.status}
                            </span>
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="px-3.5 pb-3.5 pt-2 border-t border-white/10 bg-black/40 space-y-1.5">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[#A3E635]">
                              Submitted Form Answers
                            </div>
                            {r.phone && (
                              <div className="flex justify-between text-xs">
                                <span className="text-zinc-400">Phone:</span>
                                <span className="font-medium text-white">{r.phone}</span>
                              </div>
                            )}
                            {Object.entries(r.answers || {}).map(([k, v]) => (
                              <div key={k} className="flex justify-between gap-4 text-xs border-b border-white/5 pb-1">
                                <span className="text-zinc-400 truncate">{k}:</span>
                                <span className="font-medium text-white text-right break-all">
                                  {Array.isArray(v) ? v.join(', ') : String(v ?? '')}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-zinc-400">No responses received for this user's forms.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Notification Confirmation Modal */}
      {notificationToDelete && (
        <div className="fixed inset-0 z-50 bg-[#050706]/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D110E] text-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-lime-400/25 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="text-lg font-black text-white">Delete Global Notification?</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Are you sure you want to delete <strong className="text-[#A3E635]">"{notificationToDelete.title}"</strong>? It will be removed from all user notification feeds.
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setNotificationToDelete(null)}
                className="flex-1 py-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteNotification}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Form Confirmation Modal */}
      {formToDelete && (
        <div className="fixed inset-0 z-50 bg-[#050706]/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D110E] text-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-lime-400/25 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="text-lg font-black text-white">Delete Form Permanently?</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                This will permanently remove <strong className="text-[#A3E635]">"{formToDelete.title}"</strong> and all associated registration responses across every view.
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setFormToDelete(null)}
                className="flex-1 py-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteForm}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Yes, Delete Form
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Response Confirmation Modal */}
      {responseToDelete && (
        <div className="fixed inset-0 z-50 bg-[#050706]/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D110E] text-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-lime-400/25 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="text-lg font-black text-white">Delete Response Permanently?</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Are you sure you want to delete registration <strong className="text-[#A3E635]">{responseToDelete.reference}</strong> ({responseToDelete.fullName})?
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setResponseToDelete(null)}
                className="flex-1 py-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteResponse}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Yes, Delete Response
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 bg-[#050706]/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D110E] text-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-lime-400/25 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="text-lg font-black text-white">Remove User & Workspace?</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                This will permanently remove <strong className="text-[#A3E635]">{userToDelete.email}</strong> along with all their event forms, registration submissions, email logs, and SMTP settings.
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="flex-1 py-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteUser}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Yes, Remove User
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive Action Confirmation Modal (Restore / Irreversible Permanent Delete) */}
      {archiveConfirmTarget && (
        <div className="fixed inset-0 z-50 bg-[#050706]/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0D110E] text-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-lime-400/25 space-y-4">
            <div
              className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto ${
                archiveConfirmTarget.action === 'restore'
                  ? 'bg-lime-500/15 border-lime-400/30 text-[#A3E635]'
                  : 'bg-rose-500/15 border-rose-500/30 text-rose-400'
              }`}
            >
              {archiveConfirmTarget.action === 'restore' ? (
                <RotateCcw className="w-6 h-6" />
              ) : (
                <AlertTriangle className="w-6 h-6" />
              )}
            </div>

            <div className="text-center space-y-2">
              <h3 className="text-lg font-black text-white">
                {archiveConfirmTarget.kind === 'user'
                  ? archiveConfirmTarget.action === 'restore'
                    ? 'Restore Archived Account?'
                    : 'Permanently Delete Account?'
                  : archiveConfirmTarget.action === 'restore'
                  ? 'Restore Archived Form?'
                  : 'Permanently Delete Form?'}
              </h3>

              {archiveConfirmTarget.kind === 'user' && archiveConfirmTarget.userItem && (
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {archiveConfirmTarget.action === 'restore' ? (
                    <>
                      Restore <strong className="text-[#A3E635]">{archiveConfirmTarget.userItem.user.email}</strong> along with{' '}
                      <strong>{archiveConfirmTarget.userItem.archivedForms.length} forms</strong> and{' '}
                      <strong>{archiveConfirmTarget.userItem.archivedResponses.length} responses</strong>. For security, the user must complete account reactivation before signing in.
                    </>
                  ) : (
                    <>
                      This action is <strong>irreversible</strong>. Permanently erase the archived snapshot for{' '}
                      <strong className="text-rose-300">{archiveConfirmTarget.userItem.user.email}</strong>, including all retained forms, responses, and configurations. Authentication revocation remains enforced.
                    </>
                  )}
                </p>
              )}

              {archiveConfirmTarget.kind === 'form' && archiveConfirmTarget.formItem && (
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {archiveConfirmTarget.action === 'restore' ? (
                    <>
                      Restore <strong className="text-[#A3E635]">"{archiveConfirmTarget.formItem.form.title}"</strong> and{' '}
                      <strong>{archiveConfirmTarget.formItem.responseCount} responses</strong> back to{' '}
                      <strong>{archiveConfirmTarget.formItem.ownerEmail || archiveConfirmTarget.formItem.ownerUid}</strong>.
                    </>
                  ) : (
                    <>
                      This action is <strong>irreversible</strong>. Permanently erase{' '}
                      <strong className="text-rose-300">"{archiveConfirmTarget.formItem.form.title}"</strong> and all{' '}
                      <strong>{archiveConfirmTarget.formItem.responseCount} archived responses</strong> from the database.
                    </>
                  )}
                </p>
              )}
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                disabled={Boolean(archiveActionLoadingId)}
                onClick={() => setArchiveConfirmTarget(null)}
                className="flex-1 py-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(archiveActionLoadingId)}
                onClick={() => void executeArchiveAction()}
                className={`flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 ${
                  archiveConfirmTarget.action === 'restore'
                    ? 'bg-[#A3E635] hover:bg-[#96D926] text-[#050706]'
                    : 'bg-rose-600 hover:bg-rose-700 text-white'
                }`}
              >
                {archiveActionLoadingId
                  ? 'Processing...'
                  : archiveConfirmTarget.action === 'restore'
                  ? 'Confirm Restore'
                  : 'Permanently Erase'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
