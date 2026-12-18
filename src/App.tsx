import React, { useEffect, useState } from 'react';
import {
  Database,
  HeartPulse,
  LayoutDashboard,
  LogIn,
  LogOut,
  PhoneCall,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { NavigationProvider, useNavigation } from './context/NavigationContext.tsx';
import { getPortalFromPathname } from './lib/rbac.ts';
import { OfflineIndicator, PWAInstallButton } from './hooks/usePWA.ts';
import { AuthPages } from './components/AuthPages.tsx';
import { PortalGuard } from './components/PortalGuard.tsx';
import { PublicPortal } from './components/PublicPortal.tsx';
import { WelcomeHero } from './components/welcome/WelcomeHero.tsx';
import { PatientPortal } from './components/PatientPortal.tsx';
import { DispatchCommandCentre } from './components/DispatchCommandCentre.tsx';
import { ProviderPortal } from './components/ProviderPortal.tsx';
import { OwnedFleetPortal } from './components/OwnedFleetPortal.tsx';
import { HospitalPortal } from './components/HospitalPortal.tsx';
import { MedicalLogisticsPortal } from './components/MedicalLogisticsPortal.tsx';
import { FirstResponderPortal } from './components/FirstResponderPortal.tsx';
import { CorporatePortal } from './components/CorporatePortal.tsx';
import { SuperAdminPortal } from './components/SuperAdminPortal.tsx';
import { TransparencyDashboard } from './components/ecosystem/TransparencyDashboard.tsx';

function RapidAmbulanceRouter() {
  const { user, loading, logout } = useAuth();
  const { pathname, navigate } = useNavigation();
  const [needsPilotSeed, setNeedsPilotSeed] = useState(false);
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    fetch('/api/v1/hospitals')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.hospitals) && d.hospitals.length === 0) {
          setNeedsPilotSeed(true);
        }
      })
      .catch(() => {
        // ignore
      });
  }, []);

  const handleSeedPilot = async () => {
    setSeeding(true);
    try {
      const res = await fetch('/api/v1/system/seed-pilot', { method: 'POST' });
      if (res.ok) {
        setNeedsPilotSeed(false);
        window.location.reload();
      }
    } finally {
      setSeeding(false);
    }
  };

  const cleanPath = pathname.split('?')[0].toLowerCase();
  const activePortal = getPortalFromPathname(cleanPath);
  const isAuthRoute = cleanPath === '/login' || cleanPath === '/register';
  const isWelcomeRoute = cleanPath === '/' || cleanPath === '';

  useEffect(() => {
    if (!loading && user && (isWelcomeRoute || isAuthRoute)) {
      navigate(user.defaultPath, { skipGuard: true });
    }
  }, [loading, user, isWelcomeRoute, isAuthRoute, navigate]);

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-[#24123B]">
      {needsPilotSeed && (
        <div className="bg-[#F4F0FA] border-b border-[#7025C8]/20 px-4 py-2.5">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="text-[#24123B] font-medium">
              <strong>Lagos Pilot Database Ready:</strong> Initialize sample hospitals, emergency units, blood banks, and corporate client data.
            </div>
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedPilot}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#7025C8] px-3 py-1.5 font-semibold text-white hover:bg-[#5c1da8] disabled:opacity-60 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              {seeding ? 'Initializing Lagos Pilot Data...' : 'Initialize Lagos Pilot Data'}
            </button>
          </div>
        </div>
      )}

      {/* Clean Public Website Header on public sub-routes (/services, /track, /find-hospitals, /emergency/request) */}
      {activePortal === 'public' && !isAuthRoute && !isWelcomeRoute && (
        <header className="sticky top-0 z-40 bg-white border-b border-slate-200/90">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => navigate(user ? user.defaultPath : '/')}
              className="flex items-center gap-2.5 text-left shrink-0 cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-[#7025C8] text-white flex items-center justify-center shadow-xs">
                <HeartPulse className="w-5 h-5" />
              </div>
              <div>
                <div className="text-base font-extrabold tracking-tight text-[#24123B] leading-none">
                  Rapid<span className="text-[#7025C8]">Ambulance</span>
                </div>
                <div className="text-[11px] font-medium text-slate-500 mt-0.5 leading-none">
                  Every Second Matters.
                </div>
              </div>
            </button>

            <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-700">
              <button
                type="button"
                onClick={() => navigate(user ? user.defaultPath : '/')}
                className="whitespace-nowrap cursor-pointer transition-colors hover:text-[#7025C8]"
              >
                {user ? 'My Portal' : 'Welcome'}
              </button>
              <button
                type="button"
                onClick={() => navigate('/services')}
                className={`whitespace-nowrap cursor-pointer transition-colors ${
                  cleanPath.startsWith('/services') ? 'text-[#7025C8]' : 'hover:text-[#7025C8]'
                }`}
              >
                Services
              </button>
              <button
                type="button"
                onClick={() => navigate('/track')}
                className={`whitespace-nowrap cursor-pointer transition-colors ${
                  cleanPath.startsWith('/track') ? 'text-[#7025C8]' : 'hover:text-[#7025C8]'
                }`}
              >
                Track Ambulance
              </button>
              <button
                type="button"
                onClick={() => navigate('/find-hospitals')}
                className={`whitespace-nowrap cursor-pointer transition-colors ${
                  cleanPath.startsWith('/find-hospitals') ? 'text-[#7025C8]' : 'hover:text-[#7025C8]'
                }`}
              >
                Find Hospitals
              </button>
              <button
                type="button"
                onClick={() => navigate('/transparency')}
                className={`whitespace-nowrap cursor-pointer transition-colors ${
                  cleanPath.startsWith('/transparency') ? 'text-[#7025C8]' : 'hover:text-[#7025C8]'
                }`}
              >
                Transparency
              </button>
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton variant="light" />
              {user ? (
                <>
                  <button
                    type="button"
                    onClick={() => navigate(user.defaultPath)}
                    className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-[#F4F0FA] px-3 py-2 text-xs font-bold text-[#7025C8] hover:bg-[#e8def8] whitespace-nowrap cursor-pointer"
                  >
                    <LayoutDashboard className="w-3.5 h-3.5" />
                    My Portal
                  </button>
                  <button
                    type="button"
                    onClick={() => logout().then(() => navigate('/'))}
                    className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-[#24123B] hover:border-[#7025C8] whitespace-nowrap cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5 text-[#7025C8]" />
                  Sign In
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/emergency/request')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#E53935] hover:bg-[#c62828] px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PhoneCall className="w-4 h-4" />
                Request SOS
              </button>
            </div>
          </div>
        </header>
      )}

      {isAuthRoute && (
        <AuthPages
          mode={cleanPath === '/register' ? 'register' : 'login'}
          onNavigate={navigate}
        />
      )}

      {!isAuthRoute && activePortal === 'public' && isWelcomeRoute && (
        <WelcomeHero onNavigate={navigate} />
      )}

      {!isAuthRoute && activePortal === 'public' && !isWelcomeRoute && (
        <main>
          {cleanPath.startsWith('/transparency') ? (
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
              <TransparencyDashboard />
            </div>
          ) : (
            <PublicPortal pathname={pathname} onNavigate={navigate} />
          )}
        </main>
      )}

      {!isAuthRoute && activePortal === 'patient' && (
        <PortalGuard requiredPortal="patient" onNavigate={navigate}>
          <PatientPortal pathname={pathname} onNavigate={navigate} />
        </PortalGuard>
      )}

      {!isAuthRoute && activePortal === 'provider' && (
        <PortalGuard requiredPortal="provider" onNavigate={navigate}>
          <ProviderPortal pathname={pathname} onNavigate={navigate} />
        </PortalGuard>
      )}

      {!isAuthRoute && activePortal === 'fleet' && (
        <PortalGuard requiredPortal="fleet" onNavigate={navigate}>
          <OwnedFleetPortal pathname={pathname} onNavigate={navigate} />
        </PortalGuard>
      )}

      {!isAuthRoute && activePortal === 'hospital' && (
        <PortalGuard requiredPortal="hospital" onNavigate={navigate}>
          <HospitalPortal pathname={pathname} onNavigate={navigate} />
        </PortalGuard>
      )}

      {!isAuthRoute && activePortal === 'logistics' && (
        <PortalGuard requiredPortal="logistics" onNavigate={navigate}>
          <MedicalLogisticsPortal pathname={pathname} onNavigate={navigate} />
        </PortalGuard>
      )}

      {!isAuthRoute && activePortal === 'dispatch' && (
        <PortalGuard requiredPortal="dispatch" onNavigate={navigate}>
          <DispatchCommandCentre pathname={pathname} onNavigate={navigate} />
        </PortalGuard>
      )}

      {!isAuthRoute && activePortal === 'corporate' && (
        <PortalGuard requiredPortal="corporate" onNavigate={navigate}>
          <CorporatePortal pathname={pathname} onNavigate={navigate} />
        </PortalGuard>
      )}

      {!isAuthRoute && activePortal === 'responder' && (
        <PortalGuard requiredPortal="responder" onNavigate={navigate}>
          <FirstResponderPortal pathname={pathname} onNavigate={navigate} />
        </PortalGuard>
      )}

      {!isAuthRoute && activePortal === 'admin' && (
        <PortalGuard requiredPortal="admin" onNavigate={navigate}>
          <SuperAdminPortal pathname={pathname} onNavigate={navigate} />
        </PortalGuard>
      )}

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <NavigationProvider>
        <RapidAmbulanceRouter />
      </NavigationProvider>
    </AuthProvider>
  );
}
