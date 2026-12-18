import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Download,
  HeartPulse,
  Lock,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { useAuth } from '../../context/AuthContext.tsx';

interface RapidIdMeta {
  id: string;
  rapidIdCode: string;
  qrTokenLast4: string;
  bloodGroup: string;
  bloodGroupVerified: boolean;
  allowNonEmergencyView: boolean;
  allowEmergencyBreakGlass: boolean;
  shareWithFamily: boolean;
  ndpaConsentVersion: string;
  ndpaConsentAt: string;
  consentWithdrawnAt: string | null;
  updatedAt: string;
}

interface AccessLogItem {
  id: string;
  accessorName: string;
  accessorRole: string;
  accessMode: string;
  reason: string;
  createdAt: string;
}

export const RapidIDCard: React.FC = () => {
  const { user } = useAuth();
  const [rapidId, setRapidId] = useState<RapidIdMeta | null>(null);
  const [accessLogs, setAccessLogs] = useState<AccessLogItem[]>([]);
  const [qrToken, setQrToken] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    fullName: user?.fullName || '',
    dateOfBirth: '',
    bloodGroup: '',
    allergies: '',
    existingConditions: '',
    medications: '',
    importantMedicalHistory: '',
    additionalNotes: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    allowNonEmergencyView: false,
    allowEmergencyBreakGlass: true,
    shareWithFamily: false,
  });

  const renderQr = useCallback(async (token: string) => {
    if (!token) {
      setQrDataUrl('');
      return;
    }
    try {
      const url = await QRCode.toDataURL(token, {
        width: 240,
        margin: 1,
        color: { dark: '#24123B', light: '#FFFFFF' },
      });
      setQrDataUrl(url);
    } catch {
      setQrDataUrl('');
    }
  }, []);

  const loadRapidId = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/v1/rapidid/me');
      const data = await res.json();
      if (res.ok && data.rapidId) {
        setRapidId(data.rapidId);
        setAccessLogs(data.accessLogs ?? []);
        const mp = data.medicalProfile ?? {};
        const ec0 = Array.isArray(mp.emergencyContacts) ? mp.emergencyContacts[0] : null;
        setForm({
          fullName: String(mp.fullName ?? user?.fullName ?? ''),
          dateOfBirth: String(mp.dateOfBirth ?? ''),
          bloodGroup: String(mp.bloodGroup ?? data.rapidId.bloodGroup ?? ''),
          allergies: String(mp.allergies ?? ''),
          existingConditions: String(mp.existingConditions ?? ''),
          medications: String(mp.medications ?? ''),
          importantMedicalHistory: String(mp.importantMedicalHistory ?? ''),
          additionalNotes: String(mp.additionalNotes ?? ''),
          emergencyContactName: String(ec0?.name ?? ''),
          emergencyContactPhone: String(ec0?.phone ?? ''),
          allowNonEmergencyView: Boolean(data.rapidId.allowNonEmergencyView),
          allowEmergencyBreakGlass: Boolean(data.rapidId.allowEmergencyBreakGlass),
          shareWithFamily: Boolean(data.rapidId.shareWithFamily),
        });
      }
    } finally {
      setLoading(false);
    }
  }, [user?.fullName]);

  useEffect(() => {
    loadRapidId();
  }, [loadRapidId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        fullName: form.fullName,
        dateOfBirth: form.dateOfBirth,
        bloodGroup: form.bloodGroup,
        allergies: form.allergies,
        existingConditions: form.existingConditions,
        medications: form.medications,
        importantMedicalHistory: form.importantMedicalHistory,
        additionalNotes: form.additionalNotes,
        emergencyContacts:
          form.emergencyContactName && form.emergencyContactPhone
            ? [{ name: form.emergencyContactName, phone: form.emergencyContactPhone, relationship: 'Emergency Contact' }]
            : [],
        allowNonEmergencyView: form.allowNonEmergencyView,
        allowEmergencyBreakGlass: form.allowEmergencyBreakGlass,
        shareWithFamily: form.shareWithFamily,
      };
      const res = await authFetch(rapidId ? '/api/v1/rapidid/me' : '/api/v1/rapidid', {
        method: rapidId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save RapidID.');
        return;
      }
      if (data.qrToken) {
        setQrToken(data.qrToken);
        await renderQr(data.qrToken);
      }
      setNotice(
        rapidId
          ? 'RapidID medical profile encrypted (AES-256-GCM) and updated.'
          : 'RapidID created! Save or print your one-time QR card below.',
      );
      await loadRapidId();
    } finally {
      setSaving(false);
    }
  };

  const handleRotateQr = async () => {
    setError(null);
    const res = await authFetch('/api/v1/rapidid/rotate-qr', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not rotate QR token.');
      return;
    }
    setQrToken(data.qrToken);
    await renderQr(data.qrToken);
    setNotice('New opaque QR token issued. Previous printed QR codes are now revoked.');
    await loadRapidId();
  };

  const handleWithdrawConsent = async () => {
    const res = await authFetch('/api/v1/rapidid/consent', { method: 'DELETE' });
    if (res.ok) {
      setNotice('Non-emergency and family sharing consent withdrawn under NDPA 2023.');
      await loadRapidId();
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl || !rapidId) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${rapidId.rapidIdCode}-qr.png`;
    a.click();
  };

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading RapidID digital medical identity...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-gradient-to-br from-[#24123B] via-[#3B1768] to-[#7025C8] p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-purple-200">
              <HeartPulse className="w-4 h-4" /> RapidID — Digital Medical Identity
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight">
              {rapidId ? rapidId.rapidIdCode : 'Create Your Encrypted RapidID'}
            </h2>
            <p className="text-xs text-purple-100 leading-relaxed">
              Protected with AES-256-GCM server-side encryption and opaque hashed QR tokens in compliance with the
              Nigeria Data Protection Act 2023. Every responder scan is permanently logged.
            </p>
            {rapidId && (
              <div className="flex flex-wrap items-center gap-3 pt-2 text-[11px] font-semibold">
                <span className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1">
                  <Lock className="w-3.5 h-3.5" /> QR ending ••••{rapidId.qrTokenLast4}
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1">
                  {rapidId.bloodGroupVerified ? (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" /> Blood Group Verified
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-300" /> Blood Group Self-Reported (Unverified)
                    </>
                  )}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col items-center gap-2 rounded-2xl bg-white p-4 text-[#24123B] min-w-[200px]">
            {qrDataUrl ? (
              <>
                <img src={qrDataUrl} alt="RapidID QR Code" className="w-36 h-36 rounded-lg border border-slate-100" />
                <div className="text-[10px] font-mono text-slate-500 break-all max-w-[180px] text-center">{qrToken}</div>
                <div className="flex gap-2 w-full">
                  <button
                    type="button"
                    onClick={handleDownloadQr}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#7025C8] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#5c1da8] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Save
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-[#24123B] hover:bg-slate-50 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print
                  </button>
                </div>
              </>
            ) : (
              <div className="text-center py-4 px-2 space-y-2">
                <Lock className="w-8 h-8 text-[#7025C8] mx-auto" />
                <p className="text-xs font-semibold text-slate-700">
                  {rapidId ? 'QR token is hashed for security.' : 'Save profile to generate QR.'}
                </p>
                {rapidId && (
                  <button
                    type="button"
                    onClick={handleRotateQr}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F4F0FA] px-3 py-1.5 text-xs font-bold text-[#7025C8] hover:bg-[#e7ddf7] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Issue / Rotate QR
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          <ShieldAlert className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form onSubmit={handleSave} className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#24123B]">Encrypted Medical Summary & Consent</h3>
            {rapidId && (
              <button
                type="button"
                onClick={handleWithdrawConsent}
                className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline cursor-pointer"
              >
                <UserX className="w-3.5 h-3.5" /> Withdraw Sharing Consent
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Full Name</span>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-[#7025C8] focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Date of Birth</span>
              <input
                type="date"
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-[#7025C8] focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Blood Group (self-reported until verified)</span>
              <select
                value={form.bloodGroup}
                onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-[#7025C8] focus:outline-none"
              >
                <option value="">Unknown / Select</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                  <option key={bg} value={bg}>{bg}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-700">Primary Emergency Contact</span>
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="Name"
                  value={form.emergencyContactName}
                  onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                  className="rounded-xl border border-slate-200 px-2.5 py-2"
                />
                <input
                  placeholder="Phone"
                  value={form.emergencyContactPhone}
                  onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                  className="rounded-xl border border-slate-200 px-2.5 py-2"
                />
              </div>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold text-slate-700">Known Allergies</span>
              <input
                placeholder="e.g., Penicillin, Latex, Peanuts"
                value={form.allergies}
                onChange={(e) => setForm({ ...form, allergies: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold text-slate-700">Existing Medical Conditions</span>
              <input
                placeholder="e.g., Asthma, Hypertension, Sickle Cell"
                value={form.existingConditions}
                onChange={(e) => setForm({ ...form, existingConditions: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold text-slate-700">Current Medications</span>
              <input
                placeholder="e.g., Salbutamol inhaler, Lisinopril 10mg"
                value={form.medications}
                onChange={(e) => setForm({ ...form, medications: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold text-slate-700">Important History / Surgical Notes</span>
              <textarea
                rows={2}
                value={form.importantMedicalHistory}
                onChange={(e) => setForm({ ...form, importantMedicalHistory: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </label>
          </div>

          <div className="space-y-2 rounded-xl bg-[#F4F0FA] p-4 text-xs">
            <div className="font-bold text-[#24123B]">Granular Access Controls (NDPA 2023)</div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allowEmergencyBreakGlass}
                onChange={(e) => setForm({ ...form, allowEmergencyBreakGlass: e.target.checked })}
              />
              <span>Allow emergency break-glass access by authorised responders (logged permanently)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allowNonEmergencyView}
                onChange={(e) => setForm({ ...form, allowNonEmergencyView: e.target.checked })}
              />
              <span>Allow standard non-emergency access when QR is presented</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.shareWithFamily}
                onChange={(e) => setForm({ ...form, shareWithFamily: e.target.checked })}
              />
              <span>Allow opted-in Family Circle members to view emergency summary</span>
            </label>
          </div>

          <div className="flex justify-end gap-3">
            {rapidId && (
              <button
                type="button"
                onClick={handleRotateQr}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-[#24123B] hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Rotate QR Token
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#7025C8] px-5 py-2 text-xs font-bold text-white hover:bg-[#5c1da8] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Encrypting & Saving...' : rapidId ? 'Update Encrypted RapidID' : 'Generate RapidID & QR'}
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#24123B]">Access Audit Trail</h3>
          <p className="text-[11px] text-slate-500">
            Every authorised scan or emergency break-glass event is recorded below.
          </p>
          {accessLogs.length === 0 ? (
            <div className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500 text-center">
              No responder scans recorded yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {accessLogs.map((log) => (
                <div key={log.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#24123B]">{log.accessorName}</span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        log.accessMode === 'BREAK_GLASS'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-purple-100 text-[#7025C8]'
                      }`}
                    >
                      {log.accessMode}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">{log.accessorRole} — {log.reason}</div>
                  <div className="text-[10px] text-slate-400">{new Date(log.createdAt).toLocaleString()}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
