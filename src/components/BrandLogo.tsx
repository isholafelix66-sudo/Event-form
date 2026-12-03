import React from 'react';
import { CalendarCheck2 } from 'lucide-react';

interface BrandLogoProps {
  variant?: 'dark' | 'light';
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'dark',
  label = 'EventForm',
  size = 'md',
  showText = true,
  className = '',
}) => {
  const iconBoxSize =
    size === 'lg'
      ? 'w-11 h-11 rounded-2xl'
      : size === 'sm'
      ? 'w-7 h-7 rounded-lg'
      : 'w-9 h-9 rounded-xl';

  const iconSize =
    size === 'lg' ? 'w-5 h-5' : size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  const textSize =
    size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-base' : 'text-lg';

  const boxClasses =
    variant === 'dark'
      ? 'bg-lime-400/15 border border-lime-400/40 text-[#A3E635]'
      : 'bg-[#A3E635] border border-lime-500/40 text-[#050706] shadow-xs';

  const textClasses =
    variant === 'dark' ? 'text-white' : 'text-gray-900';

  return (
    <span className={`inline-flex items-center gap-2.5 shrink-0 ${className}`}>
      <span className={`${iconBoxSize} ${boxClasses} flex items-center justify-center shrink-0`}>
        <CalendarCheck2 className={iconSize} />
      </span>
      {showText && (
        <span className={`font-extrabold ${textSize} tracking-tight ${textClasses} whitespace-nowrap`}>
          {label}
        </span>
      )}
    </span>
  );
};
