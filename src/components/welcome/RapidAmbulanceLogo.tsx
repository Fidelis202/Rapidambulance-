import React from 'react';

interface RapidAmbulanceLogoProps {
  onClick?: () => void;
  size?: 'md' | 'lg';
  showTagline?: boolean;
  inverted?: boolean;
}

export const RapidAmbulanceLogo: React.FC<RapidAmbulanceLogoProps> = ({
  onClick,
  size = 'lg',
  showTagline = true,
  inverted = false,
}) => {
  const iconSize = size === 'lg' ? 'w-11 h-11 sm:w-13 sm:h-13' : 'w-9 h-9';
  const titleSize = size === 'lg' ? 'text-2xl sm:text-[1.75rem]' : 'text-lg';
  const taglineSize = size === 'lg' ? 'text-xs sm:text-sm' : 'text-[11px]';

  const content = (
    <span className="inline-flex items-center gap-3 text-left select-none">
      {/* Bespoke Purple Medical Star-of-Life Cross + White ECG Pulse */}
      <svg
        viewBox="0 0 64 64"
        className={`${iconSize} shrink-0 drop-shadow-xs`}
        aria-hidden="true"
      >
        <g transform="translate(32 32)">
          <rect x="-7" y="-26" width="14" height="52" rx="2.5" fill={inverted ? '#FFFFFF' : '#7025C8'} />
          <rect
            x="-7"
            y="-26"
            width="14"
            height="52"
            rx="2.5"
            transform="rotate(58)"
            fill={inverted ? '#FFFFFF' : '#7025C8'}
          />
          <rect
            x="-7"
            y="-26"
            width="14"
            height="52"
            rx="2.5"
            transform="rotate(-58)"
            fill={inverted ? '#FFFFFF' : '#7025C8'}
          />
          <path
            d="M-21 1 H-10 L-6 -9 L-1 10 L4 -12 L9 5 L12 1 H21"
            fill="none"
            stroke={inverted ? '#7025C8' : '#FFFFFF'}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>

      <span className="flex flex-col">
        <span
          className={`${titleSize} font-display font-extrabold italic tracking-tight leading-none whitespace-nowrap`}
        >
          <span className={inverted ? 'text-white' : 'text-[#24123B]'}>Rapid</span>
          <span className={inverted ? 'text-[#DFB9FF]' : 'text-[#7025C8]'}>Ambulance</span>
        </span>
        {showTagline && (
          <span
            className={`${taglineSize} font-semibold tracking-tight mt-1 leading-none whitespace-nowrap ${
              inverted ? 'text-white/90' : 'text-[#24123B]'
            }`}
          >
            Every Second Matters.
          </span>
        )}
      </span>
    </span>
  );

  if (!onClick) {
    return <div className="inline-flex items-center">{content}</div>;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7025C8] cursor-pointer"
      aria-label="RapidAmbulance Home — Every Second Matters"
    >
      {content}
    </button>
  );
};
