import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  HeartPulse,
  KeyRound,
  Lock,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

interface AuthPagesProps {
  mode: 'login' | 'register';
  onNavigate: (path: string) => void;
}

const REGISTRATION_TYPES = [
  { value: 'PATIENT', label: 'Patient / Public User (Immediate Active Access)' },
  { value: 'PROVIDER', label: 'Ambulance Provider (Pending Verification)' },
  { value: 'HOSPITAL', label: 'Hospital / Healthcare Facility (Pending Verification)' },
  { value: 'CORPORATE', label: 'Corporate / Institutional Client (Pending Verification)' },
  { value: 'BLOOD_BANK', label: 'Medical Logistics Supplier — Blood Bank (Pending Verification)' },
  { value: 'OXYGEN_SUPPLIER', label: 'Medical Logistics Supplier — Oxygen Supplier (Pending Verification)' },
  { value: 'MEDICAL_VENDOR', label: 'Medical Logistics Supplier — Equipment Vendor (Pending Verification)' },
  { value: 'FIRST_RESPONDER', label: 'First Responder (Pending Verification)' },
] as const;

const ALLOWED_PUBLIC_REG_TYPES = new Set<string>(REGISTRATION_TYPES.map((t) => t.value));

export const AuthPages: React.FC<AuthPagesProps> = ({ mode, onNavigate }) => {
  const {
    needsSuperAdminSetup,
    loginWithPassword,
    registerAccount,
    loginWithGoogle,
    claimSuperAdmin,
  } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [registrationType, setRegistrationType] = useState<string>(() => {
    if (typeof window === 'undefined') return 'PATIENT';
    const raw = new URLSearchParams(window.location.search).get('type')?.toUpperCase() || '';
    return ALLOWED_PUBLIC_REG_TYPES.has(raw) ? raw : 'PATIENT';
  });

  useEffect(() => {
    if (typeof window === 'undefined' || mode !== 'register') return;
    const raw = new URLSearchParams(window.location.search).get('type')?.toUpperCase() || '';
    if (ALLOWED_PUBLIC_REG_TYPES.has(raw)) {
      setRegistrationType(raw);
    }
  }, [mode]);
  const [organisationName, setOrganisationName] = useState('');
  const [address, setAddress] = useState('');
  const [territory, setTerritory] = useState('Lagos');
  const [cacNumber, setCacNumber] = useState('');
  const [licenceRef, setLicenceRef] = useState('');

  const [recoveryMode, setRecoveryMode] = useState(false);
  const [adminClaimMode, setAdminClaimMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await loginWithPassword(email, password);
    setSubmitting(false);
    if (!res.ok || !res.user) {
      setError(res.error || 'Authentication failed');
      return;
    }
    onNavigate(res.user.defaultPath);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await registerAccount({
      email,
      password,
      fullName,
      phone,
      registrationType,
      organisationName,
      address,
      territory,
      cacNumber,
      licenceRef,
    });
    setSubmitting(false);
    if (!res.ok || !res.user) {
      setError(res.error || 'Registration failed');
      return;
    }
    onNavigate(res.user.defaultPath);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSubmitting(true);
    const res = await loginWithGoogle();
    setSubmitting(false);
    if (!res.ok || !res.user) {
      setError(res.error || 'Google sign-in failed');
      return;
    }
    onNavigate(res.user.defaultPath);
  };

  const handleRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await fetch('/api/v1/auth/password-recovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await res.json();
    setSubmitting(false);
    if (res.ok) {
      setNotice(data.message);
      setRecoveryMode(false);
    } else {
      setError(data.error || 'Recovery failed');
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await claimSuperAdmin({ email, password, fullName });
    setSubmitting(false);
    if (!res.ok || !res.user) {
      setError(res.error || 'Super Admin bootstrap failed');
      return;
    }
    onNavigate('/admin/dashboard');
  };

  const needsOrgFields = registrationType !== 'PATIENT';

  return (
    <div className="min-h-screen bg-[#F5F6F8] py-10 px-4">
      <div className="max-w-xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-[#7025C8] text-white flex items-center justify-center">
              <HeartPulse className="w-5 h-5" />
            </div>
            <div>
              <div className="text-base font-extrabold text-[#24123B] leading-none">
                Rapid<span className="text-[#7025C8]">Ambulance</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 leading-none">Every Second Matters.</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/emergency/request')}
            className="rounded-xl bg-[#E53935] hover:bg-red-700 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
          >
            Guest SOS (No Sign-In)
          </button>
        </div>

        {/* One-time First-Run Super Admin Claim when zero admins exist in PostgreSQL */}
        {needsSuperAdminSetup && !adminClaimMode && (
          <div className="rounded-2xl bg-[#24123B] text-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-bold text-purple-200 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                Initial Platform Owner Setup Available
              </p>
              <p className="text-xs text-purple-100/80">
                No Super Admin exists yet. Provision the single platform owner account now (permanently locks after claim).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAdminClaimMode(true)}
              className="rounded-xl bg-[#7025C8] hover:bg-[#5c1da8] px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              Claim Initial Super Admin
            </button>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {!adminClaimMode && (
            <div className="grid grid-cols-2 border-b border-slate-200 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setRecoveryMode(false);
                  onNavigate('/login');
                }}
                className={`py-3.5 text-center cursor-pointer transition-colors ${
                  mode === 'login' ? 'bg-[#F4F0FA] text-[#7025C8] border-b-2 border-[#7025C8]' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Sign In to Authorised Portal
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setRecoveryMode(false);
                  onNavigate('/register');
                }}
                className={`py-3.5 text-center cursor-pointer transition-colors ${
                  mode === 'register' ? 'bg-[#F4F0FA] text-[#7025C8] border-b-2 border-[#7025C8]' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Create Account / Partner Onboarding
              </button>
            </div>
          )}

          <div className="p-6 sm:p-8 space-y-5">
            {error && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {notice && (
              <div className="rounded-xl bg-[#168A50]/10 border border-[#168A50]/25 p-3.5 text-xs text-[#168A50] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {adminClaimMode ? (
              <form onSubmit={handleClaimAdmin} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h1 className="text-lg font-bold text-[#24123B]">Provision Initial Super Admin</h1>
                  <button
                    type="button"
                    onClick={() => setAdminClaimMode(false)}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  Creates the first platform Super Admin account and automatically locks public bootstrap permanently.
                </p>
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                <input
                  type="email"
                  required
                  placeholder="Super Admin Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                <input
                  type="password"
                  required
                  minLength={10}
                  placeholder="Password (min 10 characters)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-[#24123B] hover:bg-[#7025C8] py-3 text-xs font-bold text-white cursor-pointer"
                >
                  {submitting ? 'Provisioning...' : 'Create Super Admin & Enter Portal'}
                </button>
              </form>
            ) : recoveryMode ? (
              <form onSubmit={handleRecovery} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h1 className="text-lg font-bold text-[#24123B]">Password Recovery</h1>
                  <button
                    type="button"
                    onClick={() => setRecoveryMode(false)}
                    className="text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                </div>
                <input
                  type="email"
                  required
                  placeholder="Account Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-[#7025C8] py-3 text-xs font-bold text-white hover:bg-[#5c1da8] cursor-pointer"
                >
                  Request Audited Recovery Link
                </button>
              </form>
            ) : mode === 'login' ? (
              <div className="space-y-5">
                <div>
                  <h1 className="text-xl font-bold text-[#24123B]">Portal Sign In</h1>
                  <p className="text-xs text-slate-500 mt-1">
                    You will be routed automatically to the single portal authorised for your assigned account role.
                  </p>
                </div>

                <form onSubmit={handleLogin} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@organisation.ng"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700">Password</label>
                      <button
                        type="button"
                        onClick={() => setRecoveryMode(true)}
                        className="text-[11px] font-semibold text-[#7025C8] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#7025C8] hover:bg-[#5c1da8] py-3 text-xs font-bold text-white cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    {submitting ? 'Verifying Credentials...' : 'Sign In'}
                  </button>
                </form>

                <div className="relative flex py-1 items-center">
                  <div className="flex-grow border-t border-slate-200" />
                  <span className="shrink mx-3 text-[11px] font-semibold text-slate-400">OR</span>
                  <div className="flex-grow border-t border-slate-200" />
                </div>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleGoogleSignIn}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 hover:border-[#7025C8] py-2.5 text-xs font-bold text-[#24123B] cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5 text-[#7025C8]" />
                  Continue with Google Account
                </button>
              </div>
            ) : (
              <form onSubmit={handleRegister} className="space-y-4">
                <div>
                  <h1 className="text-xl font-bold text-[#24123B]">Role-Aware Account Registration</h1>
                  <p className="text-xs text-slate-500 mt-1">
                    Patient accounts activate immediately. Partner organisations start in Pending Verification until reviewed by Super Admin. Internal Dispatch & Admin roles are provisioned only by an administrator.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Account Category *</label>
                  <select
                    value={registrationType}
                    onChange={(e) => setRegistrationType(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
                  >
                    {REGISTRATION_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    placeholder="Full Name *"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                  <input
                    required
                    type="tel"
                    placeholder="Phone (+234...) *"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                  <input
                    required
                    type="email"
                    placeholder="Email Address *"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                  <input
                    required
                    type="password"
                    minLength={8}
                    placeholder="Password (min 8 chars) *"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                </div>

                {needsOrgFields && (
                  <div className="rounded-xl bg-[#F4F0FA] p-4 space-y-3 border border-[#7025C8]/20">
                    <p className="text-xs font-bold text-[#24123B]">Organisation Verification Details</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        required
                        placeholder="Organisation / Facility Name *"
                        value={organisationName}
                        onChange={(e) => setOrganisationName(e.target.value)}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      <input
                        placeholder="Territory (e.g. Lagos)"
                        value={territory}
                        onChange={(e) => setTerritory(e.target.value)}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      <input
                        placeholder="CAC / Registration Ref"
                        value={cacNumber}
                        onChange={(e) => setCacNumber(e.target.value)}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      <input
                        placeholder="Medical / Operational Licence"
                        value={licenceRef}
                        onChange={(e) => setLicenceRef(e.target.value)}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <input
                      required
                      placeholder="Registered Street Address *"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#7025C8] hover:bg-[#5c1da8] py-3 text-xs font-bold text-white cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  {submitting ? 'Creating Account...' : 'Register Account'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
