import React, { useState, useEffect } from 'react';
import { EventForm, FormResponse, SiteSettings } from '../types';
import { dbService } from '../services/db';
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
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { DaysToEventCounter } from './DaysToEventCounter';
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

  const totalForms = forms.length;
  const publishedForms = forms.filter((f) => f.status === 'published').length;
  const draftForms = totalForms - publishedForms;
  const totalRegistrations = responses.length;
  const checkedInToday = responses.filter((r) => r.checkedIn).length;
  const attendanceRate =
    totalRegistrations > 0 ? Math.round((checkedInToday / totalRegistrations) * 100) : 0;
  const recentResponses = responses.slice(0, 5);
  const firstName = getFirstName();

  const handleCopyLink = (slug: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const link = `${window.location.origin}/#f=${slug}`;
    navigator.clipboard.writeText(link);
    showToast('Public link copied to clipboard!', 'success');
  };

  return (
    <div className="space-y-6 sm:space-y-7 pb-6">
      {/* Premium Obsidian Command Center Hero Card */}
      <div className="relative rounded-[28px] sm:rounded-[32px] p-6 sm:p-8 lg:p-10 bg-gradient-to-br from-[#0E130F] via-[#090D0A] to-[#0D1A0B] text-white overflow-hidden border border-white/10 shadow-2xl">
        {/* Ambient Glows & Curved Orbit Accent */}
        <div className="absolute -right-12 -top-12 w-72 h-72 bg-[#A3E635]/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute right-10 bottom-0 w-56 h-56 bg-[#A3E635]/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between gap-6">
          <div className="max-w-xl space-y-4">
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-black tracking-tight leading-[1.1] text-white">
              Welcome back,{' '}
              <span className="block sm:inline text-[#A3E635]">{firstName} 👋</span>
            </h1>

            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed max-w-md">
              Manage your events, track registrations and grow your audience with ease.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
              <button
                type="button"
                onClick={onCreateForm}
                className="inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-3 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] rounded-full text-xs sm:text-sm font-extrabold shadow-lg shadow-[#A3E635]/20 transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Create Event</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('checkin')}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-white/5 hover:bg-white/10 text-white rounded-full text-xs sm:text-sm font-bold border border-white/15 transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-4 h-4 text-[#A3E635]" />
                <span>Check-in Desk</span>
              </button>
            </div>
          </div>

          {/* Sleek 3D-Styled Calendar + Checkmark Artwork (Desktop & Tablet) */}
          <div className="hidden md:flex items-center justify-center relative w-56 h-44 shrink-0 select-none pointer-events-none">
            {/* Orbiting neon ring */}
            <svg
              viewBox="0 0 240 180"
              className="absolute inset-0 w-full h-full overflow-visible"
              aria-hidden="true"
            >
              <ellipse
                cx="120"
                cy="95"
                rx="105"
                ry="48"
                transform="rotate(-14 120 95)"
                fill="none"
                stroke="#A3E635"
                strokeOpacity="0.45"
                strokeWidth="2"
              />
            </svg>

            {/* Dark Obsidian Calendar Card */}
            <div className="relative w-36 h-36 rounded-3xl bg-gradient-to-b from-[#232924] to-[#0D110E] border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.8)] p-3.5 flex flex-col justify-between -rotate-6">
              {/* Calendar Top Rings */}
              <div className="flex justify-around -mt-6 px-3">
                <span className="w-2.5 h-5 rounded-full bg-gradient-to-b from-zinc-300 to-zinc-600 shadow" />
                <span className="w-2.5 h-5 rounded-full bg-gradient-to-b from-zinc-300 to-zinc-600 shadow" />
              </div>

              {/* Calendar Tiles Grid */}
              <div className="grid grid-cols-3 gap-2 pt-2">
                <span className="h-5 rounded-md bg-white/10" />
                <span className="h-5 rounded-md bg-[#A3E635]" />
                <span className="h-5 rounded-md bg-[#A3E635]/50" />
                <span className="h-5 rounded-md bg-[#A3E635]" />
                <span className="h-5 rounded-md bg-white/10" />
                <span className="h-5 rounded-md bg-white/10" />
                <span className="h-5 rounded-md bg-white/10" />
                <span className="h-5 rounded-md bg-[#A3E635]/70" />
                <span className="h-5 rounded-md bg-[#A3E635]" />
              </div>
            </div>

            {/* Glowing Lime Checkmark Badge */}
            <div className="absolute right-2 bottom-2 w-16 h-16 rounded-full bg-gradient-to-br from-[#B4F71E] to-[#65A30D] p-1 shadow-[0_0_25px_rgba(163,230,53,0.55)] flex items-center justify-center">
              <div className="w-full h-full rounded-full bg-[#0A0F0A] flex items-center justify-center border-2 border-[#A3E635]">
                <Check className="w-7 h-7 text-[#A3E635] stroke-[3]" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {!ownerId && responsesPermissionDenied && <OwnerDatabaseAuthCard compact />}

      {/* 4-Card KPI Stat Grid (2x2 on Mobile, 4 across on Desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Metric 1: Total Registrations */}
        <button
          type="button"
          onClick={() => onNavigateTab('responses')}
          className="text-left bg-[#0D110E] p-4 sm:p-5 rounded-3xl border border-white/10 hover:border-[#A3E635]/40 shadow-xl relative overflow-hidden group transition cursor-pointer"
        >
          {/* Decorative Sparkline Wave */}
          <svg
            viewBox="0 0 120 40"
            className="absolute right-0 bottom-5 w-28 h-10 opacity-30 group-hover:opacity-60 transition pointer-events-none"
            aria-hidden="true"
          >
            <path
              d="M0 32 Q 25 28, 45 18 T 90 20 T 120 8"
              fill="none"
              stroke="#A3E635"
              strokeWidth="2.5"
            />
          </svg>

          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-2xl bg-[#A3E635]/15 text-[#A3E635] border border-[#A3E635]/25 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <span className="w-7 h-7 rounded-full bg-white/5 group-hover:bg-[#A3E635]/20 text-[#A3E635] flex items-center justify-center transition">
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>

          <div className="text-2xl sm:text-3xl font-black text-white tracking-tight tabular-nums">
            {totalRegistrations}
          </div>
          <div className="text-xs font-semibold text-zinc-300 mt-0.5">Total Registrations</div>
          <div className="flex items-center gap-1 text-[11px] text-[#A3E635] font-bold mt-2">
            <TrendingUp className="w-3 h-3 shrink-0" />
            <span className="truncate">
              Across {totalForms} event{totalForms === 1 ? '' : 's'}
            </span>
          </div>
        </button>

        {/* Metric 2: Checked In */}
        <button
          type="button"
          onClick={() => onNavigateTab('checkin')}
          className="text-left bg-[#0D110E] p-4 sm:p-5 rounded-3xl border border-white/10 hover:border-[#A3E635]/40 shadow-xl relative overflow-hidden group transition cursor-pointer"
        >
          <svg
            viewBox="0 0 120 40"
            className="absolute right-0 bottom-5 w-28 h-10 opacity-30 group-hover:opacity-60 transition pointer-events-none"
            aria-hidden="true"
          >
            <path
              d="M0 28 Q 30 34, 55 16 T 95 22 T 120 12"
              fill="none"
              stroke="#A3E635"
              strokeWidth="2.5"
            />
          </svg>

          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-full bg-[#A3E635] text-[#050706] flex items-center justify-center shadow-sm">
              <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
            </div>
            <span className="w-7 h-7 rounded-full bg-white/5 group-hover:bg-[#A3E635]/20 text-[#A3E635] flex items-center justify-center transition">
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>

          <div className="text-2xl sm:text-3xl font-black text-white tracking-tight tabular-nums">
            {checkedInToday}
          </div>
          <div className="text-xs font-semibold text-zinc-300 mt-0.5">Checked In</div>
          <div className="flex items-center gap-1 text-[11px] text-[#A3E635] font-bold mt-2">
            <TrendingUp className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {totalRegistrations - checkedInToday} pending arrival
            </span>
          </div>
        </button>

        {/* Metric 3: Attendance Rate */}
        <button
          type="button"
          onClick={() => onNavigateTab('responses')}
          className="text-left bg-[#0D110E] p-4 sm:p-5 rounded-3xl border border-white/10 hover:border-[#A3E635]/40 shadow-xl relative overflow-hidden group transition cursor-pointer"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-full bg-[#A3E635] text-[#050706] flex items-center justify-center shadow-sm">
              <Percent className="w-4 h-4 stroke-[2.5]" />
            </div>
            <span className="w-7 h-7 rounded-full bg-white/5 group-hover:bg-[#A3E635]/20 text-[#A3E635] flex items-center justify-center transition">
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>

          <div className="text-2xl sm:text-3xl font-black text-white tracking-tight tabular-nums">
            {attendanceRate}%
          </div>
          <div className="text-xs font-semibold text-zinc-300 mt-0.5">Attendance Rate</div>
          <div className="w-full bg-white/10 h-1.5 rounded-full overflow-hidden mt-3">
            <div
              className="bg-[#A3E635] h-full rounded-full transition-all duration-700"
              style={{ width: `${Math.max(attendanceRate, 4)}%` }}
            />
          </div>
        </button>

        {/* Metric 4: Published Forms */}
        <button
          type="button"
          onClick={() => onNavigateTab('forms')}
          className="text-left bg-[#0D110E] p-4 sm:p-5 rounded-3xl border border-white/10 hover:border-[#A3E635]/40 shadow-xl relative overflow-hidden group transition cursor-pointer"
        >
          <svg
            viewBox="0 0 120 40"
            className="absolute right-0 bottom-5 w-28 h-10 opacity-30 group-hover:opacity-60 transition pointer-events-none"
            aria-hidden="true"
          >
            <path
              d="M0 30 Q 35 16, 65 24 T 120 10"
              fill="none"
              stroke="#A3E635"
              strokeWidth="2.5"
            />
          </svg>

          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 rounded-2xl bg-[#A3E635] text-[#050706] flex items-center justify-center shadow-sm">
              <FileText className="w-4 h-4 stroke-[2.5]" />
            </div>
            <span className="w-7 h-7 rounded-full bg-white/5 group-hover:bg-[#A3E635]/20 text-[#A3E635] flex items-center justify-center transition">
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>

          <div className="text-2xl sm:text-3xl font-black text-white tracking-tight tabular-nums">
            {publishedForms}
          </div>
          <div className="text-xs font-semibold text-zinc-300 mt-0.5">Published Forms</div>
          <div className="flex items-center gap-1 text-[11px] text-[#A3E635] font-bold mt-2">
            <TrendingUp className="w-3 h-3 shrink-0" />
            <span>{draftForms} draft</span>
          </div>
        </button>
      </div>

      {/* Active Registration Portals Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#A3E635]" />
            <h2 className="text-base sm:text-lg font-black text-white tracking-tight">
              Active Registration Portals
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('forms')}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#A3E635] hover:text-white transition cursor-pointer shrink-0"
          >
            <span>View All ({forms.length})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {forms.length === 0 ? (
          <div className="bg-[#0D110E] rounded-3xl border border-white/10 p-8 text-center space-y-3">
            <p className="text-sm font-bold text-white">No registration forms yet</p>
            <p className="text-xs text-zinc-400">
              Create your first event registration portal to start collecting attendees.
            </p>
            <button
              type="button"
              onClick={onCreateForm}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] rounded-full text-xs font-extrabold cursor-pointer transition"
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
                  className="bg-[#0D110E] rounded-3xl border border-white/10 hover:border-[#A3E635]/45 shadow-xl transition overflow-hidden cursor-pointer flex flex-row sm:flex-col group"
                >
                  {/* Cover Thumbnail: Left Split on Mobile, Top Banner on Tablet/Desktop */}
                  <div className="w-32 sm:w-full h-auto sm:h-40 relative overflow-hidden bg-black/60 shrink-0">
                    {f.coverImage ? (
                      <img
                        src={f.coverImage}
                        alt={f.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-500 opacity-90"
                      />
                    ) : (
                      <div
                        className="w-full h-full flex items-center justify-center text-white min-h-[120px]"
                        style={{ backgroundColor: f.themeColor || '#142210' }}
                      >
                        <Sparkles className="w-7 h-7 opacity-40 text-[#A3E635]" />
                      </div>
                    )}
                    <div className="hidden sm:block absolute inset-0 bg-gradient-to-t from-[#0D110E] via-black/30 to-transparent" />

                    {/* Status Badge */}
                    <span
                      className={`absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shadow ${
                        f.status === 'published'
                          ? 'bg-[#A3E635] text-[#050706]'
                          : 'bg-amber-400 text-[#050706]'
                      }`}
                    >
                      {f.status}
                    </span>

                    {/* Slug Badge (Desktop Top-Right) */}
                    <span className="hidden sm:inline-block absolute top-2.5 right-2.5 text-[10px] font-mono font-bold bg-black/75 backdrop-blur-md text-zinc-200 px-2.5 py-1 rounded-full border border-white/10">
                      /f/{f.slug}
                    </span>
                  </div>

                  {/* Card Body */}
                  <div className="flex-1 p-3.5 sm:p-5 flex flex-col justify-between gap-2.5 min-w-0">
                    <div className="space-y-1.5">
                      {/* Slug Pill on Mobile */}
                      <div className="flex sm:hidden justify-end">
                        <span className="text-[10px] font-mono font-bold bg-white/5 text-zinc-300 px-2 py-0.5 rounded-full border border-white/10 truncate max-w-full">
                          /f/{f.slug}
                        </span>
                      </div>

                      <h3 className="font-black text-sm sm:text-base text-white line-clamp-1 leading-snug">
                        {f.title}
                      </h3>

                      <p className="text-[11px] sm:text-xs text-zinc-400 line-clamp-2 leading-relaxed">
                        {f.description || 'Event registration portal and attendee pass delivery.'}
                      </p>

                      {isUniversalAdmin &&
                        f.eventDate &&
                        new Date(f.eventDate).getTime() > Date.now() && (
                          <div className="pt-1">
                            <DaysToEventCounter eventDate={f.eventDate} compact={true} />
                          </div>
                        )}
                    </div>

                    {/* Card Footer Stats + Actions */}
                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-white/10 text-[11px]">
                      <div className="flex items-center gap-2.5 text-zinc-400 font-medium min-w-0 truncate">
                        <span className="inline-flex items-center gap-1 text-zinc-200 font-bold tabular-nums shrink-0">
                          <Users className="w-3.5 h-3.5 text-zinc-400" />
                          {regCount}
                        </span>
                        <span className="hidden sm:inline text-zinc-600">|</span>
                        <span className="tabular-nums truncate">
                          {f.questions.length} questions
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => handleCopyLink(f.slug, e)}
                          title="Copy Public Link"
                          className="hidden sm:inline-flex w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white border border-white/10 items-center justify-center transition cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenPublicLink(f.slug);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-extrabold text-[#A3E635] hover:text-[#050706] bg-[#A3E635]/10 hover:bg-[#A3E635] border border-[#A3E635]/40 transition cursor-pointer whitespace-nowrap"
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

      {/* Bottom Split: What's New & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 sm:gap-6">
        {/* What's New Card (3 Columns on Desktop) */}
        <div className="lg:col-span-3 bg-[#0D110E] rounded-3xl p-5 sm:p-6 border border-white/10 shadow-xl space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm sm:text-base font-black text-white">
              <Megaphone className="w-4 h-4 text-[#A3E635]" />
              <span>What's New in {siteSettings.siteName}</span>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab('support')}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#A3E635] hover:text-white transition cursor-pointer shrink-0"
            >
              <span>View Updates</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-white/10">
            {updates.slice(0, 3).map((up, index) => (
              <div key={up.id || index} className="py-3.5 first:pt-1 last:pb-1 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#A3E635]/10 border border-[#A3E635]/25 text-[#A3E635] flex items-center justify-center shrink-0 mt-0.5">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-bold text-xs sm:text-sm text-white leading-snug">
                      {up.title}
                    </div>
                    <p className="text-[11px] sm:text-xs text-zinc-400 leading-relaxed line-clamp-2">
                      {up.description}
                    </p>
                  </div>
                </div>

                <span className="text-[10px] font-mono font-bold px-2.5 py-1 rounded-full bg-[#A3E635]/10 text-[#A3E635] border border-[#A3E635]/20 shrink-0">
                  {up.date}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Registrations Feed (2 Columns on Desktop) */}
        <div className="lg:col-span-2 bg-[#0D110E] rounded-3xl p-5 sm:p-6 border border-white/10 shadow-xl flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm sm:text-base font-black text-white">
                <Sparkles className="w-4 h-4 text-[#A3E635]" />
                <span>Live Activity</span>
              </div>

              <button
                type="button"
                onClick={() => onNavigateTab('responses')}
                className="text-xs font-bold text-[#A3E635] hover:text-white transition cursor-pointer"
              >
                All →
              </button>
            </div>

            {recentResponses.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                No recent registrations logged yet.
              </div>
            ) : (
              <div className="space-y-2">
                {recentResponses.map((r, idx) => (
                  <div
                    key={`${r.id}-${idx}`}
                    onClick={() => onViewResponses(r.formId)}
                    className="p-2.5 bg-black/40 hover:bg-white/5 rounded-2xl border border-white/10 hover:border-[#A3E635]/40 transition cursor-pointer flex items-center justify-between gap-2.5 group"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-[#A3E635]/15 text-[#A3E635] border border-[#A3E635]/30 flex items-center justify-center font-black text-xs shrink-0 group-hover:bg-[#A3E635] group-hover:text-[#050706] transition">
                        {getAttendeeName(r).charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-white truncate">
                          {getAttendeeName(r)}
                        </div>
                        <div className="text-[10px] text-zinc-400 truncate">{r.formTitle}</div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-[10px] font-bold text-[#A3E635] tabular-nums">
                        {r.reference}
                      </div>
                      <span
                        className={`inline-block text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded-md mt-0.5 ${
                          r.checkedIn
                            ? 'bg-[#A3E635] text-[#050706]'
                            : 'bg-zinc-800 text-zinc-300'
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
            className="w-full py-2.5 text-center text-xs font-extrabold text-[#050706] bg-[#A3E635] hover:bg-[#B4F71E] rounded-full transition cursor-pointer shadow-sm"
          >
            Manage All Attendee Records →
          </button>
        </div>
      </div>
    </div>
  );
};
