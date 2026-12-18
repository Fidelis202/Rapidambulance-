import React, { useState } from 'react';
import { AlertTriangle, QrCode, ShieldCheck } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';

interface ScannedPatientData {
  rapidIdCode: string;
  fullName?: string;
  dateOfBirth?: string;
  bloodGroup?: string;
  bloodGroupVerified?: boolean;
  allergies?: string;
  existingConditions?: string;
  medications?: string;
  emergencyContacts?: Array<{ name: string; phone: string; relationship: string }>;
  additionalNotes?: string;
  importantMedicalHistory?: string;
}

export const RapidIDScanner: React.FC = () => {
  const [qrToken, setQrToken] = useState('');
  const [accessMode, setAccessMode] = useState<'STANDARD' | 'BREAK_GLASS'>('BREAK_GLASS');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [patient, setPatient] = useState<ScannedPatientData | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setPatient(null);
    setNotice(null);
    try {
      const res = await authFetch('/api/v1/rapidid/verify-qr', {
        method: 'POST',
        body: JSON.stringify({ qrToken: qrToken.trim(), accessMode, reason: reason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not verify RapidID QR token.');
        return;
      }
      setPatient(data.patient);
      setNotice(data.ndpaNotice);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#24123B] flex items-center gap-2">
            <QrCode className="w-5 h-5 text-[#7025C8]" /> RapidID Authorised QR Verification
          </h3>
          <p className="text-xs text-slate-600 mt-1">
            Verify an opaque RapidID token (`RAQ-...`). Every lookup is authenticated, permission-checked, and logged permanently for patient audit under NDPA 2023.
          </p>
        </div>
      </div>

      <form onSubmit={handleVerify} className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <label className="space-y-1">
          <span className="font-semibold text-slate-700">Scanned QR Token</span>
          <input
            required
            placeholder="RAQ-..."
            value={qrToken}
            onChange={(e) => setQrToken(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono focus:border-[#7025C8] focus:outline-none"
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-slate-700">Access Mode</span>
          <select
            value={accessMode}
            onChange={(e) => setAccessMode(e.target.value as 'STANDARD' | 'BREAK_GLASS')}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-[#7025C8] focus:outline-none"
          >
            <option value="BREAK_GLASS">Emergency Break-Glass (Unconscious / Acute)</option>
            <option value="STANDARD">Standard Consented Access</option>
          </select>
        </label>
        <label className="space-y-1 md:col-span-2">
          <span className="font-semibold text-slate-700">Clinical / Operational Justification (Required for Audit)</span>
          <input
            required
            minLength={5}
            placeholder="e.g., Unconscious road traffic casualty RA-89234, checking allergies prior to ER arrival"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:border-[#7025C8] focus:outline-none"
          />
        </label>
        <div className="md:col-span-2 flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-[#7025C8] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#5c1da8] disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Verifying Token...' : 'Verify & Access Permitted Emergency Info'}
          </button>
        </div>
      </form>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {patient && (
        <div className="rounded-2xl border border-[#7025C8]/25 bg-[#F4F0FA] p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-mono font-bold text-[#7025C8]">{patient.rapidIdCode}</div>
              <div className="text-base font-extrabold text-[#24123B]">{patient.fullName || 'Name Not Recorded'}</div>
            </div>
            <div className="rounded-xl bg-white px-3 py-1.5 font-bold text-[#24123B] border border-purple-200">
              Blood Group: {patient.bloodGroup || 'Unknown'}{' '}
              <span className="text-[10px] font-semibold text-amber-700">
                ({patient.bloodGroupVerified ? 'Verified' : 'Unverified'})
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white rounded-xl p-3.5 border border-purple-100">
            <div><span className="font-bold text-slate-600">Allergies:</span> {patient.allergies || 'None recorded'}</div>
            <div><span className="font-bold text-slate-600">Conditions:</span> {patient.existingConditions || 'None recorded'}</div>
            <div><span className="font-bold text-slate-600">Medications:</span> {patient.medications || 'None recorded'}</div>
            <div><span className="font-bold text-slate-600">DOB:</span> {patient.dateOfBirth || 'Not provided'}</div>
            {patient.emergencyContacts && patient.emergencyContacts.length > 0 && (
              <div className="sm:col-span-2">
                <span className="font-bold text-slate-600">Emergency Contact:</span>{' '}
                {patient.emergencyContacts.map((c) => `${c.name} (${c.phone})`).join(', ')}
              </div>
            )}
          </div>
          {notice && (
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#7025C8]">
              <ShieldCheck className="w-3.5 h-3.5" /> {notice}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
