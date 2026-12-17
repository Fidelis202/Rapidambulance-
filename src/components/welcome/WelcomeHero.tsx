import React from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { AmbulanceHeroImage } from './AmbulanceHeroImage.tsx';
import { FeatureHighlights } from './FeatureHighlights.tsx';
import { GetStartedButton } from './GetStartedButton.tsx';
import { SignUpButton } from './SignUpButton.tsx';
import { WelcomeHeader } from './WelcomeHeader.tsx';

interface WelcomeHeroProps {
  onNavigate: (path: string) => void;
}

export const WelcomeHero: React.FC<WelcomeHeroProps> = ({ onNavigate }) => {
  const { user } = useAuth();

  const handleGetStarted = () => {
    if (user) {
      onNavigate(user.defaultPath);
      return;
    }
    onNavigate('/services');
  };

  const handleSignUp = () => {
    if (user) {
      onNavigate(user.defaultPath);
      return;
    }
    onNavigate('/register');
  };

  const handleFeatureSelect = (targetPath: string) => {
    if (user && targetPath.startsWith('/register')) {
      onNavigate(user.defaultPath);
      return;
    }
    onNavigate(targetPath);
  };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-gradient-to-br from-[#471189] via-[#661DC2] to-[#24123B] text-white flex flex-col justify-between">
      {/* Desktop Full-Height Right Ambulance Layer */}
      <div className="hidden lg:block absolute inset-y-0 right-0 w-[62%] xl:w-[59%] z-0 pointer-events-none">
        <AmbulanceHeroImage variant="desktop" />
      </div>

      {/* Seamless Left-to-Right Purple Scrim & Bottom Readability Vignette */}
      <div
        aria-hidden="true"
        className="hidden lg:block pointer-events-none absolute inset-0 z-10"
        style={{
          background:
            'linear-gradient(90deg, #52149C 0%, rgba(92,25,171,0.96) 36%, rgba(92,25,171,0.68) 49%, rgba(92,25,171,0.12) 60%, transparent 68%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-32 z-10 bg-gradient-to-t from-[#24123B]/80 via-[#24123B]/30 to-transparent"
      />

      {/* Curved Top Brand Header */}
      <WelcomeHeader
        onNavigate={onNavigate}
        userSignedIn={Boolean(user)}
        defaultPath={user?.defaultPath}
      />

      {/* Main Content Grid */}
      <main className="relative z-20 flex-1 flex flex-col justify-center w-full max-w-[1440px] mx-auto px-5 sm:px-8 xl:px-14 pt-6 pb-8 lg:pt-2 lg:pb-10">
        <div className="w-full lg:max-w-[54%] xl:max-w-[50%] space-y-6 lg:space-y-7">
          {/* Glowing ECG Pulse Line Divider */}
          <div className="w-56 sm:w-72" aria-hidden="true">
            <svg viewBox="0 0 320 34" className="w-full h-7 overflow-visible">
              <defs>
                <linearGradient id="ecgFade" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#E9D5FF" stopOpacity="0" />
                  <stop offset="28%" stopColor="#E9D5FF" stopOpacity="0.85" />
                  <stop offset="50%" stopColor="#FFFFFF" stopOpacity="1" />
                  <stop offset="72%" stopColor="#E9D5FF" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#E9D5FF" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d="M0 18 H118 L128 18 L135 12 L143 26 L151 3 L160 30 L168 14 L175 18 H320"
                fill="none"
                stroke="url(#ecgFade)"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          <div className="space-y-4">
            <h1 className="font-display font-extrabold text-[2.2rem] sm:text-5xl xl:text-[3.55rem] leading-[1.08] tracking-tight text-white [text-wrap:balance]">
              Emergency Care
              <span className="block">
                at Your <span className="text-[#D4A7FF]">Fingertips</span>
              </span>
            </h1>

            <p className="text-base sm:text-lg text-[#F4F0FA]/95 leading-relaxed max-w-xl font-normal">
              Request an ambulance, get rapid response, track in real time, and connect to the right hospital — anytime, anywhere in Nigeria.
            </p>
          </div>

          {/* Primary Actions: Get Started + Sign Up */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 sm:gap-4 pt-1">
            <GetStartedButton onClick={handleGetStarted} />
            <SignUpButton onClick={handleSignUp} />
          </div>

          {/* Mobile & Tablet Adapted Ambulance Showcase */}
          <div className="lg:hidden pt-2">
            <AmbulanceHeroImage variant="mobile" />
          </div>

          {/* Bottom 5 Core Feature Icons */}
          <div className="pt-4 lg:pt-6">
            <FeatureHighlights onSelectFeature={handleFeatureSelect} />
          </div>
        </div>
      </main>

      {/* Quiet Public Emergency Notice Footer */}
      <footer className="relative z-20 w-full max-w-[1440px] mx-auto px-5 sm:px-8 xl:px-14 pb-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#F4F0FA]/75">
        <span>RapidAmbulance Nigeria · Coordinating alongside national 112 emergency services</span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/find-hospitals')}
            className="hover:text-white underline-offset-2 hover:underline cursor-pointer"
          >
            Hospital Directory
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/track')}
            className="hover:text-white underline-offset-2 hover:underline cursor-pointer"
          >
            Track Emergency
          </button>
        </div>
      </footer>
    </div>
  );
};
