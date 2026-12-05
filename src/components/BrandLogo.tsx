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
      ? 'bg-[#C0FD02]/15 border border-[#C0FD02]/45 text-[#C0FD02]'
      : 'bg-[#C0FD02] border border-[#C0FD02] text-[#0A140F] shadow-xs';

  const textClasses =
    variant === 'dark' ? 'text-[#E8E8E8]' : 'text-[#0A140F]';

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
