import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Link2,
  Plus,
  Copy,
  Check,
  ExternalLink,
  Trash2,
  Search,
  Sparkles,
  Edit3,
  PauseCircle,
  PlayCircle,
  BarChart3,
  RefreshCw,
  X,
  Save,
  Globe,
  MessageCircle,
  HelpCircle,
  Users,
  HeartHandshake,
  Layers,
} from 'lucide-react';
import {
  ShortLink,
  ShortLinkCategory,
  EventForm,
  VolunteerForm,
} from '../types';
import { dbService, formatShortUrl, normalizeShortTargetUrl } from '../services/db';
import { useToast } from '../context/ToastContext';

interface ShortLinksManagerProps {
  ownerId?: string;
  isUniversalAdmin?: boolean;
}

interface PlatformLinkOption {
  key: string;
  label: string;
  title: string;
  targetUrl: string;
  category: ShortLinkCategory;
  resourceId?: string;
  ownerId?: string;
}

const CATEGORY_META: Record<
  ShortLinkCategory,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  event_form: {
    label: 'Event Form',
    badgeClass: 'bg-[#C0FD02]/15 text-[#C0FD02] border-[#C0FD02]/30',
    icon: Layers,
  },
  child_registration: {
    label: 'Child / Family',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-400/30',
    icon: Users,
  },
  volunteer_form: {
    label: 'Volunteer Form',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
    icon: HeartHandshake,
  },
  whatsapp: {
    label: 'WhatsApp Invite',
    badgeClass: 'bg-[#25D366]/15 text-[#4ADE80] border-[#25D366]/35',
    icon: MessageCircle,
  },
  helpdesk: {
    label: 'Help Desk',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    icon: HelpCircle,
  },
  portal: {
    label: 'Attendee Portal',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-400/30',
    icon: Globe,
  },
  custom: {
    label: 'Custom URL',
    badgeClass: 'bg-white/10 text-[#E8E8E8] border-white/20',
    icon: Link2,
  },
};

