import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Fuel, ShieldAlert, ShieldCheck, Wrench } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatNgn } from '../../types/rapid.ts';

interface ReadinessVehicle {
  ambulanceId: string;
  unitCode: string;
  category: string;
  status: string;
  roadworthyUntil: string;
  insuranceUntil: string;
  fuelLevelPct: number;
  readinessScore: number;
  dispatchable: boolean;
  blockers: string[];
  warnings: string[];
  gpsAgeMinutes: number;
}

export const FleetReadinessPanel: React.FC = () => {
  const [vehicles, setVehicles] = useState<ReadinessVehicle[]>([]);
  const [summary, setSummary] = useState({ total: 0, dispatchable: 0, blocked: 0, avgScore: 0 });
  const [fuelTotal, setFuelTotal] = useState(0);
  const [expenseTotal, setExpenseTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [insp, setInsp] = useState({
    ambulanceId: '',
    roadworthyOk: true,
    insuranceOk: true,
    medicalEquipmentOk: true,
    oxygenLevelOk: true,
    commsOk: true,
    deficienciesNote: '',
  });
  const [fuel, setFuel] = useState({ ambulanceId: '', litres: '45', costNgn: '45000', odometerKm: '12500', stationName: '' });
  const [expense, setExpense] = useState({ ambulanceId: '', category: 'SERVICE', description: '', amountNgn: '35000' });

  const loadReadiness = useCallback(async () => {
    setLoading(true);
    try {
      const [rRes, aRes] = await Promise.all([
        authFetch('/api/v1/fleet/readiness'),
        authFetch('/api/v1/fleet/analytics'),
      ]);
      if (rRes.ok) {
        const rd = await rRes.json();
        setVehicles(rd.vehicles ?? []);
        setSummary(rd.summary ?? { total: 0, dispatchable: 0, blocked: 0, avgScore: 0 });
        if ((rd.vehicles ?? []).length > 0) {
          const firstId = rd.vehicles[0].ambulanceId;
          setInsp((p) => (p.ambulanceId ? p : { ...p, ambulanceId: firstId }));
          setFuel((p) => (p.ambulanceId ? p : { ...p, ambulanceId: firstId }));
          setExpense((p) => (p.ambulanceId ? p : { ...p, ambulanceId: firstId }));
        }
      }
      if (aRes.ok) {
        const ad = await aRes.json();
        setFuelTotal(Number(ad.summary?.totalFuelNgn ?? 0));
        setExpenseTotal(Number(ad.summary?.totalExpenseNgn ?? 0));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReadiness();
  }, [loadReadiness]);

  const submitInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/fleet/inspections', {
      method: 'POST',
      body: JSON.stringify(insp),
    });
    if (res.ok) {
      setNotice('Vehicle inspection logged and mandatory readiness gates updated.');
      await loadReadiness();
    }
  };

  const submitFuel = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/fleet/fuel', {
      method: 'POST',
      body: JSON.stringify({
        ambulanceId: fuel.ambulanceId,
        litres: Number(fuel.litres),
        costNgn: Number(fuel.costNgn),
        odometerKm: Number(fuel.odometerKm),
        stationName: fuel.stationName,
      }),
    });
    if (res.ok) {
      setNotice('Fuel record saved.');
      await loadReadiness();
    }
  };

  const submitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/fleet/expenses', {
      method: 'POST',
      body: JSON.stringify({
        ambulanceId: expense.ambulanceId,
        category: expense.category,
        description: expense.description,
        amountNgn: Number(expense.amountNgn),
      }),
    });
    if (res.ok) {
      setNotice('Operating expense recorded.');
      setExpense((p) => ({ ...p, description: '' }));
      await loadReadiness();
    }
  };

  const handleComplianceAction = async (id: string, action: 'SUSPEND' | 'REINSTATE') => {
    const res = await authFetch(`/api/v1/fleet/vehicles/${id}/compliance-action`, {
      method: 'POST',
      body: JSON.stringify({ action, reason: `Fleet OS compliance ${action.toLowerCase()} by manager.` }),
    });
    if (res.ok) {
      setNotice(`Vehicle ${action === 'SUSPEND' ? 'suspended from dispatch' : 'reinstated'}.`);
      await loadReadiness();
    }
  };

  if (loading) return <div className="p-4 text-xs text-slate-500">Computing fleet readiness & compliance gates...</div>;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold text-slate-500">Dispatchable Units</div>
          <div className="text-2xl font-black text-emerald-700 mt-1">{summary.dispatchable} / {summary.total}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold text-slate-500">Safety Blocked</div>
          <div className="text-2xl font-black text-red-600 mt-1">{summary.blocked}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold text-slate-500">Avg Readiness Score</div>
          <div className="text-2xl font-black text-[#7025C8] mt-1">{summary.avgScore}%</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold text-slate-500">Fuel + Expenses</div>
          <div className="text-lg font-black text-[#24123B] mt-1">{formatNgn(fuelTotal + expenseTotal)}</div>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#24123B]">Compliance Gate Matrix (Score Never Overrides Safety Blockers)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-100 text-[11px] text-slate-500">
                <th className="py-2 pr-3">Unit</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Score</th>
                <th className="py-2 pr-3">Dispatch Gate</th>
                <th className="py-2 pr-3">Blockers / Warnings</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {vehicles.map((v) => (
                <tr key={v.ambulanceId}>
                  <td className="py-2.5 pr-3 font-bold text-[#24123B]">{v.unitCode} <span className="text-slate-400 font-normal">({v.category})</span></td>
                  <td className="py-2.5 pr-3">{v.status}</td>
                  <td className="py-2.5 pr-3 font-bold text-[#7025C8]">{v.readinessScore}%</td>
                  <td className="py-2.5 pr-3">
                    {v.dispatchable ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-bold"><ShieldCheck className="w-3.5 h-3.5" /> CLEAR</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-red-600 font-bold"><ShieldAlert className="w-3.5 h-3.5" /> BLOCKED</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 space-y-0.5">
                    {v.blockers.map((b, i) => <div key={i} className="text-red-600 flex items-center gap-1"><AlertTriangle className="w-3 h-3 shrink-0" />{b}</div>)}
                    {v.warnings.map((w, i) => <div key={i} className="text-amber-700">{w}</div>)}
                    {v.blockers.length === 0 && v.warnings.length === 0 && <span className="text-emerald-700 inline-flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> All checks valid</span>}
                  </td>
                  <td className="py-2.5 text-right">
                    {v.status === 'SUSPENDED' ? (
                      <button type="button" onClick={() => handleComplianceAction(v.ambulanceId, 'REINSTATE')} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer">Reinstate</button>
                    ) : (
                      <button type="button" onClick={() => handleComplianceAction(v.ambulanceId, 'SUSPEND')} className="rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50 cursor-pointer">Suspend</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <form onSubmit={submitInspection} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="font-bold text-[#24123B] flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-[#7025C8]" /> Log Inspection</div>
          <select value={insp.ambulanceId} onChange={(e) => setInsp({ ...insp, ambulanceId: e.target.value })} className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5">
            {vehicles.map((v) => <option key={v.ambulanceId} value={v.ambulanceId}>{v.unitCode}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex items-center gap-1"><input type="checkbox" checked={insp.roadworthyOk} onChange={(e) => setInsp({ ...insp, roadworthyOk: e.target.checked })} /> Roadworthy</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={insp.insuranceOk} onChange={(e) => setInsp({ ...insp, insuranceOk: e.target.checked })} /> Insurance</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={insp.medicalEquipmentOk} onChange={(e) => setInsp({ ...insp, medicalEquipmentOk: e.target.checked })} /> Equipment</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={insp.oxygenLevelOk} onChange={(e) => setInsp({ ...insp, oxygenLevelOk: e.target.checked })} /> Oxygen</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={insp.commsOk} onChange={(e) => setInsp({ ...insp, commsOk: e.target.checked })} /> Comms/GPS</label>
          </div>
          <input placeholder="Deficiencies note" value={insp.deficienciesNote} onChange={(e) => setInsp({ ...insp, deficienciesNote: e.target.value })} className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5" />
          <button type="submit" className="w-full rounded-xl bg-[#7025C8] py-1.5 font-bold text-white cursor-pointer">Save Inspection</button>
        </form>

        <form onSubmit={submitFuel} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="font-bold text-[#24123B] flex items-center gap-1.5"><Fuel className="w-4 h-4 text-[#7025C8]" /> Record Fuel</div>
          <select value={fuel.ambulanceId} onChange={(e) => setFuel({ ...fuel, ambulanceId: e.target.value })} className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5">
            {vehicles.map((v) => <option key={v.ambulanceId} value={v.ambulanceId}>{v.unitCode}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input type="number" placeholder="Litres" value={fuel.litres} onChange={(e) => setFuel({ ...fuel, litres: e.target.value })} className="rounded-xl border border-slate-200 px-2.5 py-1.5" />
            <input type="number" placeholder="Cost (₦)" value={fuel.costNgn} onChange={(e) => setFuel({ ...fuel, costNgn: e.target.value })} className="rounded-xl border border-slate-200 px-2.5 py-1.5" />
          </div>
          <input placeholder="Station name" value={fuel.stationName} onChange={(e) => setFuel({ ...fuel, stationName: e.target.value })} className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5" />
          <button type="submit" className="w-full rounded-xl bg-[#7025C8] py-1.5 font-bold text-white cursor-pointer">Log Fuel</button>
        </form>

        <form onSubmit={submitExpense} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="font-bold text-[#24123B] flex items-center gap-1.5"><Wrench className="w-4 h-4 text-[#7025C8]" /> Record Expense</div>
          <select value={expense.ambulanceId} onChange={(e) => setExpense({ ...expense, ambulanceId: e.target.value })} className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5">
            {vehicles.map((v) => <option key={v.ambulanceId} value={v.ambulanceId}>{v.unitCode}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select value={expense.category} onChange={(e) => setExpense({ ...expense, category: e.target.value })} className="rounded-xl border border-slate-200 px-2.5 py-1.5">
              {['SERVICE', 'REPAIR', 'INSURANCE', 'TYRES', 'EQUIPMENT', 'LICENCE', 'OTHER'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input type="number" placeholder="Amount (₦)" value={expense.amountNgn} onChange={(e) => setExpense({ ...expense, amountNgn: e.target.value })} className="rounded-xl border border-slate-200 px-2.5 py-1.5" />
          </div>
          <input required placeholder="Description" value={expense.description} onChange={(e) => setExpense({ ...expense, description: e.target.value })} className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5" />
          <button type="submit" className="w-full rounded-xl bg-[#7025C8] py-1.5 font-bold text-white cursor-pointer">Log Expense</button>
        </form>
      </div>
    </div>
  );
};
