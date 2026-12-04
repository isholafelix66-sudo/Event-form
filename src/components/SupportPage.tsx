import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { dbService } from '../services/db';
import { useToast } from '../context/ToastContext';
import {
  LifeBuoy,
  Send,
  AlertCircle,
  CheckCircle2,
  Clock,
  Sparkles,
  MessageSquare,
  ShieldAlert,
  ChevronDown,
  Trash2,
  Check,
  User,
  Mail,
  HelpCircle,
} from 'lucide-react';

interface PlatformSupportTicket {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  subject: string;
  category: 'smtp_email' | 'form_builder' | 'account_security' | 'checkin_passes' | 'bug_other';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  description: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  adminResponse?: string;
  resolvedBy?: string;
  createdAt: string;
  updatedAt?: string;
}

interface SupportPageProps {
  ownerId?: string;
  ownerEmail?: string;
  ownerDisplayName?: string;
  isUniversalAdmin?: boolean;
}

const CATEGORIES = [
  { id: 'smtp_email', label: 'SMTP & Email Delivery' },
  { id: 'form_builder', label: 'Form Builder & Public Links' },
  { id: 'account_security', label: 'Account & Access' },
  { id: 'checkin_passes', label: 'QR Check-In & Attendee Passes' },
  { id: 'bug_other', label: 'General Bug / Other Issue' },
];

