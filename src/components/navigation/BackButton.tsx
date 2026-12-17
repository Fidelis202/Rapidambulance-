import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useNavigation } from '../../context/NavigationContext.tsx';

interface BackButtonProps {
  fallbackPath: string;
  label?: string;
  onBeforeBack?: () => void;
}

export const BackButton: React.FC<BackButtonProps> = ({
  fallbackPath,
  label = 'Back',
  onBeforeBack,
}) => {
  const { goBack } = useNavigation();

  return (
    <button
      type="button"
      onClick={() => {
        onBeforeBack?.();
        goBack(fallbackPath);
      }}
      aria-label="Go back to previous page"
      title="Back to previous page"
      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-[#F4F0FA] hover:border-[#7025C8]/40 px-2.5 py-1.5 text-xs font-semibold text-[#24123B] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7025C8] whitespace-nowrap shrink-0 cursor-pointer"
    >
      <ArrowLeft className="w-3.5 h-3.5 text-[#7025C8]" aria-hidden="true" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
};
