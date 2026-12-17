import React from 'react';
import {
  Ambulance,
  BriefcaseMedical,
  Building2,
  MapPin,
  Users,
} from 'lucide-react';

interface FeatureHighlightsProps {
  onSelectFeature: (targetPath: string) => void;
}

const FEATURES: Array<{
  id: string;
  line1: string;
  line2: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'ambulance-request',
    line1: 'Ambulance',
    line2: 'Request',
    path: '/emergency/request',
    icon: Ambulance,
  },
  {
    id: 'real-time-tracking',
    line1: 'Real-Time',
    line2: 'Tracking',
    path: '/track',
    icon: MapPin,
  },
  {
    id: 'hospital-coordination',
    line1: 'Hospital',
    line2: 'Coordination',
    path: '/find-hospitals',
    icon: Building2,
  },
  {
    id: 'medical-logistics',
    line1: 'Medical',
    line2: 'Logistics',
    path: '/register?type=BLOOD_BANK',
    icon: BriefcaseMedical,
  },
  {
    id: 'corporate-coverage',
    line1: 'Corporate',
    line2: 'Coverage',
    path: '/register?type=CORPORATE',
    icon: Users,
  },
];

export const FeatureHighlights: React.FC<FeatureHighlightsProps> = ({ onSelectFeature }) => {
  return (
    <nav
      aria-label="RapidAmbulance Core Services"
      className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:items-start gap-3 sm:gap-4 lg:gap-0"
    >
      {FEATURES.map((feat, index) => {
        const Icon = feat.icon;
        return (
          <React.Fragment key={feat.id}>
            {index > 0 && (
              <div
                aria-hidden="true"
                className="hidden lg:block w-px h-14 bg-white/25 mx-3.5 xl:mx-4 mt-1 shrink-0"
              />
            )}
            <button
              type="button"
              onClick={() => onSelectFeature(feat.path)}
              className="group flex flex-col items-center text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-xl p-1.5 lg:p-1 transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer"
            >
              <span className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-[#EAE0FA] group-hover:bg-white text-[#5B18A7] flex items-center justify-center shadow-[0_6px_18px_rgba(24,8,48,0.22)] transition-colors duration-200">
                <Icon className="w-6 h-6 sm:w-7 sm:h-7" aria-hidden="true" />
              </span>
              <span className="mt-2.5 text-xs sm:text-[13px] font-semibold leading-tight text-white group-hover:text-[#F4F0FA]">
                <span className="block">{feat.line1}</span>
                <span className="block">{feat.line2}</span>
              </span>
            </button>
          </React.Fragment>
        );
      })}
    </nav>
  );
};
