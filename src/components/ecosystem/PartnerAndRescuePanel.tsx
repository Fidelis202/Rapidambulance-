import React, { useCallback, useEffect, useState } from 'react';
import { Anchor, Plane, ShieldCheck } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';

interface PartnerItem {
  id: string;
  name: string;
  partnerType: string;
  territory: string;
  contactPerson: string;
  phone: string;
  email: string;
  licenceRef: string;
  fleetOrAssetSummary: string;
  approvalStatus: string;
  operationalActive: boolean;
}

export const PartnerAndRescuePanel: React.FC<{ isAdmin?: boolean }> = ({ isAdmin = false }) => {
  const [partners, setPartners] = useState<PartnerItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    partnerType: 'AIR_AMBULANCE',
    territory: 'Lagos',
    contactPerson: '',
    phone: '',
    email: '',
    licenceRef: '',
    fleetOrAssetSummary: '',
    serviceLimitations: '',
  });

  const loadPartners = useCallback(async () => {
    const res = await authFetch('/api/v1/partners');
    if (res.ok) {
      const data = await res.json();
      setPartners(data.partners ?? []);
    }
  }, []);

  useEffect(() => {
    loadPartners();
  }, [loadPartners]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/partners', {
      method: 'POST',
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setNotice('Partner application recorded as PENDING_REVIEW (inactive until regulatory & admin approval).');
      setForm({ name: '', partnerType: 'AIR_AMBULANCE', territory: 'Lagos', contactPerson: '', phone: '', email: '', licenceRef: '', fleetOrAssetSummary: '', serviceLimitations: '' });
      await loadPartners();
    }
  };

  const setStatus = async (id: string, approvalStatus: 'APPROVED' | 'SUSPENDED' | 'REJECTED') => {
    const res = await authFetch(`/api/v1/partners/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ approvalStatus, operationalActive: approvalStatus === 'APPROVED' }),
    });
    if (res.ok) await loadPartners();
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h3 className="text-base font-bold text-[#24123B] flex items-center gap-2">
          <Plane className="w-5 h-5 text-[#7025C8]" /> <Anchor className="w-4 h-4 text-[#7025C8]" /> Partner Network & Air/Water Rescue Governance
        </h3>
        <p className="text-xs text-slate-600 mt-1">
          Onboard air ambulance, boat/water rescue, hospital, HMO, and medical logistics partners. Services only activate after verified regulatory approval.
        </p>
      </div>

      {notice && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-semibold text-emerald-800">{notice}</div>}

      <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <input required placeholder="Organisation Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
        <select value={form.partnerType} onChange={(e) => setForm({ ...form, partnerType: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2">
          {['AIR_AMBULANCE', 'BOAT_AMBULANCE', 'WATER_RESCUE', 'HOSPITAL', 'PROVIDER', 'BLOOD_BANK', 'OXYGEN_SUPPLIER', 'MEDICAL_VENDOR', 'HMO', 'CORPORATE', 'EVENT_ORGANISER'].map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <input required placeholder="Territory" value={form.territory} onChange={(e) => setForm({ ...form, territory: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
        <input required placeholder="Contact Person" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
        <input required placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
        <input required type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
        <input placeholder="NCAA/NIMASA/HEFAMAA Licence Ref" value={form.licenceRef} onChange={(e) => setForm({ ...form, licenceRef: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
        <input placeholder="Assets (e.g., Twin-engine medevac, Rescue boat)" value={form.fleetOrAssetSummary} onChange={(e) => setForm({ ...form, fleetOrAssetSummary: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 sm:col-span-2" />
        <div className="sm:col-span-3 flex justify-end">
          <button type="submit" className="rounded-xl bg-[#7025C8] px-4 py-2 font-bold text-white cursor-pointer">Submit Partner for Review</button>
        </div>
      </form>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2.5 text-xs">
        <div className="font-bold text-[#24123B] flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-[#7025C8]" /> Registered Network Partners ({partners.length})</div>
        {partners.length === 0 ? (
          <div className="text-slate-500 py-4 text-center">No specialised or air/water rescue partners registered yet.</div>
        ) : (
          <div className="space-y-2">
            {partners.map((p) => (
              <div key={p.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-[#24123B]">{p.name} <span className="text-[10px] font-semibold text-[#7025C8]">({p.partnerType})</span></div>
                  <div className="text-[11px] text-slate-600">{p.territory} • {p.contactPerson} • {p.licenceRef || 'Licence pending'}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-bold">{p.approvalStatus}</span>
                  {isAdmin && (
                    <>
                      <button type="button" onClick={() => setStatus(p.id, 'APPROVED')} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer">Approve</button>
                      <button type="button" onClick={() => setStatus(p.id, 'SUSPENDED')} className="rounded-lg bg-red-600 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer">Suspend</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
