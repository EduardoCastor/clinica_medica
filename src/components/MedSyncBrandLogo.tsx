import React from 'react';

interface MedSyncBrandLogoProps {
  variant?: 'light' | 'dark';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  subtitle?: string;
  className?: string;
}

export const MedSyncBrandLogo: React.FC<MedSyncBrandLogoProps> = ({
  variant = 'light',
  size = 'md',
  showSubtitle = false,
  subtitle = 'Gestão Clínica Multiunidade',
  className = '',
}) => {
  const isDark = variant === 'dark';

  const dimensions =
    size === 'xs'
      ? { box: 'w-7 h-7 rounded-lg', icon: 'w-4 h-4', title: 'text-sm', sub: 'text-[10px]' }
      : size === 'sm'
        ? { box: 'w-9 h-9 rounded-xl', icon: 'w-5 h-5', title: 'text-base', sub: 'text-[10px]' }
        : size === 'lg'
          ? { box: 'w-12 h-12 rounded-2xl', icon: 'w-7 h-7', title: 'text-2xl', sub: 'text-xs' }
          : { box: 'w-10 h-10 rounded-xl', icon: 'w-5 h-5', title: 'text-lg', sub: 'text-[11px]' };

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <div
        className={`${dimensions.box} shrink-0 flex items-center justify-center bg-gradient-to-br from-sky-600 via-sky-700 to-cyan-800 text-white shadow-sm ring-1 ${
          isDark ? 'ring-sky-400/30' : 'ring-sky-700/15'
        }`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={dimensions.icon}
        >
          <path
            d="M16 4.5C9.64873 4.5 4.5 9.64873 4.5 16C4.5 22.3513 9.64873 27.5 16 27.5C22.3513 27.5 27.5 22.3513 27.5 16"
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M13.5 10.5H18.5V13.5H21.5V18.5H18.5V21.5H13.5V18.5H10.5V13.5H13.5V10.5Z"
            fill="currentColor"
          />
          <circle cx="25.5" cy="7.5" r="2.2" fill="#38BDF8" />
        </svg>
      </div>

      <div className="min-w-0 leading-tight text-left">
        <div
          className={`${dimensions.title} font-extrabold tracking-tight flex items-baseline gap-1 ${
            isDark ? 'text-white' : 'text-slate-900'
          }`}
        >
          <span>MedSync</span>
          <span
            className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
              isDark
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/25'
                : 'bg-sky-50 text-sky-700 border border-sky-200'
            }`}
          >
            SaaS
          </span>
        </div>
        {showSubtitle && (
          <p
            className={`${dimensions.sub} font-medium truncate ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
};
