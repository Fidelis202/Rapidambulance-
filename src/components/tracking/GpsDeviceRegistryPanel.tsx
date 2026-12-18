import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { AmbulanceRecord } from '../../types/rapid.ts';

interface GpsProviderItem {
  id: string;
  providerKey: string;
  displayName: string;
  protocolType: string;
  authScheme: string;
  status: string;
}

interface GpsDeviceItem {
  id: string;
  deviceRef: string;
  imeiMasked: string;
  ambulanceId: string;
  providerKey: string;
  simStatus: string;
  installationStatus: string;
  deviceStatus: string;
  deviceSecretLast4: string;
  lastReportAt: string | null;
}

interface DiscrepancyItem {
  id: string;
  ambulanceId: string;
  distanceMeters: number;
  severity: string;
  status: string;
  notes: string;
  detectedAt: string;
}

interface TrackingHealthSummary {
  totalAmbulances: number;
  liveAmbulances: number;
  staleAmbulances: number;
  offlineAmbulances: number;
  registeredDevices: number;
  activeDutySessions: number;
  openDiscrepancies: number;
  recentWebhookEvents1h: number;
}

interface GpsDeviceRegistryPanelProps {
  ambulances: AmbulanceRecord[];
  canManageDevices?: boolean;
  canResolveDiscrepancies?: boolean;
}

