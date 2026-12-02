import React, { useState, useEffect } from 'react';
import { EventForm, FormResponse, UserAccount } from '../types';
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
  CheckCircle2,
  X,
  ChevronDown,
  ChevronUp,
  Database,
} from 'lucide-react';

interface UsersManagerProps {
  onOpenPublicLink?: (slug: string) => void;
}

export const UsersManager: React.FC<UsersManagerProps> = ({ onOpenPublicLink }) => {
  const { showToast } = useToast();
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [forms, setForms] = useState<EventForm[]>([]);
  const [responses, setResponses] = useState<FormResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrating, setMigrating] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUser, setSelectedUser] = useState<UserAccount | null>(null);
  const [expandedResponseId, setExpandedResponseId] = useState<string | null>(null);
  const [userToDelete, setUserToDelete] = useState<UserAccount | null>(null);

  const loadAllData = async () => {
    setLoading(true);
    try {
      const [allUsers, allForms, allResponses] = await Promise.all([
        dbService.getAllUsers(),
        dbService.getForms(),
        dbService.getResponses(),
      ]);
      setUsers(allUsers);
      setForms(allForms);
      setResponses(allResponses);
    } catch (err) {
      console.error('Failed to load users management data:', err);
      showToast('Failed to load user accounts', 'error');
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

  const filteredUsers = users.filter(
    (u) =>
      u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.displayName && u.displayName.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (u.uid && u.uid.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const selectedUserForms = selectedUser ? getFormsForUser(selectedUser) : [];
  const selectedUserResponses = selectedUser ? getResponsesForUser(selectedUser) : [];

  if (loading) {
    return (
      <div className="p-12 text-center">
        <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-gray-500 text-sm">Loading user accounts, events, and submission records...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 text-white shadow-xl border border-indigo-900/50 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
              Forgex Network Master Administration
            </span>
          </div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Users className="w-7 h-7 text-indigo-400" /> Users & Accounts Management
          </h1>
          <p className="text-slate-300 text-sm mt-1 max-w-2xl">
            Monitor all Forgex Network user accounts, inspect user details, forms, and attendee submissions, suspend or reactivate accounts, and remove workspaces.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleRunMigration}
            disabled={migrating}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-md cursor-pointer disabled:opacity-50"
            title="Safely assign legacy unowned records to Universal Admin without overwriting existing data"
          >
            <Database className="w-4 h-4" />
            {migrating ? 'Migrating...' : 'Sync Legacy Ownership'}
          </button>

          <button
            onClick={loadAllData}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-md cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" /> Refresh Data
          </button>
        </div>
      </div>

      {/* Stats Summary Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total Accounts</span>
          <div className="text-2xl font-black text-indigo-600 mt-1">{users.length}</div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Active / Suspended</span>
          <div className="text-2xl font-black text-gray-900 mt-1">
            <span className="text-emerald-600">{users.filter((u) => u.status !== 'suspended').length}</span>
            <span className="text-gray-300 mx-1.5">/</span>
            <span className="text-rose-600">{users.filter((u) => u.status === 'suspended').length}</span>
          </div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total Events</span>
          <div className="text-2xl font-black text-emerald-600 mt-1">{forms.length}</div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total Submissions</span>
          <div className="text-2xl font-black text-purple-600 mt-1">{responses.length}</div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search accounts by email, name, or UID..."
            className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-gray-600 font-bold uppercase tracking-wider text-[11px]">
                <th className="p-4">User Account & UID</th>
                <th className="p-4">Status</th>
                <th className="p-4">Events</th>
                <th className="p-4">Submissions</th>
                <th className="p-4">Created / Last Login</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredUsers.length > 0 ? (
                filteredUsers.map((u) => {
                  const userFormsCount = getFormsForUser(u).length;
                  const userResponsesCount = getResponsesForUser(u).length;
                  const isMaster = u.uid === 'admin-1' || u.email.toLowerCase() === UNIVERSAL_ADMIN_EMAIL.toLowerCase();

                  return (
                    <tr key={u.uid || u.email} className="hover:bg-gray-50/80 transition">
                      <td className="p-4">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-gray-900">
                            {u.displayName || u.email.split('@')[0]}
                          </span>
                          {isMaster && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                              <ShieldCheck className="w-3 h-3" /> MASTER
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-600">{u.email}</div>
                        <div className="text-[10px] text-gray-400 font-mono">UID: {u.uid}</div>
                      </td>
                      <td className="p-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            u.status === 'suspended'
                              ? 'bg-rose-100 text-rose-700 border border-rose-200'
                              : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {u.status === 'suspended' ? <UserX className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                          <span className="capitalize">{u.status || 'active'}</span>
                        </span>
                      </td>
                      <td className="p-4 font-semibold text-gray-800">{userFormsCount}</td>
                      <td className="p-4 font-semibold text-gray-800">{userResponsesCount}</td>
                      <td className="p-4 text-gray-500 text-xs">
                        <div>Created: {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : 'N/A'}</div>
                        {u.lastLogin && (
                          <div className="text-[10px] text-gray-400">
                            Login: {new Date(u.lastLogin).toLocaleDateString()}
                          </div>
                        )}
                      </td>
                      <td className="p-4 text-right space-x-2 whitespace-nowrap">
                        <button
                          onClick={() => {
                            setSelectedUser(u);
                            setExpandedResponseId(null);
                          }}
                          className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-medium rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" /> Inspect Data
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
                  <td colSpan={6} className="p-8 text-center text-gray-500">
                    No user accounts found matching your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* User Account & Data Inspector Modal */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl max-h-[88vh] overflow-y-auto space-y-6 animate-in zoom-in-95">
            <div className="flex items-start justify-between border-b pb-4 gap-4">
              <div>
                <h3 className="text-lg font-black text-gray-900">
                  Account Inspector: {selectedUser.displayName || selectedUser.email}
                </h3>
                <div className="text-xs text-gray-500 space-y-1 mt-1">
                  <div>
                    Email: <strong className="text-indigo-600">{selectedUser.email}</strong> • UID:{' '}
                    <span className="font-mono text-gray-700">{selectedUser.uid}</span>
                  </div>
                  <div>
                    Organization: <strong>{selectedUser.organizationName || 'Personal Workspace'}</strong> • Status:{' '}
                    <span className="uppercase font-bold">{selectedUser.status}</span>
                    {typeof selectedUser.smtpConfigured === 'boolean' && (
                      <span>
                        {' '}
                        • SMTP:{' '}
                        <strong className={selectedUser.smtpConfigured ? 'text-emerald-600' : 'text-amber-600'}>
                          {selectedUser.smtpConfigured ? 'Configured' : 'Not Configured'}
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
                Events & Forms Created ({selectedUserForms.length})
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
                            /f/{f.slug} • {f.questions?.length || 0} fields • {count} submissions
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
                              className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-lg cursor-pointer"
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
                <p className="text-xs text-gray-500">No events created by this user.</p>
              )}
            </div>

            {/* User Form Submissions Section */}
            <div className="space-y-3">
              <h4 className="font-bold text-sm text-gray-800">
                Form Submissions Received ({selectedUserResponses.length})
              </h4>
              {selectedUserResponses.length > 0 ? (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {selectedUserResponses.map((r) => {
                    const isExpanded = expandedResponseId === r.id;
                    return (
                      <div key={r.id} className="bg-gray-50 rounded-2xl border border-gray-200 overflow-hidden text-xs">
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
                                r.checkedIn ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-700'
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
                <p className="text-xs text-gray-500">No submissions received for this user's events.</p>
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
