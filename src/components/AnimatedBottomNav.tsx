import React from 'react';
import { LucideIcon } from 'lucide-react';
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
  HeartHandshake,
} from 'lucide-react';

export interface NavTabItem {
  id: string;
  label: string;
  icon: LucideIcon;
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
      { id: 'volunteers', label: 'Volunteers', icon: HeartHandshake },
      { id: 'responses', label: 'Analytics', icon: BarChart3 },
      { id: 'checkin', label: 'Check-In', icon: QrCode },
      { id: 'support', label: 'Support', icon: Headphones },
    ];
  }

  return (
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
          const isActive = activeTab === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 py-2.5 px-1 text-[11px] transition-colors cursor-pointer focus:outline-none active:scale-95 ${
                isActive
                  ? 'text-[#C0FD02] font-bold bg-gradient-to-b from-[#C0FD02]/15 via-[#C0FD02]/5 to-transparent'
                  : 'text-[#E8E8E8]/60 hover:text-[#E8E8E8] font-medium'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 left-2 right-2 h-[3px] rounded-b-full bg-[#C0FD02] shadow-[0_0_10px_rgba(192,253,2,0.65)]" />
              )}
              <Icon
                className={`w-5 h-5 shrink-0 transition-transform ${
                  isActive ? 'text-[#C0FD02] scale-105 stroke-[2.2]' : 'text-[#E8E8E8]/60 stroke-[1.8]'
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
  );
};
