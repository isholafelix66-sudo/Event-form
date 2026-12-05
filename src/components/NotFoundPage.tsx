import React from 'react';
import { ShieldAlert, KeyRound, ArrowLeft } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface NotFoundPageProps {
  onOpenPortal?: () => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({ onOpenPortal }) => {
  return (
    <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex flex-col items-center justify-center p-6 text-center select-none relative overflow-hidden">
      <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[480px] h-[260px] bg-[#C0FD02]/10 rounded-full blur-[120px] pointer-events-none" />

      <div className="mb-6 relative z-10">
        <BrandLogo variant="dark" size="lg" />
      </div>

      <div className="max-w-md w-full bg-[#0F1B15] border border-white/10 rounded-3xl p-8 shadow-2xl relative overflow-hidden z-10">
        {/* Top Accent Bar */}
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-[#C0FD02]" />

        {/* Shield Badge */}
        <div className="mx-auto w-16 h-16 bg-[#C0FD02]/15 border border-[#C0FD02]/35 rounded-2xl flex items-center justify-center text-[#C0FD02] mb-5 shadow-inner">
          <ShieldAlert className="w-8 h-8" />
        </div>

        <span className="inline-block px-3 py-1 bg-[#C0FD02]/15 border border-[#C0FD02]/30 rounded-full text-xs font-mono font-semibold text-[#C0FD02] uppercase tracking-widest mb-3">
          Event Registration Platform
        </span>

        <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-[#E8E8E8] mb-2">
          Registrant Portal & Events
        </h1>

        <p className="text-[#E8E8E8]/70 text-sm leading-relaxed mb-6">
          Access your existing registration pass and manage your dependents using your unique Registration Code, or explore active event registration forms.
        </p>

        <div className="space-y-3 pt-4 border-t border-white/10">
          <button
            onClick={() => {
              window.location.hash = 'portal';
              if (onOpenPortal) onOpenPortal();
              else window.location.reload();
            }}
            className="w-full py-3 px-4 bg-[#C0FD02] hover:bg-[#C0FD02]/90 text-[#0A140F] rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-[#C0FD02]/15"
          >
            <KeyRound className="w-4 h-4" />
            <span>Open Registrant Portal</span>
          </button>

          <button
            onClick={() => {
              window.location.hash = '';
              window.location.reload();
            }}
            className="w-full py-2.5 px-4 bg-[#16231C] hover:bg-white/10 border border-white/10 text-[#E8E8E8] rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#C0FD02]" />
            <span>Go to EventForm Home</span>
          </button>
        </div>
      </div>
      <p className="text-xs text-[#E8E8E8]/50 mt-6 font-mono relative z-10">
        EventForm • Main Registrant & Dependent System
      </p>
    </div>
  );
};