export const GpsDeviceRegistryPanel: React.FC<GpsDeviceRegistryPanelProps> = ({
  ambulances,
  canManageDevices = false,
  canResolveDiscrepancies = false,
}) => {
  const [providers, setProviders] = useState<GpsProviderItem[]>([]);
  const [devices, setDevices] = useState<GpsDeviceItem[]>([]);
  const [discrepancies, setDiscrepancies] = useState<DiscrepancyItem[]>([]);
  const [summary, setSummary] = useState<TrackingHealthSummary | null>(null);
  const [globalSecretSet, setGlobalSecretSet] = useState<boolean>(false);
  const [showForm, setShowForm] = useState(false);
  const [createdSecret, setCreatedSecret] = useState<{ deviceRef: string; secret: string } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [form, setForm] = useState({
    deviceRef: '',
    imei: '',
    ambulanceId: ambulances[0]?.id ?? '',
    providerKey: 'GENERIC_WEBHOOK',
    simStatus: 'ACTIVE',
  });

  const loadData = useCallback(async () => {
    try {
      const [pRes, dRes, hRes] = await Promise.all([
        authFetch('/api/v1/tracking/providers'),
        authFetch('/api/v1/tracking/devices'),
        authFetch('/api/v1/tracking/health'),
      ]);
      if (pRes.ok) {
        const pd = await pRes.json();
        setProviders(pd.providers ?? []);
      }
      if (dRes.ok) {
        const dd = await dRes.json();
        setDevices(dd.devices ?? []);
      }
      if (hRes.ok) {
        const hd = await hRes.json();
        setSummary(hd.summary ?? null);
        setDiscrepancies(hd.openDiscrepancies ?? []);
        setGlobalSecretSet(Boolean(hd.globalWebhookSecretConfigured));
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!form.ambulanceId && ambulances.length > 0) {
      setForm((prev) => ({ ...prev, ambulanceId: ambulances[0].id }));
    }
  }, [ambulances, form.ambulanceId]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await authFetch('/api/v1/tracking/devices', {
      method: 'POST',
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedback(data.error || 'Could not register GPS device.');
      return;
    }
    setCreatedSecret({ deviceRef: data.device.deviceRef, secret: data.deviceSecret });
    setShowForm(false);
    setForm({ ...form, deviceRef: '', imei: '' });
    loadData();
  };

  const handleResolveDiscrepancy = async (id: string) => {
    const res = await authFetch(`/api/v1/tracking/discrepancies/${id}/resolve`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'RESOLVED', notes: 'Verified with ambulance crew' }),
    });
    if (res.ok) {
      setFeedback('Location discrepancy marked resolved.');
      loadData();
    }
  };

  const unitLabel = (ambId: string) => {
    const a = ambulances.find((x) => x.id === ambId);
    return a ? `${a.unitCode} (${a.registrationNumber})` : ambId.slice(0, 8);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#F4F0FA] text-[#7025C8] flex items-center justify-center">
            <Cpu className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#24123B]">
              Dedicated Vehicle GPS Hardware &amp; Reconciliation Health
            </h3>
            <p className="text-slate-500">
              Hardware-independent adapters with signed webhooks, device token auth, and conflict monitoring.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          {canManageDevices && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#7025C8] px-3 py-1.5 font-bold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Register Tracker
            </button>
          )}
        </div>
      </div>

      {/* Health KPI Strip */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          <div className="rounded-xl bg-[#168A50]/10 border border-[#168A50]/20 p-3">
            <p className="text-[10px] font-semibold text-slate-600 uppercase">Live Units</p>
            <p className="text-lg font-extrabold text-[#168A50] tabular-nums">{summary.liveAmbulances}</p>
          </div>
          <div className="rounded-xl bg-[#F0A51B]/10 border border-[#F0A51B]/25 p-3">
            <p className="text-[10px] font-semibold text-slate-600 uppercase">Stale</p>
            <p className="text-lg font-extrabold text-[#b47409] tabular-nums">{summary.staleAmbulances}</p>
          </div>
          <div className="rounded-xl bg-slate-100 border border-slate-200 p-3">
            <p className="text-[10px] font-semibold text-slate-600 uppercase">Offline</p>
            <p className="text-lg font-extrabold text-slate-700 tabular-nums">{summary.offlineAmbulances}</p>
          </div>
          <div className="rounded-xl bg-[#F4F0FA] border border-[#7025C8]/20 p-3">
            <p className="text-[10px] font-semibold text-slate-600 uppercase">Hardware Units</p>
            <p className="text-lg font-extrabold text-[#7025C8] tabular-nums">{summary.registeredDevices}</p>
          </div>
          <div className="rounded-xl bg-[#F4F0FA] border border-[#7025C8]/20 p-3">
            <p className="text-[10px] font-semibold text-slate-600 uppercase">Active Sessions</p>
            <p className="text-lg font-extrabold text-[#24123B] tabular-nums">{summary.activeDutySessions}</p>
          </div>
          <div className={`rounded-xl border p-3 ${summary.openDiscrepancies > 0 ? 'bg-red-50 border-red-200' : 'bg-slate-50 border-slate-200'}`}>
            <p className="text-[10px] font-semibold text-slate-600 uppercase">Conflicts</p>
            <p className={`text-lg font-extrabold tabular-nums ${summary.openDiscrepancies > 0 ? 'text-[#E53935]' : 'text-slate-700'}`}>
              {summary.openDiscrepancies}
            </p>
          </div>
        </div>
      )}

      {!globalSecretSet && (
        <div className="rounded-xl bg-[#F0A51B]/10 border border-[#F0A51B]/30 px-3.5 py-2.5 text-[11px] text-[#7c4f04] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Global HMAC secret <code>GPS_WEBHOOK_SECRET</code> is not configured — hardware webhooks authenticate strictly using per-device Bearer/API tokens until configured.
          </span>
        </div>
      )}

      {feedback && (
        <div className="rounded-xl bg-[#F4F0FA] border border-[#7025C8]/25 px-3.5 py-2.5 text-[#24123B] font-semibold">
          {feedback}
        </div>
      )}

      {createdSecret && (
        <div className="rounded-xl bg-[#168A50]/10 border border-[#168A50]/30 p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <p className="font-bold text-[#168A50] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Tracker Registered: {createdSecret.deviceRef}
            </p>
            <button
              type="button"
              onClick={() => setCreatedSecret(null)}
              className="text-[11px] underline text-slate-600 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <p className="text-[11px] text-slate-700">
            Save this device token now (shown once). Configure your tracker gateway to send <code>Authorization: Bearer &lt;token&gt;</code> to <code>POST /api/v1/tracking/device/webhook</code>.
          </p>
          <p className="font-mono bg-white border border-slate-200 rounded-lg px-3 py-2 text-[11px] break-all select-all">
            {createdSecret.secret}
          </p>
        </div>
      )}

      {showForm && canManageDevices && (
        <form onSubmit={handleRegister} className="rounded-xl bg-[#F4F0FA] p-4 grid grid-cols-1 sm:grid-cols-5 gap-3">
          <input
            required
            placeholder="Device Ref / Serial"
            value={form.deviceRef}
            onChange={(e) => setForm({ ...form, deviceRef: e.target.value })}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          />
          <input
            placeholder="IMEI (masked on save)"
            value={form.imei}
            onChange={(e) => setForm({ ...form, imei: e.target.value })}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          />
          <select
            value={form.ambulanceId}
            onChange={(e) => setForm({ ...form, ambulanceId: e.target.value })}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          >
            {ambulances.map((a) => (
              <option key={a.id} value={a.id}>{a.unitCode}</option>
            ))}
          </select>
          <select
            value={form.providerKey}
            onChange={(e) => setForm({ ...form, providerKey: e.target.value })}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          >
            <option value="GENERIC_WEBHOOK">Generic Webhook</option>
            <option value="TRACCAR_HTTP">Traccar HTTP</option>
            <option value="TELTONIKA_GATEWAY">Teltonika Bridge</option>
            <option value="QUECLINK_API">Queclink API</option>
          </select>
          <button
            type="submit"
            className="rounded-lg bg-[#7025C8] text-white font-bold px-3 py-2 cursor-pointer"
          >
            Create Device
          </button>
        </form>
      )}

      {/* Discrepancies Alert List */}
      {discrepancies.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-bold text-[#E53935] flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4" />
            Open Vehicle vs Phone GPS Discrepancies ({discrepancies.length})
          </h4>
          {discrepancies.map((d) => (
            <div
              key={d.id}
              className="rounded-xl bg-red-50 border border-red-200 p-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <p className="font-bold text-[#24123B]">
                  {unitLabel(d.ambulanceId)} · {Math.round(d.distanceMeters)}m mismatch ({d.severity})
                </p>
                <p className="text-[11px] text-slate-600">{d.notes}</p>
              </div>
              {canResolveDiscrepancies && (
                <button
                  type="button"
                  onClick={() => handleResolveDiscrepancy(d.id)}
                  className="rounded-lg bg-[#24123B] text-white font-semibold px-3 py-1.5 text-[11px] cursor-pointer"
                >
                  Verify &amp; Resolve
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Registered Hardware Devices */}
      <div>
        <h4 className="font-bold text-[#24123B] mb-2">Registered Vehicle Trackers ({devices.length})</h4>
        {devices.length === 0 ? (
          <p className="text-slate-500">No dedicated vehicle GPS trackers registered yet. Driver phone GPS remains active as fallback during duty sessions.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Device Ref</th>
                  <th className="py-2 pr-3">Ambulance</th>
                  <th className="py-2 pr-3">Adapter</th>
                  <th className="py-2 pr-3">IMEI / SIM</th>
                  <th className="py-2 pr-3">Last Report</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {devices.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[#7025C8]">{d.deviceRef}</td>
                    <td className="py-2.5 pr-3 font-semibold text-[#24123B]">{unitLabel(d.ambulanceId)}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{d.providerKey}</td>
                    <td className="py-2.5 pr-3 text-slate-500 font-mono">{d.imeiMasked || '—'} · {d.simStatus}</td>
                    <td className="py-2.5 pr-3 text-slate-500 tabular-nums">
                      {d.lastReportAt ? new Date(d.lastReportAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="py-2.5">
                      <span className="font-bold text-[#168A50]">{d.deviceStatus}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Supported Integration Adapters */}
      <div className="pt-2 border-t border-slate-100">
        <h4 className="font-bold text-[#24123B] mb-2 flex items-center gap-1.5">
          <Radio className="w-3.5 h-3.5 text-[#7025C8]" />
          Hardware-Independent Adapter Registry
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {providers.map((p) => (
            <div key={p.id} className="rounded-xl border border-slate-200 p-2.5 bg-slate-50/70">
              <p className="font-bold text-[#24123B] text-[11px]">{p.displayName}</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{p.protocolType} · {p.authScheme}</p>
              <span
                className={`inline-block mt-1 text-[10px] font-bold ${
                  p.status === 'ACTIVE' ? 'text-[#168A50]' : 'text-[#b47409]'
                }`}
              >
                {p.status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
