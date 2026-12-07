import React, { useState } from 'react';
import { LucideIcon, Smartphone, X } from 'lucide-react';
import { UserRole } from '../types';
import {
  Home,
  CalendarDays,
  BarChart3,
  QrCode,
  Headphones,
  UserCheck,
  Users,
  Layers,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export interface NavTabItem {
  id: string;
  label: string;
  icon: LucideIcon;
  isAction?: boolean;
}

interface AnimatedBottomNavProps {
  activeTab: string;
  onTabChange: (tabId: string) => void;
  currentRole: UserRole;
  isUniversalAdmin?: boolean;
}

export const AnimatedBottomNav: React.FC<AnimatedBottomNavProps> = ({
  activeTab,
  onTabChange,
  currentRole,
}) => {
  const { isInstalled, isInstallable, isIOS, isEmbedded, promptInstall } = usePWAInstall();
  const [showInstallModal, setShowInstallModal] = useState(false);

  const handleInstallClick = async () => {
    const outcome = await promptInstall();
    if (outcome === 'unavailable') {
      setShowInstallModal(true);
    }
  };

  let items: NavTabItem[] = [];

  if (currentRole === 'agent') {
    items = [
      { id: 'bulk', label: 'Bulk Reg', icon: UserCheck },
      { id: 'responses', label: 'Responses', icon: Users },
      { id: 'support', label: 'Support', icon: Headphones },
    ];
  } else if (currentRole === 'checkin_officer') {
    items = [
      { id: 'checkin', label: 'Check-In', icon: QrCode },
      { id: 'support', label: 'Support', icon: Headphones },
    ];
  } else if (currentRole === 'event_officer') {
    items = [
      { id: 'forms', label: 'Events', icon: Layers },
      { id: 'responses', label: 'Responses', icon: BarChart3 },
      { id: 'support', label: 'Support', icon: Headphones },
    ];
  } else {
    items = [
      { id: 'overview', label: 'Dashboard', icon: Home },
      { id: 'forms', label: 'Events', icon: CalendarDays },
      { id: 'responses', label: 'Analytics', icon: BarChart3 },
      { id: 'checkin', label: 'Check-In', icon: QrCode },
      { id: 'support', label: 'Support', icon: Headphones },
    ];
  }

  if (!isInstalled) {
    items.push({
      id: 'pwa_install',
      label: isInstallable ? 'Install' : 'Download',
      icon: Smartphone,
      isAction: true,
    });
  }

  return (
    <>
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0A140F]/95 backdrop-blur-xl border-t border-white/10 pb-[env(safe-area-inset-bottom)] select-none shadow-[0_-8px_30px_rgba(0,0,0,0.65)]"
      >
        <div
          className="grid items-stretch max-w-lg mx-auto"
          style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
        >
          {items.map((item) => {
            const Icon = item.icon;
            const isAction = item.isAction === true;
            const isActive = !isAction && activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (isAction) {
                    void handleInstallClick();
                  } else {
                    onTabChange(item.id);
                  }
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-1 py-2.5 px-1 text-[11px] transition-colors cursor-pointer focus:outline-none active:scale-95 ${
                  isActive
                    ? 'text-[#C0FD02] font-bold bg-gradient-to-b from-[#C0FD02]/15 via-[#C0FD02]/5 to-transparent'
                    : isAction
                    ? 'text-[#C0FD02] font-semibold hover:text-[#D4FF4D]'
                    : 'text-[#E8E8E8]/60 hover:text-[#E8E8E8] font-medium'
                }`}
              >
                {isActive && (
                  <span className="absolute top-0 left-2 right-2 h-[3px] rounded-b-full bg-[#C0FD02] shadow-[0_0_10px_rgba(192,253,2,0.65)]" />
                )}
                <Icon
                  className={`w-5 h-5 shrink-0 transition-transform ${
                    isActive
                      ? 'text-[#C0FD02] scale-105 stroke-[2.2]'
                      : isAction
                      ? 'text-[#C0FD02] stroke-[2.1]'
                      : 'text-[#E8E8E8]/60 stroke-[1.8]'
                  }`}
                />
                <span className="truncate max-w-full tracking-tight leading-none">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* PWA Install Instructions Modal for Navigation Bar */}
      {showInstallModal && (
        <div className="fixed inset-0 z-50 bg-[#0A140F]/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0F1B15] text-[#E8E8E8] border border-[#C0FD02]/30 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between border-b border-white/10 pb-4">
              <div>
                <h3 className="text-lg font-black text-white flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-[#C0FD02]" />
                  Download App to Your Phone
                </h3>
                <p className="text-xs text-[#E8E8E8]/70 mt-1">
                  Install this event management portal as a native app on your phone for instant home screen access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="p-2 bg-white/5 hover:bg-white/10 text-[#E8E8E8] rounded-xl cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs text-[#E8E8E8]/90">
              {isEmbedded && (
                <div className="p-3.5 bg-[#C0FD02]/10 rounded-2xl border border-[#C0FD02]/30 space-y-1.5">
                  <div className="font-extrabold text-[#C0FD02]">Open in Standalone Browser Tab First</div>
                  <p className="leading-relaxed text-zinc-200">
                    Browsers disable one-tap PWA install inside embedded preview frames. Open this app directly in Chrome or Safari on your phone to trigger the native install dialog.
                  </p>
                </div>
              )}

              <div
                className={`p-3.5 bg-black/40 rounded-2xl border space-y-2 ${
                  !isIOS ? 'border-[#C0FD02]/30' : 'border-white/10'
                }`}
              >
                <div className="font-extrabold text-[#C0FD02]">For Android (Chrome / Edge / Samsung Internet):</div>
                <p className="leading-relaxed text-zinc-300">
                  Tap the browser menu (three dots <span className="font-bold">⋮</span>) at the top right, then select{' '}
                  <span className="text-white font-bold">"Install app"</span> or{' '}
                  <span className="text-white font-bold">"Add to Home Screen"</span>.
                </p>
              </div>

              <div
                className={`p-3.5 bg-black/40 rounded-2xl border space-y-2 ${
                  isIOS ? 'border-[#C0FD02]/30' : 'border-white/10'
                }`}
              >
                <div className="font-extrabold text-[#C0FD02]">For iPhone &amp; iPad (Safari):</div>
                <p className="leading-relaxed text-zinc-300">
                  Tap the Share button <span className="font-bold">⎋</span> at the bottom of Safari, scroll down, and tap{' '}
                  <span className="text-white font-bold">"Add to Home Screen"</span>.
                </p>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="px-5 py-2.5 bg-[#C0FD02] hover:bg-[#B4F71E] text-[#0A140F] font-black rounded-xl text-xs cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
