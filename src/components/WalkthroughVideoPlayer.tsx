import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Subtitles,
  SkipBack,
  SkipForward,
  Check,
  Mail,
  QrCode,
  Layers,
  Lock,
  Send,
  KeyRound,
  ShieldCheck,
  UserPlus,
  LayoutDashboard,
  Sparkles,
  ExternalLink,
  Copy,
  Music,
} from 'lucide-react';
import videoCoverImg from '../assets/images/walkthrough_video_cover_1796206701717.jpg';

export interface WalkthroughChapter {
  id: string;
  number: string;
  title: string;
  shortTitle: string;
  startSec: number;
  endSec: number;
  captions: Array<{ atSec: number; text: string }>;
}

const TOTAL_DURATION_SEC = 200;

const CHAPTERS: WalkthroughChapter[] = [
  {
    id: 'demo_account',
    number: '01',
    title: 'Demo Account Creation & Workspace Sign Up',
    shortTitle: 'Demo Account',
    startSec: 0,
    endSec: 30,
    captions: [
      {
        atSec: 0,
        text: 'Click "Create Account" on the Home page to open the EventForm registration screen.',
      },
      {
        atSec: 9,
        text: 'Fill in your Name or Organization (e.g. Grace Outreach Demo), Email Address, and a strong password—or click Continue with Google.',
      },
      {
        atSec: 20,
        text: 'Within seconds, Forgex Network provisions your private workspace, keeping all your events and attendee data isolated.',
      },
    ],
  },
  {
    id: 'dashboard_tour',
    number: '02',
    title: 'Complete Dashboard & Navigation Walkthrough',
    shortTitle: 'Dashboard Tour',
    startSec: 30,
    endSec: 65,
    captions: [
      {
        atSec: 30,
        text: 'Your Overview screen displays live KPI metrics: Total Events, Active Forms, Attendee Submissions, and Checked-In Guests.',
      },
      {
        atSec: 42,
        text: 'Tap the classical three-bar Menu button at the top right to open all modules across mobile, tablet, or desktop.',
      },
      {
        atSec: 54,
        text: 'Navigate smoothly between My Forms, Create Form, Responses, Bulk Reg, Check-In Scanner, Email Centre, and Account Settings.',
      },
    ],
  },
  {
    id: 'form_builder',
    number: '03',
    title: 'Building Forms & Sharing Public Registration Links',
    shortTitle: 'Forms & Portal',
    startSec: 65,
    endSec: 95,
    captions: [
      {
        atSec: 65,
        text: 'Open Create Form to set your event title, date, venue address, custom accent color, and registration questions.',
      },
      {
        atSec: 75,
        text: 'Click Publish Form to unlock your dedicated link (e.g. /f/annual-summit) that guests can submit with zero login required.',
      },
      {
        atSec: 85,
        text: 'Every registrant receives an instant reference pass (EVT-2026-XXXX) verifiable anytime on the public Attendee Portal.',
      },
    ],
  },
  {
    id: 'google_app_password',
    number: '04',
    title: 'Google Account: Generate Your 16-Char App Password',
    shortTitle: 'Google App Pass',
    startSec: 95,
    endSec: 135,
    captions: [
      {
        atSec: 95,
        text: 'Step 1: Open myaccount.google.com and sign into the Gmail account you want to send event emails from.',
      },
      {
        atSec: 105,
        text: 'Step 2: Go to Security → "How you sign in to Google" and make sure 2-Step Verification is turned ON.',
      },
      {
        atSec: 116,
        text: 'Step 3: Search for "App passwords" (or visit myaccount.google.com/apppasswords), type app name "EventForm", and click Create.',
      },
      {
        atSec: 126,
        text: 'Step 4: Copy the 16-character password Google displays (never use your normal Gmail password for SMTP).',
      },
    ],
  },
  {
    id: 'smtp_connect',
    number: '05',
    title: 'Connect SMTP in Account Settings & Send Campaigns',
    shortTitle: 'SMTP & Emails',
    startSec: 135,
    endSec: 165,
    captions: [
      {
        atSec: 135,
        text: 'Return to EventForm → Menu → Account Settings and scroll to Gmail & Outgoing SMTP Server Configuration.',
      },
      {
        atSec: 145,
        text: 'Enter Host: smtp.gmail.com, Port: 587, your Gmail address, and paste your 16-character Google App Password.',
      },
      {
        atSec: 155,
        text: 'Click "Test Connection" to confirm delivery, click "Save SMTP Settings", then use Email Centre for event-tailored campaigns.',
      },
    ],
  },
  {
    id: 'checkin_pin',
    number: '06',
    title: 'Live Check-In Desk, Exports & Workspace PIN Lock',
    shortTitle: 'Check-In & PIN',
    startSec: 165,
    endSec: 200,
    captions: [
      {
        atSec: 165,
        text: 'On event day, open Check-In to scan QR passes or search guest names, while Responses lets you filter and export CSVs.',
      },
      {
        atSec: 177,
        text: 'For desk agents, Bulk Reg records walk-in delegates in seconds with instant pass generation.',
      },
      {
        atSec: 188,
        text: 'Finally, set a personal Workspace Lock PIN (4–8 chars) & Auto-Lock Timeout in Account Settings to secure your screen.',
      },
    ],
  },
];

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export const WalkthroughVideoPlayer: React.FC = () => {
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [showCaptions, setShowCaptions] = useState<boolean>(true);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('eventform_tutorial_voice') !== 'false';
  });
  const [musicEnabled, setMusicEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('eventform_tutorial_music') !== 'false';
  });

  const lastSpokenCaptionRef = useRef<string>('');
  const audioCtxRef = useRef<AudioContext | null>(null);
  const musicTimerRef = useRef<any>(null);

  const activeChapter =
    CHAPTERS.find((c) => currentTime >= c.startSec && currentTime < c.endSec) ||
    CHAPTERS[CHAPTERS.length - 1];

  const activeCaptionObj =
    [...activeChapter.captions].reverse().find((cap) => currentTime >= cap.atSec) ||
    activeChapter.captions[0];

  // Ambient Web Audio Background Music Synthesis
  useEffect(() => {
    if (!isPlaying || !musicEnabled) {
      if (musicTimerRef.current) {
        clearInterval(musicTimerRef.current);
        musicTimerRef.current = null;
      }
      if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
        audioCtxRef.current.suspend().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const chords = [
        [261.63, 329.63, 392.00, 493.88], // Cmaj7
        [220.00, 261.63, 329.63, 392.00], // Am7
        [174.61, 261.63, 329.63, 440.00], // Fmaj7
        [196.00, 246.94, 293.66, 392.00], // G
      ];
      let chordIndex = 0;

      const playChord = () => {
        if (!ctx || ctx.state !== 'running') return;
        const now = ctx.currentTime;
        const freqs = chords[chordIndex % chords.length];
        chordIndex++;

        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(0.0001, now);
        masterGain.gain.exponentialRampToValueAtTime(0.035, now + 0.6);
        masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.5);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(650, now);

        masterGain.connect(filter);
        filter.connect(ctx.destination);

        freqs.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          osc.type = i % 2 === 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(freq, now);
          osc.connect(masterGain);
          osc.start(now + i * 0.08);
          osc.stop(now + 2.6);
        });
      };

      playChord();
      musicTimerRef.current = setInterval(playChord, 2600);
    } catch {
      // AudioContext unavailable or autoplay blocked
    }

    return () => {
      if (musicTimerRef.current) {
        clearInterval(musicTimerRef.current);
        musicTimerRef.current = null;
      }
    };
  }, [isPlaying, musicEnabled]);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = setInterval(() => {
      setCurrentTime((prev) => {
        if (prev + 0.25 >= TOTAL_DURATION_SEC) {
          setIsPlaying(false);
          return TOTAL_DURATION_SEC;
        }
        return prev + 0.25;
      });
    }, 250);
    return () => clearInterval(interval);
  }, [isPlaying]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (!voiceEnabled || !isPlaying) {
      window.speechSynthesis.cancel();
      return;
    }

    const line = activeCaptionObj?.text;
    if (line && line !== lastSpokenCaptionRef.current) {
      lastSpokenCaptionRef.current = line;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(line);
      utterance.rate = 1.02;
      utterance.pitch = 1.0;
      window.speechSynthesis.speak(utterance);
    }
  }, [voiceEnabled, isPlaying, activeCaptionObj?.text]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const handleTogglePlay = () => {
    if (currentTime >= TOTAL_DURATION_SEC) {
      setCurrentTime(0);
      lastSpokenCaptionRef.current = '';
      setIsPlaying(true);
      return;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleSelectChapter = (chapter: WalkthroughChapter, autoStart = true) => {
    lastSpokenCaptionRef.current = '';
    setCurrentTime(chapter.startSec);
    if (autoStart) setIsPlaying(true);
  };

  const handleStepChapter = (direction: -1 | 1) => {
    const idx = CHAPTERS.findIndex((c) => c.id === activeChapter.id);
    const nextIdx = Math.max(0, Math.min(CHAPTERS.length - 1, idx + direction));
    handleSelectChapter(CHAPTERS[nextIdx], isPlaying);
  };

  const handleRestart = () => {
    lastSpokenCaptionRef.current = '';
    setCurrentTime(0);
    setIsPlaying(true);
  };

  const chapterProgress = Math.min(
    1,
    Math.max(
      0,
      (currentTime - activeChapter.startSec) /
        Math.max(1, activeChapter.endSec - activeChapter.startSec)
    )
  );

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-indigo-400">
            Interactive Video Guide
          </p>
          <h2 className="text-lg sm:text-2xl font-extrabold text-white tracking-tight mt-0.5">
            Complete Walkthrough: Demo Account, Dashboard & Google SMTP Setup
          </h2>
        </div>
        <span className="font-mono tabular-nums text-xs text-slate-400 shrink-0">
          6 Chapters · {formatSeconds(TOTAL_DURATION_SEC)}
        </span>
      </div>

      {/* Classical Video Screen Frame (Seamless on mobile, true 16:9 on desktop) */}
      <div className="rounded-xl sm:rounded-2xl bg-slate-900 border-0 sm:border border-slate-800 shadow-2xl shadow-black/50 overflow-hidden">
        <div className="relative min-h-[300px] sm:min-h-[340px] lg:aspect-video bg-slate-950 overflow-hidden flex flex-col justify-between p-4 sm:p-6">
          {/* Architectural Backdrop Lighting */}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_rgba(79,70,229,0.22),_transparent_60%),radial-gradient(ellipse_at_bottom_left,_rgba(14,165,233,0.14),_transparent_55%)] pointer-events-none" />

          {/* Top Frame Bar */}
          <div className="relative z-10 flex items-center justify-between gap-3 text-xs text-slate-300 border-b border-slate-800/80 pb-2.5">
            <div className="font-semibold tracking-tight truncate">
              <span className="font-mono text-indigo-400 mr-2">{activeChapter.number}.</span>
              {activeChapter.title}
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
              {isPlaying ? 'Playing' : currentTime > 0 ? 'Paused' : 'Ready'}
            </div>
          </div>

          {/* Interactive Animated Stage Area */}
          <div className="relative z-10 flex-1 flex items-center justify-center py-3 sm:py-4">
            <AnimatePresence mode="wait">
              {/* CHAPTER 1: DEMO ACCOUNT CREATION */}
              {activeChapter.id === 'demo_account' && (
                <motion.div
                  key="scene-demo-account"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="w-full max-w-lg bg-slate-900/95 border border-slate-700/80 rounded-xl p-4 shadow-xl space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <UserPlus className="w-4 h-4 text-indigo-400" />
                      <span>Demo Account Sign Up · EventForm</span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-400">
                      {chapterProgress > 0.7 ? 'Workspace Ready' : 'Step 1 of 3'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                    <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                      <span className="text-slate-500 block text-[10px]">Name / Organization</span>
                      <span className="text-slate-100 font-semibold">
                        {chapterProgress > 0.2 ? 'Grace Summit Demo' : 'Enter name...'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                      <span className="text-slate-500 block text-[10px]">Email Address</span>
                      <span className="font-mono text-slate-100 truncate block">
                        {chapterProgress > 0.35 ? 'demo@events-org.com' : 'name@company.com'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="text-[11px] text-slate-400 truncate">
                      {chapterProgress > 0.65
                        ? 'Account synced cleanly to isolated workspace'
                        : 'Option A: Create with Email · Option B: Continue with Google'}
                    </div>
                    <span className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold shrink-0">
                      {chapterProgress > 0.7 ? 'Workspace Created' : 'Create Account'}
                    </span>
                  </div>
                </motion.div>
              )}

              {/* CHAPTER 2: FULL DASHBOARD TOUR */}
              {activeChapter.id === 'dashboard_tour' && (
                <motion.div
                  key="scene-dashboard"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="w-full max-w-lg bg-slate-900/95 border border-slate-700/80 rounded-xl p-4 shadow-xl space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <LayoutDashboard className="w-4 h-4 text-indigo-400" />
                      <span>Workspace Overview & Slide-Over Menu</span>
                    </div>
                    <span className="text-[11px] font-mono text-indigo-300">
                      ≡ Menu Drawer
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                      <div className="text-[10px] text-slate-400">Events</div>
                      <div className="text-sm font-extrabold font-mono tabular-nums text-white mt-0.5">04</div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                      <div className="text-[10px] text-slate-400">Registrations</div>
                      <div className="text-sm font-extrabold font-mono tabular-nums text-indigo-300 mt-0.5">248</div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                      <div className="text-[10px] text-slate-400">Checked In</div>
                      <div className="text-sm font-extrabold font-mono tabular-nums text-emerald-400 mt-0.5">194</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-300 pt-1">
                    {['Overview', 'My Forms', 'Create Form', 'Responses', 'Bulk Reg', 'Check-In', 'Email Centre', 'Account Settings'].map(
                      (tab, i) => (
                        <span
                          key={tab}
                          className={`px-2 py-1 rounded-md border ${
                            Math.floor(chapterProgress * 8) === i
                              ? 'bg-indigo-600 border-indigo-500 text-white font-bold'
                              : 'bg-slate-950 border-slate-800 text-slate-400'
                          }`}
                        >
                          {tab}
                        </span>
                      )
                    )}
                  </div>
                </motion.div>
              )}

              {/* CHAPTER 3: FORM BUILDER & PUBLIC LINKS */}
              {activeChapter.id === 'form_builder' && (
                <motion.div
                  key="scene-forms"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="w-full max-w-lg bg-slate-900/95 border border-slate-700/80 rounded-xl p-4 shadow-xl space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <Layers className="w-4 h-4 text-indigo-400" />
                      <span>Create Form & Public Attendee Pass</span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-400">
                      {chapterProgress > 0.45 ? '/f/annual-summit' : 'Editing Questions'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-200">
                      1. Full Name <span className="text-rose-400">*</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-200">
                      2. Email & Phone <span className="text-rose-400">*</span>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between text-[11px]">
                    <span className="text-slate-300">
                      Pass Generated: <strong className="font-mono text-indigo-300">EVT-2026-9A2F</strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-semibold">
                      {chapterProgress > 0.5 ? 'Published Live' : 'Publish Form'}
                    </span>
                  </div>
                </motion.div>
              )}

              {/* CHAPTER 4: GOOGLE ACCOUNT -> 2FA -> APP PASSWORD */}
              {activeChapter.id === 'google_app_password' && (
                <motion.div
                  key="scene-google-smtp"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="w-full max-w-lg bg-slate-900/95 border border-slate-700/80 rounded-xl p-4 shadow-xl space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <ExternalLink className="w-4 h-4 text-sky-400" />
                      <span>myaccount.google.com → Security</span>
                    </div>
                    <span className="text-[11px] font-mono text-sky-400">
                      Google App Password
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div
                      className={`p-2 rounded-lg border ${
                        chapterProgress < 0.35
                          ? 'bg-indigo-600/20 border-indigo-500 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      <span className="font-mono text-[10px] block text-indigo-300">Step 1</span>
                      Open Security
                    </div>
                    <div
                      className={`p-2 rounded-lg border ${
                        chapterProgress >= 0.35 && chapterProgress < 0.68
                          ? 'bg-indigo-600/20 border-indigo-500 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      <span className="font-mono text-[10px] block text-indigo-300">Step 2</span>
                      2-Step Verify ON
                    </div>
                    <div
                      className={`p-2 rounded-lg border ${
                        chapterProgress >= 0.68
                          ? 'bg-indigo-600/20 border-indigo-500 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      <span className="font-mono text-[10px] block text-indigo-300">Step 3</span>
                      App Passwords
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <span className="text-[10px] text-slate-500 block">
                        App Name: EventForm → Generated 16-char Code
                      </span>
                      <span className="font-mono text-emerald-300 font-bold tracking-widest">
                        xkqp wvrm tnbz lhyc
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 text-slate-200 shrink-0">
                      <Copy className="w-3 h-3" /> Copy
                    </span>
                  </div>
                </motion.div>
              )}

              {/* CHAPTER 5: ACCOUNT SETTINGS SMTP + EMAIL CENTRE */}
              {activeChapter.id === 'smtp_connect' && (
                <motion.div
                  key="scene-smtp-connect"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="w-full max-w-lg bg-slate-900/95 border border-slate-700/80 rounded-xl p-4 shadow-xl space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-white">
                      <Mail className="w-4 h-4 text-indigo-400" />
                      <span>Account Settings → Save & Test SMTP</span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-400 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {chapterProgress > 0.55 ? 'SMTP Verified' : 'AES-256 Vault'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div className="col-span-2 p-2 rounded-lg bg-slate-950 border border-slate-800">
                      <span className="text-slate-500 block text-[10px]">Host</span>
                      <span className="font-mono text-slate-100">smtp.gmail.com</span>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                      <span className="text-slate-500 block text-[10px]">Port</span>
                      <span className="font-mono text-slate-100 tabular-nums">587</span>
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 text-slate-300 truncate">
                      <Send className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <span className="truncate">
                        {chapterProgress > 0.65
                          ? 'Email Centre: Sending tailored passes cleanly'
                          : 'Paste 16-char password → Test Connection → Save'}
                      </span>
                    </div>
                    <span className="text-emerald-400 font-semibold shrink-0 inline-flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" /> Ready
                    </span>
                  </div>
                </motion.div>
              )}

              {/* CHAPTER 6: CHECK-IN & PERSONAL PIN LOCK */}
              {activeChapter.id === 'checkin_pin' && (
                <motion.div
                  key="scene-security"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25 }}
                  className="w-full max-w-lg bg-slate-900/95 border border-slate-700/80 rounded-xl p-4 shadow-xl grid grid-cols-1 sm:grid-cols-2 gap-3"
                >
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <QrCode className="w-4 h-4 text-emerald-400" />
                      <span>Check-In & CSV Export</span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">Pass: EVT-2026-9A2F</div>
                    <div className="text-[11px] text-emerald-400 font-semibold inline-flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" /> Marked Attended
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <KeyRound className="w-4 h-4 text-indigo-400" />
                      <span>Workspace Lock PIN</span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">PIN: •••• (SHA-256)</div>
                    <div className="text-[11px] text-indigo-300 font-semibold inline-flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5" /> Auto-Lock: 10 min idle
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Professional Opaque Video Cover Thumbnail & Play Overlay on initial idle state */}
            {!isPlaying && currentTime === 0 && (
              <div className="absolute inset-0 z-20 bg-slate-950 overflow-hidden">
                <img
                  src={videoCoverImg}
                  alt="Walkthrough Video Thumbnail"
                  className="w-full h-full object-cover select-none opacity-100"
                />
                {/* Subtle gradient vignette at bottom only for text contrast */}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent pointer-events-none" />
                
                {/* Duration pill badge in top right */}
                <div className="absolute top-4 right-4 z-30 px-2.5 py-1 rounded-lg bg-black/80 backdrop-blur-md border border-white/10 text-[11px] font-mono font-bold text-white shadow-md">
                  3:20
                </div>

                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label="Play complete platform walkthrough video"
                  className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3.5 p-4 cursor-pointer group text-center bg-black/20 hover:bg-black/10 transition-colors"
                >
                  <span className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-indigo-600 group-hover:bg-indigo-500 text-white shadow-2xl shadow-indigo-600/70 flex items-center justify-center transition-all group-hover:scale-110 border-2 border-white/40">
                    <Play className="w-7 h-7 sm:w-8 sm:h-8 ml-1 fill-current" />
                  </span>
                  <div>
                    <div className="text-base sm:text-lg font-extrabold text-white tracking-tight drop-shadow-lg">
                      Play Full Walkthrough Video
                    </div>
                    <div className="text-xs text-slate-200 mt-0.5 drop-shadow">
                      Demo account, dashboard tour, Google SMTP App Password & PIN security
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Captions Bar */}
          {showCaptions && (
            <div className="relative z-10 px-3.5 py-2.5 rounded-lg bg-slate-950/95 border border-slate-800 text-xs sm:text-[13px] text-slate-200 leading-relaxed text-center">
              {activeCaptionObj.text}
            </div>
          )}
        </div>

        {/* Transport Controls */}
        <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 bg-slate-900 border-t-0 sm:border-t border-slate-800 space-y-2.5">
          <div className="flex items-center gap-3">
            <span className="font-mono tabular-nums text-[11px] text-slate-400 w-10 shrink-0">
              {formatSeconds(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={TOTAL_DURATION_SEC}
              step={0.5}
              value={currentTime}
              onChange={(e) => {
                lastSpokenCaptionRef.current = '';
                setCurrentTime(Number(e.target.value));
              }}
              aria-label="Seek walkthrough video timeline"
              className="flex-1 h-1.5 accent-indigo-500 bg-slate-800 rounded-lg cursor-pointer"
            />
            <span className="font-mono tabular-nums text-[11px] text-slate-400 w-10 text-right shrink-0">
              {formatSeconds(TOTAL_DURATION_SEC)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'Pause' : currentTime >= TOTAL_DURATION_SEC ? 'Replay' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleStepChapter(-1)}
                aria-label="Previous chapter"
                className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => handleStepChapter(1)}
                aria-label="Next chapter"
                className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleRestart}
                aria-label="Restart walkthrough"
                className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowCaptions((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  showCaptions
                    ? 'bg-slate-800 text-white border-slate-700'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                <Subtitles className="w-3.5 h-3.5" />
                <span>Captions</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMusicEnabled((prev) => {
                    const next = !prev;
                    localStorage.setItem('eventform_tutorial_music', String(next));
                    return next;
                  });
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  musicEnabled
                    ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                <Music className="w-3.5 h-3.5" />
                <span>{musicEnabled ? 'Music On' : 'Music'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setVoiceEnabled((prev) => {
                    const next = !prev;
                    localStorage.setItem('eventform_tutorial_voice', String(next));
                    if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                      window.speechSynthesis.cancel();
                    }
                    return next;
                  });
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  voiceEnabled
                    ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span>{voiceEnabled ? 'Voice On' : 'Voice'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 6-Chapter Selector (Seamless & unboxed on mobile, structured grid on desktop) */}
      <div className="flex sm:grid sm:grid-cols-3 lg:grid-cols-6 gap-2 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
        {CHAPTERS.map((chap) => {
          const isActive = chap.id === activeChapter.id;
          return (
            <button
              key={chap.id}
              type="button"
              onClick={() => handleSelectChapter(chap, true)}
              className={`p-2.5 sm:p-3 rounded-lg sm:rounded-xl border-0 sm:border text-left transition-colors cursor-pointer shrink-0 min-w-[130px] sm:min-w-0 ${
                isActive
                  ? 'bg-indigo-600/25 sm:bg-indigo-600/15 sm:border-indigo-500/60 text-white font-bold'
                  : 'bg-transparent sm:bg-slate-900/65 sm:border-slate-800/80 text-slate-400 hover:text-slate-200 hover:bg-slate-900/30'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums mb-1">
                <span className={isActive ? 'text-indigo-300 font-bold' : 'text-slate-500'}>
                  {chap.number}
                </span>
                <span>{formatSeconds(chap.startSec)}</span>
              </div>
              <div className="text-xs font-semibold leading-snug truncate">{chap.shortTitle}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
