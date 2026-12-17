import React from 'react';
import { LogIn, PhoneCall } from 'lucide-react';
import { RapidAmbulanceLogo } from './RapidAmbulanceLogo.tsx';

interface WelcomeHeaderProps {
  onNavigate: (path: string) => void;
  userSignedIn: boolean;
  defaultPath?: string;
}

export const WelcomeHeader: React.FC<WelcomeHeaderProps> = ({
  onNavigate,
  userSignedIn,
  defaultPath,
}) => {
  return (
    <header className="relative z-30 w-full">
      {/* Desktop sweeping white curved header shape matching reference */}
      <div className="hidden lg:block relative w-full h-32 xl:h-36 pointer-events-none">
        <svg
          viewBox="0 0 1440 165"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full drop-shadow-[0_6px_18px_rgba(24,8,48,0.12)]"
          aria-hidden="true"
        >
          <path
            d="M0,0 L895,0 C735,62 625,126 395,148 C220,164 95,152 0,136 Z"
            fill="#FFFFFF"
          />
        </svg>

        <div className="relative max-w-[1440px] mx-auto px-8 xl:px-14 pt-6 flex items-start justify-between">
          <div className="pointer-events-auto">
            <RapidAmbulanceLogo onClick={() => onNavigate('/')} size="lg" />
          </div>

          <div className="pointer-events-auto flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('/emergency/request')}
              className="inline-flex items-center gap-2 rounded-full bg-[#E53935] hover:bg-[#c62828] px-4 py-2 text-xs font-bold text-white shadow-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Emergency SOS</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate(userSignedIn && defaultPath ? defaultPath : '/login')}
              className="inline-flex items-center gap-2 rounded-full bg-[#24123B]/70 hover:bg-[#24123B] backdrop-blur-md border border-white/35 px-4 py-2 text-xs font-bold text-white shadow-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{userSignedIn ? 'My Portal' : 'Sign In'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet crisp curved white top bar */}
      <div className="lg:hidden bg-white rounded-b-[28px] shadow-[0_8px_24px_rgba(24,8,48,0.14)] px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
        <RapidAmbulanceLogo onClick={() => onNavigate('/')} size="md" />
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate(userSignedIn && defaultPath ? defaultPath : '/login')}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#7025C8]/30 bg-[#F4F0FA] hover:bg-[#e8def8] px-3.5 py-2 text-xs font-bold text-[#7025C8] whitespace-nowrap cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{userSignedIn ? 'Portal' : 'Sign In'}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
