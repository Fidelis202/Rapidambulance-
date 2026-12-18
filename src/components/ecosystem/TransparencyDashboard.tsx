import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ShieldCheck } from 'lucide-react';

interface TransparencyData {
  reportingPeriod: string;
  privacyGuarantee: string;
  metrics: {
    totalRequests: number;
    assignedRequests: number;
    completedIncidents: number;
    availableAmbulances: number;
    totalFleetUnits: number;
    verifiedProviders: number;
    participatingHospitals: number;
    confirmedAvgResponseMinutes: number | null;
    confirmedArrivalSamples: number;
  };
  demandByTerritory: Array<{ name: string; value: number }>;
  demandByCategory: Array<{ name: string; value: number }>;
  definitions: Record<string, string>;
}

export const TransparencyDashboard: React.FC = () => {
  const [data, setData] = useState<TransparencyData | null>(null);

  useEffect(() => {
    fetch('/api/v1/public/transparency')
      .then((r) => r.json())
      .then((d) => setData(d))
      .catch(() => setData(null));
  }, []);

  if (!data) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading anonymised emergency response statistics...</div>;
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
      <div className="rounded-2xl bg-[#24123B] text-white p-6 space-y-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-purple-200">
          <ShieldCheck className="w-4 h-4" /> Public Transparency Dashboard
        </div>
        <h2 className="text-2xl font-extrabold">Emergency Response Network Performance</h2>
        <p className="text-xs text-purple-100">{data.reportingPeriod}. {data.privacyGuarantee}</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Requests (30d)', value: data.metrics.totalRequests },
          { label: 'Assigned Requests', value: data.metrics.assignedRequests },
          { label: 'Available Ambulances', value: `${data.metrics.availableAmbulances} / ${data.metrics.totalFleetUnits}` },
          { label: 'Verified Hospitals', value: data.metrics.participatingHospitals },
          { label: 'Verified Providers', value: data.metrics.verifiedProviders },
          { label: 'Completed Incidents', value: data.metrics.completedIncidents },
          {
            label: 'Confirmed Avg Response',
            value: data.metrics.confirmedAvgResponseMinutes !== null ? `${data.metrics.confirmedAvgResponseMinutes} min` : 'No arrival samples yet',
          },
          { label: 'Arrival Samples', value: data.metrics.confirmedArrivalSamples },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-semibold text-slate-500">{kpi.label}</div>
            <div className="text-xl font-black text-[#24123B] mt-1">{kpi.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#24123B]">Aggregated Demand by Category</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.demandByCategory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="value" fill="#7025C8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#24123B]">Aggregated Demand by Territory</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.demandByTerritory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="value" fill="#168A50" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600 space-y-1">
        <div className="font-bold text-[#24123B]">Methodology & Definitions</div>
        <p>{data.definitions.confirmedAvgResponseMinutes}</p>
        <p>RapidAmbulance complements Nigeria’s national 112 emergency response system. No simulated or sample data is injected.</p>
      </div>
    </div>
  );
};