export const ShortLinksManager: React.FC<ShortLinksManagerProps> = ({
  ownerId,
  isUniversalAdmin = false,
}) => {
  const { showToast } = useToast();
  const [links, setLinks] = useState<ShortLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingAll, setSyncingAll] = useState(false);

  // Platform resource suggestions
  const [platformOptions, setPlatformOptions] = useState<PlatformLinkOption[]>([]);

  // Creator form state
  const [sourceMode, setSourceMode] = useState<'platform' | 'custom'>('platform');
  const [selectedPlatformKey, setSelectedPlatformKey] = useState<string>('');
  const [targetUrlInput, setTargetUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [customAliasInput, setCustomAliasInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<ShortLinkCategory>('custom');
  const [resourceIdInput, setResourceIdInput] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);

  // Filter & Search state
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ShortLinkCategory>('all');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Inline Edit & Delete state
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTargetUrl, setEditTargetUrl] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);
  const [togglingCode, setTogglingCode] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [fetchedLinks, formsRes, volFormsRes] = await Promise.allSettled([
        dbService.getShortLinks(isUniversalAdmin ? undefined : ownerId, isUniversalAdmin),
        dbService.getForms(isUniversalAdmin ? undefined : ownerId),
        dbService.getVolunteerForms({ ownerId: isUniversalAdmin ? undefined : ownerId, isUniversalAdmin }),
      ]);

      if (fetchedLinks.status === 'fulfilled') {
        setLinks(fetchedLinks.value);
      }

      const opts: PlatformLinkOption[] = [];
      if (formsRes.status === 'fulfilled') {
        (formsRes.value as EventForm[]).forEach((f) => {
          if (!f?.id) return;
          const slug = f.slug || f.id;
          opts.push({
            key: `event_${f.id}`,
            label: `Event Form: ${f.title || slug} (/#f=${slug})`,
            title: `Event Form: ${f.title || slug}`,
            targetUrl: `/#f=${slug}`,
            category: 'event_form',
            resourceId: f.id,
            ownerId: f.ownerId,
          });
          opts.push({
            key: `hd_${f.id}`,
            label: `AI Help Desk: ${f.title || slug} (/#helpdesk=${slug})`,
            title: `Help Desk: ${f.title || slug}`,
            targetUrl: `/#helpdesk=${slug}`,
            category: 'helpdesk',
            resourceId: f.id,
            ownerId: f.ownerId,
          });
        });
      }

      if (volFormsRes.status === 'fulfilled') {
        (volFormsRes.value as VolunteerForm[]).forEach((vf) => {
          if (!vf?.id) return;
          const slug = vf.slug || vf.id;
          opts.push({
            key: `vol_${vf.id}`,
            label: `Volunteer Form: ${vf.title || slug} (/#v=${slug})`,
            title: `Volunteer: ${vf.title || slug}`,
            targetUrl: `/#v=${slug}`,
            category: 'volunteer_form',
            resourceId: vf.id,
            ownerId: vf.ownerId,
          });
          if (vf.whatsappLink && /^https?:\/\//i.test(vf.whatsappLink.trim())) {
            opts.push({
              key: `wa_${vf.id}`,
              label: `WhatsApp Group (${vf.title || slug})`,
              title: `WhatsApp Group: ${vf.title || slug}`,
              targetUrl: vf.whatsappLink.trim(),
              category: 'whatsapp',
              resourceId: vf.id,
              ownerId: vf.ownerId,
            });
          }
        });
      }

      opts.push({
        key: 'portal',
        label: 'Attendee Registration & Pass Portal (/#portal)',
        title: 'Attendee Registration & Pass Portal',
        targetUrl: '/#portal',
        category: 'portal',
        resourceId: 'portal',
        ownerId,
      });

      setPlatformOptions(opts);
    } catch (err: any) {
      showToast(err?.message || 'Unable to load short links.', 'error');
    } finally {
      setLoading(false);
    }
  }, [ownerId, isUniversalAdmin, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectPlatformOption = (key: string) => {
    setSelectedPlatformKey(key);
    const match = platformOptions.find((o) => o.key === key);
    if (match) {
      setTargetUrlInput(match.targetUrl);
      setTitleInput(match.title);
      setCategoryInput(match.category);
      setResourceIdInput(match.resourceId);
    }
  };

  const handleCreateShortLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawTarget = targetUrlInput.trim();
    if (!rawTarget) {
      showToast('Please select a platform link or enter a destination URL.', 'error');
      return;
    }

    setCreating(true);
    try {
      const selectedOpt = sourceMode === 'platform'
        ? platformOptions.find((o) => o.key === selectedPlatformKey)
        : undefined;

      const created = await dbService.getOrCreateShortLink(
        {
          targetUrl: rawTarget,
          title: titleInput.trim() || selectedOpt?.title || rawTarget.slice(0, 120),
          category: sourceMode === 'platform' ? categoryInput : 'custom',
          resourceId: sourceMode === 'platform' ? resourceIdInput : undefined,
          customCode: customAliasInput.trim() || undefined,
          forceNew: !customAliasInput.trim() && sourceMode === 'custom',
          ownerId: selectedOpt?.ownerId || ownerId,
        },
        isUniversalAdmin
      );

      setLinks((prev) => [created, ...prev.filter((item) => item.code !== created.code)]);
      const fullShort = formatShortUrl(created.code);
      navigator.clipboard?.writeText(fullShort).catch(() => {});
      setCopiedCode(created.code);
      setTimeout(() => setCopiedCode((curr) => (curr === created.code ? null : curr)), 2200);

      showToast(`Short link ready and copied: /s/${created.code}`, 'success');
      setCustomAliasInput('');
      if (sourceMode === 'custom') {
        setTargetUrlInput('');
        setTitleInput('');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to create short link.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleBulkSyncAll = async () => {
    setSyncingAll(true);
    try {
      const result = await dbService.bulkGenerateShortLinks(isUniversalAdmin);
      setLinks(result.links);
      if (result.createdCount > 0) {
        showToast(
          `Generated ${result.createdCount} new short link${result.createdCount === 1 ? '' : 's'} across your platform!`,
          'success'
        );
      } else {
        showToast('All of your forms, volunteer links, help desks, and portal already have active short links.', 'info');
      }
    } catch (err: any) {
      showToast(err?.message || 'Unable to generate short links for existing resources.', 'error');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleCopyShortUrl = (code: string) => {
    const shortUrl = formatShortUrl(code);
    navigator.clipboard.writeText(shortUrl);
    setCopiedCode(code);
    showToast(`Copied ${shortUrl}`, 'success');
    setTimeout(() => setCopiedCode((curr) => (curr === code ? null : curr)), 2000);
  };

  const handleToggleActive = async (link: ShortLink) => {
    setTogglingCode(link.code);
    try {
      const updated = await dbService.updateShortLink(
        link.code,
        { active: !link.active },
        isUniversalAdmin
      );
      setLinks((prev) => prev.map((item) => (item.code === updated.code ? updated : item)));
      showToast(
        updated.active ? `Activated /s/${updated.code}` : `Paused /s/${updated.code}`,
        'info'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to update short link status.', 'error');
    } finally {
      setTogglingCode(null);
    }
  };

  const startEditing = (link: ShortLink) => {
    setEditingCode(link.code);
    setEditTitle(link.title);
    setEditTargetUrl(link.targetUrl);
  };

  const handleSaveEdit = async (code: string) => {
    if (!editTitle.trim() || !editTargetUrl.trim()) {
      showToast('Title and destination URL are required.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const updated = await dbService.updateShortLink(
        code,
        {
          title: editTitle.trim(),
          targetUrl: normalizeShortTargetUrl(editTargetUrl.trim()),
        },
        isUniversalAdmin
      );
      setLinks((prev) => prev.map((item) => (item.code === updated.code ? updated : item)));
      setEditingCode(null);
      showToast(`Updated short link /s/${code}`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save changes.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteLink = async (code: string) => {
    try {
      await dbService.deleteShortLink(code, isUniversalAdmin);
      setLinks((prev) => prev.filter((item) => item.code !== code));
      setConfirmDeleteCode(null);
      showToast(`Deleted short link /s/${code}`, 'info');
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete short link.', 'error');
    }
  };

  const filteredLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return links.filter((link) => {
      if (categoryFilter !== 'all' && link.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        link.code.toLowerCase().includes(q) ||
        link.title.toLowerCase().includes(q) ||
        link.targetUrl.toLowerCase().includes(q)
      );
    });
  }, [links, search, categoryFilter]);

  const totalClicks = useMemo(
    () => links.reduce((sum, item) => sum + (Number(item.clicks) || 0), 0),
    [links]
  );
  const activeCount = useMemo(
    () => links.filter((item) => item.active !== false).length,
    [links]
  );

  const originPrefix =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/s/`
      : '/s/';

  return (
    <div className="space-y-6 pb-12 text-[#E8E8E8]">
      {/* Header Banner */}
      <div className="bg-[#0F1B15] rounded-[28px] p-6 sm:p-8 border border-white/10 shadow-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="text-[11px] font-black uppercase tracking-widest text-[#C0FD02] flex items-center gap-2">
            <Link2 className="w-3.5 h-3.5" />
            <span>Universal Link Shortener</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Short Links &amp; Click Tracking
          </h1>
          <p className="text-xs sm:text-sm text-[#E8E8E8]/70 max-w-2xl leading-relaxed">
            Create compact <span className="font-mono text-[#C0FD02]">/s/code</span> links for your event forms, volunteer portals, WhatsApp invites, help desks, or any external URL—with custom aliases and live click analytics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleBulkSyncAll}
            disabled={syncingAll}
            className="inline-flex items-center gap-2 px-5 py-3 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-2xl text-xs font-extrabold shadow-lg shadow-[#C0FD02]/15 transition cursor-pointer disabled:opacity-50"
          >
            {syncingAll ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>{syncingAll ? 'Generating...' : 'Shorten All Existing Links'}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#0F1B15] p-5 rounded-3xl border border-white/10 shadow-xl flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#E8E8E8]/55">
              Total Short Links
            </div>
            <div className="text-2xl sm:text-3xl font-black text-white mt-1 tabular-nums">
              {links.length}
            </div>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-[#C0FD02]/15 border border-[#C0FD02]/30 text-[#C0FD02] flex items-center justify-center">
            <Link2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-[#0F1B15] p-5 rounded-3xl border border-white/10 shadow-xl flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#E8E8E8]/55">
              Active Redirects
            </div>
            <div className="text-2xl sm:text-3xl font-black text-[#C0FD02] mt-1 tabular-nums">
              {activeCount}
            </div>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center">
            <PlayCircle className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-[#0F1B15] p-5 rounded-3xl border border-white/10 shadow-xl flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#E8E8E8]/55">
              Total Link Clicks
            </div>
            <div className="text-2xl sm:text-3xl font-black text-white mt-1 tabular-nums">
              {totalClicks}
            </div>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center">
            <BarChart3 className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Create Short Link Card */}
      <form
        onSubmit={handleCreateShortLink}
        className="bg-[#0F1B15] rounded-3xl p-5 sm:p-6 border border-white/10 shadow-xl space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <h2 className="text-base font-black text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#C0FD02]" />
              <span>Create a Short Link</span>
            </h2>
            <p className="text-xs text-[#E8E8E8]/60 mt-0.5">
              Shorten any Forgex event link, WhatsApp invite, or custom external URL.
            </p>
          </div>

          <div className="inline-flex bg-[#0A140F] p-1 rounded-xl border border-white/10 self-start">
            <button
              type="button"
              onClick={() => setSourceMode('platform')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                sourceMode === 'platform'
                  ? 'bg-[#C0FD02] text-[#0A140F]'
                  : 'text-[#E8E8E8]/70 hover:text-white'
              }`}
            >
              Platform Resource
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceMode('custom');
                setSelectedPlatformKey('');
                setCategoryInput('custom');
                setResourceIdInput(undefined);
                if (targetUrlInput.startsWith('/#')) {
                  setTargetUrlInput('');
                  setTitleInput('');
                }
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                sourceMode === 'custom'
                  ? 'bg-[#C0FD02] text-[#0A140F]'
                  : 'text-[#E8E8E8]/70 hover:text-white'
              }`}
            >
              Custom / External URL
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sourceMode === 'platform' ? (
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-[#E8E8E8]/80 mb-1.5">
                Choose Platform Link
              </label>
              <select
                value={selectedPlatformKey}
                onChange={(e) => handleSelectPlatformOption(e.target.value)}
                className="w-full px-4 py-2.5 bg-[#16231C] border border-white/15 rounded-xl text-xs font-semibold text-white focus:outline-none focus:border-[#C0FD02]"
              >
                <option value="">-- Select an Event Form, Volunteer Form, WhatsApp Group, or Help Desk --</option>
                {platformOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div>
            <label className="block text-xs font-bold text-[#E8E8E8]/80 mb-1.5">
              Destination URL <span className="text-[#C0FD02]">*</span>
            </label>
            <input
              type="text"
              value={targetUrlInput}
              onChange={(e) => setTargetUrlInput(e.target.value)}
              placeholder={
                sourceMode === 'platform'
                  ? '/#f=my-event or select above'
                  : 'https://example.com/resource or /#f=my-event'
              }
              required
              className="w-full px-4 py-2.5 bg-[#16231C] border border-white/15 rounded-xl text-xs font-mono text-white placeholder-white/35 focus:outline-none focus:border-[#C0FD02]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#E8E8E8]/80 mb-1.5">
              Link Label / Title
            </label>
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="e.g., Summit 2026 Registration"
              className="w-full px-4 py-2.5 bg-[#16231C] border border-white/15 rounded-xl text-xs text-white placeholder-white/35 focus:outline-none focus:border-[#C0FD02]"
            />
          </div>

          <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1">
              <label className="block text-xs font-bold text-[#E8E8E8]/80 mb-1.5">
                Custom Short Alias <span className="text-[#E8E8E8]/45 font-normal">(optional — leave blank for auto code)</span>
              </label>
              <div className="flex items-center bg-[#16231C] border border-white/15 rounded-xl overflow-hidden focus-within:border-[#C0FD02]">
                <span className="px-3 py-2.5 text-[11px] font-mono text-[#E8E8E8]/55 border-r border-white/10 truncate max-w-[200px]">
                  {originPrefix}
                </span>
                <input
                  type="text"
                  value={customAliasInput}
                  onChange={(e) =>
                    setCustomAliasInput(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))
                  }
                  placeholder="summit2026"
                  maxLength={40}
                  className="flex-1 px-3 py-2.5 bg-transparent text-xs font-mono text-[#C0FD02] placeholder-white/30 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="px-6 py-2.5 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-xl text-xs font-extrabold transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2 shrink-0 min-h-[40px]"
            >
              {creating ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Link2 className="w-4 h-4" />
              )}
              <span>{creating ? 'Shortening...' : 'Shorten & Copy Link'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Filter & Search Bar */}
      <div className="bg-[#0F1B15] p-3.5 sm:p-4 rounded-3xl border border-white/10 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#C0FD02]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by short code, label, or target URL..."
            className="w-full pl-10 pr-4 py-2 text-xs text-[#E8E8E8] bg-[#16231C] rounded-2xl border border-white/10 focus:border-[#C0FD02] focus:outline-none placeholder-[#E8E8E8]/40"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          {(
            [
              ['all', 'All'],
              ['event_form', 'Events'],
              ['child_registration', 'Family'],
              ['volunteer_form', 'Volunteers'],
              ['whatsapp', 'WhatsApp'],
              ['helpdesk', 'Help Desk'],
              ['portal', 'Portal'],
              ['custom', 'Custom'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setCategoryFilter(val)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                categoryFilter === val
                  ? 'bg-[#C0FD02] text-[#0A140F]'
                  : 'bg-[#16231C] hover:bg-white/10 text-[#E8E8E8]/75 border border-white/10'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Links List */}
      {loading ? (
        <div className="bg-[#0F1B15] rounded-3xl p-12 text-center border border-white/10 text-xs text-[#E8E8E8]/60">
          Loading short links...
        </div>
      ) : filteredLinks.length === 0 ? (
        <div className="bg-[#0F1B15] rounded-3xl p-12 text-center border border-white/10 shadow-xl space-y-3">
          <Link2 className="w-10 h-10 text-[#C0FD02]/50 mx-auto" />
          <h3 className="text-base font-black text-white">No short links yet</h3>
          <p className="text-xs text-[#E8E8E8]/65 max-w-md mx-auto leading-relaxed">
            Click &ldquo;Shorten All Existing Links&rdquo; above to automatically create compact <span className="font-mono text-[#C0FD02]">/s/code</span> URLs for all of your forms, WhatsApp invites, help desks, and attendee portal.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredLinks.map((link) => {
            const meta = CATEGORY_META[link.category] || CATEGORY_META.custom;
            const CategoryIcon = meta.icon;
            const fullShort = formatShortUrl(link.code);
            const isEditing = editingCode === link.code;

            return (
              <div
                key={link.code}
                className={`bg-[#0F1B15] rounded-2xl p-4 sm:p-5 border transition shadow-lg ${
                  link.active === false
                    ? 'border-white/10 opacity-75'
                    : 'border-white/10 hover:border-[#C0FD02]/40'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-bold text-[#C0FD02]">
                        Editing /s/{link.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingCode(null)}
                        className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[#E8E8E8] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        placeholder="Label"
                        className="px-3.5 py-2 bg-[#16231C] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                      />
                      <input
                        type="text"
                        value={editTargetUrl}
                        onChange={(e) => setEditTargetUrl(e.target.value)}
                        placeholder="Destination URL"
                        className="px-3.5 py-2 bg-[#16231C] border border-white/15 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#C0FD02]"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingCode(null)}
                        className="px-3.5 py-1.5 rounded-xl bg-[#16231C] border border-white/15 text-xs font-bold text-[#E8E8E8] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => void handleSaveEdit(link.code)}
                        className="px-4 py-1.5 rounded-xl bg-[#C0FD02] text-[#0A140F] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingEdit ? 'Saving...' : 'Save Changes'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="min-w-0 space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${meta.badgeClass}`}
                        >
                          <CategoryIcon className="w-3 h-3" />
                          <span>{meta.label}</span>
                        </span>

                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            link.active === false
                              ? 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                              : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                          }`}
                        >
                          {link.active === false ? 'Paused' : 'Active'}
                        </span>

                        <h3 className="font-bold text-sm text-white truncate">{link.title}</h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={fullShort}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-xs sm:text-sm font-bold text-[#C0FD02] hover:underline break-all"
                        >
                          {fullShort}
                        </a>
                      </div>

                      <div className="text-[11px] font-mono text-[#E8E8E8]/55 truncate">
                        Target: {link.targetUrl}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
                      <div className="px-3 py-1.5 rounded-xl bg-[#16231C] border border-white/10 text-center min-w-[78px]">
                        <div className="text-sm font-black text-white tabular-nums">
                          {Number(link.clicks) || 0}
                        </div>
                        <div className="text-[10px] text-[#E8E8E8]/55 font-semibold">
                          clicks
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleCopyShortUrl(link.code)}
                        className="px-3 py-2 rounded-xl bg-[#C0FD02] hover:brightness-95 text-[#0A140F] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedCode === link.code ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      <a
                        href={fullShort}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open & test redirect"
                        className="p-2 rounded-xl bg-[#16231C] hover:bg-white/10 border border-white/15 text-[#C0FD02] inline-flex items-center justify-center"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>

                      <button
                        type="button"
                        onClick={() => startEditing(link)}
                        title="Edit link"
                        className="p-2 rounded-xl bg-[#16231C] hover:bg-white/10 border border-white/15 text-[#E8E8E8] cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        disabled={togglingCode === link.code}
                        onClick={() => void handleToggleActive(link)}
                        title={link.active === false ? 'Resume link' : 'Pause link'}
                        className="p-2 rounded-xl bg-[#16231C] hover:bg-white/10 border border-white/15 text-[#E8E8E8] cursor-pointer disabled:opacity-50"
                      >
                        {link.active === false ? (
                          <PlayCircle className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <PauseCircle className="w-4 h-4 text-amber-300" />
                        )}
                      </button>

                      {confirmDeleteCode === link.code ? (
                        <div className="flex items-center gap-1 bg-rose-500/15 border border-rose-500/30 rounded-xl px-2 py-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteLink(link.code)}
                            className="text-[11px] font-black text-rose-300 hover:text-white px-1.5 py-0.5 cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCode(null)}
                            className="text-[11px] font-semibold text-[#E8E8E8]/70 hover:text-white px-1 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCode(link.code)}
                          title="Delete short link"
                          className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
