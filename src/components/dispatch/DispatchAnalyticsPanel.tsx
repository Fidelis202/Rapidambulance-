import React, { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, Download, MapPin, RefreshCw, XCircle } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { StandbyRecommendationRecord } from '../../types/rapid.ts';

interface AnalyticsPayload {
  totalIncidents: number;
  responseBenchmarks: {
    avgAcknowledgementMinutes: number | null;
    avgArrivalMinutes: number | null;
    avgTotalIncidentMinutes: number | null;
    acknowledgedSampleSize: number;
    arrivalSampleSize: number;
  };
  volumeSeries: Array<{ date: string; total: number; critical: number; completed: number }>;
  categoryDistribution: Array<{ category: string; count: number }>;
  priorityDistribution: Array<{ priority: string; count: number }>;
  providerPerformance: Array<{
    providerId: string;
    businessName: string;
    territory: string;
    totalAssignments: number;
    accepted: number;
    rejected: number;
    timedOut: number;
    acceptanceRate: number;
    rating: number;
  }>;
  fleetBreakdown: {
    total: number;
    available: number;
    activeMission: number;
    maintenance: number;
    offlineOrStale: number;
    utilisationRatePct: number;
  };
}

interface CoverageCluster {
  zoneKey: string;
  territory: string;
  lga: string;
  incidentCount: number;
  criticalCount: number;
  nearestAvailableKm: number | null;
  coverageStatus: 'COVERED' | 'THIN' | 'UNDERSERVED';
}

