import React, { useCallback, useEffect, useState } from 'react';
import { Activity, CheckCircle2, ClipboardCheck, Send } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';

interface HandoverRecord {
  id: string;
  emergencyId: string;
  hospitalId: string;
  rapidIdCode: string;
  patientLabel: string;
  emergencyCategory: string;
  presentingConcerns: string;
  careProvided: string;
  allergiesAndHistory: string;
  specialReceivingNeeds: string;
  etaMinutes: number | null;
  status: string;
  hospitalResponseNote: string;
  preparedByName: string;
  acknowledgedByName: string;
  createdAt: string;
}

interface PatientHandoverPanelProps {
  mode: 'hospital' | 'crew';
  hospitalId?: string;
}

export const PatientHandoverPanel: React.FC<PatientHandoverPanelProps> = ({ mode, hospitalId }) => {
  const [handovers, setHandovers] = useState<HandoverRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    emergencyId: '',
    hospitalId: hospitalId || '',
    rapidIdCode: '',
    patientLabel: '',
    emergencyCategory: 'Road accident',
    presentingConcerns: '',
    careProvided: '',
    allergiesAndHistory: '',
    specialReceivingNeeds: '',
    etaMinutes: '12',
  });

  const loadHandovers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/v1/handovers');
      if (res.ok) {
        const data = await res.json();
        setHandovers(data.handovers ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHandovers();
  }, [loadHandovers]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await authFetch('/api/v1/handovers', {
      method: 'POST',
      body: JSON.stringify({
        ...form,
        etaMinutes: form.etaMinutes ? Number(form.etaMinutes) : null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice(data.error || 'Could not submit pre-arrival handover.');
      return;
    }
    setNotice('Digital pre-arrival handover transmitted to receiving hospital.');
    setForm((f) => ({ ...f, presentingConcerns: '', careProvided: '', allergiesAndHistory: '', specialReceivingNeeds: '' }));
    await loadHandovers();
  };

  const updateStatus = async (id: string, status: 'ACKNOWLEDGED' | 'INFO_REQUESTED' | 'COMPLETED') => {
    const res = await authFetch(`/api/v1/handovers/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, hospitalResponseNote: noteById[id] || '' }),
    });
    if (res.ok) {
      setNotice(`Handover marked ${status}.`);
      await loadHandovers();
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#24123B] flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[#7025C8]" /> Digital Pre-Arrival Hospital Handover
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Structured crew-to-ER patient summaries with audited receipt, clarification requests, and arrival completion.
          </p>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> {notice}
        </div>
      )}

      {mode === 'crew' && (
        <form onSubmit={handleCreate} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          <div className="font-bold text-[#24123B] flex items-center gap-1.5">
            <Send className="w-4 h-4 text-[#7025C8]" /> Send Pre-Arrival Handover Brief
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required placeholder="Emergency ID (UUID)" value={form.emergencyId} onChange={(e) => setForm({ ...form, emergencyId: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
            <input required placeholder="Target Hospital ID (UUID)" value={form.hospitalId} onChange={(e) => setForm({ ...form, hospitalId: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 font-mono" />
            <input placeholder="RapidID Code (optional)" value={form.rapidIdCode} onChange={(e) => setForm({ ...form, rapidIdCode: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
            <input required placeholder="Patient Label / Name" value={form.patientLabel} onChange={(e) => setForm({ ...form, patientLabel: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
            <input required placeholder="Category" value={form.emergencyCategory} onChange={(e) => setForm({ ...form, emergencyCategory: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
            <input type="number" placeholder="ETA (mins)" value={form.etaMinutes} onChange={(e) => setForm({ ...form, etaMinutes: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
          </div>
          <textarea required rows={2} placeholder="Presenting concerns & observations" value={form.presentingConcerns} onChange={(e) => setForm({ ...form, presentingConcerns: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input placeholder="Care provided en route" value={form.careProvided} onChange={(e) => setForm({ ...form, careProvided: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
            <input placeholder="Allergies / relevant history" value={form.allergiesAndHistory} onChange={(e) => setForm({ ...form, allergiesAndHistory: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
          </div>
          <div className="flex justify-end">
            <button type="submit" className="rounded-xl bg-[#7025C8] px-4 py-2 font-bold text-white hover:bg-[#5c1da8] cursor-pointer">
              Transmit Handover
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {loading ? (
          <div className="text-xs text-slate-500 p-4">Loading handovers...</div>
        ) : handovers.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            <Activity className="w-6 h-6 mx-auto text-slate-300 mb-2" />
            No pre-arrival handovers recorded yet.
          </div>
        ) : (
          handovers.map((h) => (
            <div key={h.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm text-[#24123B]">{h.patientLabel} — {h.emergencyCategory}</div>
                  <div className="text-[11px] text-slate-500">
                    Prepared by {h.preparedByName} {h.rapidIdCode ? `• RapidID ${h.rapidIdCode}` : ''} {h.etaMinutes ? `• ETA ${h.etaMinutes}m` : ''}
                  </div>
                </div>
                <span className="rounded-md bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-[#7025C8]">{h.status}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-slate-50 rounded-xl p-3">
                <div><span className="font-bold">Presenting Concerns:</span> {h.presentingConcerns}</div>
                <div><span className="font-bold">Care Provided:</span> {h.careProvided || 'Pending'}</div>
                <div><span className="font-bold">Allergies/History:</span> {h.allergiesAndHistory || 'Unknown'}</div>
                <div><span className="font-bold">Receiving Needs:</span> {h.specialReceivingNeeds || 'Standard ER Bay'}</div>
              </div>
              {h.hospitalResponseNote && (
                <div className="text-[11px] text-emerald-800 bg-emerald-50 rounded-lg px-3 py-1.5">
                  Hospital note ({h.acknowledgedByName}): {h.hospitalResponseNote}
                </div>
              )}
              {mode === 'hospital' && h.status !== 'COMPLETED' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    placeholder="Optional response / bay assignment note"
                    value={noteById[h.id] || ''}
                    onChange={(e) => setNoteById({ ...noteById, [h.id]: e.target.value })}
                    className="flex-1 min-w-[200px] rounded-xl border border-slate-200 px-3 py-1.5"
                  />
                  <button type="button" onClick={() => updateStatus(h.id, 'ACKNOWLEDGED')} className="rounded-lg bg-[#7025C8] px-3 py-1.5 font-bold text-white cursor-pointer">
                    Acknowledge Receipt
                  </button>
                  <button type="button" onClick={() => updateStatus(h.id, 'INFO_REQUESTED')} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-bold text-amber-800 cursor-pointer">
                    Request Info
                  </button>
                  <button type="button" onClick={() => updateStatus(h.id, 'COMPLETED')} className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white cursor-pointer">
                    Complete Handover
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
