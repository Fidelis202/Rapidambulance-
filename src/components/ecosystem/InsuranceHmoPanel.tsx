import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';

interface HmoProvider {
  id: string;
  name: string;
  nhiaCode: string;
  status: string;
  coverageSummary: string;
}

export const InsuranceHmoPanel: React.FC = () => {
  const [providers, setProviders] = useState<HmoProvider[]>([]);
  const [claims, setClaims] = useState<Array<{ id: string; claimRef: string; memberNumber: string; claimedAmountNgn: string; status: string }>>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState({ providerId: '', memberNumber: '', patientName: '', requestedCategory: 'ALS Emergency Transport' });

  const loadData = useCallback(async () => {
    const [pRes, cRes] = await Promise.all([
      authFetch('/api/v1/insurance/providers'),
      authFetch('/api/v1/insurance/claims'),
    ]);
    if (pRes.ok) {
      const pd = await pRes.json();
      setProviders(pd.providers ?? []);
      if (pd.providers?.[0]) setForm((f) => (f.providerId ? f : { ...f, providerId: pd.providers[0].id }));
    }
    if (cRes.ok) {
      const cd = await cRes.json();
      setClaims(cd.claims ?? []);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/insurance/eligibility', {
      method: 'POST',
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Eligibility check logged (${data.check?.status}). ${data.dispatchWarning}`);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
        <strong>Non-Blocking Policy:</strong> Insurance/HMO verification must never delay urgent emergency ambulance dispatch. Live insurer APIs activate once partner credentials are onboarded.
      </div>
      {notice && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-semibold text-emerald-800">{notice}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <form onSubmit={handleCheck} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          <div className="font-bold text-[#24123B] flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-[#7025C8]" /> Log HMO Eligibility Check</div>
          <select value={form.providerId} onChange={(e) => setForm({ ...form, providerId: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2">
            {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input required placeholder="Member / Enrollee ID" value={form.memberNumber} onChange={(e) => setForm({ ...form, memberNumber: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
          <input required placeholder="Patient Full Name" value={form.patientName} onChange={(e) => setForm({ ...form, patientName: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
          <input required placeholder="Requested Service Category" value={form.requestedCategory} onChange={(e) => setForm({ ...form, requestedCategory: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
          <button type="submit" className="w-full rounded-xl bg-[#7025C8] py-2 font-bold text-white cursor-pointer">Record Eligibility Request</button>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          <div className="font-bold text-[#24123B]">Connected HMOs & Adapters ({providers.length})</div>
          <div className="space-y-2">
            {providers.map((p) => (
              <div key={p.id} className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-1">
                <div className="flex justify-between font-bold text-[#24123B]">
                  <span>{p.name}</span>
                  <span className="text-[10px] text-amber-700">{p.status}</span>
                </div>
                <div className="text-[11px] text-slate-600">{p.coverageSummary}</div>
              </div>
            ))}
          </div>
          {claims.length > 0 && (
            <div className="pt-2 space-y-1">
              <div className="font-bold text-slate-600">Recent Claims ({claims.length})</div>
              {claims.map((c) => (
                <div key={c.id} className="flex justify-between text-[11px] border-t border-slate-100 pt-1">
                  <span className="font-mono">{c.claimRef}</span><span>{c.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