export const DispatchAnalyticsPanel: React.FC<{
  range: string;
  canApproveStandby: boolean;
}> = ({ range, canApproveStandby }) => {
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [clusters, setClusters] = useState<CoverageCluster[]>([]);
  const [standby, setStandby] = useState<StandbyRecommendationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const [anRes, hmRes, sbRes] = await Promise.all([
        authFetch(`/api/v1/dispatch/analytics?range=${encodeURIComponent(range)}`),
        authFetch('/api/v1/dispatch/coverage-heatmap'),
        authFetch('/api/v1/dispatch/standby-recommendations'),
      ]);
      const [anData, hmData, sbData] = await Promise.all([anRes.json(), hmRes.json(), sbRes.json()]);
      if (anRes.ok) setAnalytics(anData);
      if (hmRes.ok) setClusters(hmData.clusters ?? []);
      if (sbRes.ok) setStandby(sbData.recommendations ?? []);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleStandbyDecision = async (id: string, decision: 'APPROVED' | 'DISMISSED') => {
    const res = await authFetch(`/api/v1/dispatch/standby-recommendations/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    if (res.ok) {
      await loadAnalytics();
    }
  };

  const handleExportCsv = () => {
    if (!analytics) return;
    const rows = [
      ['Metric', 'Value'],
      ['Total Incidents', String(analytics.totalIncidents)],
      ['Avg Acknowledgement (min)', String(analytics.responseBenchmarks.avgAcknowledgementMinutes ?? 'N/A')],
      ['Avg Arrival (min)', String(analytics.responseBenchmarks.avgArrivalMinutes ?? 'N/A')],
      ['Avg Total Duration (min)', String(analytics.responseBenchmarks.avgTotalIncidentMinutes ?? 'N/A')],
      ['Fleet Utilisation (%)', String(analytics.fleetBreakdown.utilisationRatePct)],
      [],
      ['Provider', 'Territory', 'Assignments', 'Accepted', 'Rejected', 'Timed Out', 'Acceptance Rate (%)'],
      ...analytics.providerPerformance.map((p) => [
        p.businessName,
        p.territory,
        String(p.totalAssignments),
        String(p.accepted),
        String(p.rejected),
        String(p.timedOut),
        String(p.acceptanceRate),
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rapidambulance-dispatch-report-${range}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (loading || !analytics) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
        Computing real-time database dispatch analytics...
      </div>
    );
  }

  return (
    <div className="space-y-6 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#24123B]">Dispatch Operations Analytics & Coverage Intelligence</h2>
          <p className="text-slate-500">All figures calculated directly from persisted PostgreSQL emergency, assignment & GPS logs.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAnalytics}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#7025C8] px-3.5 py-2 font-semibold text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Response Benchmarks */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-slate-500">Total Logged Incidents</p>
          <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{analytics.totalIncidents}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-slate-500">Avg Acknowledgement</p>
          <p className="text-2xl font-extrabold text-[#7025C8] tabular-nums mt-1">
            {analytics.responseBenchmarks.avgAcknowledgementMinutes !== null
              ? `${analytics.responseBenchmarks.avgAcknowledgementMinutes}m`
              : 'No data'}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-slate-500">Avg Scene Arrival</p>
          <p className="text-2xl font-extrabold text-[#E53935] tabular-nums mt-1">
            {analytics.responseBenchmarks.avgArrivalMinutes !== null
              ? `${analytics.responseBenchmarks.avgArrivalMinutes}m`
              : 'Pending'}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-slate-500">Avg Total Resolution</p>
          <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">
            {analytics.responseBenchmarks.avgTotalIncidentMinutes !== null
              ? `${analytics.responseBenchmarks.avgTotalIncidentMinutes}m`
              : 'Pending'}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-slate-500">Fleet Utilisation</p>
          <p className="text-2xl font-extrabold text-[#168A50] tabular-nums mt-1">
            {analytics.fleetBreakdown.utilisationRatePct}%
          </p>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h3 className="text-sm font-bold text-[#24123B] mb-3">Emergency Volume Over Time</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={analytics.volumeSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area type="monotone" dataKey="total" name="Total SOS" stroke="#7025C8" fill="#F4F0FA" strokeWidth={2} />
                <Area type="monotone" dataKey="critical" name="Critical" stroke="#E53935" fill="#fee2e2" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h3 className="text-sm font-bold text-[#24123B] mb-3">Incident Category Distribution</h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.categoryDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="category" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Incidents" fill="#7025C8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Geographic Coverage Heatmap & Gaps */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#24123B]">Anonymised Geographic Coverage & Gap Analysis</h3>
          <div className="divide-y divide-slate-100">
            {clusters.map((cl) => (
              <div key={cl.zoneKey} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#24123B]">{cl.zoneKey}</p>
                  <p className="text-slate-500 tabular-nums">
                    {cl.incidentCount} incidents ({cl.criticalCount} critical) · Nearest unit:{' '}
                    {cl.nearestAvailableKm !== null ? `${cl.nearestAvailableKm} km` : 'None nearby'}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg font-bold ${
                    cl.coverageStatus === 'COVERED'
                      ? 'bg-emerald-50 text-[#168A50]'
                      : cl.coverageStatus === 'THIN'
                        ? 'bg-amber-50 text-[#F0A51B]'
                        : 'bg-red-50 text-[#E53935]'
                  }`}
                >
                  {cl.coverageStatus}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Standby Positioning Recommendations */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-[#24123B]">Standby Positioning Recommendations</h3>
            <p className="text-slate-500">Advisory staging hotspots; requires supervisor / operations manager approval.</p>
          </div>
          <div className="space-y-2.5">
            {standby.map((sb) => (
              <div key={sb.id} className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#24123B] flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#7025C8]" />
                      {sb.zoneName}
                    </p>
                    <p className="text-slate-600 mt-0.5">{sb.rationale}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      Recommended: {sb.recommendedUnits} unit(s) · Demand score: {sb.demandScore} · Status: <strong>{sb.status}</strong>
                    </p>
                  </div>
                  {canApproveStandby && sb.status === 'PROPOSED' && (
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStandbyDecision(sb.id, 'APPROVED')}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#168A50] text-white px-2.5 py-1 font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStandbyDecision(sb.id, 'DISMISSED')}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 text-slate-700 px-2.5 py-1 font-semibold cursor-pointer"
                      >
                        <XCircle className="w-3 h-3" />
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Provider Performance Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
        <h3 className="text-sm font-bold text-[#24123B] mb-3">Provider Dispatch Performance</h3>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 text-slate-500">
            <tr>
              <th className="py-2 pr-4">Provider</th>
              <th className="py-2 pr-4">Territory</th>
              <th className="py-2 pr-4">Assignments</th>
              <th className="py-2 pr-4">Accepted</th>
              <th className="py-2 pr-4">Rejected / Timed Out</th>
              <th className="py-2">Acceptance Rate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {analytics.providerPerformance.map((p) => (
              <tr key={p.providerId}>
                <td className="py-2.5 pr-4 font-bold text-[#24123B]">{p.businessName}</td>
                <td className="py-2.5 pr-4 text-slate-600">{p.territory}</td>
                <td className="py-2.5 pr-4">{p.totalAssignments}</td>
                <td className="py-2.5 pr-4 text-[#168A50] font-semibold">{p.accepted}</td>
                <td className="py-2.5 pr-4 text-[#E53935]">{p.rejected} / {p.timedOut}</td>
                <td className="py-2.5 font-bold text-[#7025C8]">{p.acceptanceRate}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
