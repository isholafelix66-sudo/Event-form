import React, { useState, useEffect, useMemo } from 'react';
import {
  ActivityLogEntry,
  EventForm,
  FormResponse,
  UserAccount,
  WebsiteVisitEntry,
} from '../types';
import { dbService, UNIVERSAL_ADMIN_EMAIL } from '../services/db';
import { useToast } from '../context/ToastContext';
import {
  Users,
  UserCheck,
  UserX,
  Trash2,
  Eye,
  Mail,
  Search,
  RefreshCw,
  Lock,
  Unlock,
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
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Smartphone,
  Monitor,
  Tablet,
  Filter,
} from 'lucide-react';

interface UsersManagerProps {
  onOpenPublicLink?: (slug: string) => void;
}

type AdminSectionTab = 'users' | 'forms' | 'responses' | 'activity' | 'visits';

export const UsersManager: React.FC<UsersManagerProps> = ({ onOpenPublicLink }) => {
  const { showToast } = useToast();
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [forms, setForms] = useState<EventForm[]>([]);
  const [responses, setResponses] = useState<FormResponse[]>([]);
  const [activities, setActivities] = useState<ActivityLogEntry[]>([]);
  const [visits, setVisits] = useState<WebsiteVisitEntry[]>([]);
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

  const [selectedUser, setSelectedUser] = useState<UserAccount | null>(null);
  const [expandedResponseId, setExpandedResponseId] = useState<string | null>(null);
  const [userToDelete, setUserToDelete] = useState<UserAccount | null>(null);

  const loadAllData = async () => {
    setLoading(true);
    try {
      const overview = await dbService.getAdminOverview();
      setUsers(overview.users);
      setForms(overview.forms);
      setResponses(overview.responses);
      setActivities(overview.activities);
      setVisits(overview.visits);
    } catch (err) {
      console.error('Failed to load Universal Admin overview:', err);
      showToast('Failed to load Universal Admin overview data', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllData();
  }, []);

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
      loadAllData();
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
      showToast(`Removed user ${userToDelete.email} and all associated records`, 'success');
      if (selectedUser?.uid === userToDelete.uid) {
        setSelectedUser(null);
      }
    } catch {
      showToast('Failed to remove user account', 'error');
    } finally {
      setUserToDelete(null);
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
      await loadAllData();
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
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-50 text-sky-700 border border-sky-200 text-[11px] font-bold">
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
    if (deviceType === 'tablet') return <Tablet className="w-3.5 h-3.5 text-sky-600" />;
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
            onClick={handleRunMigration}
            disabled={migrating}
            className="px-4 py-2.5 bg-white hover:bg-lime-50 text-gray-800 border border-lime-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-2xs cursor-pointer disabled:opacity-50"
            title="Safely assign legacy unowned records to Universal Admin without overwriting existing data"
          >
            <Database className="w-4 h-4 text-lime-700" />
            {migrating ? 'Syncing...' : 'Sync Legacy Ownership'}
          </button>

          <button
            onClick={loadAllData}
            className="px-4 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition shadow-xs cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" /> Refresh All Data
          </button>
        </div>
      </div>

      {/* KPI Summary Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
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
          className={`col-span-2 lg:col-span-1 text-left bg-white p-5 rounded-2xl border shadow-xs transition cursor-pointer ${
            activeSection === 'visits' ? 'border-lime-500 ring-2 ring-lime-100' : 'border-gray-200 hover:border-lime-300'
          }`}
        >
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Website Visits</span>
          <div className="text-2xl font-black text-lime-800 tabular-nums mt-1">{visits.length}</div>
          <div className="text-[11px] text-gray-500 mt-1">
            {stats.uniqueSessions} Unique Sessions
          </div>
        </button>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="bg-white p-2 rounded-2xl border border-lime-200/80 shadow-xs flex flex-wrap gap-1.5">
        {[
          { id: 'users' as const, label: 'Users & Sign-In Credentials', count: users.length, icon: Users },
          { id: 'forms' as const, label: 'All Created Forms', count: forms.length, icon: Layers },
          { id: 'responses' as const, label: 'All Responses', count: responses.length, icon: ClipboardList },
          { id: 'activity' as const, label: 'User Activity Log', count: activities.length, icon: Activity },
          { id: 'visits' as const, label: 'Website Visits', count: visits.length, icon: Globe },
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
                : activeSection === 'forms'
                ? 'Search forms by title, slug, or creator email...'
                : activeSection === 'responses'
                ? 'Search attendees by name, email, reference, or form...'
                : activeSection === 'activity'
                ? 'Search activity logs by actor, action, or details...'
                : 'Search website visits by path, event slug, email, or session...'
            }
            className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
        </div>
      </div>

      {/* TAB 1: USERS & SIGN-IN CREDENTIALS */}
      {activeSection === 'users' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-lime-50/70 border-b border-lime-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-lime-950">
            <span className="font-semibold flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-lime-700" />
              Sign-In Credential Security: Passwords and PINs are scrypt-hashed and encrypted at rest; only safe verification metadata is shown.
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
                                {u.credentialLabel || (u.hasPassword ? 'scrypt Protected' : 'OAuth Token')}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td className="p-4 text-xs">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              <Lock className="w-3 h-3 text-gray-400" />
                              <span>PIN Lock:</span>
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
                            <Eye className="w-3.5 h-3.5" /> Inspect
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
                    const countToShow = Math.max(formResponsesCount, f.responseCount || 0);
                    return (
                      <tr key={f.id} className="hover:bg-lime-50/30 transition">
                        <td className="p-4">
                          <div className="font-bold text-gray-900">{f.title}</div>
                          <div className="text-[11px] text-gray-500 font-mono">/f/{f.slug}</div>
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
                          {onOpenPublicLink && (
                            <button
                              type="button"
                              onClick={() => onOpenPublicLink(f.slug)}
                              className="px-3 py-1.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 font-extrabold rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
                            >
                              <ExternalLink className="w-3.5 h-3.5" /> Open Live
                            </button>
                          )}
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
                      <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                        Submitted Answers & Pass Details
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
                          <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 text-[10px] font-bold uppercase">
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

      {/* User Account & Sign-In Credential Inspector Modal */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl max-h-[88vh] overflow-y-auto space-y-6 animate-in zoom-in-95">
            <div className="flex items-start justify-between border-b pb-4 gap-4">
              <div>
                <h3 className="text-lg font-black text-gray-900">
                  Account & Credential Inspector: {selectedUser.displayName || selectedUser.email}
                </h3>
                <div className="text-xs text-gray-500 space-y-1.5 mt-1.5">
                  <div>
                    Email: <strong className="text-lime-700">{selectedUser.email}</strong> • UID:{' '}
                    <span className="font-mono text-gray-700">{selectedUser.uid}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {renderProviderBadge(selectedUser)}
                    <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 font-semibold">
                      Credential: {selectedUser.credentialLabel || 'Protected'}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 font-semibold">
                      Verified: {selectedUser.emailVerified ? 'Yes' : 'No'}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 font-semibold">
                      Logins: {selectedUser.loginCount ?? 1}
                    </span>
                  </div>
                  <div>
                    Organization: <strong>{selectedUser.organizationName || 'Personal Workspace'}</strong> • Status:{' '}
                    <span className="uppercase font-bold">{selectedUser.status}</span> • PIN Lock:{' '}
                    <strong>{selectedUser.lockEnabled ? 'Enabled' : 'Disabled'}</strong>
                    {typeof selectedUser.smtpConfigured === 'boolean' && (
                      <span>
                        {' '}
                        • SMTP:{' '}
                        <strong className={selectedUser.smtpConfigured ? 'text-emerald-600' : 'text-amber-600'}>
                          {selectedUser.smtpConfigured
                            ? `Configured (${selectedUser.smtpEmail || 'Verified'})`
                            : 'Not Configured'}
                        </strong>
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedUser(null)}
                className="p-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* User Forms Section */}
            <div className="space-y-3">
              <h4 className="font-bold text-sm text-gray-800">
                Forms Created by User ({selectedUserForms.length})
              </h4>
              {selectedUserForms.length > 0 ? (
                <div className="space-y-2">
                  {selectedUserForms.map((f) => {
                    const count = selectedUserResponses.filter((r) => r.formId === f.id).length;
                    return (
                      <div
                        key={f.id}
                        className="p-3.5 bg-gray-50 rounded-2xl border border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-bold text-gray-900">{f.title}</div>
                          <div className="text-[11px] text-gray-500 font-mono">
                            /f/{f.slug} • {f.questions?.length || 0} fields • {count} responses
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                              f.status === 'published'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-700'
                            }`}
                          >
                            {f.status}
                          </span>
                          {onOpenPublicLink && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedUser(null);
                                onOpenPublicLink(f.slug);
                              }}
                              className="px-2.5 py-1 bg-lime-50 hover:bg-lime-100 text-lime-800 border border-lime-200 font-bold rounded-lg cursor-pointer"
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
                <p className="text-xs text-gray-500">No forms created by this user.</p>
              )}
            </div>

            {/* User Form Submissions Section */}
            <div className="space-y-3">
              <h4 className="font-bold text-sm text-gray-800">
                Form Responses Received ({selectedUserResponses.length})
              </h4>
              {selectedUserResponses.length > 0 ? (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {selectedUserResponses.map((r, idx) => {
                    const isExpanded = expandedResponseId === r.id;
                    return (
                      <div key={`${r.id}-${idx}`} className="bg-gray-50 rounded-2xl border border-gray-200 overflow-hidden text-xs">
                        <button
                          type="button"
                          onClick={() => setExpandedResponseId(isExpanded ? null : r.id)}
                          className="w-full p-3.5 flex items-center justify-between gap-3 text-left hover:bg-gray-100/70 transition cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-gray-900 truncate">
                              {r.fullName} <span className="font-normal text-gray-500">({r.email})</span>
                            </div>
                            <div className="text-[11px] text-gray-500 font-mono">
                              Event: {r.formTitle} • Ref: {r.reference} • {new Date(r.createdAt).toLocaleString()}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                r.checkedIn ? 'bg-lime-100 text-lime-900' : 'bg-gray-200 text-gray-700'
                              }`}
                            >
                              {r.checkedIn ? 'Checked In' : r.status}
                            </span>
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="px-3.5 pb-3.5 pt-2 border-t border-gray-200 bg-white space-y-1.5">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                              Submitted Form Answers
                            </div>
                            {r.phone && (
                              <div className="flex justify-between text-xs">
                                <span className="text-gray-500">Phone:</span>
                                <span className="font-medium text-gray-900">{r.phone}</span>
                              </div>
                            )}
                            {Object.entries(r.answers || {}).map(([k, v]) => (
                              <div key={k} className="flex justify-between gap-4 text-xs border-b border-gray-50 pb-1">
                                <span className="text-gray-500 truncate">{k}:</span>
                                <span className="font-medium text-gray-900 text-right break-all">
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
                <p className="text-xs text-gray-500">No responses received for this user's forms.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-200 space-y-4">
            <h3 className="text-lg font-black text-gray-900">Remove User & Workspace?</h3>
            <p className="text-xs text-gray-600 leading-relaxed">
              This will permanently remove <strong className="text-gray-900">{userToDelete.email}</strong> along with all their event forms, registration submissions, email logs, and SMTP settings.
            </p>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold cursor-pointer"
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
    </div>
  );
};
