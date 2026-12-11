import React, { useState, useEffect } from 'react';
import { EventForm, FormStatus, UserRole, ShortLink } from '../types';
import { dbService, formatShortUrl, normalizeShortTargetUrl } from '../services/db';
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
  AlertTriangle,
  EyeOff,
  Globe,
  CheckSquare,
  Square,
  Bell,
  ChevronDown
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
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
  const [shortLinksByTarget, setShortLinksByTarget] = useState<Record<string, ShortLink>>({});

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
    dbService
      .getShortLinks(isUniversalAdmin ? undefined : ownerId, isUniversalAdmin)
      .then((links) => {
        const nextMap: Record<string, ShortLink> = {};
        links.forEach((l) => {
          if (l.active !== false) {
            nextMap[normalizeShortTargetUrl(l.targetUrl)] = l;
          }
        });
        setShortLinksByTarget(nextMap);
      })
      .catch(() => {});
    return () => {
      unsub();
      unsubPerm();
    };
  }, [ownerId, isUniversalAdmin]);

  useEffect(() => {
    if (forms.length === 0) return;
    const hasMissing = forms.some((f) => f.slug && !shortLinksByTarget[`/#f=${f.slug}`]);
    if (!hasMissing) return;
    let cancelled = false;
    dbService
      .ensureFormShortLinks(
        {
          eventForms: forms,
          includeHelpdesk: true,
        },
        isUniversalAdmin
      )
      .then((links) => {
        if (cancelled) return;
        const nextMap: Record<string, ShortLink> = {};
        links.forEach((l) => {
          if (l.active !== false) {
            nextMap[normalizeShortTargetUrl(l.targetUrl)] = l;
          }
        });
        setShortLinksByTarget(nextMap);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [forms, isUniversalAdmin, shortLinksByTarget]);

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

  const handleCopyLink = async (form: EventForm) => {
    const targetUrl = `/#f=${form.slug}`;
    const existing = shortLinksByTarget[targetUrl];
    let linkToCopy = existing ? formatShortUrl(existing.code) : `${window.location.origin}/#f=${form.slug}`;

    if (!existing) {
      try {
        const created = await dbService.getOrCreateShortLink(
          {
            targetUrl,
            title: `Event Form: ${form.title || form.slug}`,
            category: 'event_form',
            resourceId: form.id,
            ownerId: form.ownerId || ownerId,
          },
          isUniversalAdmin
        );
        setShortLinksByTarget((prev) => ({ ...prev, [targetUrl]: created }));
        linkToCopy = formatShortUrl(created.code);
      } catch {
        // fallback cleanly to canonical URL if offline
      }
    }

    try {
      await navigator.clipboard.writeText(linkToCopy);
      setCopiedSlug(form.slug);
      showToast(
        linkToCopy.includes('/s/')
          ? `Short link copied: ${linkToCopy}`
          : 'Public registration link copied to clipboard!',
        'success'
      );
      setTimeout(() => setCopiedSlug(null), 2000);
    } catch {
      showToast(`Link ready: ${linkToCopy}`, 'info');
    }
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
    <div className="space-y-6 text-[#E8E8E8]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#E8E8E8] tracking-tight">
            Event Forms
          </h1>
          <p className="text-xs sm:text-sm text-[#E8E8E8]/65 mt-1">
            {canManage
              ? isUniversalAdmin
                ? 'Create, customize, and share registration forms for events, church services, and conferences.'
                : 'Create, customize, and share registration forms for conferences, workshops, and events.'
              : 'Browse active event forms, copy registration links, and monitor delegate responses.'}
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-[#16231C] hover:bg-white/10 text-[#C0FD02] border border-[#C0FD02]/35 rounded-2xl text-xs font-bold transition active:scale-95 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Sync event-5917 Data</span>
              </button>
            )}
            <button
              onClick={onCreateNew}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-2xl text-xs font-extrabold shadow-sm transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Create New Form
            </button>
          </div>
        )}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-[#0F1B15] p-3 sm:p-4 rounded-3xl border border-white/10 shadow-xl flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#C0FD02]" />
          <input
            type="text"
            placeholder="Search by event title, location, or slug..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2 text-xs text-[#E8E8E8] bg-[#16231C] rounded-2xl border border-white/10 focus:border-[#C0FD02] focus:outline-none placeholder-[#E8E8E8]/40 font-medium"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
          {canManage && filteredForms.length > 0 && (
            <button
              onClick={() => handleToggleSelectAll(filteredForms.map((f) => f.id))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] border border-white/10 rounded-xl text-xs font-bold transition cursor-pointer shrink-0"
            >
              {filteredForms.length > 0 && selectedFormIds.length === filteredForms.length ? (
                <CheckSquare className="w-3.5 h-3.5 text-[#C0FD02]" />
              ) : (
                <Square className="w-3.5 h-3.5 text-[#E8E8E8]/45" />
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
                    ? 'bg-[#C0FD02] text-[#0A140F] font-extrabold'
                    : 'bg-[#16231C] hover:bg-white/10 text-[#E8E8E8]/75 border border-white/10'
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
        <div className="bg-[#0F1B15] text-[#E8E8E8] rounded-2xl p-3 px-4 flex flex-wrap items-center justify-between gap-3 shadow-xl border border-[#C0FD02]/40">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-[#C0FD02] text-[#0A140F] flex items-center justify-center font-black text-xs tabular-nums">
              {selectedFormIds.length}
            </span>
            <span className="text-xs font-bold">
              {selectedFormIds.length} form{selectedFormIds.length > 1 ? 's' : ''} selected
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleBatchPublish(false)}
              className="px-3 py-1.5 bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] border border-white/15 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5 text-[#C0FD02]" />
              <span>Unpublish Selected</span>
            </button>
            <button
              onClick={() => handleBatchPublish(true)}
              className="px-3 py-1.5 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] text-xs font-extrabold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Publish Selected</span>
            </button>
            <button
              onClick={() => setShowBatchDeleteModal(true)}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Selected</span>
            </button>
            <button
              onClick={() => setSelectedFormIds([])}
              className="text-[#C0FD02] hover:underline text-xs font-semibold px-2 py-1 cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Forms Grid */}
      {loading ? (
        <div className="py-16 text-center text-[#E8E8E8]/55 text-xs font-medium">
          Loading event forms...
        </div>
      ) : filteredForms.length === 0 ? (
        <div className="bg-[#0F1B15] rounded-3xl p-12 text-center border border-white/10 shadow-xl">
          <Layers className="w-12 h-12 text-[#C0FD02]/40 mx-auto mb-3" />
          <h3 className="text-base font-bold text-[#E8E8E8]">No forms found</h3>
          <p className="text-xs text-[#E8E8E8]/60 mt-1 max-w-sm mx-auto">
            {search
              ? 'Try adjusting your search criteria.'
              : 'The events directory is currently empty. Click below to create an event form.'}
          </p>
          {canManage && (
            <button
              onClick={onCreateNew}
              className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 bg-[#C0FD02] text-[#0A140F] rounded-2xl text-xs font-extrabold hover:brightness-95 transition cursor-pointer"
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
                className={`bg-[#0F1B15] rounded-3xl border transition overflow-hidden flex flex-col justify-between group ${
                  isSelected ? 'border-[#C0FD02] ring-2 ring-[#C0FD02]/30' : 'border-white/10 hover:border-[#C0FD02]/45 shadow-xl'
                }`}
              >
                <div>
                  <div className="h-40 relative overflow-hidden bg-[#16231C]">
                    {canManage && (
                      <div className="absolute top-3 left-3 z-20">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectForm(form.id)}
                          className="w-4 h-4 rounded accent-[#C0FD02] cursor-pointer"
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
                      <div className="w-full h-full flex items-center justify-center bg-[#16231C]">
                        <Sparkles className="w-8 h-8 text-[#C0FD02]" />
                      </div>
                    )}

                    <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#0F1B15] via-[#0F1B15]/60 to-transparent" />

                    <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
                      {canManage ? (
                        <div
                          className={`relative inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border cursor-pointer transition shadow-sm ${
                            form.status === 'published'
                              ? 'bg-[#C0FD02] text-black border-[#C0FD02]'
                              : form.status === 'draft'
                              ? 'bg-amber-300 text-black border-amber-400'
                              : form.status === 'closed'
                              ? 'bg-rose-300 text-black border-rose-400'
                              : 'bg-zinc-200 text-black border-zinc-300'
                          }`}
                          style={{ color: '#000000' }}
                          title="Change form status"
                        >
                          <span style={{ color: '#000000' }} className="text-black font-black leading-none">
                            {form.status === 'draft' ? 'Unpublished' : form.status}
                          </span>
                          <ChevronDown className="w-3 h-3 text-black shrink-0" style={{ color: '#000000' }} />
                          <select
                            aria-label="Change form status"
                            value={form.status}
                            onChange={(e) => handleChangeStatus(form, e.target.value as FormStatus)}
                            style={{ color: '#000000' }}
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                          >
                            <option value="published" className="text-black bg-white font-bold">Published</option>
                            <option value="draft" className="text-black bg-white font-bold">Unpublished (Draft)</option>
                            <option value="closed" className="text-black bg-white font-bold">Closed</option>
                            <option value="archived" className="text-black bg-white font-bold">Archived</option>
                          </select>
                        </div>
                      ) : (
                        <span
                          style={{ color: '#000000' }}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                            form.status === 'published'
                              ? 'bg-[#C0FD02] text-black border-[#C0FD02]'
                              : form.status === 'draft'
                              ? 'bg-amber-300 text-black border-amber-400'
                              : form.status === 'closed'
                              ? 'bg-rose-300 text-black border-rose-400'
                              : 'bg-zinc-200 text-black border-zinc-300'
                          }`}
                        >
                          {form.status === 'draft' ? 'Unpublished' : form.status}
                        </span>
                      )}

                      <span className="text-[10px] font-mono font-bold bg-[#0A140F]/85 text-[#E8E8E8] px-2 py-0.5 rounded-lg border border-white/15">
                        {shortLinksByTarget[`/#f=${form.slug}`]
                          ? `/s/${shortLinksByTarget[`/#f=${form.slug}`].code}`
                          : `/f/${form.slug}`}
                      </span>
                    </div>

                    <div className="absolute bottom-3 left-3 right-3 text-[#E8E8E8]">
                      <h3 className="font-black text-base line-clamp-1 leading-snug">
                        {form.title}
                      </h3>
                    </div>
                  </div>

                  <div className="p-5 space-y-3">
                    <p className="text-xs text-[#E8E8E8]/65 line-clamp-2 leading-relaxed">
                      {form.description}
                    </p>

                    <div className="space-y-1.5 text-xs text-[#E8E8E8]/80 font-medium pt-2 border-t border-white/10">
                      {form.eventDate && (
                        <div className="flex items-center gap-2">
                          <Calendar className="w-3.5 h-3.5 text-[#C0FD02] shrink-0" />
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
                          <MapPin className="w-3.5 h-3.5 text-[#C0FD02] shrink-0" />
                          <span className="truncate">{form.eventLocation}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="px-4 py-3.5 bg-[#0A140F]/60 border-t border-white/10 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => onEditForm(form.id)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-xl text-xs font-extrabold transition cursor-pointer shrink-0"
                      >
                        <Edit3 className="w-3.5 h-3.5 shrink-0" />
                        <span>Edit Form</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onViewResponses(form.id)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[36px] bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] border border-white/15 rounded-xl text-xs font-bold transition cursor-pointer shrink-0"
                    >
                      <Users className="w-3.5 h-3.5 text-[#C0FD02] shrink-0" />
                      <span>Responses</span>
                    </button>

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => handleTogglePublish(form)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[36px] text-xs font-bold rounded-xl transition cursor-pointer shrink-0 bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] border border-[#C0FD02]/30"
                      >
                        {form.status === 'published' ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5 text-[#C0FD02] shrink-0" />
                            <span>Unpublish</span>
                          </>
                        ) : (
                          <>
                            <Globe className="w-3.5 h-3.5 text-[#C0FD02] shrink-0" />
                            <span>Publish</span>
                          </>
                        )}
                      </button>
                    )}

                    {isUniversalAdmin && canManage && onSendReminder && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() =>
                            setReminderMenuFormId(reminderMenuFormId === form.id ? null : form.id)
                          }
                          className="inline-flex items-center gap-1 px-3 py-2 min-h-[36px] text-xs font-bold rounded-xl transition cursor-pointer bg-[#16231C] hover:bg-white/10 text-[#C0FD02] border border-[#C0FD02]/35 shrink-0"
                        >
                          <Bell className="w-3.5 h-3.5 shrink-0" />
                          <span>Remind</span>
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        </button>

                        {reminderMenuFormId === form.id && (
                          <div className="absolute left-0 sm:right-0 sm:left-auto bottom-full mb-2 w-56 bg-[#0F1B15] text-[#E8E8E8] rounded-2xl shadow-2xl border border-[#C0FD02]/35 p-2 z-30 space-y-1">
                            <div className="px-2 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#C0FD02]">
                              Dispatch Countdown Reminder
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setReminderMenuFormId(null);
                                onSendReminder(form.id, 'reminder_2days');
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold hover:bg-white/10 flex items-center gap-2 cursor-pointer transition"
                            >
                              <span className="text-[#C0FD02] font-bold">48h</span>
                              <div>
                                <div className="font-bold">2 Days to Go</div>
                                <div className="text-[10px] text-[#E8E8E8]/55">48h arrival &amp; pass check</div>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReminderMenuFormId(null);
                                onSendReminder(form.id, 'reminder_1day');
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold hover:bg-white/10 flex items-center gap-2 cursor-pointer transition"
                            >
                              <span className="text-[#C0FD02] font-bold">24h</span>
                              <div>
                                <div className="font-bold">1 Day to Go</div>
                                <div className="text-[10px] text-[#E8E8E8]/55">Tomorrow / doors open</div>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReminderMenuFormId(null);
                                onSendReminder(form.id, 'reminder_dday');
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold hover:bg-[#C0FD02]/15 flex items-center gap-2 cursor-pointer transition"
                            >
                              <span className="text-[#C0FD02] font-bold">NOW</span>
                              <div>
                                <div className="font-bold text-[#C0FD02]">D-Day (Today!)</div>
                                <div className="text-[10px] text-[#E8E8E8]/55">Live entry alert &amp; pass</div>
                              </div>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyLink(form)}
                        title={
                          shortLinksByTarget[`/#f=${form.slug}`]
                            ? `Copy Short Link (/s/${shortLinksByTarget[`/#f=${form.slug}`].code})`
                            : 'Generate & Copy Short Link'
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-[#E8E8E8] bg-[#16231C] border border-white/15 rounded-lg hover:bg-white/10 transition cursor-pointer"
                      >
                        {copiedSlug === form.slug ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#C0FD02] shrink-0" />
                            <span className="text-[#C0FD02] font-bold">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 shrink-0" />
                            <span>Short Link</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenPublicLink(form.slug)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-[#C0FD02] bg-[#16231C] border border-[#C0FD02]/35 rounded-lg hover:bg-[#C0FD02]/15 transition cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>Live</span>
                      </button>

                      {canManage && (
                        <button
                          type="button"
                          onClick={() => handleDuplicate(form.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-[#E8E8E8] bg-[#16231C] border border-white/15 rounded-lg hover:bg-white/10 transition cursor-pointer"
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
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] text-xs font-semibold text-red-400 hover:text-red-300 bg-[#16231C] hover:bg-red-500/15 border border-red-500/30 rounded-lg transition cursor-pointer shrink-0"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A140F]/85 backdrop-blur-md">
          <div className="bg-[#0F1B15] text-[#E8E8E8] rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#C0FD02]/35 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="text-lg font-black text-[#E8E8E8]">Delete Event Form?</h3>
              <p className="text-xs text-[#E8E8E8]/70 leading-relaxed">
                Are you sure you want to delete <strong className="text-[#C0FD02]">&ldquo;{formToDelete.title}&rdquo;</strong>? This will permanently remove the form from the database.
              </p>
            </div>

            <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#16231C] border border-white/10 text-xs text-[#E8E8E8] font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={deleteResponsesToo}
                onChange={(e) => setDeleteResponsesToo(e.target.checked)}
                className="mt-0.5 rounded accent-[#C0FD02]"
              />
              <div>
                <span className="font-bold text-[#E8E8E8]">Also delete all attendee responses</span>
                <p className="text-[11px] text-[#E8E8E8]/60 mt-0.5">
                  Purge all registration submissions associated with this event form.
                </p>
              </div>
            </label>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setFormToDelete(null)}
                className="flex-1 py-2.5 bg-[#16231C] hover:bg-white/10 border border-white/15 text-[#E8E8E8] rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteForm}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Yes, Delete Form
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Batch Deleting Multiple Forms */}
      {showBatchDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A140F]/85 backdrop-blur-md">
          <div className="bg-[#0F1B15] text-[#E8E8E8] rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#C0FD02]/35 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1.5">
              <h3 className="text-lg font-black text-[#E8E8E8]">Delete {selectedFormIds.length} Event Forms?</h3>
              <p className="text-xs text-[#E8E8E8]/70 leading-relaxed">
                Are you sure you want to delete <strong className="text-[#C0FD02]">{selectedFormIds.length} selected event forms</strong>? This will permanently remove them from the database.
              </p>
            </div>

            <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-[#16231C] border border-white/10 text-xs text-[#E8E8E8] font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={deleteResponsesToo}
                onChange={(e) => setDeleteResponsesToo(e.target.checked)}
                className="mt-0.5 rounded accent-[#C0FD02]"
              />
              <div>
                <span className="font-bold text-[#E8E8E8]">Also delete all attendee responses</span>
                <p className="text-[11px] text-[#E8E8E8]/60 mt-0.5">
                  Purge all registration submissions associated with the selected event forms.
                </p>
              </div>
            </label>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowBatchDeleteModal(false)}
                className="flex-1 py-2.5 bg-[#16231C] hover:bg-white/10 border border-white/15 text-[#E8E8E8] rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmBatchDelete}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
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
