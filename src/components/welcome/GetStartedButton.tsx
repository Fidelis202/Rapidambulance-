import React from 'react';
import { Play } from 'lucide-react';

interface GetStartedButtonProps {
  onClick: () => void;
  label?: string;
}

export const GetStartedButton: React.FC<GetStartedButtonProps> = ({
  onClick,
  label = 'Get Started',
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group inline-flex items-center justify-center gap-3 rounded-full bg-white text-[#7025C8] hover:bg-[#F4F0FA] px-8 py-4 min-h-[54px] text-base sm:text-lg font-display font-bold shadow-[0_12px_28px_rgba(24,8,48,0.34)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_16px_34px_rgba(24,8,48,0.42)] active:translate-y-0 focus:outline-none focus-visible:ring-3 focus-visible:ring-white/80 whitespace-nowrap shrink-0 cursor-pointer"
    >
      <span className="inline-flex items-center justify-center transition-transform duration-200 group-hover:translate-x-0.5">
        <Play className="w-5 h-5 fill-[#7025C8] text-[#7025C8]" aria-hidden="true" />
      </span>
      <span>{label}</span>
    </button>
  );
};
