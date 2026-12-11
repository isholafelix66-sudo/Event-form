import React, { useState, useEffect } from 'react';
import { EventForm, FormResponse, SiteSettings, ShortLink } from '../types';
import { dbService, formatShortUrl, normalizeShortTargetUrl } from '../services/db';
import {
  FileText,
  Users,
  CheckCircle2,
  TrendingUp,
  Plus,
  ArrowRight,
  ExternalLink,
  QrCode,
  Sparkles,
  Copy,
  ChevronRight,
  Activity,
  Megaphone,
  Zap,
  Percent,
  Check,
  HeartHandshake,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { OwnerDatabaseAuthCard } from './OwnerDatabaseAuthCard';

interface DashboardOverviewProps {
  onCreateForm: () => void;
  onNavigateTab: (tab: string) => void;
  onOpenPublicLink: (slug: string) => void;
  onViewResponses: (formId: string) => void;
  siteSettings: SiteSettings;
  ownerId?: string;
  isUniversalAdmin?: boolean;
  userDisplayName?: string;
  userEmail?: string;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  onCreateForm,
  onNavigateTab,
  onOpenPublicLink,
  onViewResponses,
  siteSettings,
  ownerId,
  isUniversalAdmin = false,
  userDisplayName = '',
  userEmail = '',
}) => {
  const { showToast } = useToast();
  const [forms, setForms] = useState<EventForm[]>([]);
  const [responses, setResponses] = useState<FormResponse[]>([]);
  const [updates, setUpdates] = useState<any[]>([]);
  const [responsesPermissionDenied, setResponsesPermissionDenied] = useState(
    () => dbService.getResponsesPermissionDenied()
  );
  const [shortLinksByTarget, setShortLinksByTarget] = useState<Record<string, ShortLink>>({});

  const getFirstName = () => {
    const cleanName = userDisplayName.trim();
    if (cleanName) {
      return cleanName.split(/\s+/)[0];
    }
    const emailPrefix = userEmail.split('@')[0]?.trim();
    if (emailPrefix) {
      const cleaned = emailPrefix.replace(/[^a-zA-Z]/g, ' ').trim().split(/\s+/)[0];
      if (cleaned) {
        return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
      }
    }
    return siteSettings.siteName;
  };

  const getAttendeeName = (r: FormResponse) => {
    if (r.fullName && r.fullName !== 'Attendee') return r.fullName;
    const match = Object.entries(r.answers || {}).find(
      ([, v]) =>
        typeof v === 'string' &&
        v.length > 2 &&
        !v.includes('@') &&
        !v.startsWith('+') &&
        !/^\d+$/.test(v) &&
        v !== 'Yes' &&
        v !== 'No'
    );
    return (match?.[1] as string) || 'Attendee';
  };

  useEffect(() => {
    dbService.getPlatformUpdates().then((res) => setUpdates(res)).catch(() => {});
    dbService
      .getShortLinks(ownerId)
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
    const unsubForms = dbService.subscribeForms((f) => {
      setForms(f);
    }, ownerId);
    const unsubResponses = dbService.subscribeResponses(
      (r) => {
        setResponses(r);
      },
      undefined,
      ownerId
    );
    const unsubPerm = dbService.subscribeResponsesPermissionDenied((denied) => {
      setResponsesPermissionDenied(denied);
    });

    return () => {
      unsubForms();
      unsubResponses();
      unsubPerm();
    };
  }, [ownerId]);

  useEffect(() => {
    if (forms.length === 0) return;
    const isAdminScope = isUniversalAdmin || !ownerId;
    const hasMissing = forms.some((f) => f.slug && !shortLinksByTarget[`/#f=${f.slug}`]);
    if (!hasMissing) return;
    let cancelled = false;
    dbService
      .ensureFormShortLinks(
        {
          eventForms: forms,
          includeHelpdesk: true,
        },
        isAdminScope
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
  }, [forms, ownerId, isUniversalAdmin, shortLinksByTarget]);

  const totalForms = forms.length;
  const publishedForms = forms.filter((f) => f.status === 'published').length;
  const draftForms = totalForms - publishedForms;
  const totalRegistrations = responses.length;
  const checkedInToday = responses.filter((r) => r.checkedIn).length;
  const attendanceRate =
    totalRegistrations > 0 ? Math.round((checkedInToday / totalRegistrations) * 100) : 0;
  const recentResponses = responses.slice(0, 5);
  const firstName = getFirstName();

  const handleCopyLink = async (form: EventForm, e: React.MouseEvent) => {
    e.stopPropagation();
    const targetUrl = `/#f=${form.slug}`;
    const existing = shortLinksByTarget[targetUrl];
    let linkToCopy = existing ? formatShortUrl(existing.code) : `${window.location.origin}/#f=${form.slug}`;
    if (!existing) {
      try {
        const sl = await dbService.getOrCreateShortLink({
          targetUrl,
          title: `Event Form: ${form.title || form.slug}`,
          category: 'event_form',
          resourceId: form.id,
          ownerId: form.ownerId || ownerId,
        });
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
          : 'Public link copied to clipboard!',
        'success'
      );
    } catch {
      showToast(`Link ready: ${linkToCopy}`, 'info');
    }
  };

  return (
    <div className="space-y-6 sm:space-y-7 pb-6 text-[#E8E8E8]">
      {/* Hero Card */}
      <div className="relative rounded-[28px] sm:rounded-[32px] p-6 sm:p-8 lg:p-10 bg-gradient-to-br from-[#0F1B15] via-[#0A140F] to-[#132219] text-[#E8E8E8] overflow-hidden border border-white/10 shadow-2xl">
        <div className="absolute -right-12 -top-12 w-72 h-72 bg-[#C0FD02]/12 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute right-10 bottom-0 w-56 h-56 bg-[#C0FD02]/8 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between gap-6">
          <div className="max-w-xl space-y-4">
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-black tracking-tight leading-[1.1] text-[#E8E8E8]">
              Welcome back,{' '}
              <span className="block sm:inline text-[#C0FD02]">{firstName} 👋</span>
            </h1>

            <p className="text-xs sm:text-sm text-[#E8E8E8]/75 leading-relaxed max-w-md">
              Manage your events, track registrations and grow your audience with ease.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
              <button
                type="button"
                onClick={onCreateForm}
                className="inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-3 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-full text-xs sm:text-sm font-extrabold shadow-lg shadow-[#C0FD02]/15 transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Create Event</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('checkin')}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] rounded-full text-xs sm:text-sm font-bold border border-white/15 transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-4 h-4 text-[#C0FD02]" />
                <span>Check-in Desk</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('volunteers')}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] rounded-full text-xs sm:text-sm font-bold border border-white/15 transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <HeartHandshake className="w-4 h-4 text-[#C0FD02]" />
                <span>Volunteers</span>
              </button>
            </div>
          </div>

          {/* Floating Lime Calendar Artwork */}
          <div className="flex items-center justify-center relative w-28 h-28 sm:w-36 sm:h-36 md:w-52 md:h-44 shrink-0 select-none group">
            {/* Ambient Neon Lime Glow & Orbital Sweep */}
            <div className="absolute -inset-4 bg-radial from-[#C0FD02]/25 via-transparent to-transparent rounded-full blur-xl pointer-events-none" />
            <svg
              viewBox="0 0 240 180"
              className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
              aria-hidden="true"
            >
              <ellipse
                cx="120"
                cy="90"
                rx="105"
                ry="48"
                transform="rotate(-14 120 90)"
                fill="none"
                stroke="#C0FD02"
                strokeOpacity="0.55"
                strokeWidth="2.5"
                strokeDasharray="4 2"
              />
              <circle cx="215" cy="70" r="4" fill="#C0FD02" className="animate-pulse" />
            </svg>

            {/* Floating 3D Calendar Container */}
            <div className="relative w-24 h-24 sm:w-32 sm:h-32 md:w-36 md:h-36 rounded-2xl sm:rounded-3xl p-1 bg-gradient-to-b from-[#1E3326] via-[#102018] to-[#0A140F] border-2 border-[#C0FD02]/50 shadow-[0_0_35px_rgba(192,253,2,0.35)] -rotate-6 group-hover:rotate-0 transition-all duration-500 overflow-hidden flex items-center justify-center">
              {/* Ambient lime highlight */}
              <div className="absolute inset-0 bg-gradient-to-tr from-[#C0FD02]/20 via-transparent to-[#C0FD02]/10 pointer-events-none z-10" />

              {/* Floating Calendar Image */}
              <img
                src="/assets/aistudio/10822d9b32624052b2f45d8558e23d3d__1__c2fdd3c9.jpg"
                alt="Floating Calendar"
                className="w-full h-full object-cover rounded-xl sm:rounded-2xl transition-transform duration-500 group-hover:scale-105"
                loading="eager"
              />
            </div>

            {/* 3D Glowing Lime Checkmark Badge */}
            <div className="absolute -right-1 -bottom-1 sm:right-1 sm:bottom-1 md:right-2 md:bottom-2 w-10 h-10 sm:w-14 sm:h-14 md:w-16 md:h-16 rounded-full bg-[#C0FD02] p-0.5 sm:p-1 shadow-[0_0_25px_rgba(192,253,2,0.65)] flex items-center justify-center z-20">
              <div className="w-full h-full rounded-full bg-[#0A140F] flex items-center justify-center border-2 border-[#C0FD02]">
                <Check className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 text-[#C0FD02] stroke-[3]" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {!ownerId && responsesPermissionDenied && <OwnerDatabaseAuthCard compact />}



      {/* 4-Card KPI Stat Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('responses')}
          className="text-left bg-[#0F1B15] p-4 sm:p-5 rounded-3xl border border-white/10 hover:border-[#C0FD02]/45 shadow-xl relative overflow-hidden group transition cursor-pointer"
        >
          <svg
            viewBox="0 0 120 40"
            className="absolute right-0 bottom-5 w-28 h-10 opacity-30 group-hover:opacity-60 transition pointer-events-none"
            aria-hidden="true"
          >
            <path
              d="M0 32 Q 25 28, 45 18 T 90 20 T 120 8"
              fill="none"
              stroke="#C0FD02"
              strokeWidth="2.5"
            />
          </svg>

          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-2xl bg-[#C0FD02]/15 text-[#C0FD02] border border-[#C0FD02]/30 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <span className="w-7 h-7 rounded-full bg-white/5 group-hover:bg-[#C0FD02]/20 text-[#C0FD02] flex items-center justify-center transition">
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>

          <div className="text-2xl sm:text-3xl font-black text-[#E8E8E8] tracking-tight tabular-nums">
            {totalRegistrations}
          </div>
          <div className="text-xs font-semibold text-[#E8E8E8]/70 mt-0.5">Total Registrations</div>
          <div className="flex items-center gap-1 text-[11px] text-[#C0FD02] font-bold mt-2">
            <TrendingUp className="w-3 h-3 shrink-0" />
            <span className="truncate">
              Across {totalForms} event{totalForms === 1 ? '' : 's'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('checkin')}
          className="text-left bg-[#0F1B15] p-4 sm:p-5 rounded-3xl border border-white/10 hover:border-[#C0FD02]/45 shadow-xl relative overflow-hidden group transition cursor-pointer"
        >
          <svg
            viewBox="0 0 120 40"
            className="absolute right-0 bottom-5 w-28 h-10 opacity-30 group-hover:opacity-60 transition pointer-events-none"
            aria-hidden="true"
          >
            <path
              d="M0 28 Q 30 34, 55 16 T 95 22 T 120 12"
              fill="none"
              stroke="#C0FD02"
              strokeWidth="2.5"
            />
          </svg>

          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-full bg-[#C0FD02] text-[#0A140F] flex items-center justify-center shadow-sm">
              <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
            </div>
            <span className="w-7 h-7 rounded-full bg-white/5 group-hover:bg-[#C0FD02]/20 text-[#C0FD02] flex items-center justify-center transition">
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>

          <div className="text-2xl sm:text-3xl font-black text-[#E8E8E8] tracking-tight tabular-nums">
            {checkedInToday}
          </div>
          <div className="text-xs font-semibold text-[#E8E8E8]/70 mt-0.5">Checked In</div>
          <div className="flex items-center gap-1 text-[11px] text-[#C0FD02] font-bold mt-2">
            <TrendingUp className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {totalRegistrations - checkedInToday} pending arrival
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('responses')}
          className="text-left bg-[#0F1B15] p-4 sm:p-5 rounded-3xl border border-white/10 hover:border-[#C0FD02]/45 shadow-xl relative overflow-hidden group transition cursor-pointer"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-full bg-[#C0FD02] text-[#0A140F] flex items-center justify-center shadow-sm">
              <Percent className="w-4 h-4 stroke-[2.5]" />
            </div>
            <span className="w-7 h-7 rounded-full bg-white/5 group-hover:bg-[#C0FD02]/20 text-[#C0FD02] flex items-center justify-center transition">
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>

          <div className="text-2xl sm:text-3xl font-black text-[#E8E8E8] tracking-tight tabular-nums">
            {attendanceRate}%
          </div>
          <div className="text-xs font-semibold text-[#E8E8E8]/70 mt-0.5">Attendance Rate</div>
          <div className="w-full bg-white/10 h-1.5 rounded-full overflow-hidden mt-3">
            <div
              className="bg-[#C0FD02] h-full rounded-full transition-all duration-700"
              style={{ width: `${Math.max(attendanceRate, 4)}%` }}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('forms')}
          className="text-left bg-[#0F1B15] p-4 sm:p-5 rounded-3xl border border-white/10 hover:border-[#C0FD02]/45 shadow-xl relative overflow-hidden group transition cursor-pointer"
        >
          <svg
            viewBox="0 0 120 40"
            className="absolute right-0 bottom-5 w-28 h-10 opacity-30 group-hover:opacity-60 transition pointer-events-none"
            aria-hidden="true"
          >
            <path
              d="M0 30 Q 35 16, 65 24 T 120 10"
              fill="none"
              stroke="#C0FD02"
              strokeWidth="2.5"
            />
          </svg>

          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-2xl bg-[#C0FD02] text-[#0A140F] flex items-center justify-center shadow-sm">
              <FileText className="w-4 h-4 stroke-[2.5]" />
            </div>
            <span className="w-7 h-7 rounded-full bg-white/5 group-hover:bg-[#C0FD02]/20 text-[#C0FD02] flex items-center justify-center transition">
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>

          <div className="text-2xl sm:text-3xl font-black text-[#E8E8E8] tracking-tight tabular-nums">
            {publishedForms}
          </div>
          <div className="text-xs font-semibold text-[#E8E8E8]/70 mt-0.5">Published Forms</div>
          <div className="flex items-center gap-1 text-[11px] text-[#C0FD02] font-bold mt-2">
            <TrendingUp className="w-3 h-3 shrink-0" />
            <span>{draftForms} draft</span>
          </div>
        </button>
      </div>

      {/* Active Registration Portals */}
      <div className="space-y-4">
        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#C0FD02]" />
            <h2 className="text-base sm:text-lg font-black text-[#E8E8E8] tracking-tight">
              Active Registration Portals
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('forms')}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#C0FD02] hover:text-[#E8E8E8] transition cursor-pointer shrink-0"
          >
            <span>View All ({forms.length})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {forms.length === 0 ? (
          <div className="bg-[#0F1B15] rounded-3xl border border-white/10 p-8 text-center space-y-3">
            <p className="text-sm font-bold text-[#E8E8E8]">No registration forms yet</p>
            <p className="text-xs text-[#E8E8E8]/60">
              Create your first event registration portal to start collecting attendees.
            </p>
            <button
              type="button"
              onClick={onCreateForm}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-full text-xs font-extrabold cursor-pointer transition"
            >
              <Plus className="w-4 h-4" />
              Create Event Form
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {forms.slice(0, 4).map((f) => {
              const regCount = responses.filter((r) => r.formId === f.id).length;
              return (
                <div
                  key={f.id}
                  onClick={() => onViewResponses(f.id)}
                  className="bg-[#0F1B15] rounded-3xl border border-white/10 hover:border-[#C0FD02]/45 shadow-xl transition overflow-hidden cursor-pointer flex flex-row sm:flex-col group"
                >
                  <div className="w-32 sm:w-full h-auto sm:h-40 relative overflow-hidden bg-[#16231C] shrink-0">
                    {f.coverImage ? (
                      <img
                        src={f.coverImage}
                        alt={f.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-500"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-[#16231C] min-h-[120px]">
                        <Sparkles className="w-7 h-7 text-[#C0FD02]" />
                      </div>
                    )}
                    <div className="hidden sm:block absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#0F1B15] to-transparent" />

                    <span
                      className={`absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shadow ${
                        f.status === 'published'
                          ? 'bg-[#C0FD02] text-[#0A140F]'
                          : 'bg-[#0A140F]/90 text-[#E8E8E8] border border-white/20'
                      }`}
                    >
                      {f.status}
                    </span>

                    <span className="hidden sm:inline-block absolute top-2.5 right-2.5 text-[10px] font-mono font-bold bg-[#0A140F]/85 text-[#C0FD02] px-2.5 py-1 rounded-full border border-[#C0FD02]/30">
                      {shortLinksByTarget[`/#f=${f.slug}`]
                        ? `/s/${shortLinksByTarget[`/#f=${f.slug}`].code}`
                        : `/f/${f.slug}`}
                    </span>
                  </div>

                  <div className="flex-1 p-3.5 sm:p-5 flex flex-col justify-between gap-2.5 min-w-0">
                    <div className="space-y-1.5">
                      <div className="flex sm:hidden justify-end">
                        <span className="text-[10px] font-mono font-bold bg-[#16231C] text-[#C0FD02] px-2 py-0.5 rounded-full border border-[#C0FD02]/30 truncate max-w-full">
                          {shortLinksByTarget[`/#f=${f.slug}`]
                            ? `/s/${shortLinksByTarget[`/#f=${f.slug}`].code}`
                            : `/f/${f.slug}`}
                        </span>
                      </div>

                      <h3 className="font-black text-sm sm:text-base text-[#E8E8E8] line-clamp-1 leading-snug">
                        {f.title}
                      </h3>

                      <p className="text-[11px] sm:text-xs text-[#E8E8E8]/65 line-clamp-2 leading-relaxed">
                        {f.description || 'Event registration portal and attendee pass delivery.'}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-white/10 text-[11px]">
                      <div className="flex items-center gap-2.5 text-[#E8E8E8]/60 font-medium min-w-0 truncate">
                        <span className="inline-flex items-center gap-1 text-[#E8E8E8] font-bold tabular-nums shrink-0">
                          <Users className="w-3.5 h-3.5 text-[#C0FD02]" />
                          {regCount}
                        </span>
                        <span className="hidden sm:inline text-white/20">|</span>
                        <span className="tabular-nums truncate">
                          {(f.questions || []).length} questions
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => void handleCopyLink(f, e)}
                          title="Copy Short Link"
                          className="hidden sm:inline-flex w-8 h-8 rounded-full bg-[#16231C] hover:bg-white/10 text-[#E8E8E8] border border-white/10 items-center justify-center transition cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenPublicLink(f.slug);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-extrabold text-[#C0FD02] hover:text-[#0A140F] bg-[#C0FD02]/10 hover:bg-[#C0FD02] border border-[#C0FD02]/40 transition cursor-pointer whitespace-nowrap"
                        >
                          <span>Open Form</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Split */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 sm:gap-6">
        <div className="lg:col-span-3 bg-[#0F1B15] rounded-3xl p-5 sm:p-6 border border-white/10 shadow-xl space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm sm:text-base font-black text-[#E8E8E8]">
              <Megaphone className="w-4 h-4 text-[#C0FD02]" />
              <span>What&apos;s New in {siteSettings.siteName}</span>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab('support')}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#C0FD02] hover:text-[#E8E8E8] transition cursor-pointer shrink-0"
            >
              <span>View Updates</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-white/10">
            {updates.slice(0, 3).map((up, index) => (
              <div key={up.id || index} className="py-3.5 first:pt-1 last:pb-1 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#C0FD02]/10 border border-[#C0FD02]/25 text-[#C0FD02] flex items-center justify-center shrink-0 mt-0.5">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-bold text-xs sm:text-sm text-[#E8E8E8] leading-snug">
                      {up.title}
                    </div>
                    <p className="text-[11px] sm:text-xs text-[#E8E8E8]/60 leading-relaxed line-clamp-2">
                      {up.description}
                    </p>
                  </div>
                </div>

                <span className="text-[10px] font-mono font-bold px-2.5 py-1 rounded-full bg-[#C0FD02]/10 text-[#C0FD02] border border-[#C0FD02]/25 shrink-0">
                  {up.date}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-2 bg-[#0F1B15] rounded-3xl p-5 sm:p-6 border border-white/10 shadow-xl flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm sm:text-base font-black text-[#E8E8E8]">
                <Sparkles className="w-4 h-4 text-[#C0FD02]" />
                <span>Live Activity</span>
              </div>

              <button
                type="button"
                onClick={() => onNavigateTab('responses')}
                className="text-xs font-bold text-[#C0FD02] hover:text-[#E8E8E8] transition cursor-pointer"
              >
                All →
              </button>
            </div>

            {recentResponses.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#E8E8E8]/50">
                No recent registrations logged yet.
              </div>
            ) : (
              <div className="space-y-2">
                {recentResponses.map((r, idx) => (
                  <div
                    key={`${r.id}-${idx}`}
                    onClick={() => onViewResponses(r.formId)}
                    className="p-2.5 bg-[#16231C] hover:bg-white/10 rounded-2xl border border-white/10 hover:border-[#C0FD02]/40 transition cursor-pointer flex items-center justify-between gap-2.5 group"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-[#C0FD02]/15 text-[#C0FD02] border border-[#C0FD02]/30 flex items-center justify-center font-black text-xs shrink-0 group-hover:bg-[#C0FD02] group-hover:text-[#0A140F] transition">
                        {getAttendeeName(r).charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-[#E8E8E8] truncate">
                          {getAttendeeName(r)}
                        </div>
                        <div className="text-[10px] text-[#E8E8E8]/60 truncate">{r.formTitle}</div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-[10px] font-bold text-[#C0FD02] tabular-nums">
                        {r.reference}
                      </div>
                      <span
                        className={`inline-block text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded-md mt-0.5 ${
                          r.checkedIn
                            ? 'bg-[#C0FD02] text-[#0A140F]'
                            : 'bg-[#0A140F] text-[#E8E8E8]/80 border border-white/15'
                        }`}
                      >
                        {r.checkedIn ? 'Checked In' : 'Confirmed'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('responses')}
            className="w-full py-2.5 text-center text-xs font-extrabold text-[#0A140F] bg-[#C0FD02] hover:brightness-95 rounded-full transition cursor-pointer shadow-sm"
          >
            Manage All Attendee Records →
          </button>
        </div>
      </div>
    </div>
  );
};
