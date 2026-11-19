import React, { useState, useEffect } from 'react';
import { 
  collection, 
  getDocs, 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc 
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { EventForm, FormResponse } from '../types';
import { dbService } from '../services/db';
import { useToast } from '../context/ToastContext';
import { 
  Users, 
  ShieldAlert, 
  UserCheck, 
  UserX, 
  Trash2, 
  Eye, 
  Mail, 
  Calendar, 
  FileText, 
  Search, 
  RefreshCw, 
  CheckCircle, 
  Lock, 
  Unlock 
} from 'lucide-react';

export interface UserAccount {
  uid: string;
  email: string;
  displayName?: string;
  status: 'active' | 'suspended';
  createdAt: string;
  lastLogin?: string;
}

export const UsersManager: React.FC = () => {
  const { showToast } = useToast();
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [forms, setForms] = useState<EventForm[]>([]);
  const [responses, setResponses] = useState<FormResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUserEmail, setSelectedUserEmail] = useState<string | null>(null);

  const loadAllData = async () => {
    setLoading(true);
    try {
      // 1. Fetch all forms and responses
      const allForms = await dbService.getForms();
      const allResponses = await dbService.getResponses();
      setForms(allForms);
      setResponses(allResponses);

      // 2. Fetch users from Firestore collection 'users' if exists, otherwise aggregate from forms/responses
      let userMap = new Map<string, UserAccount>();

      try {
        const snap = await getDocs(collection(db, 'users'));
        snap.docs.forEach((d) => {
          const data = d.data() as UserAccount;
          userMap.set(data.email || data.uid, {
            uid: data.uid || d.id,
            email: data.email || d.id,
            displayName: data.displayName || 'User',
            status: data.status || 'active',
            createdAt: data.createdAt || new Date().toISOString(),
          });
        });
      } catch (e) {}

      // Ensure primary admin is always included
      if (!userMap.has('isholafelix609@gmail.com')) {
        userMap.set('isholafelix609@gmail.com', {
          uid: 'admin-1',
          email: 'isholafelix609@gmail.com',
          displayName: 'Universal Administrator',
          status: 'active',
          createdAt: new Date().toISOString(),
        });
      }

      // Aggregate any form owners not in userMap
      allForms.forEach((f) => {
        const email = f.ownerEmail || 'isholafelix609@gmail.com';
        if (!userMap.has(email)) {
          userMap.set(email, {
            uid: f.ownerId || `user-${email}`,
            email: email,
            displayName: email.split('@')[0],
            status: 'active',
            createdAt: f.createdAt || new Date().toISOString(),
          });
        }
      });

      setUsers(Array.from(userMap.values()));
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
    const newStatus = user.status === 'active' ? 'suspended' : 'active';
    try {
      // Update local state
      setUsers(users.map((u) => (u.email === user.email ? { ...u, status: newStatus } : u)));
      
      // Update Firestore user document if exists
      await setDoc(doc(db, 'users', user.uid), { ...user, status: newStatus }, { merge: true });
      showToast(`User ${user.email} status updated to ${newStatus}`, 'success');
    } catch (e) {
      showToast('Failed to update user status', 'error');
    }
  };

  const handleDeleteUser = async (user: UserAccount) => {
    if (!window.confirm(`Are you sure you want to remove user "${user.email}" and all their associated forms and submissions?`)) {
      return;
    }

    try {
      // Delete user's forms
      const userForms = forms.filter((f) => f.ownerEmail === user.email || f.ownerId === user.uid);
      for (const f of userForms) {
        await dbService.deleteForm(f.id, true);
      }

      // Delete user document
      await deleteDoc(doc(db, 'users', user.uid)).catch(() => {});

      setUsers(users.filter((u) => u.email !== user.email));
      setForms(forms.filter((f) => f.ownerEmail !== user.email && f.ownerId !== user.uid));
      showToast(`User ${user.email} and all data removed successfully`, 'success');
    } catch (e) {
      showToast('Failed to delete user account', 'error');
    }
  };

  const filteredUsers = users.filter((u) => 
    u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (u.displayName && u.displayName.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const selectedUserForms = selectedUserEmail 
    ? forms.filter((f) => f.ownerEmail === selectedUserEmail)
    : [];

  const selectedUserResponses = selectedUserEmail
    ? responses.filter((r) => selectedUserForms.some((f) => f.id === r.formId))
    : [];

  if (loading) {
    return (
      <div className="p-12 text-center">
        <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-gray-500 text-sm">Loading user accounts and submission records...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 text-white shadow-xl border border-indigo-900/50 flex flex-col md:flex-row md:items-center justify-between gap-6">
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
            Monitor registered user accounts, inspect cross-account form submissions, suspend accounts, or remove users and their associated records.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={loadAllData}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-md cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" /> Refresh Data
          </button>
        </div>
      </div>

      {/* Stats Summary Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total User Accounts</span>
          <div className="text-2xl font-black text-indigo-600 mt-1">{users.length} Users</div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total Events Created</span>
          <div className="text-2xl font-black text-emerald-600 mt-1">{forms.length} Events</div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total Form Submissions</span>
          <div className="text-2xl font-black text-purple-600 mt-1">{responses.length} Submissions</div>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search users by email or name..."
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
                <th className="p-4">User Account</th>
                <th className="p-4">Status</th>
                <th className="p-4">Events / Forms</th>
                <th className="p-4">Submissions</th>
                <th className="p-4">Created Date</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredUsers.length > 0 ? (
                filteredUsers.map((u) => {
                  const userFormsCount = forms.filter((f) => f.ownerEmail === u.email || f.ownerId === u.uid).length;
                  const userFormIds = forms.filter((f) => f.ownerEmail === u.email || f.ownerId === u.uid).map((f) => f.id);
                  const userResponsesCount = responses.filter((r) => userFormIds.includes(r.formId)).length;

                  return (
                    <tr key={u.email || u.uid} className="hover:bg-gray-50/80 transition">
                      <td className="p-4">
                        <div className="font-bold text-gray-900">{u.displayName || u.email.split('@')[0]}</div>
                        <div className="text-xs text-gray-500 font-mono">{u.email}</div>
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
                          <span className="capitalize">{u.status || 'Active'}</span>
                        </span>
                      </td>
                      <td className="p-4 font-semibold text-gray-800">{userFormsCount} Events</td>
                      <td className="p-4 font-semibold text-gray-800">{userResponsesCount} Submissions</td>
                      <td className="p-4 text-gray-500 text-xs">
                        {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : 'N/A'}
                      </td>
                      <td className="p-4 text-right space-x-2">
                        <button
                          onClick={() => setSelectedUserEmail(u.email)}
                          className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-medium rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
                          title="Inspect user data and forms"
                        >
                          <Eye className="w-3.5 h-3.5" /> Inspect Data
                        </button>
                        <button
                          onClick={() => handleToggleSuspend(u)}
                          className={`px-3 py-1.5 font-medium rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1 ${
                            u.status === 'suspended'
                              ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                              : 'bg-amber-50 hover:bg-amber-100 text-amber-700'
                          }`}
                        >
                          {u.status === 'suspended' ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          <span>{u.status === 'suspended' ? 'Activate' : 'Suspend'}</span>
                        </button>
                        <button
                          onClick={() => handleDeleteUser(u)}
                          className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-medium rounded-xl text-xs transition cursor-pointer inline-flex items-center gap-1"
                          title="Remove user account"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </button>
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

      {/* User Data Inspector Modal */}
      {selectedUserEmail && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl max-h-[85vh] overflow-y-auto space-y-6 animate-in zoom-in-95">
            <div className="flex items-center justify-between border-b pb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900">User Data Inspector</h3>
                <p className="text-xs text-gray-500">Viewing workspace details for: <strong className="text-indigo-600">{selectedUserEmail}</strong></p>
              </div>
              <button
                onClick={() => setSelectedUserEmail(null)}
                className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="space-y-4">
              <h4 className="font-bold text-sm text-gray-800">Events Created ({selectedUserForms.length})</h4>
              {selectedUserForms.length > 0 ? (
                <div className="space-y-2">
                  {selectedUserForms.map((f) => (
                    <div key={f.id} className="p-3 bg-gray-50 rounded-xl border border-gray-200 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-gray-900">{f.title}</span>
                        <span className="text-gray-400 font-mono ml-2">/f/{f.slug}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold">{f.status}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500">No events created by this user.</p>
              )}

              <h4 className="font-bold text-sm text-gray-800 pt-3">Form Submissions Received ({selectedUserResponses.length})</h4>
              {selectedUserResponses.length > 0 ? (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {selectedUserResponses.map((r) => (
                    <div key={r.id} className="p-3 bg-gray-50 rounded-xl border border-gray-200 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-gray-900">{r.fullName}</span>
                        <span className="text-gray-500 ml-2">({r.email})</span>
                        <span className="text-gray-400 font-mono ml-2">Ref: {r.reference}</span>
                      </div>
                      <span className="text-gray-500">{new Date(r.createdAt).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500">No submissions received for this user's events.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
