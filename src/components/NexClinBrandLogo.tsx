import React from 'react';

interface NexClinBrandLogoProps {
  variant?: 'light' | 'dark';
  layout?: 'horizontal' | 'icon';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showSubtitle?: boolean;
  subtitle?: string;
  className?: string;
}

export const NexClinBrandLogo: React.FC<NexClinBrandLogoProps> = ({
  variant = 'light',
  layout = 'horizontal',
  size = 'md',
  showSubtitle = false,
  subtitle = 'Gestão de Clínicas Médicas',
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

  const emblem = (
    <div
      className={`${dimensions.box} shrink-0 flex items-center justify-center bg-gradient-to-br from-sky-500 via-sky-700 to-teal-700 text-white shadow-sm ring-1 ${
        isDark ? 'ring-sky-400/35' : 'ring-sky-800/15'
      }`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={dimensions.icon}
      >
        {/* Outer precision clinical frame */}
        <rect
          x="4"
          y="4"
          width="24"
          height="24"
          rx="6"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="1.5"
        />
        {/* Nexus N + Clinical Cross geometry */}
        <path
          d="M10 21.5V10.5L16 17.2L22 10.5V21.5"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Precision medical cross accent */}
        <path
          d="M16 7.8V12.2M13.8 10H18.2"
          stroke="#7DD3FC"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );

  if (layout === 'icon') {
    return <div className={`inline-flex items-center select-none ${className}`}>{emblem}</div>;
  }

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      {emblem}
      <div className="min-w-0 leading-tight text-left">
        <div
          className={`${dimensions.title} font-extrabold tracking-tight flex items-baseline ${
            isDark ? 'text-white' : 'text-slate-900'
          }`}
        >
          <span>Nex</span>
          <span className={isDark ? 'text-sky-400' : 'text-sky-700'}>Clin</span>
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
