import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { motion, AnimatePresence, useScroll, useTransform } from 'framer-motion';
import {
  ArrowRight,
  ShieldCheck,
  Mail,
  QrCode,
  Layers,
  Lock,
  ExternalLink,
  Check,
  KeyRound,
  UserPlus,
  X,
  Menu,
  FileText,
  LifeBuoy,
  Send,
  AlertCircle,
  Zap,
  MonitorSmartphone,
  BellRing,
  Play,
  Users,
  Laptop,
  Smartphone,
  Camera,
  ChevronDown,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { dbService } from '../services/db';
import { useToast } from '../context/ToastContext';
import { usePWAInstall } from '../hooks/usePWAInstall';

const WalkthroughVideoPlayer = lazy(() =>
  import('./WalkthroughVideoPlayer').then((m) => ({ default: m.WalkthroughVideoPlayer }))
);
import realLaptopImg from '../assets/images/hero_real_laptop_1796289900726.jpg';
import realPhoneImg from '../assets/images/hero_real_phone_1796289901589.jpg';

const HEADER_REFERENCE_IMAGE = '/assets/aistudio/140dc4e61b18fa20315ebcfff380c406_1c8913d4.jpg';

interface HomePageProps {
  onSignIn: () => void;
  onCreateAccount: () => void;
  onOpenPortal: () => void;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

const QUICK_HIGHLIGHTS = [
  {
    icon: Zap,
    title: 'Fast Registration',
    subtitle: 'Instant public signup in seconds',
  },
  {
    icon: ShieldCheck,
    title: 'Secure & Reliable',
    subtitle: 'Isolated multi-tenant protection',
  },
  {
    icon: MonitorSmartphone,
    title: 'Works on All Devices',
    subtitle: 'Responsive mobile & desktop passes',
  },
  {
    icon: BellRing,
    title: 'Get Updates Instantly',
    subtitle: 'Automated QR & Gmail alerts',
  },
];

const WORKSPACE_STAGES = [
  {
    step: '01',
    stage: 'CREATE',
    icon: Layers,
    description: 'Build and publish event registration forms.',
  },
  {
    step: '02',
    stage: 'COLLECT',
    icon: Users,
    description: 'Receive and manage attendee registrations.',
  },
  {
    step: '03',
    stage: 'CONFIRM',
    icon: Mail,
    description: 'Send email confirmations, reminders and attendee passes.',
  },
  {
    step: '04',
    stage: 'VERIFY',
    icon: QrCode,
    description: 'Scan QR passes and manage event check-in.',
  },
];

const SHOWCASE_MODES: Array<'composed' | 'desk' | 'laptop' | 'phone'> = [
  'composed',
  'desk',
  'laptop',
  'phone',
];

const GOOGLE_SMTP_STEPS = [
  {
    step: '01',
    title: 'Open Google Security',
    detail:
      'Sign in to your Gmail account at myaccount.google.com/security using the link on the left to manage your sender credentials.',
  },
  {
    step: '02',
    title: 'Enable 2-Step Verification',
    detail:
      'Under "How you sign in to Google", turn on 2-Step Verification. Google requires this step before issuing App Passwords.',
  },
  {
    step: '03',
    title: 'Generate an App Password',
    detail:
      'Search "App passwords" at the top of Google Security, enter "EventForm" as the app name, and copy your 16-character password.',
  },
  {
    step: '04',
    title: 'Connect to EventForm',
    detail:
      'In your EventForm dashboard, open Settings → Email SMTP, enter smtp.gmail.com, port 587, your Gmail, and your 16-character App Password.',
  },
];

export const HomePage: React.FC<HomePageProps> = ({
  onSignIn,
  onCreateAccount,
  onOpenPortal,
}) => {
  const { showToast } = useToast();
  const [activeModal, setActiveModal] = useState<'terms' | 'privacy' | 'support' | 'install' | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [heroShowcaseMode, setHeroShowcaseMode] = useState<'composed' | 'desk' | 'laptop' | 'phone'>('composed');
  const [activeSmtpStep, setActiveSmtpStep] = useState<string | null>(null);
  const [imgErrors, setImgErrors] = useState<{ desk?: boolean; laptop?: boolean; phone?: boolean }>({});
  const manualShowcasePauseUntilRef = useRef<number>(0);
  const { isInstalled, isInstallable, isIOS, isEmbedded, promptInstall } = usePWAInstall();

  const handleInstallAppClick = async () => {
    const outcome = await promptInstall();
    if (outcome === 'unavailable') {
      setActiveModal('install');
    }
  };

  const heroRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll();
  const { scrollYProgress: heroScrollProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const heroBackdropY = useTransform(heroScrollProgress, [0, 1], ['0%', '14%']);
  const heroDevicesY = useTransform(heroScrollProgress, [0, 1], ['0px', '-22px']);

  // Public Support Inquiry State
  const [supportName, setSupportName] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportCategory, setSupportCategory] = useState<
    'smtp_email' | 'form_builder' | 'account_security' | 'checkin_passes' | 'bug_other'
  >('bug_other');
  const [supportPriority, setSupportPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDescription, setSupportDescription] = useState('');
  const [supportSubmitting, setSupportSubmitting] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (Date.now() < manualShowcasePauseUntilRef.current) return;
      setHeroShowcaseMode((prev) => {
        const idx = SHOWCASE_MODES.indexOf(prev);
        return SHOWCASE_MODES[(idx + 1) % SHOWCASE_MODES.length];
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const handleSelectShowcaseMode = (mode: 'composed' | 'desk' | 'laptop' | 'phone') => {
    manualShowcasePauseUntilRef.current = Date.now() + 12000;
    setHeroShowcaseMode(mode);
  };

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
      showToast(
        'Support ticket dispatched! The platform support team has received your request and will review it.',
        'success'
      );
    } catch {
      showToast('Failed to submit ticket. Please check connection.', 'error');
    } finally {
      setSupportSubmitting(false);
    }
  };

  const scrollToSection = (id: string, fromDrawer: boolean = false) => {
    setActiveModal(null);
    const performScroll = () => {
      const el = document.getElementById(id);
      if (el) {
        const y = el.getBoundingClientRect().top + window.scrollY - 72;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      }
    };

    if (fromDrawer || mobileMenuOpen) {
      setMobileMenuOpen(false);
      window.setTimeout(performScroll, 60);
    } else {
      performScroll();
    }
  };

  const handlePreviewPassDemo = () => {
    showToast('Sample pass verified: EVT-2026-9A2F · Ready to launch your own event!', 'success');
  };

  return (
    <div className="min-h-screen bg-[#050706] text-zinc-100 flex flex-col relative overflow-x-clip font-sans selection:bg-[#A3E635] selection:text-[#050706]">
      {/* Organic Electric Lime & Obsidian Atmospheric Glows */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_65%_50%_at_75%_14%,_rgba(163,230,53,0.18),_transparent_62%),radial-gradient(ellipse_50%_40%_at_12%_18%,_rgba(132,204,22,0.10),_transparent_55%),radial-gradient(ellipse_60%_45%_at_50%_92%,_rgba(163,230,53,0.12),_transparent_60%)] pointer-events-none" />
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 640"
        fill="none"
        className="pointer-events-none absolute top-0 left-0 w-full h-[580px] opacity-35"
        preserveAspectRatio="none"
      >
        <path
          d="M-80 120C220 180 340 20 620 90C900 160 1180 420 1520 260"
          stroke="url(#hero-lime-arc)"
          strokeWidth="2"
        />
        <path
          d="M-60 440C280 510 540 290 920 390C1160 455 1340 420 1520 350"
          stroke="url(#hero-lime-arc-soft)"
          strokeWidth="1.5"
        />
        <defs>
          <linearGradient id="hero-lime-arc" x1="0" y1="0" x2="1440" y2="300" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A3E635" stopOpacity="0.45" />
            <stop offset="50%" stopColor="#A3E635" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#A3E635" stopOpacity="0.55" />
          </linearGradient>
          <linearGradient id="hero-lime-arc-soft" x1="0" y1="300" x2="1440" y2="420" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A3E635" stopOpacity="0.1" />
            <stop offset="65%" stopColor="#A3E635" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#A3E635" stopOpacity="0.05" />
          </linearGradient>
        </defs>
      </svg>

      {/* Clean 3-Zone Top Navigation Bar */}
      <motion.header
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
        className="sticky top-0 z-40 w-full backdrop-blur-xl bg-[#050706]/88 border-b border-white/10"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Consistent Brand Mark Only */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="whitespace-nowrap shrink-0"
          >
            <BrandLogo variant="dark" size="sm" />
          </a>

          {/* Zone 2: Clean Typographic Navigation Links (No Static Pills) */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-xs font-semibold text-zinc-300"
          >
            <a
              href="#capabilities"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('capabilities');
              }}
              className="hover:text-[#A3E635] underline-offset-8 hover:underline decoration-[#A3E635]/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Features
            </a>
            <a
              href="#walkthrough-video"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('walkthrough-video');
              }}
              className="hover:text-[#A3E635] underline-offset-8 hover:underline decoration-[#A3E635]/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tutorial
            </a>
            <a
              href="#smtp-guide"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('smtp-guide');
              }}
              className="hover:text-[#A3E635] underline-offset-8 hover:underline decoration-[#A3E635]/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              SMTP Setup
            </a>
            <button
              type="button"
              onClick={onOpenPortal}
              className="hover:text-[#A3E635] underline-offset-8 hover:underline decoration-[#A3E635]/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Portal
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveModal('support');
                window.location.hash = 'support';
              }}
              className="hover:text-[#A3E635] underline-offset-8 hover:underline decoration-[#A3E635]/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Support
            </button>
          </nav>

          {/* Zone 3: Primary CTA */}
          <div className="hidden md:flex items-center shrink-0">
            <motion.button
              type="button"
              onClick={onCreateAccount}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.15 }}
              className="min-h-[40px] px-5 py-2 rounded-full bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] text-xs sm:text-sm font-extrabold shadow-lg shadow-lime-400/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <span>Get Started</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </motion.button>
          </div>

          {/* Mobile Compact Controls */}
          <div className="flex md:hidden items-center gap-2">
            <button
              type="button"
              onClick={onSignIn}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0D110E] border border-white/10 text-xs font-semibold text-zinc-200 hover:text-white transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle mobile navigation menu"
              className="min-h-[36px] min-w-[36px] p-2 rounded-lg bg-[#0D110E] border border-white/10 text-zinc-200 hover:text-[#A3E635] flex items-center justify-center transition cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="md:hidden absolute top-full left-0 right-0 z-40 shadow-2xl border-t border-b border-white/10 bg-[#080B09]/98 backdrop-blur-xl px-4 py-4 space-y-2.5 overflow-hidden"
            >
              <div className="space-y-1">
                <a
                  href="#capabilities"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('capabilities', true);
                  }}
                  className="block w-full text-left py-2.5 px-3 rounded-xl text-sm font-medium text-zinc-300 hover:text-[#A3E635] hover:bg-white/5 transition cursor-pointer"
                >
                  Features
                </a>
                <a
                  href="#walkthrough-video"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToSection('walkthrough-video', true);
                  }}
                  className="block w-full text-left py-2.5 px-3 rounded-xl text-sm font-medium text-zinc-300 hover:text-[#A3E635] hover:bg-white/5 transition cursor-pointer"
                >
                  Tutorial
                </a>
                <button
                  type="button"
                  onClick={() => {
                    onOpenPortal();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full text-left py-2.5 px-3 rounded-xl text-sm font-medium text-zinc-300 hover:text-[#A3E635] hover:bg-white/5 transition cursor-pointer"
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
                  className="w-full text-left py-2.5 px-3 rounded-xl text-sm font-semibold text-[#A3E635] hover:bg-lime-400/10 transition cursor-pointer flex items-center gap-2"
                >
                  <LifeBuoy className="w-4 h-4 shrink-0" />
                  <span>Support Desk</span>
                </button>
              </div>

              <div className="pt-2 border-t border-white/10 space-y-2">
                {!isInstalled && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      void handleInstallAppClick();
                    }}
                    className="w-full py-2.5 px-4 rounded-full bg-[#A3E635]/15 hover:bg-[#A3E635]/25 border border-[#A3E635]/35 text-[#A3E635] text-xs font-extrabold transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>{isInstallable ? 'Install App on Phone' : 'Download to Phone'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onCreateAccount();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full py-3 px-4 rounded-full bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] text-xs font-extrabold shadow-lg shadow-lime-400/20 transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Get Started Free</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {/* Scroll Progress Hairline */}
        <motion.div
          style={{ scaleX: scrollYProgress, transformOrigin: '0% 50%' }}
          className="h-[2px] bg-[#A3E635] w-full"
        />
      </motion.header>

      {/* Main Content */}
      <main id="top" className="relative z-10 flex-1">
        {/* Hero Section: Animated Studio Header Backdrop + Executive Copy + Real Hardware Showcase */}
        <section
          ref={heroRef}
          className="relative overflow-hidden border-b border-white/10"
        >
          {/* Creative Animated Header Photo Backdrop (User Reference Workspace Image) */}
          <motion.div
            style={{ y: heroBackdropY }}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            {!imgErrors.desk && (
              <motion.img
                src={HEADER_REFERENCE_IMAGE}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setImgErrors((prev) => ({ ...prev, desk: true }))}
                animate={{ scale: [1.02, 1.06, 1.02] }}
                transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
                className="w-full h-full object-cover object-center opacity-25 mix-blend-luminosity select-none"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-[#050706] via-[#050706]/90 to-[#050706]/65" />
            <div className="absolute inset-0 bg-gradient-to-b from-[#050706]/70 via-transparent to-[#050706]" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_55%_60%_at_76%_40%,_rgba(163,230,53,0.16),_transparent_70%)]" />
          </motion.div>

          <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-8 pt-10 pb-12 sm:pt-16 sm:pb-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
              {/* Left Copy & Conversion Cluster */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
                className="lg:col-span-6 space-y-6"
              >
                {/* Unboxed Editorial Tagline (Zero-Pill Rule) */}
                <motion.p
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.08, ease: EASE_OUT_EXPO }}
                  className="inline-flex items-center gap-2 text-xs sm:text-[13px] font-semibold tracking-wide text-zinc-300"
                >
                  <Zap className="w-3.5 h-3.5 text-[#A3E635] shrink-0" />
                  <span>Register</span>
                  <span className="text-[#A3E635]">·</span>
                  <span>Participate</span>
                  <span className="text-[#A3E635]">·</span>
                  <span>Be Part</span>
                </motion.p>

                <h1 className="text-[clamp(2.3rem,5vw,3.95rem)] font-extrabold tracking-tight leading-[1.04] text-white text-balance">
                  Event Registration,{' '}
                  <span className="relative inline-block italic text-[#A3E635]">
                    <span className="inline-block overflow-hidden align-bottom pb-0.5 pr-1">
                      <motion.span
                        initial={{ opacity: 0, y: '105%' }}
                        animate={{ opacity: 1, y: '0%' }}
                        transition={{ duration: 0.7, delay: 0.18, ease: EASE_OUT_EXPO }}
                        className="inline-block"
                      >
                        Streamlined.
                      </motion.span>
                    </span>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 260 18"
                      fill="none"
                      className="w-full h-3.5 -mt-1 text-[#A3E635]"
                    >
                      <motion.path
                        d="M4 13C72 4 184 3 256 11"
                        stroke="currentColor"
                        strokeWidth="4"
                        strokeLinecap="round"
                        initial={{ pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: 0.9, delay: 0.42, ease: EASE_OUT_EXPO }}
                      />
                    </svg>
                  </span>
                </h1>

                <p className="text-sm sm:text-base text-zinc-300 leading-relaxed max-w-xl">
                  Orchestrate public registration portals, issue verifiable QR attendee passes, and automate private Gmail confirmations from one isolated workspace.
                </p>

                <p className="text-xs sm:text-sm font-semibold text-zinc-400">
                  Structured. <span className="text-zinc-200">Verified.</span>{' '}
                  <span className="text-[#A3E635]">Seamless.</span>
                </p>

                {/* Primary CTA Cluster */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <motion.button
                    type="button"
                    onClick={onCreateAccount}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.985 }}
                    transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                    className="min-h-[48px] pl-6 pr-4 py-3 rounded-full bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] text-sm font-extrabold shadow-xl shadow-lime-400/25 transition-colors flex items-center justify-center gap-2.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Get Started</span>
                    <span className="w-6 h-6 rounded-full bg-[#050706] text-[#A3E635] flex items-center justify-center shrink-0">
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </motion.button>

                  <motion.button
                    type="button"
                    onClick={() => scrollToSection('walkthrough-video')}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.985 }}
                    transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                    className="min-h-[48px] px-5 py-3 rounded-full bg-[#0D110E] hover:bg-white/10 border border-white/15 hover:border-lime-400/50 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Play className="w-4 h-4 text-[#A3E635] shrink-0" />
                    <span>Watch Tutorial</span>
                  </motion.button>
                </div>

                {/* Clean Text Utility Links */}
                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-400">
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Sign In to Workspace →
                  </button>
                  <span className="text-zinc-700">·</span>
                  <button
                    type="button"
                    onClick={onOpenPortal}
                    className="text-[#A3E635] hover:text-lime-300 font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Lookup Attendee Pass →
                  </button>
                  {!isInstalled && (
                    <>
                      <span className="text-zinc-700">·</span>
                      <button
                        type="button"
                        onClick={() => void handleInstallAppClick()}
                        className="inline-flex items-center gap-1.5 text-zinc-200 hover:text-[#A3E635] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Smartphone className="w-3.5 h-3.5 text-[#A3E635]" />
                        <span>{isInstallable ? 'Install App' : 'Download to Phone'}</span>
                      </button>
                    </>
                  )}
                </div>
              </motion.div>

              {/* Right Creative Header Showcase: Real Workspace Photo + Real MacBook Pro + Real Titanium Smartphone */}
              <motion.div
                style={{ y: heroDevicesY }}
                initial={{ opacity: 0, x: 22 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.65, delay: 0.12, ease: EASE_OUT_EXPO }}
                className="lg:col-span-6 space-y-4"
              >
                <div className="relative rounded-3xl border border-lime-400/25 bg-[#0D110E]/90 p-3 sm:p-4 shadow-2xl shadow-black/90 overflow-hidden">
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_rgba(163,230,53,0.16),_transparent_62%)] pointer-events-none" />

                  <div className="relative h-[320px] sm:h-[380px] rounded-2xl overflow-hidden bg-[#050706] border border-white/10">
                    <AnimatePresence mode="wait">
                      {heroShowcaseMode === 'composed' && (
                        <motion.div
                          key="mode-composed"
                          initial={{ opacity: 0, x: 26 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -26 }}
                          transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
                          className="relative w-full h-full flex items-center justify-center p-3 sm:p-4"
                        >
                          {/* Rear Framed Organizer Workspace Picture */}
                          <div className="hidden sm:block absolute top-3 left-3 w-[44%] h-[42%] rounded-xl overflow-hidden border border-lime-400/30 shadow-xl z-10">
                            {!imgErrors.desk ? (
                              <img
                                src={HEADER_REFERENCE_IMAGE}
                                alt="Organizer planning event analytics at wooden desk"
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={() => setImgErrors((prev) => ({ ...prev, desk: true }))}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full bg-[#0D110E] flex items-center justify-center text-[#A3E635]">
                                <Camera className="w-6 h-6" />
                              </div>
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent pointer-events-none" />
                            <div className="absolute bottom-2 left-2.5 right-2.5 text-[10px] font-bold text-white truncate">
                              Event Planning Studio
                            </div>
                          </div>

                          {/* Real Space-Black MacBook Pro Hardware Photography */}
                          <div
                            onClick={handlePreviewPassDemo}
                            className="relative z-10 w-[92%] sm:w-[78%] sm:ml-10 sm:mt-8 rounded-2xl overflow-hidden border border-white/15 shadow-2xl shadow-black cursor-pointer"
                          >
                            {!imgErrors.laptop ? (
                              <img
                                src={realLaptopImg}
                                alt="Space-black aluminum MacBook Pro running EventForm registration portal"
                                decoding="async"
                                fetchPriority="high"
                                referrerPolicy="no-referrer"
                                onError={() => setImgErrors((prev) => ({ ...prev, laptop: true }))}
                                className="w-full h-[210px] sm:h-[245px] object-cover object-center"
                              />
                            ) : (
                              <div className="w-full h-[210px] sm:h-[245px] bg-[#0D110E] flex flex-col items-center justify-center text-zinc-300 gap-2">
                                <Laptop className="w-8 h-8 text-[#A3E635]" />
                                <span className="text-xs font-semibold">Desktop Registration Portal</span>
                              </div>
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />
                          </div>

                          {/* Overlapping Real Titanium Smartphone Photography */}
                          <div
                            onClick={handlePreviewPassDemo}
                            className="absolute right-3 bottom-3 sm:right-4 sm:bottom-4 z-20 w-[132px] sm:w-[162px] rounded-2xl overflow-hidden border border-lime-400/45 bg-[#050706] shadow-2xl shadow-black cursor-pointer"
                          >
                            {!imgErrors.phone ? (
                              <img
                                src={realPhoneImg}
                                alt="Titanium smartphone displaying verified EventForm QR pass confirmation"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={() => setImgErrors((prev) => ({ ...prev, phone: true }))}
                                className="w-full h-[175px] sm:h-[215px] object-cover object-center"
                              />
                            ) : (
                              <div className="w-full h-[175px] sm:h-[215px] bg-[#0D110E] flex flex-col items-center justify-center text-zinc-300 gap-2 p-3 text-center">
                                <Smartphone className="w-7 h-7 text-[#A3E635]" />
                                <span className="text-[11px] font-semibold">Mobile QR Pass</span>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}

                      {heroShowcaseMode === 'desk' && (
                        <motion.div
                          key="mode-desk"
                          initial={{ opacity: 0, x: 26 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -26 }}
                          transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
                          className="relative w-full h-full"
                        >
                          {!imgErrors.desk ? (
                            <img
                              src={HEADER_REFERENCE_IMAGE}
                              alt="Organizer workspace desk with laptop and event planning analytics"
                              referrerPolicy="no-referrer"
                              onError={() => setImgErrors((prev) => ({ ...prev, desk: true }))}
                              className="w-full h-full object-cover object-center"
                            />
                          ) : (
                            <div className="w-full h-full bg-[#0D110E] flex items-center justify-center text-[#A3E635]">
                              <Camera className="w-10 h-10" />
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                          <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between gap-3">
                            <div>
                              <p className="text-[11px] font-bold uppercase tracking-wider text-[#A3E635]">
                                Organizer Operations
                              </p>
                              <p className="text-sm font-bold text-white">
                                Real-Time Planning & Registration Analytics
                              </p>
                            </div>
                          </div>
                        </motion.div>
                      )}

                      {heroShowcaseMode === 'laptop' && (
                        <motion.div
                          key="mode-laptop"
                          initial={{ opacity: 0, x: 26 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -26 }}
                          transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
                          className="relative w-full h-full"
                        >
                          {!imgErrors.laptop ? (
                            <img
                              src={realLaptopImg}
                              alt="Space-black MacBook Pro running EventForm portal"
                              referrerPolicy="no-referrer"
                              onError={() => setImgErrors((prev) => ({ ...prev, laptop: true }))}
                              className="w-full h-full object-cover object-center"
                            />
                          ) : (
                            <div className="w-full h-full bg-[#0D110E] flex items-center justify-center text-[#A3E635]">
                              <Laptop className="w-10 h-10" />
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                          <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between gap-3">
                            <div>
                              <p className="text-[11px] font-bold uppercase tracking-wider text-[#A3E635]">
                                Desktop Experience
                              </p>
                              <p className="text-sm font-bold text-white">
                                Full-Screen Form Publishing & Management
                              </p>
                            </div>
                          </div>
                        </motion.div>
                      )}

                      {heroShowcaseMode === 'phone' && (
                        <motion.div
                          key="mode-phone"
                          initial={{ opacity: 0, x: 26 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -26 }}
                          transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
                          className="relative w-full h-full bg-[#050706] flex items-center justify-center"
                        >
                          {!imgErrors.phone ? (
                            <img
                              src={realPhoneImg}
                              alt="Titanium smartphone displaying verified EventForm QR pass"
                              referrerPolicy="no-referrer"
                              onError={() => setImgErrors((prev) => ({ ...prev, phone: true }))}
                              className="w-full h-full object-contain p-3"
                            />
                          ) : (
                            <div className="w-full h-full bg-[#0D110E] flex items-center justify-center text-[#A3E635]">
                              <Smartphone className="w-10 h-10" />
                            </div>
                          )}
                          <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/90 via-black/50 to-transparent pointer-events-none">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#A3E635]">
                              Mobile Attendee Pass
                            </p>
                            <p className="text-sm font-bold text-white">
                              Instant QR Check-In Ready on Any Smartphone
                            </p>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Interactive Showcase Switcher Bar */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#050706] border border-white/10">
                      {[
                        { id: 'composed' as const, label: 'All Devices' },
                        { id: 'desk' as const, label: 'Studio Desk' },
                        { id: 'laptop' as const, label: 'Laptop' },
                        { id: 'phone' as const, label: 'Smartphone' },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => handleSelectShowcaseMode(tab.id)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            heroShowcaseMode === tab.id
                              ? 'bg-[#A3E635] text-[#050706]'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={handlePreviewPassDemo}
                      className="text-[11px] font-mono font-semibold text-[#A3E635] hover:text-lime-300 transition-colors cursor-pointer whitespace-nowrap px-2"
                    >
                      Verify Demo Pass →
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>

            {/* 4-Column Feature Strip */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.25, ease: EASE_OUT_EXPO }}
              className="mt-12 sm:mt-14 rounded-2xl bg-[#0D110E]/90 border border-white/10 backdrop-blur-md shadow-xl overflow-hidden"
            >
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/10">
                {QUICK_HIGHLIGHTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <motion.div
                      key={item.title}
                      whileHover={{ y: -2 }}
                      transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                      className="p-5 sm:p-6 flex items-center gap-3.5 hover:bg-white/[0.03] transition-colors"
                    >
                      <div className="w-10 h-10 rounded-xl bg-lime-400/10 border border-lime-400/30 text-[#A3E635] flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-white leading-snug">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {item.subtitle}
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          </div>
        </section>

        {/* Workspace Workflow Section (Features) */}
        <section id="capabilities" className="scroll-mt-20 max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-16 space-y-10">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
            className="text-center max-w-2xl mx-auto space-y-2.5"
          >
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#A3E635]">
              Workflow Overview
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              YOUR EVENT. EVERY STEP. ONE WORKSPACE.
            </h2>
          </motion.div>

          <div className="relative">
            {/* Subtle Connecting Line Across Stages on Desktop */}
            <div
              aria-hidden="true"
              className="hidden lg:block absolute top-11 left-[12.5%] right-[12.5%] h-px bg-gradient-to-r from-[#A3E635]/15 via-[#A3E635]/45 to-[#A3E635]/15 pointer-events-none"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 relative z-10">
              {WORKSPACE_STAGES.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <motion.article
                    key={item.stage}
                    initial={{ opacity: 0, y: 18 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.15 }}
                    transition={{
                      duration: 0.45,
                      delay: idx * 0.06,
                      ease: EASE_OUT_EXPO,
                    }}
                    className="relative bg-[#0D110E] border border-white/10 hover:border-lime-400/45 rounded-2xl p-6 flex flex-col gap-4 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="w-11 h-11 rounded-xl bg-[#050706] border border-lime-400/35 text-[#A3E635] flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="font-mono text-xs font-bold text-zinc-500 tabular-nums">
                        {item.step}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <h3 className="text-sm sm:text-base font-black tracking-wider text-[#A3E635] uppercase">
                        {item.stage}
                      </h3>
                      <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                  </motion.article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Compact Google SMTP Setup Section (Immediately after Features, before Tutorial Guide) */}
        <section
          id="smtp-guide"
          className="scroll-mt-20 border-t border-white/10 bg-[#080B09]/80 py-10 sm:py-14"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
              className="lg:col-span-5 space-y-4"
            >
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#A3E635]">
                Google SMTP Setup
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                Send official event passes from your own Gmail address.
              </h2>
              <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                Enable 2-Step Verification, generate a 16-character Google App Password, and save it in EventForm to automate confirmations and reminders directly from your Gmail.
              </p>
              <div className="space-y-2 text-xs text-zinc-300">
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#A3E635] shrink-0" />
                  <span>
                    Host: <strong className="font-mono text-white">smtp.gmail.com</strong> · Port{' '}
                    <strong className="font-mono text-white">587</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-[#A3E635] shrink-0" />
                  <span>Stored privately per user account for automated event emails</span>
                </div>
              </div>
              <div className="pt-1">
                <a
                  href="https://myaccount.google.com/security"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] text-xs font-extrabold transition shadow-lg shadow-lime-400/15"
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>Open Google Security Settings</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              </div>
            </motion.div>

            {/* 4 Numbered Expandable Steps */}
            <div className="lg:col-span-7 space-y-2.5">
              {GOOGLE_SMTP_STEPS.map((item) => {
                const isExpanded = activeSmtpStep === item.step;
                return (
                  <div
                    key={item.step}
                    className={`rounded-2xl bg-[#0D110E] border transition-colors overflow-hidden ${
                      isExpanded
                        ? 'border-[#A3E635]/60 shadow-lg shadow-lime-400/10'
                        : 'border-white/10 hover:border-lime-400/30'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveSmtpStep(isExpanded ? null : item.step)}
                      aria-expanded={isExpanded}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg font-mono text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums ${
                            isExpanded
                              ? 'bg-[#A3E635] text-[#050706]'
                              : 'bg-[#050706] border border-white/15 text-[#A3E635]'
                          }`}
                        >
                          {item.step}
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-white truncate">
                          {item.title}
                        </span>
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 text-[#A3E635] shrink-0 transition-transform duration-200 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden"
                        >
                          <div className="px-4 pb-4 pt-0.5 pl-14 text-xs text-zinc-400 leading-relaxed">
                            {item.detail}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Tutorial Guide Showcase Section */}
        <section
          id="walkthrough-video"
          className="scroll-mt-20 border-t border-b border-white/10 bg-[#080B09]/90 py-12 sm:py-16"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
              className="flex flex-col md:flex-row md:items-end justify-between gap-5"
            >
              <div className="space-y-2.5 max-w-2xl">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#A3E635]">
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Tutorial Guide</span>
                </div>
                <h2 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight">
                  How to Use{' '}
                  <span className="italic text-[#A3E635]">Event Form</span>
                </h2>
                <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                  Follow our interactive walkthrough to learn how to create your isolated workspace, configure Gmail App Passwords, and verify attendee passes in minutes.
                </p>
              </div>
              <button
                type="button"
                onClick={onCreateAccount}
                className="self-start md:self-auto min-h-[42px] px-5 py-2.5 rounded-full bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] text-xs font-extrabold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-lg shadow-lime-400/20"
              >
                <span>Create Free Account</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.12 }}
              transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
            >
            <Suspense
              fallback={
                <div className="h-[340px] sm:h-[400px] w-full rounded-3xl bg-[#0D110E] border border-white/10 animate-pulse" />
              }
            >
              <WalkthroughVideoPlayer />
            </Suspense>
            </motion.div>
          </div>
        </section>

        {/* Bottom Conversion CTA Section */}
        <section className="max-w-6xl mx-auto px-4 sm:px-8 py-12 sm:py-16 lg:py-20">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
            className="bg-[#0D110E] border border-lime-400/20 rounded-[28px] p-6 sm:p-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 lg:gap-8 relative overflow-hidden shadow-2xl"
          >
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_left,_rgba(163,230,53,0.12),_transparent_55%)] pointer-events-none" />
            <div className="relative z-10 flex flex-col sm:flex-row items-center text-center sm:text-left gap-4 max-w-xl mx-auto lg:mx-0">
              <div className="w-12 h-12 rounded-2xl bg-lime-400/15 border border-lime-400/30 text-[#A3E635] flex items-center justify-center shrink-0">
                <Users className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                  Join Thousands of Participants
                </h2>
                <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                  Be part of something bigger. Launch your private EventForm workspace today.
                </p>
              </div>
            </div>

            <div className="relative z-10 flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-end gap-3 shrink-0 w-full lg:w-auto">
              <motion.button
                type="button"
                onClick={onCreateAccount}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.985 }}
                className="min-h-[48px] px-6 py-3 rounded-full bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] text-sm font-extrabold shadow-lg shadow-lime-400/20 transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <span>Start Your Registration Today</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </motion.button>
              <button
                type="button"
                onClick={onSignIn}
                className="min-h-[48px] px-6 py-3 rounded-full bg-[#050706] hover:bg-white/10 border border-white/15 text-zinc-200 text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
              >
                Sign In
              </button>
            </div>
          </motion.div>
        </section>
      </main>

      {/* Clean Obsidian Responsive Footer */}
      <footer className="relative z-10 border-t border-white/10 bg-[#050706] text-zinc-400 pt-12 pb-8 sm:pt-16 sm:pb-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-10 pb-10 border-b border-white/10">
            {/* Col 1: Brand & Identity */}
            <div className="sm:col-span-2 lg:col-span-5 space-y-4">
              <BrandLogo variant="dark" size="md" />
              <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-md">
                Register. Participate. Be Part. Dynamic event forms, automated QR verification passes, and private Google SMTP delivery built with strict workspace isolation.
              </p>
            </div>

            {/* Col 2: Support & Help */}
            <div className="lg:col-span-4 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-white">Support & Help</p>
              <ul className="space-y-2.5 text-xs">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModal('support');
                      window.location.hash = 'support';
                    }}
                    className="hover:text-lime-300 transition-colors cursor-pointer text-left flex items-center gap-1.5 text-[#A3E635] font-semibold"
                  >
                    <LifeBuoy className="w-3.5 h-3.5 shrink-0" />
                    <span>Submit Support Ticket</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onOpenPortal}
                    className="hover:text-[#A3E635] transition-colors cursor-pointer text-left"
                  >
                    Attendee Pass Portal
                  </button>
                </li>
                <li className="text-zinc-400 text-[11px] leading-relaxed">
                  Support team reviews all inquiries securely.
                </li>
              </ul>
            </div>

            {/* Col 3: Legal & Account */}
            <div className="lg:col-span-3 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-white">Legal & Account</p>
              <ul className="space-y-2 text-xs">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModal('terms');
                      window.location.hash = 'terms';
                    }}
                    className="hover:text-[#A3E635] transition-colors cursor-pointer text-left"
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
                    className="hover:text-[#A3E635] transition-colors cursor-pointer text-left"
                  >
                    Privacy Policy (2026)
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="hover:text-[#A3E635] transition-colors cursor-pointer text-left"
                  >
                    Sign In to Workspace
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={onCreateAccount}
                    className="hover:text-lime-300 transition-colors cursor-pointer text-left text-[#A3E635] font-semibold"
                  >
                    Create Account →
                  </button>
                </li>
                {!isInstalled && (
                  <li>
                    <button
                      type="button"
                      onClick={() => void handleInstallAppClick()}
                      className="inline-flex items-center gap-1.5 hover:text-[#A3E635] transition-colors cursor-pointer text-left text-zinc-300 font-medium"
                    >
                      <Smartphone className="w-3.5 h-3.5 text-[#A3E635] shrink-0" />
                      <span>{isInstallable ? 'Install App' : 'Download App to Phone'}</span>
                    </button>
                  </li>
                )}
              </ul>
            </div>
          </div>

          {/* Bottom Bar: Copyright & Brand Credit */}
          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-zinc-400 text-center sm:text-left">
            <div className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2">
              <span className="whitespace-nowrap">© 2026 EventForm</span>
              <span className="hidden sm:inline text-zinc-700">·</span>
              <span className="text-zinc-300 font-medium whitespace-nowrap">
                Powered by <span className="text-[#A3E635] italic font-bold">ForgeX</span> Network
              </span>
            </div>
            <div className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-400 whitespace-nowrap">
              <ShieldCheck className="w-3.5 h-3.5 text-[#A3E635] shrink-0" />
              <span>Secure Multi-Tenant Architecture</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Support Ticket Modal & Legal Modals (Matched Obsidian + Electric Lime Theme) */}
      <AnimatePresence>
        {activeModal === 'support' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-4 bg-[#050706]/85 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
              className="bg-[#0D110E] border border-lime-400/25 rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl shadow-black/90 overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 bg-[#080B09]">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-lime-400/15 text-[#A3E635] border border-lime-400/30 flex items-center justify-center shrink-0">
                    <LifeBuoy className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white tracking-tight">
                      Platform Support Desk
                    </h3>
                    <p className="text-[11px] text-zinc-400">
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
                  className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 flex items-center justify-center transition cursor-pointer shrink-0"
                  aria-label="Close support modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Form */}
              <form
                onSubmit={handlePublicSupportSubmit}
                className="p-5 sm:p-6 overflow-y-auto space-y-4 text-xs sm:text-sm"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Your Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={supportName}
                      onChange={(e) => setSupportName(e.target.value)}
                      placeholder="e.g. Alex Morgan"
                      className="w-full px-3 py-2 rounded-xl bg-[#050706] border border-white/10 text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Your Email Address <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="email"
                      value={supportEmail}
                      onChange={(e) => setSupportEmail(e.target.value)}
                      placeholder="name@company.com"
                      required
                      className="w-full px-3 py-2 rounded-xl bg-[#050706] border border-white/10 text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Category
                    </label>
                    <select
                      value={supportCategory}
                      onChange={(e) => setSupportCategory(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-xl bg-[#050706] border border-white/10 text-zinc-200 focus:outline-none focus:border-[#A3E635] text-xs"
                    >
                      <option value="smtp_email">Google SMTP & Email</option>
                      <option value="form_builder">Form Builder & Links</option>
                      <option value="account_security">Account & Access</option>
                      <option value="checkin_passes">Check-In & QR Passes</option>
                      <option value="bug_other">General Bug / Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Priority Level
                    </label>
                    <select
                      value={supportPriority}
                      onChange={(e) => setSupportPriority(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-xl bg-[#050706] border border-white/10 text-zinc-200 focus:outline-none focus:border-[#A3E635] text-xs"
                    >
                      <option value="normal">Normal</option>
                      <option value="high">High Priority</option>
                      <option value="urgent">Urgent Blocker</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Subject / Summary <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={supportSubject}
                    onChange={(e) => setSupportSubject(e.target.value)}
                    placeholder="e.g. Cannot connect Gmail 16-character App Password"
                    required
                    className="w-full px-3 py-2 rounded-xl bg-[#050706] border border-white/10 text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Problem Description <span className="text-rose-400">*</span>
                  </label>
                  <textarea
                    value={supportDescription}
                    onChange={(e) => setSupportDescription(e.target.value)}
                    rows={4}
                    placeholder="Describe what went wrong, any error codes, or details to help us assist you..."
                    required
                    className="w-full px-3 py-2 rounded-xl bg-[#050706] border border-white/10 text-white placeholder-zinc-500 focus:outline-none focus:border-[#A3E635] text-xs leading-relaxed"
                  />
                </div>

                <div className="p-3 rounded-xl bg-lime-400/10 border border-lime-400/25 flex items-start gap-2.5 text-xs text-lime-200">
                  <AlertCircle className="w-4 h-4 text-[#A3E635] shrink-0 mt-0.5" />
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
                    className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 text-xs font-semibold transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={supportSubmitting}
                    className="px-5 py-2.5 rounded-xl bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] text-xs font-extrabold transition shadow-lg shadow-lime-400/20 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050706]/85 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
              className="bg-[#0D110E] border border-lime-400/25 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl shadow-black/90 overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-6 py-4 border-b border-white/10 bg-[#080B09] flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-lime-400/15 text-[#A3E635] border border-lime-400/30 flex items-center justify-center">
                    {activeModal === 'privacy' ? (
                      <ShieldCheck className="w-4 h-4" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white tracking-tight">
                      {activeModal === 'terms' ? 'Terms of Use' : 'Privacy Policy'}
                    </h3>
                    <p className="text-[11px] text-zinc-400">
                      Effective Date: January 1, 2026 · EventForm by{' '}
                      <span className="text-[#A3E635] font-semibold">ForgeX Network</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal(null);
                    window.location.hash = '';
                  }}
                  className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 flex items-center justify-center transition cursor-pointer"
                  aria-label="Close legal terms modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Content */}
              <div className="p-6 overflow-y-auto space-y-4 text-xs sm:text-sm text-zinc-300 leading-relaxed bg-[#0D110E]">
                {activeModal === 'terms' ? (
                  <>
                    <section className="p-4 rounded-xl bg-[#050706] border border-white/10 space-y-1.5">
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <span className="font-mono text-[#A3E635]">01.</span>
                        <span>Acceptance of Terms</span>
                      </h4>
                      <p className="text-zinc-400">
                        By accessing or using EventForm, you agree to be bound by these 2026 Terms of Use and all applicable laws. EventForm provides multi-tenant event registration workflows, QR attendance verification, and custom form publishing services.
                      </p>
                    </section>
                    <section className="p-4 rounded-xl bg-[#050706] border border-white/10 space-y-1.5">
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <span className="font-mono text-[#A3E635]">02.</span>
                        <span>Workspace Ownership &amp; Tenant Isolation</span>
                      </h4>
                      <p className="text-zinc-400">
                        Each workspace owner is granted isolated access to their events, guest rosters, and form questions. You are responsible for safeguarding your workspace access credentials. Unauthorized sharing or extraction of attendee personally identifiable information (PII) is strictly prohibited.
                      </p>
                    </section>
                    <section className="p-4 rounded-xl bg-[#050706] border border-white/10 space-y-1.5">
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <span className="font-mono text-[#A3E635]">03.</span>
                        <span>Google SMTP &amp; Email Responsibilities</span>
                      </h4>
                      <p className="text-zinc-400">
                        When connecting your Gmail App Password for transactional pass dispatch, you verify that you hold authorization to send messages from that address. Credentials stored in your account settings are protected and used solely for dispatching requested passes and reminder notices.
                      </p>
                    </section>
                    <section className="p-4 rounded-xl bg-[#050706] border border-white/10 space-y-1.5">
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <span className="font-mono text-[#A3E635]">04.</span>
                        <span>Public Registration &amp; Attendee Passes</span>
                      </h4>
                      <p className="text-zinc-400">
                        Registrants submitting public forms at{' '}
                        <code className="px-1.5 py-0.5 rounded bg-lime-400/10 text-[#A3E635] font-mono text-xs">
                          /f/slug
                        </code>{' '}
                        receive unique verification passes (<span className="font-mono text-zinc-200">EVT-2026-XXXX</span>). Event organizers are solely responsible for honoring admissions and adhering to venue safety guidelines.
                      </p>
                    </section>
                  </>
                ) : (
                  <>
                    <section className="p-4 rounded-xl bg-[#050706] border border-white/10 space-y-1.5">
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <span className="font-mono text-[#A3E635]">01.</span>
                        <span>Information We Collect</span>
                      </h4>
                      <p className="text-zinc-400">
                        We collect account details provided upon registration (name, email) and event configuration data. For attendees, we collect responses submitted through organizer registration forms, including contact fields, pass reference codes, and door check-in timestamps.
                      </p>
                    </section>
                    <section className="p-4 rounded-xl bg-[#050706] border border-white/10 space-y-1.5">
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <span className="font-mono text-[#A3E635]">02.</span>
                        <span>Zero Data Selling Commitment</span>
                      </h4>
                      <p className="text-zinc-400">
                        ForgeX Network does NOT sell, rent, or monetize attendee data or organizer lists to third-party advertising networks. Your event roster belongs entirely to you.
                      </p>
                    </section>
                    <section className="p-4 rounded-xl bg-[#050706] border border-white/10 space-y-1.5">
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <span className="font-mono text-[#A3E635]">03.</span>
                        <span>Private Credential Storage</span>
                      </h4>
                      <p className="text-zinc-400">
                        Private outgoing SMTP credentials (such as Google 16-character App Passwords) and workspace access preferences are stored privately inside your isolated account settings.
                      </p>
                    </section>
                    <section className="p-4 rounded-xl bg-[#050706] border border-white/10 space-y-1.5">
                      <h4 className="font-bold text-white text-sm flex items-center gap-2">
                        <span className="font-mono text-[#A3E635]">04.</span>
                        <span>Data Retention &amp; Deletion</span>
                      </h4>
                      <p className="text-zinc-400">
                        Workspace owners can export registration rosters anytime as CSV files. Data persists reliably across sessions, and organizers maintain full control to archive or delete past event records.
                      </p>
                    </section>
                  </>
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-3.5 border-t border-white/10 bg-[#080B09] flex items-center justify-between">
                <span className="text-[11px] text-zinc-400">
                  © 2026 EventForm · All rights reserved
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal(null);
                    window.location.hash = '';
                  }}
                  className="px-5 py-2 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] rounded-xl text-xs font-extrabold transition shadow-lg shadow-lime-400/20 cursor-pointer"
                >
                  I Understand &amp; Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
        {activeModal === 'install' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050706]/85 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
              className="bg-[#0D110E] border border-lime-400/25 rounded-2xl max-w-md w-full p-6 shadow-2xl shadow-black/90 space-y-5"
            >
              <div className="flex items-start justify-between border-b border-white/10 pb-4 gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-lime-400/15 text-[#A3E635] border border-lime-400/30 flex items-center justify-center shrink-0">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white tracking-tight">
                      Download EventForm to Phone
                    </h3>
                    <p className="text-[11px] text-zinc-400">
                      Install as a standalone app for quick mobile access
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 flex items-center justify-center transition cursor-pointer shrink-0"
                  aria-label="Close install instructions"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3 text-xs text-zinc-300">
                {isEmbedded && (
                  <div className="p-3.5 rounded-xl bg-lime-400/10 border border-lime-400/30 space-y-1">
                    <div className="font-bold text-[#A3E635]">Open in Browser Tab First</div>
                    <p className="text-[11px] leading-relaxed text-zinc-200">
                      Browsers disable one-tap PWA install inside embedded preview frames. Open this URL directly in Chrome or Safari on your phone for instant one-tap install.
                    </p>
                  </div>
                )}
                <div className={`p-3.5 rounded-xl bg-[#050706] border space-y-1 ${!isIOS ? 'border-lime-400/35' : 'border-white/10'}`}>
                  <div className="font-bold text-[#A3E635]">Android (Chrome / Edge / Samsung Internet)</div>
                  <p className="text-[11px] leading-relaxed text-zinc-400">
                    Open the browser menu (<span className="text-white font-semibold">⋮</span>) and tap <span className="text-white font-semibold">Install app</span> or <span className="text-white font-semibold">Add to Home screen</span>.
                  </p>
                </div>
                <div className={`p-3.5 rounded-xl bg-[#050706] border space-y-1 ${isIOS ? 'border-lime-400/35' : 'border-white/10'}`}>
                  <div className="font-bold text-[#A3E635]">iPhone &amp; iPad (Safari)</div>
                  <p className="text-[11px] leading-relaxed text-zinc-400">
                    Tap the Safari <span className="text-white font-semibold">Share (⎋)</span> button, scroll down, and tap <span className="text-white font-semibold">Add to Home Screen</span>.
                  </p>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="px-5 py-2 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] rounded-xl text-xs font-extrabold transition cursor-pointer"
                >
                  Got It
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