export const SupportPage: React.FC<SupportPageProps> = ({
  ownerId = 'admin-1',
  ownerEmail = '',
  ownerDisplayName = '',
  isUniversalAdmin = false,
}) => {
  const { showToast } = useToast();
  const [tickets, setTickets] = useState<PlatformSupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<PlatformSupportTicket['category']>('bug_other');
  const [priority, setPriority] = useState<PlatformSupportTicket['priority']>('normal');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Universal Admin response modal state
  const [selectedTicket, setSelectedTicket] = useState<PlatformSupportTicket | null>(null);
  const [adminReplyText, setAdminReplyText] = useState('');
  const [replyStatus, setReplyStatus] = useState<PlatformSupportTicket['status']>('resolved');

  const loadTickets = async () => {
    setLoading(true);
    try {
      const data = await dbService.getPlatformSupportTickets(isUniversalAdmin ? undefined : ownerId);
      setTickets(data);
    } catch {
      showToast('Failed to load support tickets', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTickets();
  }, [ownerId, isUniversalAdmin]);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) {
      showToast('Please provide both a subject and description for your issue.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const newTicket: PlatformSupportTicket = {
        id: `ticket-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        ownerId,
        ownerEmail: ownerEmail || 'organizer@forgex.network',
        ownerName: ownerDisplayName || ownerEmail.split('@')[0] || 'Workspace Owner',
        subject: subject.trim(),
        category,
        priority,
        description: description.trim(),
        status: 'open',
        createdAt: new Date().toISOString(),
      };

      await dbService.savePlatformSupportTicket(newTicket);
      setSubject('');
      setDescription('');
      showToast('Support ticket submitted successfully! The Universal Admin will review it.', 'success');
      loadTickets();
    } catch {
      showToast('Failed to submit support ticket', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminUpdateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;

    try {
      const updated: PlatformSupportTicket = {
        ...selectedTicket,
        status: replyStatus,
        adminResponse: adminReplyText.trim() || selectedTicket.adminResponse,
        resolvedBy: isUniversalAdmin ? 'Universal Administrator' : selectedTicket.resolvedBy,
        updatedAt: new Date().toISOString(),
      };

      await dbService.savePlatformSupportTicket(updated);
      setSelectedTicket(null);
      setAdminReplyText('');
      showToast('Support ticket updated successfully!', 'success');
      loadTickets();
    } catch {
      showToast('Failed to update ticket', 'error');
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-12">
      {/* Hero Banner — Obsidian & Electric Lime */}
      <div className="bg-[#0D110E] rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-lime-500/30 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-[#A3E635]" />
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-lime-400/15 text-[#A3E635] border border-lime-400/30">
            <LifeBuoy className="w-3.5 h-3.5 text-[#A3E635]" />
            <span>{isUniversalAdmin ? 'Universal Admin Support Desk' : 'Workspace Support & Bug Reporting'}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            {isUniversalAdmin ? 'Manage All Workspace Tickets' : 'Report a Problem or Request Assistance'}
          </h1>
          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            {isUniversalAdmin
              ? 'Review problem reports submitted by workspace organizers across all tenants, update statuses, and provide official resolutions.'
              : 'Encountered an issue with SMTP email delivery, form building, or PIN security? Submit a ticket here for direct Universal Admin review.'}
          </p>
        </div>
        <div className="absolute -right-12 -bottom-12 w-64 h-64 bg-[#A3E635]/15 rounded-full blur-3xl pointer-events-none" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Ticket Submission Form */}
        {!isUniversalAdmin && (
          <div className="lg:col-span-5 bg-white rounded-3xl p-6 sm:p-7 border border-gray-200 shadow-sm space-y-5 text-gray-900">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-lime-100 text-lime-800 border border-lime-200 flex items-center justify-center shrink-0">
                <Send className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-gray-900 tracking-tight">Submit New Ticket</h2>
                <p className="text-xs text-gray-500">We typically respond within 24 hours.</p>
              </div>
            </div>

            <form onSubmit={handleSubmitTicket} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Issue Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Priority
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                >
                  <option value="low">Low Priority</option>
                  <option value="normal">Normal Priority</option>
                  <option value="high">High Priority</option>
                  <option value="urgent">Urgent / Blocker</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Subject / Summary
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. SMTP 535 Authentication Error"
                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  Detailed Description
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  placeholder="Describe what happened, steps to reproduce, or any error messages..."
                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 px-4 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold shadow-xs border border-lime-500/40 transition cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <span>{submitting ? 'Submitting...' : 'Submit Support Ticket'}</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}

        {/* Tickets List */}
        <div className={isUniversalAdmin ? 'lg:col-span-12 space-y-4' : 'lg:col-span-7 space-y-4'}>
          <div className="flex items-center justify-between px-1">
            <h2 className="text-base font-black text-white tracking-tight">
              {isUniversalAdmin ? `All Tenant Tickets (${tickets.length})` : `Your Submitted Tickets (${tickets.length})`}
            </h2>
            <button
              type="button"
              onClick={loadTickets}
              className="text-xs font-bold text-lime-700 hover:text-lime-900 transition cursor-pointer"
            >
              Refresh
            </button>
          </div>

          <div className="space-y-3">
            {loading ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-gray-200 text-xs text-gray-400">
                Loading support tickets...
              </div>
            ) : tickets.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-gray-200 space-y-2">
                <HelpCircle className="w-8 h-8 text-gray-300 mx-auto" />
                <div className="text-sm font-bold text-gray-700">No support tickets found</div>
                <p className="text-xs text-gray-400">Submit a ticket using the form if you need assistance.</p>
              </div>
            ) : (
              tickets.map((t) => (
                <div
                  key={t.id}
                  className="bg-white rounded-3xl p-5 border border-gray-200 shadow-2xs space-y-3 hover:border-lime-300 transition"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                          t.status === 'open'
                            ? 'bg-amber-100 text-amber-800'
                            : t.status === 'in_progress'
                            ? 'bg-lime-100 text-lime-900 border border-lime-300'
                            : t.status === 'resolved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {t.status.replace('_', ' ')}
                      </span>
                      <span className="text-xs font-mono text-gray-400">
                        Priority: <strong className="uppercase text-gray-700">{t.priority}</strong>
                      </span>
                    </div>

                    <div className="text-[11px] text-gray-400 font-mono">
                      {new Date(t.createdAt).toLocaleString()}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-black text-gray-900">{t.subject}</h3>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-lime-50 text-lime-800 border border-lime-200 shrink-0">
                        {t.category.replace('_', ' ').toUpperCase()}
                      </span>
                    </div>
                    <p className="text-xs text-gray-600 leading-relaxed whitespace-pre-wrap">{t.description}</p>
                  </div>

                  {isUniversalAdmin && (
                    <div className="text-[11px] text-gray-500 font-medium bg-gray-50 p-2.5 rounded-xl border border-gray-100 flex items-center justify-between">
                      <span>
                        Organizer: <strong className="text-gray-800">{t.ownerName}</strong> ({t.ownerEmail})
                      </span>
                      <span className="font-mono text-[10px] text-gray-400">{t.ownerId}</span>
                    </div>
                  )}

                  {t.adminResponse && (
                    <div className="p-3 rounded-2xl bg-lime-50/70 border border-lime-200 text-gray-900 text-xs space-y-1">
                      <div className="font-bold flex items-center gap-1.5 text-lime-800">
                        <Sparkles className="w-3.5 h-3.5 text-lime-700" />
                        <span>Universal Admin Response ({t.resolvedBy || 'Admin'}):</span>
                      </div>
                      <p className="leading-relaxed text-gray-700">{t.adminResponse}</p>
                    </div>
                  )}

                  {isUniversalAdmin && (
                    <div className="pt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTicket(t);
                          setAdminReplyText(t.adminResponse || '');
                          setReplyStatus(t.status === 'open' ? 'resolved' : t.status);
                        }}
                        className="px-3.5 py-1.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold border border-lime-500/40 transition cursor-pointer"
                      >
                        Resolve / Reply →
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Universal Admin Reply Modal */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050706]/85 backdrop-blur-md">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-[#0D110E] text-white rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-lime-400/25 space-y-5"
          >
            <div>
              <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-[#A3E635]/15 text-[#A3E635] border border-[#A3E635]/35 mb-2">
                Universal Administrator Resolution
              </span>
              <h3 className="text-lg font-black text-white">{selectedTicket.subject}</h3>
              <p className="text-xs text-zinc-400 mt-1">
                From: {selectedTicket.ownerName} ({selectedTicket.ownerEmail})
              </p>
            </div>

            <form onSubmit={handleAdminUpdateTicket} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                  Ticket Status
                </label>
                <select
                  value={replyStatus}
                  onChange={(e) => setReplyStatus(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-[#050706] border border-white/15 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#A3E635]"
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-1.5">
                  Admin Response / Resolution Note
                </label>
                <textarea
                  value={adminReplyText}
                  onChange={(e) => setAdminReplyText(e.target.value)}
                  rows={4}
                  placeholder="Provide guidance or note bug fix confirmation..."
                  className="w-full px-3.5 py-2.5 bg-[#050706] border border-white/15 rounded-xl text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635]"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedTicket(null)}
                  className="px-4 py-2 bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold transition cursor-pointer border border-lime-500/40"
                >
                  Save & Send Resolution
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
};
