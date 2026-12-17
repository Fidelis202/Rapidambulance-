import React from 'react';
import { AlertTriangle, Clock, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { canRoleAccessPortal, type PortalKey } from '../lib/rbac.ts';

interface PortalGuardProps {
  requiredPortal: Exclude<PortalKey, 'public'>;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

export const PortalGuard: React.FC<PortalGuardProps> = ({
  requiredPortal,
  onNavigate,
  children,
}) => {
  const { user, loading, logout } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200 px-6 py-5 text-sm font-medium text-slate-600">
          Verifying authorised portal session...
        </div>
      </div>
    );
  }

  // 1. Must be authenticated for any protected portal route
  if (!user) {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#F4F0FA] text-[#7025C8] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[#24123B]">Authentication Required</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            This RapidAmbulance portal requires a verified account session. Guest emergency SOS requests remain accessible from the public page without sign-in.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="rounded-xl bg-[#7025C8] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#5c1da8] cursor-pointer"
            >
              Sign In to Your Portal
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Public Website
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. Account status enforcement (Suspended / Deactivated / Rejected / Expired)
  if (['SUSPENDED', 'REJECTED', 'DEACTIVATED', 'EXPIRED'].includes(user.accountStatus)) {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-red-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#E53935] flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[#24123B]">
            Account {user.accountStatus}
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Access for <strong>{user.email}</strong> has been disabled under status <strong>{user.accountStatus}</strong>. Contact RapidAmbulance Compliance & Support for review.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => logout().then(() => onNavigate('/'))}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#24123B] px-5 py-2.5 text-xs font-bold text-white cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Role & Portal Boundary Check (Never allow crossing into another role's portal!)
  const extraRoles = Array.isArray(user.additionalRolesJson) ? user.additionalRolesJson : [];
  if (!canRoleAccessPortal(user.role, requiredPortal, extraRoles)) {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-red-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-red-50 text-[#E53935] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[#24123B]">403 — Access Denied</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Your assigned role (<strong>{user.role}</strong>) is not authorised to access the <strong>{requiredPortal.toUpperCase()}</strong> portal. All access attempts are logged.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate(user.defaultPath)}
              className="rounded-xl bg-[#7025C8] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#5c1da8] cursor-pointer"
            >
              Return to Authorised Portal
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/services')}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Public Services
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. Pending accounts (Providers, Hospitals, Corporate, Suppliers, Responders awaiting verification)
  if (user.accountStatus === 'PENDING') {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white rounded-2xl border border-amber-200 p-8 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#F0A51B]/15 text-[#9c6603] flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#24123B]">Account Pending Verification</h1>
              <p className="text-xs text-slate-500">{user.email} · Assigned Role: {user.role}</p>
            </div>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Your organisation registration has been received and is awaiting Super Admin verification (CAC, operational licence, and facility compliance review). Operational queues and restricted endpoints remain locked until verification is approved.
          </p>
          <div className="rounded-xl bg-[#F4F0FA] p-4 text-xs text-[#24123B] space-y-1">
            <p><strong>Account Status:</strong> {user.accountStatus}</p>
            <p><strong>Verification Status:</strong> {user.verificationStatus}</p>
            <p><strong>Assigned Portal:</strong> {requiredPortal.toUpperCase()}</p>
          </div>
          <div className="flex justify-between pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/services')}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Public Services Directory
            </button>
            <button
              type="button"
              onClick={() => logout().then(() => onNavigate('/login'))}
              className="rounded-xl bg-[#24123B] px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
