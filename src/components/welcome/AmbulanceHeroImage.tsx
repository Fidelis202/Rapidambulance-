import React, { useState } from 'react';
import { Ambulance } from 'lucide-react';

interface AmbulanceHeroImageProps {
  variant?: 'desktop' | 'mobile';
}

export const AmbulanceHeroImage: React.FC<AmbulanceHeroImageProps> = ({ variant = 'desktop' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (variant === 'mobile') {
    return (
      <div className="relative w-full aspect-[16/11] sm:aspect-[16/10] rounded-2xl overflow-hidden border border-white/20 bg-[#24123B] shadow-[0_18px_40px_rgba(20,6,42,0.45)]">
        {!imgFailed ? (
          <img
            src="/assets/welcome-ambulance.webp"
            alt="RapidAmbulance white Mercedes emergency ambulance with purple branding and active emergency light bar"
            width={867}
            height={941}
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#7025C8] to-[#24123B] flex flex-col items-center justify-center gap-3 p-6 text-white">
            <Ambulance className="w-14 h-14 text-[#F4F0FA]" />
            <span className="text-sm font-bold">RapidAmbulance Emergency Fleet</span>
          </div>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#24123B]/45 via-transparent to-transparent"
        />
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full select-none overflow-hidden"
      style={{
        WebkitMaskImage:
          'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 7%, rgba(0,0,0,0.92) 15%, #000 22%, #000 100%)',
        maskImage:
          'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 7%, rgba(0,0,0,0.92) 15%, #000 22%, #000 100%)',
      }}
    >
      {!imgFailed ? (
        <img
          src="/assets/welcome-ambulance.webp"
          alt="RapidAmbulance white emergency ambulance with purple RapidAmbulance branding, side stripes, and active light bar on a Nigerian city expressway"
          width={867}
          height={941}
          decoding="async"
          fetchPriority="high"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover object-left-bottom xl:object-center"
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-[#7025C8] to-[#24123B] flex flex-col items-center justify-center gap-4 p-8 text-white">
          <Ambulance className="w-20 h-20 text-[#F4F0FA]" />
          <p className="text-lg font-display font-bold">RapidAmbulance Emergency Response</p>
        </div>
      )}
    </div>
  );
};
