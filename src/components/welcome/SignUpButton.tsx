import React from 'react';
import { UserPlus } from 'lucide-react';

interface SignUpButtonProps {
  onClick: () => void;
  label?: string;
}

export const SignUpButton: React.FC<SignUpButtonProps> = ({
  onClick,
  label = 'Sign Up',
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group inline-flex items-center justify-center gap-3 rounded-full bg-[#5F1BA9]/55 hover:bg-[#7025C8]/85 backdrop-blur-xs border-2 border-white/85 text-white px-8 py-4 min-h-[54px] text-base sm:text-lg font-display font-bold shadow-[0_10px_24px_rgba(24,8,48,0.22)] transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 focus:outline-none focus-visible:ring-3 focus-visible:ring-white/80 whitespace-nowrap shrink-0 cursor-pointer"
    >
      <UserPlus
        className="w-5 h-5 text-white transition-transform duration-200 group-hover:scale-105"
        aria-hidden="true"
      />
      <span>{label}</span>
    </button>
  );
};
