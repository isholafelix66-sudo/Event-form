import React, { useState, useEffect } from 'react';
import { Clock, Timer } from 'lucide-react';

interface DaysToEventCounterProps {
  eventDate: string;
  compact?: boolean;
  variant?: 'default' | 'compact' | 'header' | 'banner';
  className?: string;
}

interface TimeLeft {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isPast: boolean;
  isValid: boolean;
}

function parseEventTimestamp(rawDate: string): number {
  const trimmed = (rawDate || '').trim();
  if (!trimmed) return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T23:59:59`).getTime();
  }
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed)
    ? trimmed.replace(/\s+/, 'T')
    : trimmed;
  const parsed = new Date(normalized).getTime();
  return Number.isFinite(parsed) ? parsed : new Date(trimmed).getTime();
}

export const DaysToEventCounter: React.FC<DaysToEventCounterProps> = ({
  eventDate,
  compact = false,
  variant,
  className = '',
}) => {
  const [timeLeft, setTimeLeft] = useState<TimeLeft>(() => {
    const target = parseEventTimestamp(eventDate);
    if (!Number.isFinite(target)) {
      return { days: 0, hours: 0, minutes: 0, seconds: 0, isPast: false, isValid: false };
    }
    const diff = target - Date.now();
    if (diff <= 0) {
      return { days: 0, hours: 0, minutes: 0, seconds: 0, isPast: true, isValid: true };
    }
    return {
      days: Math.floor(diff / (1000 * 60 * 60 * 24)),
      hours: Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
      minutes: Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)),
      seconds: Math.floor((diff % (1000 * 60)) / 1000),
      isPast: false,
      isValid: true,
    };
  });

  useEffect(() => {
    if (!eventDate) return;

    const calculateTimeLeft = () => {
      const now = Date.now();
      const target = parseEventTimestamp(eventDate);
      if (!Number.isFinite(target)) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0, isPast: false, isValid: false });
        return;
      }

      const diff = target - now;
      if (diff <= 0) {
        setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0, isPast: true, isValid: true });
        return;
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);

      setTimeLeft({ days, hours, minutes, seconds, isPast: false, isValid: true });
    };

    calculateTimeLeft();
    const interval = setInterval(calculateTimeLeft, 1000);

    return () => clearInterval(interval);
  }, [eventDate]);

  if (!eventDate || !timeLeft.isValid) return null;

  const pad = (num: number) => String(num).padStart(2, '0');
  const mode = variant || (compact ? 'compact' : 'default');

  const dayLabel = timeLeft.days === 1 ? 'Day' : 'Days';
  const formattedCountdown = timeLeft.isPast
    ? `0 Days to go : 00m : 00s • Started`
    : `${timeLeft.days} ${dayLabel} to go : ${pad(timeLeft.minutes)}m : ${pad(timeLeft.seconds)}s`;
  const compactCountdown = timeLeft.isPast
    ? `0d to go : 00m : 00s`
    : `${timeLeft.days}d to go : ${pad(timeLeft.minutes)}m : ${pad(timeLeft.seconds)}s`;

  if (mode === 'header') {
    return (
      <div
        className={`inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0D110E] text-lime-100 font-mono font-bold text-xs shadow-sm border border-lime-500/40 tabular-nums ${className}`}
        title="Live event countdown"
      >
        <Timer className="w-3.5 h-3.5 text-[#A3E635] shrink-0 animate-pulse" />
        <span className="tracking-wider">{formattedCountdown}</span>
      </div>
    );
  }

  if (mode === 'banner') {
    return (
      <div
        className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-[#0D110E]/85 backdrop-blur-md text-white font-mono font-black text-xs border border-lime-400/35 shadow-xl tabular-nums ${className}`}
        title="Live event countdown"
      >
        <Clock className="w-4 h-4 text-[#A3E635] shrink-0" />
        <span className="tracking-widest">{formattedCountdown}</span>
      </div>
    );
  }

  if (mode === 'compact') {
    return (
      <div
        className={`inline-flex items-center gap-1.5 bg-lime-50 px-2.5 py-1 rounded-lg border border-lime-200 text-lime-900 font-mono font-bold text-[11px] tabular-nums ${className}`}
        title="Live event countdown"
      >
        <Clock className="w-3 h-3 shrink-0 text-lime-700" />
        <span>{compactCountdown}</span>
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center gap-2 bg-lime-50 px-4 py-2 rounded-xl border border-lime-200 text-lime-900 font-mono font-bold text-xs shadow-2xs tabular-nums ${className}`}
      title="Live event countdown"
    >
      <Clock className="w-4 h-4 shrink-0 text-lime-700 animate-spin-slow" />
      <span className="tracking-wider">{formattedCountdown}</span>
    </div>
  );
};
