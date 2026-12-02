import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  ArrowDown,
  ShieldCheck,
  Mail,
  QrCode,
  Layers,
  Lock,
  ExternalLink,
  Check,
  KeyRound,
  UserPlus,
  Sparkles,
  X,
  Menu,
  FileText,
  LifeBuoy,
  Send,
  MessageSquare,
  AlertCircle,
} from 'lucide-react';
import { WalkthroughVideoPlayer } from './WalkthroughVideoPlayer';
import { dbService } from '../services/db';
import { useToast } from '../context/ToastContext';
import dashboardPreviewImg from '../assets/images/homepage_dashboard_preview_1796197018965.jpg';

interface HomePageProps {
  onSignIn: () => void;
  onCreateAccount: () => void;
  onOpenPortal: () => void;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

const CAPABILITIES = [
  {
    num: '01.',
    span: 'lg:col-span-7',
    icon: Layers,
    title: 'Dynamic Form Builder & Public Registration Links',
    summary:
      'Design tailored event forms with custom fields, venue metadata, accent branding, and instant /f/slug public URLs that attendees submit with zero account login required.',
    meta: 'Public Registration · Auto Pass Codes · Zero Attendee Friction',
  },
  {
    num: '02.',
    span: 'lg:col-span-5',
    icon: Mail,
    title: 'Private AES-256 SMTP Vault & Event Templates',
    summary:
      'Connect your own Gmail App Password in Account Settings. Send branded confirmations, 2-day reminders, 1-day alerts, and D-Day check-in notices directly from your inbox.',
    meta: 'Encrypted Credentials · Event-Specific Copy',
  },
  {
    num: '03.',
    span: 'lg:col-span-5',
    icon: QrCode,
    title: 'Live QR Check-In Desk & Attendee Pass Portal',
    summary:
      'Verify registrant passes (EVT-2026-XXXX) at the venue door with live attendance counters, CSV/print exports, and a dedicated self-service Attendee Portal.',
    meta: 'Instant Verification · Door Scanner Ready',
  },
  {
    num: '04.',
    span: 'lg:col-span-7',
    icon: Lock,
    title: 'Isolated Multi-User Workspaces & Personal PIN Lock',
    summary:
      'Every creator receives a strictly private dashboard partitioned by user account. Protect sensitive guest lists anytime with a SHA-256 security PIN and inactivity auto-lock timer.',
    meta: 'SHA-256 PIN Lock · Custom Idle Timeout · Tenant Isolation',
  },
];

const GOOGLE_SMTP_STEPS = [
  {
    step: '01',
    title: 'Open your Google Account',
    detail:
      'Visit myaccount.google.com while signed into the Gmail address you want guests to receive emails from.',
  },
  {
    step: '02',
    title: 'Enable 2-Step Verification',
    detail:
      'Select Security in the left navigation, open "How you sign in to Google", and ensure 2-Step Verification is active.',
  },
  {
    step: '03',
    title: 'Generate an App Password',
    detail:
      'Search "App passwords" at the top of Google Security, enter "EventForm" as the app name, and click Create to copy your 16-character code.',
  },
  {
    step: '04',
    title: 'Save in Account Settings',
    detail:
      'Inside your EventForm dashboard, open Settings → Email SMTP, enter smtp.gmail.com, port 587, your Gmail, and the 16-character App Password.',
  },
];

export const HomePage: React.FC<HomePageProps> = ({
  onSignIn,
  onCreateAccount,
  onOpenPortal,
}) => {
  const { showToast } = useToast();
  const [activeModal, setActiveModal] = useState<'terms' | 'privacy' | 'support' | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Public Support Inquiry State
  const [supportName, setSupportName] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportCategory, setSupportCategory] = useState<'smtp_email' | 'form_builder' | 'account_security' | 'checkin_passes' | 'bug_other'>('bug_other');
  const [supportPriority, setSupportPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDescription, setSupportDescription] = useState('');
  const [supportSubmitting, setSupportSubmitting] = useState(false);

  useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash.toLowerCase();
      if (hash === '#terms') setActiveModal('terms');
      else if (hash === '#privacy') setActiveModal('privacy');
      else if (hash === '#support') setActiveModal('support');
    };
    handleHash();
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  const handlePublicSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportEmail.trim() || !supportSubject.trim() || !supportDescription.trim()) {
      showToast('Please provide your email, subject, and issue description.', 'error');
      return;
    }
    setSupportSubmitting(true);
    try {
      const ticket = {
        id: `ticket-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        ownerId: 'public-visitor',
        ownerEmail: supportEmail.trim(),
        ownerName: supportName.trim() || supportEmail.trim().split('@')[0],
        subject: supportSubject.trim(),
        category: supportCategory,
        priority: supportPriority,
        description: supportDescription.trim(),
        status: 'open',
        createdAt: new Date().toISOString(),
      };
      await dbService.savePlatformSupportTicket(ticket);
      setSupportSubject('');
      setSupportDescription('');
      setActiveModal(null);
      showToast('Support ticket dispatched! The platform support team has received your request and will review it.', 'success');
    } catch {
      showToast('Failed to submit ticket. Please check connection.', 'error');
    } finally {
      setSupportSubmitting(false);
    }
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col relative overflow-x-hidden font-sans selection:bg-indigo-500 selection:text-white">
      {/* Subtle Architectural Lighting & Hairline Grid */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(79,70,229,0.16),_transparent_58%),radial-gradient(ellipse_at_bottom_right,_rgba(14,165,233,0.1),_transparent_50%)] pointer-events-none" />
      <div className="absolute inset-0 bg-[linear-gradient(to_right,_rgba(148,163,184,0.035)_1px,_transparent_1px),linear-gradient(to_bottom,_rgba(148,163,184,0.035)_1px,_transparent_1px)] bg-[size:52px_52px] pointer-events-none" />

      {/* Classical Top Navigation Bar (Video Guide, Attendee Portal, Support, Sign In, Sign Up) */}
      <motion.header
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
        className="sticky top-0 z-40 w-full backdrop-blur-xl bg-[#070B14]/85 border-b border-slate-800/80"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="font-extrabold text-lg sm:text-xl tracking-tight text-white whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <span className="w-7 h-7 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 text-xs font-black">
              E
            </span>
            <span>EventForm</span>
          </a>

          {/* Zone 2: Desktop Navigation (Video Guide, Attendee Portal, Support) */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-xs font-semibold text-slate-300"
          >
            <button
              type="button"
              onClick={() => scrollToSection('walkthrough-video')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Video Guide
            </button>
            <button
              type="button"
              onClick={onOpenPortal}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Attendee Portal
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveModal('support');
                window.location.hash = 'support';
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1 text-indigo-300 hover:text-indigo-200"
            >
              <LifeBuoy className="w-3.5 h-3.5 text-indigo-400" />
              <span>Support</span>
            </button>
          </nav>

          {/* Zone 3: Desktop CTA Actions */}
          <div className="hidden sm:flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onSignIn}
              className="min-h-[38px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-200 hover:text-white hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
            <motion.button
              type="button"
              onClick={onCreateAccount}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.15 }}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold shadow-lg shadow-indigo-600/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <span>Create Account</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </motion.button>
          </div>

          {/* Mobile Right Controls: Sign In + Hamburger Toggle */}
          <div className="flex sm:hidden items-center gap-2">
            <button
              type="button"
              onClick={onSignIn}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-200 hover:text-white transition cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle mobile navigation menu"
              className="min-h-[36px] min-w-[36px] p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4 text-white" /> : <Menu className="w-4 h-4 text-white" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Drawer Menu */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="sm:hidden border-t border-slate-800/80 bg-[#070B14] px-4 py-4 space-y-3"
            >
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    scrollToSection('walkthrough-video');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full text-left py-2.5 px-3 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-900 transition cursor-pointer"
                >
                  Video Guide
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenPortal();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full text-left py-2.5 px-3 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-900 transition cursor-pointer"
                >
                  Attendee Portal & Passes
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal('support');
                    window.location.hash = 'support';
                    setMobileMenuOpen(false);
                  }}
                  className="w-full text-left py-2.5 px-3 rounded-xl text-sm font-medium text-indigo-400 hover:text-indigo-300 hover:bg-indigo-950/30 transition cursor-pointer flex items-center gap-2"
                >
                  <LifeBuoy className="w-4 h-4 text-indigo-400" />
                  <span>Support Desk</span>
                </button>
              </div>

              <div className="pt-2 border-t border-slate-800/80 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    onCreateAccount();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-md shadow-indigo-600/30 transition text-center cursor-pointer flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Create Free Account</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.header>

      {/* Main Content */}
      <main id="top" className="relative z-10 flex-1">
        {/* Classical Hero Section */}
        <section className="max-w-6xl mx-auto px-4 sm:px-8 pt-12 pb-12 sm:pt-20 sm:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            {/* Left Column: Homepage Content */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
              className="lg:col-span-7 space-y-6"
            >
              <p className="text-[11px] sm:text-xs font-bold uppercase tracking-[0.22em] text-indigo-400">
                EventForm · Powered by Forgex Network
              </p>

              <h1 className="text-[clamp(2rem,5vw,3.75rem)] font-extrabold tracking-tight leading-[1.07] text-white text-balance">
                Event registration, digital passes, and private email delivery—in one classical workspace.
              </h1>

              <p className="text-sm sm:text-base text-slate-400 leading-relaxed">
                Launch public event forms in minutes, verify attendees with instant QR passes, and deliver reminders directly from your own Google SMTP credentials—kept strictly isolated per organizer.
              </p>

              {/* Primary CTA Cluster */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2">
                <motion.button
                  type="button"
                  onClick={onCreateAccount}
                  whileHover={{ y: -1.5 }}
                  whileTap={{ scale: 0.985 }}
                  transition={{ duration: 0.15 }}
                  className="min-h-[48px] px-6 py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold shadow-xl shadow-indigo-600/30 transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>Create Free Account</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </motion.button>

                <motion.button
                  type="button"
                  onClick={onSignIn}
                  whileHover={{ y: -1.5 }}
                  whileTap={{ scale: 0.985 }}
                  transition={{ duration: 0.15 }}
                  className="min-h-[48px] px-6 py-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-100 text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <span>Sign In to Workspace</span>
                </motion.button>

                <button
                  type="button"
                  onClick={() => scrollToSection('walkthrough-video')}
                  className="min-h-[48px] px-4 py-3 text-xs sm:text-sm font-semibold text-indigo-300 hover:text-indigo-200 transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>Watch Full Walkthrough</span>
                  <ArrowDown className="w-4 h-4 shrink-0" />
                </button>
              </div>

              {/* Quiet Unboxed Editorial Proof Strip */}
              <div className="pt-4 border-t border-slate-800/70 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400 font-medium">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  Isolated Per-Organizer Data
                </span>
                <span className="text-slate-700">·</span>
                <span>Zero Attendee Account Required</span>
                <span className="text-slate-700">·</span>
                <span>AES-256 Encrypted Gmail SMTP</span>
                <span className="text-slate-700">·</span>
                <button
                  type="button"
                  onClick={onOpenPortal}
                  className="text-indigo-300 hover:text-indigo-200 underline underline-offset-4 cursor-pointer"
                >
                  Lookup Attendee Pass →
                </button>
              </div>
            </motion.div>

            {/* Right Column: Floating Interactive Form Preview (Desktop Only) */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6, delay: 0.2, ease: EASE_OUT_EXPO }}
              className="hidden lg:flex lg:col-span-5 flex-col bg-slate-900/90 border border-slate-700/80 rounded-3xl p-6 shadow-2xl shadow-indigo-950/40 relative backdrop-blur-xl space-y-4"
            >
              <div className="absolute -top-3 right-6 px-3 py-1 rounded-full bg-indigo-600 text-white text-[10px] font-extrabold uppercase tracking-widest shadow-md">
                Live Form Preview
              </div>

              <div className="space-y-1 pt-1">
                <div className="text-xs font-bold text-indigo-400 uppercase tracking-wider">Public Registration Demo</div>
                <h3 className="text-lg font-extrabold text-white">Annual Tech Summit 2026</h3>
                <p className="text-xs text-slate-400">Attendees register instantly with zero account login required.</p>
              </div>

              <div className="space-y-3 pt-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                    Your Full Name <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Jordan Lee"
                    readOnly
                    value="Jordan Lee (Sample)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 text-xs cursor-default"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                    Email Address <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="email"
                    placeholder="jordan@company.com"
                    readOnly
                    value="jordan@company.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 text-xs cursor-default"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                    Ticket Category
                  </label>
                  <div className="px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-emerald-400 font-semibold flex items-center justify-between">
                    <span>VIP Keynote Attendee Pass</span>
                    <span className="font-mono text-white">Free</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => showToast('Sample pass generated: EVT-2026-9A2F. Ready to launch your own forms!', 'success')}
                  className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2 cursor-pointer mt-2"
                >
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span>Test Pass Generation & QR Code</span>
                </button>
              </div>

              <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                <span>Instant Pass Code Delivery</span>
                <span className="text-emerald-400 font-mono">EVT-2026-XXXX</span>
              </div>
            </motion.div>
          </div>

          {/* Jotform-Style Classical Dashboard Showcase with Motion & Floating Badges */}
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.15, ease: EASE_OUT_EXPO }}
            className="mt-10 sm:mt-14 relative"
          >
            {/* Subtle Architectural Backlight Glow */}
            <div className="absolute -inset-3 sm:-inset-6 bg-gradient-to-r from-indigo-500/20 via-sky-500/15 to-purple-500/20 rounded-3xl blur-2xl opacity-60 pointer-events-none" />

            {/* Showcase Framed Container */}
            <div className="relative rounded-2xl sm:rounded-3xl border border-slate-700/80 bg-slate-900/90 shadow-2xl shadow-black/80 overflow-hidden backdrop-blur-xl">
              {/* Classical Window Chrome Bar */}
              <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 bg-slate-950/85 border-b border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-rose-500/80 inline-block" />
                  <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-amber-500/80 inline-block" />
                  <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-emerald-500/80 inline-block" />
                </div>

                <div className="flex-1 max-w-sm mx-auto hidden sm:flex items-center justify-center gap-2 px-3 py-1 rounded-lg bg-slate-900/90 border border-slate-800 text-[11px] font-mono text-slate-400">
                  <Lock className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span className="truncate">eventform.app/workspace/overview</span>
                </div>

                <div className="flex items-center gap-2 text-[11px] font-medium text-emerald-400 shrink-0">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="hidden sm:inline">Isolated Workspace Active</span>
                  <span className="sm:hidden">Live</span>
                </div>
              </div>

              {/* High-Resolution Dashboard Mockup */}
              <div className="relative w-full overflow-hidden bg-slate-950">
                <img
                  src={dashboardPreviewImg}
                  alt="EventForm Classical Dashboard Preview"
                  className="w-full h-auto object-cover object-top select-none transition-transform duration-700 hover:scale-[1.01]"
                  loading="eager"
                />
                <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/90 to-transparent pointer-events-none" />
              </div>
            </div>

            {/* Jotform-style Floating Interactive Motion Badges (Desktop & Tablet) */}
            <motion.div
              initial={{ opacity: 0, x: -20, y: -10 }}
              animate={{ opacity: 1, x: 0, y: [-4, 4, -4] }}
              transition={{
                opacity: { duration: 0.5, delay: 0.35 },
                y: { duration: 5, repeat: Infinity, ease: 'easeInOut' },
              }}
              className="hidden md:flex absolute -top-5 -left-4 lg:-left-6 items-center gap-3 p-3.5 rounded-2xl bg-slate-900/95 border border-indigo-500/40 shadow-xl backdrop-blur-md max-w-xs z-20"
            >
              <div className="w-10 h-10 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0">
                <div className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">Dynamic Form Builder</div>
                <div className="text-xs font-bold text-white truncate">Annual Tech Summit 2026</div>
                <div className="text-[10px] text-emerald-400 font-mono mt-0.5">/f/annual-summit · Live Link</div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, x: 20, y: -10 }}
              animate={{ opacity: 1, x: 0, y: [4, -4, 4] }}
              transition={{
                opacity: { duration: 0.5, delay: 0.45 },
                y: { duration: 6, repeat: Infinity, ease: 'easeInOut', delay: 0.5 },
              }}
              className="hidden md:flex absolute -top-5 -right-4 lg:-right-6 items-center gap-3 p-3.5 rounded-2xl bg-slate-900/95 border border-emerald-500/40 shadow-xl backdrop-blur-md max-w-xs z-20"
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <QrCode className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0">
                <div className="text-[10px] font-bold text-emerald-300 uppercase tracking-wider">Pass Verified ✓</div>
                <div className="text-xs font-mono font-bold text-white">EVT-2026-9A2F</div>
                <div className="text-[10px] text-slate-400 mt-0.5">Scanned at Door 1 · Just now</div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: [-3, 3, -3] }}
              transition={{
                opacity: { duration: 0.5, delay: 0.55 },
                y: { duration: 5.5, repeat: Infinity, ease: 'easeInOut', delay: 1 },
              }}
              className="hidden lg:flex absolute -bottom-5 -right-4 items-center gap-3 p-3.5 rounded-2xl bg-slate-900/95 border border-sky-500/40 shadow-xl backdrop-blur-md max-w-xs z-20"
            >
              <div className="w-10 h-10 rounded-xl bg-sky-600/20 text-sky-400 border border-sky-500/30 flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0">
                <div className="text-[10px] font-bold text-sky-300 uppercase tracking-wider">Private Google SMTP</div>
                <div className="text-xs font-bold text-white">smtp.gmail.com:587</div>
                <div className="text-[10px] text-slate-400 mt-0.5">AES-256 Encrypted Vault</div>
              </div>
            </motion.div>

            {/* Mobile Feature Strip (Neat, clean, perfectly fitted on mobile screens) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3 md:hidden">
              <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-left">
                <div className="flex items-center gap-1.5 text-indigo-400 text-[10px] font-bold mb-0.5">
                  <Layers className="w-3.5 h-3.5" />
                  <span>Form Builder</span>
                </div>
                <div className="text-xs font-bold text-white truncate">Public Links Active</div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-left">
                <div className="flex items-center gap-1.5 text-emerald-400 text-[10px] font-bold mb-0.5">
                  <QrCode className="w-3.5 h-3.5" />
                  <span>QR Scanner</span>
                </div>
                <div className="text-xs font-bold text-white truncate">Instant Passes</div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 text-left col-span-2 sm:col-span-1">
                <div className="flex items-center gap-1.5 text-sky-400 text-[10px] font-bold mb-0.5">
                  <Mail className="w-3.5 h-3.5" />
                  <span>Private SMTP</span>
                </div>
                <div className="text-xs font-bold text-white truncate">Google App Passwords</div>
              </div>
            </div>
          </motion.div>
        </section>

        {/* Full Detailed Interactive Video Section (Seamless unboxed borders on mobile) */}
        <section
          id="walkthrough-video"
          className="border-t-0 sm:border-t border-b-0 sm:border-b border-slate-800/80 bg-slate-900/20 sm:bg-slate-900/30 py-10 sm:py-16"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-8 space-y-6">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
              className="flex flex-col md:flex-row md:items-end justify-between gap-4"
            >
              <div className="space-y-2 max-w-2xl">
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-400">
                  Interactive Platform Walkthrough · 3:20 Runtime
                </p>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                  See every step—from demo account signup to Google SMTP & check-in.
                </h2>
                <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                  Press Play or jump straight to any chapter below. Turn on Narration Audio for step-by-step spoken coaching across account setup, dashboard tools, and myaccount.google.com App Passwords.
                </p>
              </div>
              <button
                type="button"
                onClick={onCreateAccount}
                className="self-start md:self-auto min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-100 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span>Try Creating Your Account</span>
              </button>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.12 }}
              transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
            >
              <WalkthroughVideoPlayer />
            </motion.div>
          </div>
        </section>

        {/* Asymmetric Editorial Capabilities Grid */}
        <section id="capabilities" className="max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-10">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
            className="max-w-2xl space-y-2"
          >
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-400">
              Platform Architecture
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Built for teams who demand clarity from registration to door check-in.
            </h2>
          </motion.div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {CAPABILITIES.map((cap, idx) => {
              const Icon = cap.icon;
              return (
                <motion.article
                  key={cap.num}
                  initial={{ opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{
                    duration: 0.45,
                    delay: idx * 0.05,
                    ease: EASE_OUT_EXPO,
                  }}
                  className={`${cap.span} bg-slate-900/75 border border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-5 hover:border-slate-700 transition-colors`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-indigo-400 tabular-nums">
                        {cap.num}
                      </span>
                      <Icon className="w-5 h-5 text-slate-400 shrink-0" />
                    </div>
                    <h3 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                      {cap.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                      {cap.summary}
                    </p>
                  </div>

                  <p className="pt-4 border-t border-slate-800/80 text-[11px] font-medium text-slate-400">
                    {cap.meta}
                  </p>
                </motion.article>
              );
            })}
          </div>
        </section>

        {/* Detailed Google SMTP Guide Section */}
        <section
          id="smtp-guide"
          className="border-t border-slate-800/80 bg-slate-900/20 py-14 sm:py-20"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
              className="lg:col-span-5 space-y-4"
            >
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-400">
                Google SMTP Setup Checklist
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                Send official event passes from your own Gmail address.
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Random keys will not authenticate with Google mail servers. Instead, Google provides a free 16-character App Password inside your Google Security console that takes under two minutes to generate.
              </p>
              <div className="pt-2 space-y-2.5 text-xs text-slate-300">
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Host: <strong className="font-mono text-white">smtp.gmail.com</strong> · Port{' '}
                    <strong className="font-mono text-white">587</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Stored exclusively per user inside an AES-256 encrypted vault</span>
                </div>
              </div>
              <div className="pt-2">
                <a
                  href="https://myaccount.google.com/security"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-xs font-bold text-indigo-300 hover:text-indigo-200 underline underline-offset-4"
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>Open myaccount.google.com/security</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              </div>
            </motion.div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {GOOGLE_SMTP_STEPS.map((item, idx) => (
                <motion.div
                  key={item.step}
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.45, delay: idx * 0.05, ease: EASE_OUT_EXPO }}
                  className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-2.5"
                >
                  <span className="font-mono text-xs font-bold text-indigo-400 tabular-nums">
                    Step {item.step}
                  </span>
                  <h3 className="text-sm sm:text-base font-bold text-white">{item.title}</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.detail}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Classical Final Conversion Band */}
        <section className="max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-20">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
            className="bg-slate-900 border border-slate-800 rounded-[28px] p-7 sm:p-12 flex flex-col lg:flex-row lg:items-center justify-between gap-8 relative overflow-hidden"
          >
            <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-indigo-500 via-sky-400 to-indigo-500 opacity-75" />
            <div className="space-y-3 max-w-xl">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-400">
                Ready in Seconds
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                Launch your isolated EventForm workspace today.
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Create an account with email or Google sign-in, build your first public form, and keep your team operations organized.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <motion.button
                type="button"
                onClick={onCreateAccount}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                className="min-h-[48px] px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold shadow-lg shadow-indigo-600/25 transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <span>Create Account</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </motion.button>
              <button
                type="button"
                onClick={onSignIn}
                className="min-h-[48px] px-6 py-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
              >
                Sign In
              </button>
            </div>
          </motion.div>
        </section>
      </main>

      {/* Well-Arranged Responsive Classical Footer (Desktop 4-Col, Tablet 2-Col, Mobile Stacked) */}
      <footer className="relative z-10 border-t border-slate-800/80 bg-[#060911] text-slate-400 pt-12 pb-8 sm:pt-16 sm:pb-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-10 pb-10 border-b border-slate-800/80">
            {/* Col 1: Brand & Identity */}
            <div className="lg:col-span-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 text-sm font-black">
                  E
                </span>
                <span className="font-extrabold text-xl tracking-tight text-white">EventForm</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-sm">
                Dynamic event forms, automated QR verification passes, and encrypted Google SMTP delivery—built with strict per-organizer workspace isolation.
              </p>
            </div>

            {/* Col 2: Platform Features (Removed on mobile footer per requirement) */}
            <div className="hidden sm:block lg:col-span-2 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-white">Platform</p>
              <ul className="space-y-2 text-xs">
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('capabilities')}
                    className="hover:text-indigo-300 transition-colors cursor-pointer text-left"
                  >
                    Form Builder
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('smtp-guide')}
                    className="hover:text-indigo-300 transition-colors cursor-pointer text-left"
                  >
                    Google SMTP Setup
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onOpenPortal}
                    className="hover:text-indigo-300 transition-colors cursor-pointer text-left"
                  >
                    Attendee Pass Portal
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('walkthrough-video')}
                    className="hover:text-indigo-300 transition-colors cursor-pointer text-left"
                  >
                    Video Guide
                  </button>
                </li>
              </ul>
            </div>

            {/* Col 3: Support & Contact */}
            <div className="lg:col-span-3 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-white">Support & Help</p>
              <ul className="space-y-2 text-xs">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModal('support');
                      window.location.hash = 'support';
                    }}
                    className="hover:text-indigo-300 transition-colors cursor-pointer text-left flex items-center gap-1.5 text-indigo-300 font-semibold"
                  >
                    <LifeBuoy className="w-3.5 h-3.5 shrink-0" />
                    <span>Submit Support Ticket</span>
                  </button>
                </li>
                <li className="text-slate-400 text-[11px] leading-relaxed">
                  Support team reviews all inquiries securely.
                </li>
              </ul>
            </div>

            {/* Col 4: Legal & Account */}
            <div className="lg:col-span-2 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-white">Legal & Account</p>
              <ul className="space-y-2 text-xs">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModal('terms');
                      window.location.hash = 'terms';
                    }}
                    className="hover:text-indigo-300 transition-colors cursor-pointer text-left"
                  >
                    Terms of Use (2026)
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModal('privacy');
                      window.location.hash = 'privacy';
                    }}
                    className="hover:text-indigo-300 transition-colors cursor-pointer text-left"
                  >
                    Privacy Policy (2026)
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="hover:text-indigo-300 transition-colors cursor-pointer text-left"
                  >
                    Sign In to Workspace
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onCreateAccount}
                    className="hover:text-indigo-300 transition-colors cursor-pointer text-left text-indigo-400 font-semibold"
                  >
                    Create Account →
                  </button>
                </li>
              </ul>
            </div>
          </div>

          {/* Bottom Bar: Copyright & Brand Credit */}
          <div className="pt-6 border-t border-slate-800/60 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-slate-400 text-center sm:text-left">
            <div className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2">
              <span className="whitespace-nowrap">© 2026 EventForm</span>
              <span className="hidden sm:inline text-slate-600">·</span>
              <span className="text-slate-300 font-medium whitespace-nowrap">Powered by Forgex Network</span>
            </div>
            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 whitespace-nowrap">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span>Secure Multi-Tenant Architecture</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Support Ticket Modal & Legal Terms Modals */}
      <AnimatePresence>
        {activeModal === 'support' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-4 bg-slate-950/85 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
              className="bg-slate-900 border border-slate-700/80 rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-950/50">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center shrink-0">
                    <LifeBuoy className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white tracking-tight">
                      Platform Support Desk
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Direct escalation to Platform Support Desk
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal(null);
                    window.location.hash = '';
                  }}
                  className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition cursor-pointer shrink-0"
                  aria-label="Close support modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Form */}
              <form onSubmit={handlePublicSupportSubmit} className="p-5 sm:p-6 overflow-y-auto space-y-4 text-xs sm:text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Your Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={supportName}
                      onChange={(e) => setSupportName(e.target.value)}
                      placeholder="e.g. Alex Morgan"
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Your Email Address <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="email"
                      value={supportEmail}
                      onChange={(e) => setSupportEmail(e.target.value)}
                      placeholder="name@company.com"
                      required
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Category
                    </label>
                    <select
                      value={supportCategory}
                      onChange={(e) => setSupportCategory(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 focus:outline-none focus:border-indigo-500 text-xs"
                    >
                      <option value="smtp_email">Google SMTP & Email</option>
                      <option value="form_builder">Form Builder & Links</option>
                      <option value="account_security">PIN Lock & Security</option>
                      <option value="checkin_passes">Check-In & QR Passes</option>
                      <option value="bug_other">General Bug / Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Priority Level
                    </label>
                    <select
                      value={supportPriority}
                      onChange={(e) => setSupportPriority(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 focus:outline-none focus:border-indigo-500 text-xs"
                    >
                      <option value="normal">Normal</option>
                      <option value="high">High Priority</option>
                      <option value="urgent">Urgent Blocker</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Subject / Summary <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={supportSubject}
                    onChange={(e) => setSupportSubject(e.target.value)}
                    placeholder="e.g. Cannot connect Gmail 16-character App Password"
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Problem Description <span className="text-rose-400">*</span>
                  </label>
                  <textarea
                    value={supportDescription}
                    onChange={(e) => setSupportDescription(e.target.value)}
                    rows={4}
                    placeholder="Describe what went wrong, any error codes, or details to help us assist you..."
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 text-xs leading-relaxed"
                  />
                </div>

                <div className="p-3 rounded-xl bg-indigo-950/30 border border-indigo-900/50 flex items-start gap-2.5 text-xs text-indigo-300">
                  <AlertCircle className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                  <p className="leading-relaxed text-[11px]">
                    Your inquiry is securely saved to platform tickets and dispatched directly to the Platform Support Team for review and resolution.
                  </p>
                </div>

                {/* Modal Actions */}
                <div className="pt-2 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModal(null);
                      window.location.hash = '';
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={supportSubmitting}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition shadow-lg shadow-indigo-600/25 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{supportSubmitting ? 'Dispatching...' : 'Submit Support Ticket'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {(activeModal === 'terms' || activeModal === 'privacy') && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
              className="bg-slate-900 border border-slate-700/80 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-indigo-600/20 text-indigo-400 flex items-center justify-center">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white tracking-tight">
                      {activeModal === 'terms' ? 'Terms of Use' : 'Privacy Policy'}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Effective Date: January 1, 2026 • EventForm by Forgex Network
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal(null);
                    window.location.hash = '';
                  }}
                  className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition cursor-pointer"
                  aria-label="Close legal terms modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Content */}
              <div className="p-6 overflow-y-auto space-y-4 text-xs sm:text-sm text-slate-300 leading-relaxed">
                {activeModal === 'terms' ? (
                  <>
                    <section className="space-y-1.5">
                      <h4 className="font-bold text-white text-sm">1. Acceptance of Terms</h4>
                      <p>
                        By accessing or using EventForm, you agree to be bound by these 2026 Terms of Use and all applicable laws. EventForm provides multi-tenant event registration workflows, QR attendance verification, and custom form publishing services.
                      </p>
                    </section>
                    <section className="space-y-1.5">
                      <h4 className="font-bold text-white text-sm">2. Workspace Ownership & Tenant Isolation</h4>
                      <p>
                        Each workspace owner is granted isolated access to their events, guest rosters, and form questions. You are responsible for safeguarding your login credentials and personal Workspace PIN. Unauthorized sharing or extraction of attendee personally identifiable information (PII) is strictly prohibited.
                      </p>
                    </section>
                    <section className="space-y-1.5">
                      <h4 className="font-bold text-white text-sm">3. Google SMTP & Email Vault Responsibilities</h4>
                      <p>
                        When connecting your Gmail App Password for transactional pass dispatch, you verify that you hold authorization to send messages from that address. Credentials stored in your account settings are encrypted and used solely for dispatching requested passes and reminder notices.
                      </p>
                    </section>
                    <section className="space-y-1.5">
                      <h4 className="font-bold text-white text-sm">4. Public Registration & Attendee Passes</h4>
                      <p>
                        Registrants submitting public forms at <code className="text-indigo-300">/f/slug</code> receive unique verification passes (EVT-2026-XXXX). Event organizers are solely responsible for honoring admissions and adhering to venue safety guidelines.
                      </p>
                    </section>
                  </>
                ) : (
                  <>
                    <section className="space-y-1.5">
                      <h4 className="font-bold text-white text-sm">1. Information We Collect</h4>
                      <p>
                        We collect account details provided upon registration (name, email) and event configuration data. For attendees, we collect responses submitted through organizer registration forms, including contact fields, pass reference codes, and door check-in timestamps.
                      </p>
                    </section>
                    <section className="space-y-1.5">
                      <h4 className="font-bold text-white text-sm">2. Zero Data Selling Commitment</h4>
                      <p>
                        Forgex Network does NOT sell, rent, or monetize attendee data or organizer lists to third-party advertising networks. Your event roster belongs entirely to you.
                      </p>
                    </section>
                    <section className="space-y-1.5">
                      <h4 className="font-bold text-white text-sm">3. AES-256 Vault Encryption</h4>
                      <p>
                        Private outgoing SMTP credentials (such as Google 16-character App Passwords) and workspace screen lock PINs are protected with client-side hashing and encrypted storage.
                      </p>
                    </section>
                    <section className="space-y-1.5">
                      <h4 className="font-bold text-white text-sm">4. Data Retention & Deletion</h4>
                      <p>
                        Workspace owners can export registration rosters anytime as CSV files. Data persists reliably across sessions, and organizers maintain full control to archive or delete past event records.
                      </p>
                    </section>
                  </>
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-3.5 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
                <span className="text-[11px] text-slate-400">
                  © 2026 EventForm • All rights reserved
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal(null);
                    window.location.hash = '';
                  }}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  I Understand & Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
