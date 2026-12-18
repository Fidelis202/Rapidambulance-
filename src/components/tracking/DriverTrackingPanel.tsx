import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  Compass,
  MapPin,
  Navigation,
  Play,
  ShieldCheck,
  Smartphone,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { AmbulanceRecord } from '../../types/rapid.ts';

interface DriverSession {
  id: string;
  ambulanceId: string;
  status: string;
  trackingSource: string;
  reportingIntervalSec: number;
  startedAt: string;
  lastHeartbeatAt?: string | null;
}

interface BufferedPoint {
  ambulanceId: string;
  dutySessionId: string;
  lat: number;
  lng: number;
  accuracyMeters: number;
  speedKmh: number;
  heading: number;
  recordedAt: string;
}

interface DriverTrackingPanelProps {
  ambulances: AmbulanceRecord[];
  onLocationSent?: () => void;
}

export const DriverTrackingPanel: React.FC<DriverTrackingPanelProps> = ({
  ambulances,
  onLocationSent,
}) => {
  const [selectedAmbId, setSelectedAmbId] = useState<string>(ambulances[0]?.id ?? '');
  const [policyAck, setPolicyAck] = useState(false);
  const [activeSession, setActiveSession] = useState<DriverSession | null>(null);
  const [permissionState, setPermissionState] = useState<string>('prompt');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [lastTxAt, setLastTxAt] = useState<string | null>(null);
  const [lastFix, setLastFix] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
    speedKmh: number;
    heading: number;
  } | null>(null);
  const [recommendedIntervalSec, setRecommendedIntervalSec] = useState<number>(30);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [manualLat, setManualLat] = useState<string>('6.4541');
  const [manualLng, setManualLng] = useState<string>('3.4284');
  const [bufferedQueue, setBufferedQueue] = useState<BufferedPoint[]>([]);
  const [busy, setBusy] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const lastSendMsRef = useRef<number>(0);

  useEffect(() => {
    if (!selectedAmbId && ambulances.length > 0) {
      setSelectedAmbId(ambulances[0].id);
    }
  }, [ambulances, selectedAmbId]);

  const loadSession = useCallback(async () => {
    try {
      const res = await authFetch('/api/v1/tracking/sessions/me');
      if (!res.ok) return;
      const data = await res.json();
      if (data.activeSession) {
        setActiveSession(data.activeSession);
        setSelectedAmbId(data.activeSession.ambulanceId);
        setRecommendedIntervalSec(data.activeSession.reportingIntervalSec || 30);
      }
    } catch {
      // ignore transient network check
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'permissions' in navigator) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          setPermissionState(status.state);
          status.onchange = () => setPermissionState(status.state);
        })
        .catch(() => {
          // Permissions API optional on older browsers
        });
    }
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const transmitReading = useCallback(
    async (point: BufferedPoint, isBuffered = false) => {
      try {
        const res = await authFetch('/api/v1/tracking/driver/location', {
          method: 'POST',
          body: JSON.stringify({
            ambulanceId: point.ambulanceId,
            dutySessionId: point.dutySessionId,
            lat: point.lat,
            lng: point.lng,
            accuracyMeters: point.accuracyMeters,
            speedKmh: point.speedKmh,
            heading: point.heading,
            recordedAt: point.recordedAt,
            trackingSource: 'DRIVER_PHONE_GPS',
            isBuffered,
            networkStatus: navigator.onLine ? 'ONLINE' : 'OFFLINE',
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setTrackingError(data.error || data.reason || 'Location submission rejected by server.');
          return false;
        }
        setTrackingError(null);
        if (!isBuffered) {
          setLastTxAt(new Date().toISOString());
          if (data.recommendedIntervalSec) {
            setRecommendedIntervalSec(data.recommendedIntervalSec);
          }
          onLocationSent?.();
        }
        return true;
      } catch {
        if (!isBuffered) {
          setBufferedQueue((prev) => [...prev.slice(-29), point]);
          setTrackingError(
            'Network interrupted — reading queued for history only (never sent as live once delayed).',
          );
        }
        return false;
      }
    },
    [onLocationSent],
  );

  // Flush buffered offline history points when back online (explicitly flagged isBuffered=true)
  useEffect(() => {
    if (!isOnline || bufferedQueue.length === 0) return;
    const toFlush = [...bufferedQueue];
    setBufferedQueue([]);
    toFlush.forEach((pt) => {
      transmitReading(pt, true);
    });
    setNotice(`Uploaded ${toFlush.length} delayed offline point(s) to location history.`);
  }, [isOnline, bufferedQueue, transmitReading]);

  // Browser Geolocation watcher while a duty session is ACTIVE
  useEffect(() => {
    if (!activeSession || typeof navigator === 'undefined' || !navigator.geolocation) {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setPermissionState('granted');
        const nowMs = Date.now();
        const speedKmh =
          pos.coords.speed !== null && Number.isFinite(pos.coords.speed)
            ? Math.max(0, Math.round(pos.coords.speed * 3.6 * 10) / 10)
            : 0;
        const heading =
          pos.coords.heading !== null && Number.isFinite(pos.coords.heading)
            ? Math.max(0, Math.min(360, pos.coords.heading))
            : 0;
        const accuracy = Math.max(1, Math.round(pos.coords.accuracy || 15));

        setLastFix({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy,
          speedKmh,
          heading,
        });

        const minGapMs = Math.max(3, recommendedIntervalSec) * 1000;
        if (nowMs - lastSendMsRef.current < minGapMs) return;
        lastSendMsRef.current = nowMs;

        transmitReading({
          ambulanceId: activeSession.ambulanceId,
          dutySessionId: activeSession.id,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: accuracy,
          speedKmh,
          heading,
          recordedAt: new Date(pos.timestamp || nowMs).toISOString(),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setPermissionState('denied');
          setTrackingError(
            'Location permission denied. Enable GPS access in browser/device settings or use Manual Fallback below.',
          );
        } else {
          setTrackingError(`GPS signal issue: ${err.message}`);
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      },
    );
    watchIdRef.current = id;

    return () => {
      navigator.geolocation.clearWatch(id);
      watchIdRef.current = null;
    };
  }, [activeSession, recommendedIntervalSec, transmitReading]);

  const handleStartDuty = async () => {
    if (!selectedAmbId) {
      setTrackingError('Select an assigned ambulance first.');
      return;
    }
    if (!policyAck) {
      setTrackingError('Please acknowledge the driver duty tracking notice before starting.');
      return;
    }
    setBusy(true);
    setTrackingError(null);
    try {
      const pseudoId = `web-drv-${selectedAmbId.slice(0, 8)}`;
      const res = await authFetch('/api/v1/tracking/sessions/start', {
        method: 'POST',
        body: JSON.stringify({
          ambulanceId: selectedAmbId,
          deviceIdentifier: pseudoId,
          trackingSource: 'DRIVER_PHONE_GPS',
          backgroundSupported: false,
          policyAcknowledged: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTrackingError(data.error || 'Could not start duty tracking session.');
        return;
      }
      setActiveSession(data.session);
      setRecommendedIntervalSec(data.reportingIntervalSec || 30);
      setNotice('Duty tracking session started. Keep this tab open on mobile or use an approved Android background app.');
    } finally {
      setBusy(false);
    }
  };

  const handleStopDuty = async () => {
    if (!activeSession) return;
    setBusy(true);
    try {
      await authFetch('/api/v1/tracking/sessions/stop', {
        method: 'POST',
        body: JSON.stringify({ sessionId: activeSession.id, reason: 'DRIVER_ENDED_DUTY' }),
      });
      setActiveSession(null);
      setNotice('Duty tracking stopped. Operational location reporting is paused.');
    } finally {
      setBusy(false);
    }
  };

  const handleManualFallback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession) {
      setTrackingError('Start a duty session before sending a manual fallback position.');
      return;
    }
    const lat = Number(manualLat);
    const lng = Number(manualLng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setTrackingError('Enter valid numeric latitude and longitude.');
      return;
    }
    const res = await authFetch('/api/v1/tracking/driver/location', {
      method: 'POST',
      body: JSON.stringify({
        ambulanceId: activeSession.ambulanceId,
        dutySessionId: activeSession.id,
        lat,
        lng,
        accuracyMeters: 250,
        speedKmh: 0,
        heading: 0,
        trackingSource: 'MANUAL_FALLBACK',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setTrackingError(data.error || 'Manual fallback update failed.');
      return;
    }
    setLastTxAt(new Date().toISOString());
    setNotice('Manual fallback position recorded (flagged as LOW confidence for dispatcher review).');
    onLocationSent?.();
  };

  const selectedAmb = ambulances.find((a) => a.id === selectedAmbId);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#F4F0FA] text-[#7025C8] flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#24123B]">
              Driver Smartphone GPS Duty Session
            </h3>
            <p className="text-xs text-slate-500">
              Transparent, policy-acknowledged phone telemetry linked to the registered ambulance (fallback to dedicated vehicle GPS hardware).
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-semibold">
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border ${
              isOnline
                ? 'bg-[#168A50]/10 text-[#168A50] border-[#168A50]/25'
                : 'bg-red-50 text-[#E53935] border-red-200'
            }`}
          >
            {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            {isOnline ? 'Online' : 'Offline'}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border ${
              activeSession
                ? 'bg-[#7025C8] text-white border-[#7025C8]'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {activeSession ? 'DUTY ACTIVE' : 'OFF DUTY'}
          </span>
        </div>
      </div>

      {trackingError && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-[#E53935] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{trackingError}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-[#168A50]/10 border border-[#168A50]/25 px-3.5 py-2.5 text-xs text-[#168A50] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Duty Session Control */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
        <div className="lg:col-span-7 space-y-3">
          <div>
            <label className="block font-semibold text-[#24123B] mb-1">
              Assigned Ambulance
            </label>
            <select
              disabled={Boolean(activeSession)}
              value={selectedAmbId}
              onChange={(e) => setSelectedAmbId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white disabled:bg-slate-50"
            >
              {ambulances.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.unitCode} · {a.registrationNumber} ({a.status})
                </option>
              ))}
            </select>
          </div>

          {!activeSession && (
            <label className="flex items-start gap-2 rounded-xl bg-[#F4F0FA] border border-[#7025C8]/20 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={policyAck}
                onChange={(e) => setPolicyAck(e.target.checked)}
                className="mt-0.5 accent-[#7025C8]"
              />
              <span className="text-[11px] text-[#24123B] leading-relaxed">
                <strong>Transparent Duty Tracking Notice:</strong> I acknowledge that RapidAmbulance records my assigned ambulance&apos;s location only while this duty session is active, strictly for emergency dispatch, crew safety, and audit compliance. Tracking stops when I end duty.
              </span>
            </label>
          )}

          <div className="flex flex-wrap gap-2">
            {!activeSession ? (
              <button
                type="button"
                disabled={busy || ambulances.length === 0}
                onClick={handleStartDuty}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#7025C8] hover:bg-[#5c1da8] px-4 py-2 font-bold text-white disabled:opacity-60 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Start Duty Tracking
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleStopDuty}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E53935] hover:bg-[#c62828] px-4 py-2 font-bold text-white disabled:opacity-60 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                End Duty &amp; Stop Tracking
              </button>
            )}
          </div>
        </div>

        {/* Live Diagnostics Card */}
        <div className="lg:col-span-5 rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2 text-[11px]">
          <div className="font-bold text-[#24123B] flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-[#7025C8]" />
            Live Telemetry Status
          </div>
          <div className="grid grid-cols-2 gap-y-1.5">
            <span className="text-slate-500">Permission:</span>
            <span className="font-semibold capitalize text-[#24123B]">{permissionState}</span>
            <span className="text-slate-500">Background Mode:</span>
            <span className="font-semibold text-[#F0A51B]">Foreground Tab Only</span>
            <span className="text-slate-500">Interval Policy:</span>
            <span className="font-semibold tabular-nums text-[#24123B]">
              Every {recommendedIntervalSec}s ({selectedAmb?.status ?? 'AVAILABLE'})
            </span>
            <span className="text-slate-500">Last Transmission:</span>
            <span className="font-semibold tabular-nums text-[#24123B]">
              {lastTxAt ? new Date(lastTxAt).toLocaleTimeString() : 'Awaiting fix'}
            </span>
            <span className="text-slate-500">Offline History Queue:</span>
            <span className="font-semibold tabular-nums text-[#24123B]">
              {bufferedQueue.length} pkt(s)
            </span>
          </div>
          {lastFix && (
            <div className="pt-2 border-t border-slate-200 font-mono text-[10px] text-slate-600 tabular-nums">
              {lastFix.lat.toFixed(5)}, {lastFix.lng.toFixed(5)} · ±{lastFix.accuracy}m · {lastFix.speedKmh} km/h
            </div>
          )}
        </div>
      </div>

      {/* Android & Battery Guidance */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
        <div className="rounded-xl bg-[#F4F0FA]/60 border border-[#7025C8]/15 p-3 flex items-start gap-2 text-slate-700">
          <BatteryCharging className="w-4 h-4 text-[#7025C8] shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-[#24123B]">Android Background &amp; Battery Guidance</p>
            <p className="mt-0.5">
              Ordinary browser tabs may pause GPS when suspended or locked. For continuous background tracking on shift, install the supported Android companion app and set Battery Usage to <strong>Unrestricted</strong>.
            </p>
          </div>
        </div>

        {/* Manual Fallback */}
        <form onSubmit={handleManualFallback} className="rounded-xl border border-slate-200 p-3 space-y-2">
          <div className="font-bold text-[#24123B] flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#7025C8]" />
            Manual Location Fallback (LOW Confidence)
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={manualLat}
              onChange={(e) => setManualLat(e.target.value)}
              placeholder="Lat"
              className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] tabular-nums"
            />
            <input
              type="text"
              value={manualLng}
              onChange={(e) => setManualLng(e.target.value)}
              placeholder="Lng"
              className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] tabular-nums"
            />
            <button
              type="submit"
              disabled={!activeSession}
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#24123B] text-white font-semibold px-2 py-1 disabled:opacity-40 cursor-pointer"
            >
              <Navigation className="w-3 h-3" />
              Send
            </button>
          </div>
        </form>
      </div>

      <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
        <ShieldCheck className="w-3.5 h-3.5 text-[#168A50]" />
        <span>
          Dedicated vehicle GPS always takes priority over smartphone GPS when both are fresh; discrepancies above 500m alert Dispatch without overwriting either reading.
        </span>
      </div>
    </div>
  );
};
