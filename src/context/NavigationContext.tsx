import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { getPortalFromPathname, type PortalKey } from '../lib/rbac.ts';

interface PendingTransition {
  targetPath: string;
}

interface NavigationContextValue {
  pathname: string;
  activePortal: PortalKey;
  navigate: (path: string, options?: { skipGuard?: boolean }) => void;
  goBack: (fallbackPath: string) => void;
  canGoBack: boolean;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  portalSearchQuery: string;
  setPortalSearchQuery: (q: string) => void;
  guardMessage: string | null;
  setNavigationGuard: (message: string | null) => void;
  pendingTransition: PendingTransition | null;
  confirmPendingTransition: () => void;
  cancelPendingTransition: () => void;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

const SIDEBAR_STORAGE_KEY = 'ra_sidebar_collapsed';

export const NavigationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/',
  );
  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [portalSearchQuery, setPortalSearchQuery] = useState('');
  const [guardMessage, setGuardMessage] = useState<string | null>(null);
  const [pendingTransition, setPendingTransition] = useState<PendingTransition | null>(null);

  // Scoped in-portal history stack (never crosses portals or external URLs)
  const portalStacksRef = useRef<Partial<Record<PortalKey, string[]>>>({});
  const [stackVersion, setStackVersion] = useState(0);

  const activePortal = getPortalFromPathname(pathname);

  useEffect(() => {
    const clean = pathname.split('?')[0].toLowerCase();
    const portal = getPortalFromPathname(clean);
    if (portal === 'public') return;
    const stack = portalStacksRef.current[portal] ?? [];
    if (stack[stack.length - 1] !== pathname) {
      portalStacksRef.current[portal] = [...stack.slice(-24), pathname];
      setStackVersion((v) => v + 1);
    }
  }, [pathname]);

  useEffect(() => {
    const handlePop = () => {
      const next = window.location.pathname + window.location.search;
      setMobileMenuOpen(false);
      setPortalSearchQuery('');
      setPathname(next);
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSidebarCollapsedState(collapsed);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? 'true' : 'false');
    }
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed(!sidebarCollapsed);
  }, [setSidebarCollapsed, sidebarCollapsed]);

  const performNavigate = useCallback((path: string) => {
    setMobileMenuOpen(false);
    setPendingTransition(null);
    if (typeof window !== 'undefined') {
      const current = window.location.pathname + window.location.search;
      if (current !== path) {
        window.history.pushState({}, '', path);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setPathname(path);
  }, []);

  const navigate = useCallback(
    (path: string, options?: { skipGuard?: boolean }) => {
      const currentClean = pathname.split('?')[0].toLowerCase();
      const targetClean = path.split('?')[0].toLowerCase();
      if (
        !options?.skipGuard &&
        guardMessage &&
        currentClean !== targetClean
      ) {
        setPendingTransition({ targetPath: path });
        return;
      }
      performNavigate(path);
    },
    [guardMessage, pathname, performNavigate],
  );

  const goBack = useCallback(
    (fallbackPath: string) => {
      const portal = getPortalFromPathname(pathname);
      if (portal === 'public') {
        navigate(fallbackPath);
        return;
      }
      const stack = portalStacksRef.current[portal] ?? [];
      // Pop current route and locate the nearest distinct valid route in the SAME portal
      let candidateIndex = stack.length - 2;
      let target: string | null = null;
      while (candidateIndex >= 0) {
        const candidate = stack[candidateIndex];
        if (
          candidate &&
          candidate !== pathname &&
          getPortalFromPathname(candidate) === portal
        ) {
          target = candidate;
          portalStacksRef.current[portal] = stack.slice(0, candidateIndex + 1);
          break;
        }
        candidateIndex -= 1;
      }

      if (!target) {
        target = fallbackPath;
      }
      navigate(target);
    },
    [navigate, pathname],
  );

  const confirmPendingTransition = useCallback(() => {
    if (!pendingTransition) return;
    const nextPath = pendingTransition.targetPath;
    setGuardMessage(null);
    performNavigate(nextPath);
  }, [pendingTransition, performNavigate]);

  const cancelPendingTransition = useCallback(() => {
    setPendingTransition(null);
  }, []);

  const currentStack = activePortal !== 'public' ? portalStacksRef.current[activePortal] ?? [] : [];
  const canGoBack =
    activePortal !== 'public' &&
    (currentStack.length > 1 ||
      !pathname.toLowerCase().endsWith('/dashboard'));

  // Force usage of stackVersion for reactivity
  void stackVersion;

  return (
    <NavigationContext.Provider
      value={{
        pathname,
        activePortal,
        navigate,
        goBack,
        canGoBack,
        sidebarCollapsed,
        setSidebarCollapsed,
        toggleSidebarCollapsed,
        mobileMenuOpen,
        setMobileMenuOpen,
        portalSearchQuery,
        setPortalSearchQuery,
        guardMessage,
        setNavigationGuard: setGuardMessage,
        pendingTransition,
        confirmPendingTransition,
        cancelPendingTransition,
      }}
    >
      {children}
    </NavigationContext.Provider>
  );
};

export function useNavigation(): NavigationContextValue {
  const ctx = useContext(NavigationContext);
  if (!ctx) throw new Error('useNavigation must be used inside NavigationProvider');
  return ctx;
}
