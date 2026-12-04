import React, { useState, useEffect } from 'react';
import { EventForm, FormStatus } from '../types';
import { dbService } from '../services/db';
import {
  Plus,
  Search,
  ExternalLink,
  Edit3,
  Copy,
  Trash2,
  Check,
  Calendar,
  MapPin,
  Users,
  Layers,
  Sparkles,
  Archive,
  AlertTriangle,
  EyeOff,
  Eye,
  Globe,
  Lock,
  CheckSquare,
  Square,
  Bell,
  ChevronDown
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { UserRole } from '../types';
import { OwnerDatabaseAuthCard } from './OwnerDatabaseAuthCard';

interface FormsListProps {
  onCreateNew: () => void;
  onEditForm: (formId: string) => void;
  onViewResponses: (formId: string) => void;
  onOpenPublicLink: (slug: string) => void;
  onSendReminder?: (formId: string, reminderType: 'reminder_2days' | 'reminder_1day' | 'reminder_dday') => void;
  currentRole?: UserRole;
  ownerId?: string;
  isUniversalAdmin?: boolean;
}

export const FormsList: React.FC<FormsListProps> = ({
  onCreateNew,
  onEditForm,
  onViewResponses,
  onOpenPublicLink,
  onSendReminder,
  currentRole = 'super_admin',
  ownerId,
  isUniversalAdmin = false,
}) => {
  const { showToast } = useToast();
  const [forms, setForms] = useState<EventForm[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [formToDelete, setFormToDelete] = useState<EventForm | null>(null);
  const [deleteResponsesToo, setDeleteResponsesToo] = useState(true);
  const [selectedFormIds, setSelectedFormIds] = useState<string[]>([]);
  const [showBatchDeleteModal, setShowBatchDeleteModal] = useState(false);
  const [reminderMenuFormId, setReminderMenuFormId] = useState<string | null>(null);
  const [responsesPermissionDenied, setResponsesPermissionDenied] = useState(
    () => dbService.getResponsesPermissionDenied()
  );

  const canManage = currentRole === 'super_admin' || currentRole === 'admin';

  useEffect(() => {
    setLoading(true);
    const unsub = dbService.subscribeForms((data) => {
      setForms(data);
      setLoading(false);
    }, ownerId);
    const unsubPerm = dbService.subscribeResponsesPermissionDenied((denied) => {
      setResponsesPermissionDenied(denied);
    });
    return () => {
      unsub();
      unsubPerm();
    };
  }, [ownerId]);

  const handleTogglePublish = async (form: EventForm) => {
    const targetStatus: FormStatus = form.status === 'published' ? 'draft' : 'published';
    await dbService.updateFormStatus(form.id, targetStatus, ownerId);
    showToast(
      targetStatus === 'published'
        ? `Published "${form.title}". Public registration is now open!`
        : `Unpublished "${form.title}". Public registration is now paused.`,
      targetStatus === 'published' ? 'success' : 'info'
    );
  };

  const handleChangeStatus = async (form: EventForm, newStatus: FormStatus) => {
    await dbService.updateFormStatus(form.id, newStatus, ownerId);
    showToast(`Form status changed to "${newStatus}"`, 'info');
  };

  const handleDuplicate = async (formId: string) => {
    const dup = await dbService.duplicateForm(formId, ownerId);
    if (dup) {
      showToast(`Duplicated form: "${dup.title}"`, 'success');
    }
  };

  const confirmDeleteForm = async () => {
    if (!formToDelete) return;
    const title = formToDelete.title;
    await dbService.deleteForm(formToDelete.id, deleteResponsesToo, ownerId);
    setFormToDelete(null);
    setSelectedFormIds((prev) => prev.filter((id) => id !== formToDelete.id));
    showToast(
      deleteResponsesToo
        ? `Deleted form "${title}" and all its responses.`
        : `Deleted form: "${title}".`,
      'info'
    );
  };

  const confirmBatchDelete = async () => {
    if (selectedFormIds.length === 0) return;
    const count = selectedFormIds.length;
    for (const id of selectedFormIds) {
      await dbService.deleteForm(id, deleteResponsesToo, ownerId);
    }
    setShowBatchDeleteModal(false);
    setSelectedFormIds([]);
    showToast(
      deleteResponsesToo
        ? `Deleted ${count} forms and all their attendee responses.`
        : `Deleted ${count} forms.`,
      'info'
    );
  };

  const handleBatchPublish = async (publish: boolean) => {
    const targetStatus: FormStatus = publish ? 'published' : 'draft';
    for (const id of selectedFormIds) {
      await dbService.updateFormStatus(id, targetStatus, ownerId);
    }
    const count = selectedFormIds.length;
    setSelectedFormIds([]);
    showToast(
      publish
        ? `Published ${count} forms. Registrations are open!`
        : `Unpublished ${count} forms. Registrations are paused.`,
      'success'
    );
  };

  const handleToggleSelectForm = (id: string) => {
    setSelectedFormIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = (allIds: string[]) => {
    if (selectedFormIds.length === allIds.length && allIds.length > 0) {
      setSelectedFormIds([]);
    } else {
      setSelectedFormIds(allIds);
    }
  };

  const handleCopyLink = (slug: string) => {
    const link = `${window.location.origin}/#f=${slug}`;
    navigator.clipboard.writeText(link);
    setCopiedSlug(slug);
    showToast('Public registration link copied to clipboard!', 'success');
    setTimeout(() => setCopiedSlug(null), 2000);
  };

  const filteredForms = forms.filter((f) => {
    const matchesSearch =
      f.title.toLowerCase().includes(search.toLowerCase()) ||
      f.slug.toLowerCase().includes(search.toLowerCase()) ||
      (f.eventLocation && f.eventLocation.toLowerCase().includes(search.toLowerCase()));

    const matchesStatus = statusFilter === 'all' || f.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-6">
      {/* Top Banner and Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Event Forms
          </h1>
          <p className="text-xs sm:text-sm text-zinc-300 mt-1">
            {canManage
              ? isUniversalAdmin
                ? 'Create, customize, and share registration forms for events, church services, and conferences.'
                : 'Create, customize, and share registration forms for conferences, workshops, and events.'
              : 'Browse active event forms, copy registration links, and monitor delegate responses.'}
          </p>
        </div>

        {canManage && (
          <div className="flex items-center gap-2">
            {isUniversalAdmin && (
              <button
                type="button"
                onClick={async () => {
                  const res = await dbService.restoreWorshipEncounterData();
                  if (res.permissionDenied) {
                    showToast(
                      `Loaded "${res.form?.title?.trim() || 'Worship Encounter 2026'}" form. Connect your owner email below to unlock protected registrations.`,
                      'info'
                    );
                  } else if (res.form) {
                    showToast(
                      `Synced "${res.form.title.trim()}" and ${res.count} registration(s) from database!`,
                      'success'
                    );
                  } else {
                    showToast('Synced forms directory from Firestore.', 'info');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-lime-50 hover:bg-lime-100 text-lime-900 border border-lime-200 rounded-2xl text-xs font-bold transition active:scale-95 cursor-pointer"
                title="Sync Worship Encounter 2026 (event-5917) and attendee registrations from Firestore"
              >
                <Sparkles className="w-3.5 h-3.5 text-lime-700" />
                <span>Sync event-5917 Data</span>
              </button>
            )}
            <button
              onClick={onCreateNew}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 rounded-2xl text-xs font-extrabold shadow-sm transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Create New Form
            </button>
          </div>
        )}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-3 sm:p-4 rounded-3xl border border-gray-200/90 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-gray-900">
        {/* Search */}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search by event title, location, or slug..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2 text-xs text-gray-900 bg-gray-50 rounded-2xl border border-gray-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
          />
        </div>

        {/* Status Filter Pills & Bulk Select All */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
          {canManage && filteredForms.length > 0 && (
            <button
              onClick={() => handleToggleSelectAll(filteredForms.map((f) => f.id))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition cursor-pointer shrink-0"
              title="Select / Deselect all forms"
            >
              {filteredForms.length > 0 && selectedFormIds.length === filteredForms.length ? (
                <CheckSquare className="w-3.5 h-3.5 text-lime-700" />
              ) : (
                <Square className="w-3.5 h-3.5 text-gray-400" />
              )}
              <span>{filteredForms.length > 0 && selectedFormIds.length === filteredForms.length ? 'Deselect All' : 'Select All'}</span>
            </button>
          )}

          <div className="flex items-center gap-1">
            {['all', 'published', 'draft', 'closed', 'archived'].map((status) => (
              <button
                key={status}
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize transition cursor-pointer ${
                  statusFilter === status
                    ? 'bg-[#A3E635] text-[#050706] font-extrabold border border-lime-500/40 shadow-2xs'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                }`}
              >
                {status === 'draft' ? 'Unpublished' : status}
              </button>
            ))}
          </div>
        </div>
      </div>

      {isUniversalAdmin && responsesPermissionDenied && (
        <OwnerDatabaseAuthCard compact />
      )}

      {/* Batch Selection Action Bar */}
      {selectedFormIds.length > 0 && (
        <div className="bg-[#0D110E] text-white rounded-2xl p-3 px-4 flex flex-wrap items-center justify-between gap-3 shadow-lg border border-lime-500/40 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-[#A3E635] text-[#050706] flex items-center justify-center font-black text-xs tabular-nums">
              {selectedFormIds.length}
            </span>
            <span className="text-xs font-bold text-lime-100">
              {selectedFormIds.length} form{selectedFormIds.length > 1 ? 's' : ''} selected
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleBatchPublish(false)}
              className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              title="Unpublish all selected forms to stop public registrations"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>Unpublish Selected</span>
            </button>
            <button
              onClick={() => handleBatchPublish(true)}
              className="px-3 py-1.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] text-xs font-extrabold rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              title="Publish all selected forms to open public registrations"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Publish Selected</span>
            </button>
            <button
              onClick={() => setShowBatchDeleteModal(true)}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              title="Delete all selected forms"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Selected</span>
            </button>
            <button
              onClick={() => setSelectedFormIds([])}
              className="text-lime-300 hover:text-white text-xs font-semibold px-2 py-1 cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Forms Grid */}
      {loading ? (
        <div className="py-16 text-center text-gray-400 text-xs font-medium">
          Loading event forms...
        </div>
      ) : filteredForms.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-gray-200 shadow-xs">
          <Layers className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-gray-800">No forms found</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
            {search
              ? 'Try adjusting your search criteria.'
              : 'The events directory is currently empty. Click below when you wish to create an event form.'}
          </p>
          {canManage && (
            <button
              onClick={onCreateNew}
              className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 bg-[#A3E635] text-[#050706] border border-lime-500/40 rounded-2xl text-xs font-extrabold hover:bg-[#96D926] transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Event Form
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredForms.map((form) => {
            const isSelected = selectedFormIds.includes(form.id);
            return (
              <div
                key={form.id}
                className={`bg-white rounded-3xl border transition overflow-hidden flex flex-col justify-between group ${
                  isSelected ? 'border-lime-500 shadow-md ring-2 ring-lime-400/30' : 'border-gray-200/90 shadow-xs hover:shadow-md hover:border-lime-300'
                }`}
              >
                <div>
                  {/* Image & Status Tag */}
                  <div className="h-40 relative overflow-hidden bg-gray-100">
                    {/* Checkbox for Selection */}
                    {canManage && (
                      <div className="absolute top-3 left-3 z-20">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectForm(form.id)}
                          className="w-4 h-4 rounded text-lime-600 focus:ring-lime-500 bg-white/95 border-gray-300 cursor-pointer shadow-md"
                          title="Select form"
                        />
                      </div>
                    )}

                    {form.coverImage ? (
                      <img
                        src={form.coverImage}
                        alt={form.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                      />
                    ) : (
                      <div
                        className="w-full h-full flex items-center justify-center"
                        style={{ backgroundColor: form.themeColor || '#A3E635' }}
                      >
                        <Sparkles className={`w-8 h-8 ${form.themeColor ? 'text-white/80' : 'text-[#050706]/70'}`} />
                      </div>
                    )}

                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

                    {/* Top Badges & Status Selector */}
                    <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
                      {canManage ? (
                        <select
                          value={form.status}
                          onChange={(e) => handleChangeStatus(form, e.target.value as FormStatus)}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shadow-2xs border-0 cursor-pointer transition ${
                            form.status === 'published'
                              ? 'bg-[#A3E635] hover:bg-[#96D926] text-[#050706]'
                              : form.status === 'draft'
                              ? 'bg-amber-500 hover:bg-amber-600 text-white'
                              : 'bg-gray-700 hover:bg-gray-800 text-white'
                          }`}
                          title="Change form status"
                        >
                          <option value="published" className="text-gray-900 bg-white">Published</option>
                          <option value="draft" className="text-gray-900 bg-white">Unpublished (Draft)</option>
                          <option value="closed" className="text-gray-900 bg-white">Closed</option>
                          <option value="archived" className="text-gray-900 bg-white">Archived</option>
                        </select>
                      ) : (
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shadow-2xs ${
                            form.status === 'published'
                              ? 'bg-[#A3E635] text-[#050706]'
                              : form.status === 'draft'
                              ? 'bg-amber-500 text-white'
                              : 'bg-gray-700 text-white'
                          }`}
                        >
                          {form.status === 'draft' ? 'Unpublished' : form.status}
                        </span>
                      )}

                      <span className="text-[10px] font-mono font-bold bg-black/60 backdrop-blur-md text-white px-2 py-0.5 rounded-lg border border-white/10">
                        /f/{form.slug}
                      </span>
                    </div>

                    {/* Title overlay in banner bottom */}
                    <div className="absolute bottom-3 left-3 right-3 text-white">
                      <h3 className="font-black text-base line-clamp-1 leading-snug">
                        {form.title}
                      </h3>
                    </div>
                  </div>

                  {/* Form Details */}
                  <div className="p-5 space-y-3">
                    <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
                      {form.description}
                    </p>

                    <div className="space-y-1.5 text-xs text-gray-600 font-medium pt-2 border-t border-gray-100">
                      {form.eventDate && (
                        <div className="flex items-center gap-2">
                          <Calendar className="w-3.5 h-3.5 text-lime-700 shrink-0" />
                          <span className="truncate">
                            {new Date(form.eventDate).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                          </span>
                        </div>
                      )}
                      {form.eventLocation && (
                        <div className="flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                          <span className="truncate">{form.eventLocation}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="px-4 py-3.5 bg-gray-50/90 border-t border-gray-100 flex flex-col gap-2.5">
                  {/* Primary Actions Row: wraps cleanly on mobile so Edit Form & key buttons stay visible and clickable */}
                  <div className="flex flex-wrap items-center gap-2">
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => onEditForm(form.id)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold transition cursor-pointer shadow-2xs shrink-0"
                      >
                        <Edit3 className="w-3.5 h-3.5 shrink-0" />
                        <span>Edit Form</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onViewResponses(form.id)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[36px] bg-white hover:bg-lime-50 text-gray-800 hover:text-lime-900 border border-gray-200 rounded-xl text-xs font-bold transition cursor-pointer shrink-0"
                      title="View Responses"
                    >
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      <span>Responses</span>
                    </button>

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => handleTogglePublish(form)}
                        className={`inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[36px] text-xs font-bold rounded-xl transition cursor-pointer shrink-0 ${
                          form.status === 'published'
                            ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                            : 'bg-lime-50 hover:bg-[#A3E635]/40 text-lime-900 border border-lime-300'
                        }`}
                        title={
                          form.status === 'published'
                            ? 'Unpublish form to stop public registrations'
                            : 'Publish form to open registrations'
                        }
                      >
                        {form.status === 'published' ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>Unpublish</span>
                          </>
                        ) : (
                          <>
                            <Globe className="w-3.5 h-3.5 text-lime-700 shrink-0" />
                            <span>Publish</span>
                          </>
                        )}
                      </button>
                    )}

                    {/* Quick Send Reminder Dropdown (2 Days, 1 Day, D-Day) - Universal Admin Only */}
                    {isUniversalAdmin && canManage && onSendReminder && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() =>
                            setReminderMenuFormId(reminderMenuFormId === form.id ? null : form.id)
                          }
                          className="inline-flex items-center gap-1 px-3 py-2 min-h-[36px] text-xs font-bold rounded-xl transition cursor-pointer bg-lime-50 hover:bg-lime-100 text-lime-800 border border-lime-200 shrink-0"
                          title="Send Countdown Reminder Email (2 Days, 1 Day, D-Day)"
                        >
                          <Bell className="w-3.5 h-3.5 text-lime-700 shrink-0" />
                          <span>Remind</span>
                          <ChevronDown className="w-3.5 h-3.5 text-lime-700 shrink-0" />
                        </button>

                        {reminderMenuFormId === form.id && (
                          <div className="absolute left-0 sm:right-0 sm:left-auto bottom-full mb-2 w-56 bg-[#0D110E] text-white rounded-2xl shadow-2xl border border-lime-400/25 p-2 z-30 space-y-1">
                            <div className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#A3E635]">
                              Dispatch Countdown Reminder
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setReminderMenuFormId(null);
                                onSendReminder(form.id, 'reminder_2days');
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold hover:bg-white/10 text-zinc-100 flex items-center gap-2 cursor-pointer transition"
                            >
                              <span className="text-amber-400 font-bold">48h</span>
                              <div>
                                <div className="font-bold">2 Days to Go</div>
                                <div className="text-[10px] text-zinc-400">48h arrival & pass check</div>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReminderMenuFormId(null);
                                onSendReminder(form.id, 'reminder_1day');
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold hover:bg-white/10 text-zinc-100 flex items-center gap-2 cursor-pointer transition"
                            >
                              <span className="text-orange-400 font-bold">24h</span>
                              <div>
                                <div className="font-bold">1 Day to Go</div>
                                <div className="text-[10px] text-zinc-400">Tomorrow / doors open</div>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReminderMenuFormId(null);
                                onSendReminder(form.id, 'reminder_dday');
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold hover:bg-[#A3E635]/15 text-zinc-100 flex items-center gap-2 cursor-pointer transition"
                            >
                              <span className="text-[#A3E635] font-bold">NOW</span>
                              <div>
                                <div className="font-bold text-[#A3E635]">D-Day (Today!)</div>
                                <div className="text-[10px] text-zinc-400">Live entry alert & pass</div>
                              </div>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Secondary Utility Row: cleanly spaced touch targets */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gray-200/70">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyLink(form.slug)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-gray-700 hover:text-gray-900 bg-white border border-gray-200 rounded-lg hover:bg-gray-100 transition cursor-pointer"
                        title="Copy Public Registration Link"
                      >
                        {copiedSlug === form.slug ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-lime-700 shrink-0" />
                            <span className="text-lime-800 font-bold">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 shrink-0" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenPublicLink(form.slug)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-lime-800 hover:text-[#050706] bg-lime-50 border border-lime-200 rounded-lg hover:bg-[#A3E635]/30 transition cursor-pointer"
                        title="Open Live Public Form"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>Live</span>
                      </button>

                      {canManage && (
                        <button
                          type="button"
                          onClick={() => handleDuplicate(form.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-gray-700 hover:text-gray-900 bg-white border border-gray-200 rounded-lg hover:bg-gray-100 transition cursor-pointer"
                          title="Duplicate Form"
                        >
                          <Layers className="w-3.5 h-3.5 shrink-0" />
                          <span>Duplicate</span>
                        </button>
                      )}
                    </div>

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormToDelete(form);
                          setDeleteResponsesToo(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-rose-600 hover:text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg transition cursor-pointer shrink-0"
                        title="Delete Form"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation Modal for Deleting Single Form */}
      {formToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050706]/85 backdrop-blur-md">
          <div className="bg-[#0D110E] text-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-lime-400/25 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="text-lg font-black text-white">Delete Event Form?</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Are you sure you want to delete <strong className="text-[#A3E635]">"{formToDelete.title}"</strong>? This will permanently remove the form from the database.
              </p>
            </div>

            {/* Toggle delete responses */}
            <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#050706] border border-white/10 text-xs text-zinc-200 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={deleteResponsesToo}
                onChange={(e) => setDeleteResponsesToo(e.target.checked)}
                className="mt-0.5 rounded accent-[#A3E635]"
              />
              <div>
                <span className="font-bold text-white">Also delete all attendee responses</span>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Purge all registration submissions associated with this event form.
                </p>
              </div>
            </label>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setFormToDelete(null)}
                className="flex-1 py-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteForm}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition cursor-pointer shadow-sm"
              >
                Yes, Delete Form
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Batch Deleting Multiple Forms */}
      {showBatchDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050706]/85 backdrop-blur-md">
          <div className="bg-[#0D110E] text-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-lime-400/25 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="text-lg font-black text-white">Delete {selectedFormIds.length} Event Forms?</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Are you sure you want to delete <strong className="text-[#A3E635]">{selectedFormIds.length} selected event forms</strong>? This will permanently remove them from the database.
              </p>
            </div>

            <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#050706] border border-white/10 text-xs text-zinc-200 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={deleteResponsesToo}
                onChange={(e) => setDeleteResponsesToo(e.target.checked)}
                className="mt-0.5 rounded accent-[#A3E635]"
              />
              <div>
                <span className="font-bold text-white">Also delete all attendee responses</span>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Purge all registration submissions associated with the selected event forms.
                </p>
              </div>
            </label>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowBatchDeleteModal(false)}
                className="flex-1 py-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmBatchDelete}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition cursor-pointer shadow-sm"
              >
                Yes, Delete {selectedFormIds.length} Forms
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
