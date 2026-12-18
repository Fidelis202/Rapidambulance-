import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Building2,
  Compass,
  Crosshair,
  Maximize2,
  Minimize2,
  Navigation,
  Route as RouteIcon,
  Search,
  Truck,
  UserCheck,
} from 'lucide-react';
import type {
  AmbulanceRecord,
  EmergencyRequest,
  FirstResponderRecord,
  HospitalRecord,
} from '../types/rapid.ts';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
const LAGOS_CENTER = { lat: 6.458, lng: 3.435 };

type MarkerAnchor = React.ComponentProps<typeof InfoWindow>['anchor'];
interface LatLngPoint {
  lat: number;
  lng: number;
}
interface MapPolyline {
  setMap: (map: unknown) => void;
  setOptions: (opts: Record<string, unknown>) => void;
}
interface ComputedRouteResult {
  createPolylines: () => MapPolyline[];
  viewport?: unknown;
  distanceMeters?: number;
  durationMillis?: number;
}

function useLocalMarkerRef() {
  const [marker, setMarker] = useState<MarkerAnchor>(null);
  const refCallback = useCallback((m: unknown) => {
    setMarker((m as MarkerAnchor) ?? null);
  }, []);
  return [refCallback, marker] as const;
}

interface RouteOverlayProps {
  origin: LatLngPoint | null;
  destination: LatLngPoint | null;
  strokeColor?: string;
  onRouteComputed?: (info: { distanceMeters: number; durationMillis: number }) => void;
}

const RouteOverlay: React.FC<RouteOverlayProps> = ({
  origin,
  destination,
  strokeColor = '#7025C8',
  onRouteComputed,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes') as unknown as {
    Route: {
      computeRoutes: (req: Record<string, unknown>) => Promise<{ routes?: ComputedRouteResult[] }>;
    };
  } | null;
  const polylinesRef = useRef<MapPolyline[]>([]);
  const lastKeyRef = useRef<string | null>(null);
  const onRouteRef = useRef(onRouteComputed);

  useEffect(() => {
    onRouteRef.current = onRouteComputed;
  });

  const originKey = origin ? `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}` : '';
  const destKey = destination ? `${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}` : '';

  useEffect(() => {
    if (!originKey || !destKey || !routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastKeyRef.current = null;
      return;
    }

    const requestKey = `${originKey}->${destKey}-${strokeColor}`;
    if (lastKeyRef.current === requestKey) return;
    lastKeyRef.current = requestKey;

    let cancelled = false;
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    routesLib.Route.computeRoutes({
      origin: origin!,
      destination: destination!,
      travelMode: 'DRIVING',
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
    })
      .then(({ routes }) => {
        if (cancelled || !routes || routes.length === 0) return;
        const primary = routes[0];
        const created = primary.createPolylines();
        created.forEach((line) => {
          line.setOptions({ strokeColor, strokeWeight: 5 });
          line.setMap(map);
        });
        polylinesRef.current = created;
        if (primary.viewport) {
          (map as unknown as { fitBounds: (v: unknown) => void }).fitBounds(primary.viewport);
        }
        onRouteRef.current?.({
          distanceMeters: primary.distanceMeters ?? 0,
          durationMillis: primary.durationMillis ?? 0,
        });
      })
      .catch((err: unknown) => {
        console.warn('Routes API computeRoutes fallback:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey, strokeColor]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

const MapCameraController: React.FC<{ focusPoint: LatLngPoint | null; focusTick: number }> = ({
  focusPoint,
  focusTick,
}) => {
  const map = useMap();
  const focusLat = focusPoint?.lat ?? null;
  const focusLng = focusPoint?.lng ?? null;

  useEffect(() => {
    if (!map || focusLat === null || focusLng === null || focusTick === 0) return;
    const gm = map as unknown as { panTo: (pt: LatLngPoint) => void; setZoom: (z: number) => void };
    gm.panTo({ lat: focusLat, lng: focusLng });
    gm.setZoom(13);
  }, [map, focusLat, focusLng, focusTick]);

  return null;
};

const EmergencyMarkerPin: React.FC<{
  emergency: EmergencyRequest;
  selected: boolean;
  onSelect: () => void;
}> = ({ emergency, selected, onSelect }) => {
  const [ref, marker] = useLocalMarkerRef();
  const [open, setOpen] = useState(false);

  const isCritical = emergency.priority === 'CRITICAL' || emergency.status === 'ESCALATED';
  const isUnassigned = !emergency.assignedAmbulanceId;
  const bg = isCritical
    ? 'bg-[#E53935]'
    : isUnassigned
      ? 'bg-[#F0A51B]'
      : 'bg-[#7025C8]';

  return (
    <>
      <AdvancedMarker
        ref={ref}
        position={{ lat: emergency.lat, lng: emergency.lng }}
        onClick={() => {
          setOpen(true);
          onSelect();
        }}
      >
        <div
          className={`flex items-center gap-1 px-2 py-1 rounded-full shadow-lg border-2 border-white text-white text-[11px] font-bold transition-transform cursor-pointer ${bg} ${
            selected ? 'scale-115 ring-2 ring-[#24123B]' : ''
          }`}
          title={`${emergency.referenceCode}: ${emergency.category}`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>{emergency.referenceCode}</span>
        </div>
      </AdvancedMarker>
      {open && (
        <InfoWindow anchor={marker} onClose={() => setOpen(false)}>
          <div className="p-1.5 text-xs text-slate-900 max-w-[230px]">
            <p className="font-bold text-[#E53935]">
              {emergency.referenceCode} · {emergency.priority}
            </p>
            <p className="font-semibold mt-0.5 text-[#24123B]">{emergency.category}</p>
            <p className="text-slate-600 mt-0.5">{emergency.addressText}</p>
            <p className="text-[11px] text-slate-500 mt-1">
              Status: {emergency.status.replace(/_/g, ' ')}
              {emergency.etaMinutes ? ` · ETA ${emergency.etaMinutes}m` : ''}
            </p>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const AmbulanceMarkerPin: React.FC<{
  ambulance: AmbulanceRecord;
  selected?: boolean;
  onSelect?: () => void;
}> = ({ ambulance, selected, onSelect }) => {
  const [ref, marker] = useLocalMarkerRef();
  const [open, setOpen] = useState(false);

  const hasConflict = Boolean(ambulance.trackingDiscrepancyActive || ambulance.locationConfidence === 'CONFLICTING');
  const isAvailable = ambulance.status === 'AVAILABLE';
  const isOffline = ambulance.connectivityStatus === 'OFFLINE' || ambulance.locationConfidence === 'OFFLINE';
  const isStale = !isOffline && (Boolean(ambulance.isGpsStale) || ambulance.locationConfidence === 'STALE');
  const bg = hasConflict
    ? 'bg-[#E53935] ring-2 ring-amber-300 animate-pulse'
    : isOffline
      ? 'bg-slate-600'
      : isStale
        ? 'bg-[#F0A51B]'
        : isAvailable
          ? 'bg-[#168A50]'
          : ambulance.status === 'MAINTENANCE'
            ? 'bg-amber-600'
            : 'bg-[#7025C8]';

  const stateLabel = hasConflict
    ? 'CONFLICTING'
    : isOffline
      ? 'OFFLINE'
      : isStale
        ? 'STALE'
        : 'LIVE';

  return (
    <>
      <AdvancedMarker
        ref={ref}
        position={{ lat: ambulance.lat, lng: ambulance.lng }}
        onClick={() => {
          setOpen(true);
          onSelect?.();
        }}
      >
        <div
          className={`flex items-center gap-1 px-2 py-1 rounded-lg shadow-md border border-white text-white text-[11px] font-bold cursor-pointer ${bg} ${
            selected ? 'ring-2 ring-[#24123B] scale-110' : ''
          }`}
          title={`${ambulance.unitCode} · ${stateLabel} · ${ambulance.selectedSource || ambulance.gpsSource}`}
        >
          <Truck className="w-3.5 h-3.5" />
          <span>{ambulance.unitCode}</span>
        </div>
      </AdvancedMarker>
      {open && (
        <InfoWindow anchor={marker} onClose={() => setOpen(false)}>
          <div className="p-1.5 text-xs text-slate-900 max-w-[260px] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-[#7025C8]">
                {ambulance.unitCode} ({ambulance.category})
              </p>
              <span className={`text-[10px] font-extrabold ${hasConflict ? 'text-[#E53935]' : isOffline ? 'text-slate-500' : isStale ? 'text-amber-700' : 'text-[#168A50]'}`}>
                {stateLabel}
              </span>
            </div>
            <p className="text-[11px] text-slate-700 font-semibold">
              Reg: {ambulance.registrationNumber} · {ambulance.status.replace(/_/g, ' ')}
            </p>
            {ambulance.driverName && (
              <p className="text-[11px] text-slate-600">Driver: {ambulance.driverName}</p>
            )}
            <p className="text-[11px] text-slate-600">
              Source: <strong>{(ambulance.selectedSource || ambulance.gpsSource).replace(/_/g, ' ')}</strong>
              {ambulance.currentAccuracyMeters ? ` (±${Math.round(ambulance.currentAccuracyMeters)}m)` : ''}
            </p>
            <p className="text-[11px] text-slate-600 tabular-nums">
              Speed: {ambulance.currentSpeedKmh ?? 0} km/h · Updated: {ambulance.gpsAgeMinutes ?? 0}m ago
            </p>
            {ambulance.currentAssignmentRef && (
              <p className="text-[11px] text-[#7025C8] font-semibold">
                Assigned: {ambulance.currentAssignmentRef}
                {ambulance.destinationName ? ` → ${ambulance.destinationName.split(',')[0]}` : ''}
                {ambulance.etaMinutes ? ` (ETA ${ambulance.etaMinutes}m)` : ''}
              </p>
            )}
            {hasConflict && (
              <p className="text-[11px] font-bold text-[#E53935]">
                Conflict: Vehicle vs Phone differ{ambulance.discrepancyMeters ? ` by ${Math.round(ambulance.discrepancyMeters)}m` : ''}!
              </p>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const HospitalMarkerPin: React.FC<{
  hospital: HospitalRecord;
  selected?: boolean;
  onSelect?: () => void;
}> = ({ hospital, selected, onSelect }) => {
  const [ref, marker] = useLocalMarkerRef();
  const [open, setOpen] = useState(false);

  const bg =
    hospital.receivingStatus === 'RECEIVING'
      ? 'bg-[#24123B]'
      : hospital.receivingStatus === 'LIMITED'
        ? 'bg-[#F0A51B]'
        : 'bg-[#E53935]';

  return (
    <>
      <AdvancedMarker
        ref={ref}
        position={{ lat: hospital.lat, lng: hospital.lng }}
        onClick={() => {
          setOpen(true);
          onSelect?.();
        }}
      >
        <div
          className={`flex items-center justify-center w-7 h-7 rounded-md text-white border border-white shadow cursor-pointer ${bg} ${
            selected ? 'ring-2 ring-[#7025C8] scale-115' : ''
          }`}
          title={hospital.name}
        >
          <Building2 className="w-3.5 h-3.5" />
        </div>
      </AdvancedMarker>
      {open && (
        <InfoWindow anchor={marker} onClose={() => setOpen(false)}>
          <div className="p-1.5 text-xs text-slate-900 max-w-[240px]">
            <p className="font-bold text-[#24123B]">{hospital.name}</p>
            <p className="text-slate-600 mt-0.5 tabular-nums">
              ICU: {hospital.icuBedsAvailable} ({hospital.icuStatus.replace(/_/g, ' ')})
            </p>
            <p className="text-slate-600 tabular-nums">
              General: {hospital.generalBedsAvailable} · Mat: {hospital.maternityBedsAvailable}
            </p>
            <p className="text-[11px] font-semibold mt-1 text-[#168A50]">{hospital.receivingStatus}</p>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const ResponderMarkerPin: React.FC<{ responder: FirstResponderRecord }> = ({ responder }) => {
  const [ref, marker] = useLocalMarkerRef();
  const [open, setOpen] = useState(false);

  return (
    <>
      <AdvancedMarker
        ref={ref}
        position={{ lat: responder.lat, lng: responder.lng }}
        onClick={() => setOpen(true)}
      >
        <div
          className="flex items-center justify-center w-6 h-6 rounded-full bg-teal-600 text-white border border-white shadow cursor-pointer"
          title={responder.fullName}
        >
          <UserCheck className="w-3 h-3" />
        </div>
      </AdvancedMarker>
      {open && (
        <InfoWindow anchor={marker} onClose={() => setOpen(false)}>
          <div className="p-1.5 text-xs text-slate-900 max-w-[220px]">
            <p className="font-bold text-teal-800">{responder.fullName}</p>
            <p className="text-slate-600">{responder.qualification}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {responder.availabilityStatus} · {responder.territory}
            </p>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export interface RapidDispatchMapProps {
  emergencies: EmergencyRequest[];
  ambulances: AmbulanceRecord[];
  hospitals: HospitalRecord[];
  firstResponders?: FirstResponderRecord[];
  selectedEmergency: EmergencyRequest | null;
  selectedAmbulance?: AmbulanceRecord | null;
  selectedHospital?: HospitalRecord | null;
  onSelectEmergency: (em: EmergencyRequest) => void;
  onSelectAmbulance?: (amb: AmbulanceRecord) => void;
  onSelectHospital?: (hosp: HospitalRecord) => void;
  heightClass?: string;
}

export const RapidDispatchMap: React.FC<RapidDispatchMapProps> = ({
  emergencies,
  ambulances,
  hospitals,
  firstResponders = [],
  selectedEmergency,
  selectedAmbulance,
  selectedHospital,
  onSelectEmergency,
  onSelectAmbulance,
  onSelectHospital,
  heightClass = 'h-[430px]',
}) => {
  const [routeSummary, setRouteSummary] = useState<{ distanceMeters: number; durationMillis: number } | null>(null);
  const [showEmergencies, setShowEmergencies] = useState(true);
  const [showAmbulances, setShowAmbulances] = useState(true);
  const [unitStatusFilter, setUnitStatusFilter] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState('');
  const [conflictOrStaleOnly, setConflictOrStaleOnly] = useState(false);
  const [showHospitals, setShowHospitals] = useState(true);
  const [showResponders, setShowResponders] = useState(true);
  const [showRoute, setShowRoute] = useState(true);
  const [territoryFilter, setTerritoryFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [mapQuery, setMapQuery] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [focusPoint, setFocusPoint] = useState<LatLngPoint | null>(null);
  const [focusTick, setFocusTick] = useState(0);

  const territories = useMemo(
    () => Array.from(new Set([...emergencies.map((e) => e.territory || 'Lagos'), ...ambulances.map((a) => a.territory)])),
    [emergencies, ambulances],
  );
  const categories = useMemo(
    () => Array.from(new Set(emergencies.map((e) => e.category))),
    [emergencies],
  );

  const visibleEmergencies = useMemo(
    () =>
      showEmergencies
        ? emergencies.filter((e) => {
            if (['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM'].includes(e.status)) return false;
            if (territoryFilter && (e.territory || 'Lagos') !== territoryFilter) return false;
            if (categoryFilter && e.category !== categoryFilter) return false;
            return true;
          })
        : [],
    [showEmergencies, emergencies, territoryFilter, categoryFilter],
  );

  const visibleAmbulances = useMemo(
    () =>
      showAmbulances
        ? ambulances.filter((a) => {
            if (ownershipFilter && a.ownershipType !== ownershipFilter) return false;
            if (unitStatusFilter) {
              if (unitStatusFilter === 'OFFLINE') {
                if (a.status !== 'OFFLINE' && a.connectivityStatus !== 'OFFLINE' && a.locationConfidence !== 'OFFLINE') return false;
              } else if (unitStatusFilter === 'ASSIGNED') {
                if (!['ASSIGNED', 'DISPATCHED'].includes(a.status)) return false;
              } else if (a.status !== unitStatusFilter) {
                return false;
              }
            }
            if (conflictOrStaleOnly) {
              const flagged = Boolean(a.trackingDiscrepancyActive || a.isGpsStale || a.locationConfidence === 'CONFLICTING' || a.locationConfidence === 'STALE');
              if (!flagged) return false;
            }
            if (territoryFilter && a.territory !== territoryFilter) return false;
            return true;
          })
        : [],
    [showAmbulances, ambulances, unitStatusFilter, ownershipFilter, conflictOrStaleOnly, territoryFilter],
  );

  const visibleHospitals = useMemo(
    () =>
      showHospitals
        ? hospitals.filter((h) => !territoryFilter || h.territory === territoryFilter)
        : [],
    [showHospitals, hospitals, territoryFilter],
  );

  const assignedAmb = selectedEmergency?.assignedAmbulanceId
    ? ambulances.find((a) => a.id === selectedEmergency.assignedAmbulanceId) ?? null
    : null;

  const targetHosp = selectedEmergency?.targetHospitalId
    ? hospitals.find((h) => h.id === selectedEmergency.targetHospitalId) ?? null
    : null;

  const handleSearchJump = (e: React.FormEvent) => {
    e.preventDefault();
    const q = mapQuery.trim().toLowerCase();
    if (!q) return;
    const matchEm = emergencies.find((em) =>
      `${em.referenceCode} ${em.addressText} ${em.category}`.toLowerCase().includes(q),
    );
    if (matchEm) {
      onSelectEmergency(matchEm);
      setFocusPoint({ lat: matchEm.lat, lng: matchEm.lng });
      setFocusTick((t) => t + 1);
      return;
    }
    const matchAmb = ambulances.find((a) => `${a.unitCode} ${a.baseLocation}`.toLowerCase().includes(q));
    if (matchAmb) {
      onSelectAmbulance?.(matchAmb);
      setFocusPoint({ lat: matchAmb.lat, lng: matchAmb.lng });
      setFocusTick((t) => t + 1);
      return;
    }
    const matchHosp = hospitals.find((h) => `${h.name} ${h.address}`.toLowerCase().includes(q));
    if (matchHosp) {
      onSelectHospital?.(matchHosp);
      setFocusPoint({ lat: matchHosp.lat, lng: matchHosp.lng });
      setFocusTick((t) => t + 1);
    }
  };

  const handleLocateCenter = () => {
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setFocusPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          setFocusTick((t) => t + 1);
        },
        () => {
          setFocusPoint(LAGOS_CENTER);
          setFocusTick((t) => t + 1);
        },
        { timeout: 3000 },
      );
    } else {
      setFocusPoint(LAGOS_CENTER);
      setFocusTick((t) => t + 1);
    }
  };

  const wrapperClass = isFullscreen
    ? 'fixed inset-4 z-50 bg-white rounded-2xl border border-slate-300 shadow-2xl p-3 flex flex-col gap-2.5'
    : 'space-y-2.5';

  return (
    <div className={wrapperClass}>
      {/* Interactive Dispatch Map Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowEmergencies((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
              showEmergencies ? 'bg-[#E53935] text-white border-[#E53935]' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            SOS ({visibleEmergencies.length})
          </button>
          <button
            type="button"
            onClick={() => setShowAmbulances((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
              showAmbulances ? 'bg-[#168A50] text-white border-[#168A50]' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            Units ({visibleAmbulances.length})
          </button>
          <select
            value={unitStatusFilter}
            onChange={(e) => setUnitStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
            aria-label="Filter ambulances by status"
          >
            <option value="">All Unit States</option>
            <option value="AVAILABLE">Available</option>
            <option value="ASSIGNED">Assigned</option>
            <option value="EN_ROUTE">En Route</option>
            <option value="AT_SCENE">At Scene</option>
            <option value="TRANSPORTING">Transporting</option>
            <option value="OFFLINE">Offline</option>
            <option value="MAINTENANCE">Maintenance</option>
          </select>
          <select
            value={ownershipFilter}
            onChange={(e) => setOwnershipFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
            aria-label="Filter ambulances by ownership"
          >
            <option value="">All Fleets</option>
            <option value="COMPANY_OWNED">RapidAmbulance Fleet</option>
            <option value="THIRD_PARTY">Provider-Owned</option>
          </select>
          <button
            type="button"
            onClick={() => setConflictOrStaleOnly((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
              conflictOrStaleOnly ? 'bg-[#E53935] text-white border-[#E53935]' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            Stale / Conflict
          </button>
          <button
            type="button"
            onClick={() => setShowHospitals((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
              showHospitals ? 'bg-[#24123B] text-white border-[#24123B]' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            Hospitals ({visibleHospitals.length})
          </button>
          {firstResponders.length > 0 && (
            <button
              type="button"
              onClick={() => setShowResponders((v) => !v)}
              className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
                showResponders ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              Responders
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowRoute((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
              showRoute ? 'bg-[#F4F0FA] text-[#7025C8] border-[#7025C8]/40' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            <RouteIcon className="w-3 h-3" />
            Route
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={territoryFilter}
            onChange={(e) => setTerritoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
            aria-label="Filter map by territory"
          >
            <option value="">All Territories</option>
            {territories.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
            aria-label="Filter map by category"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <form onSubmit={handleSearchJump} className="flex items-center border border-slate-200 rounded-lg bg-white overflow-hidden">
            <Search className="w-3 h-3 text-slate-400 ml-2" />
            <input
              type="text"
              value={mapQuery}
              onChange={(e) => setMapQuery(e.target.value)}
              placeholder="Find ref / unit / place..."
              className="px-2 py-1 text-[11px] w-32 focus:outline-none"
            />
          </form>
          <button
            type="button"
            onClick={handleLocateCenter}
            title="Re-centre map"
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? 'Exit full screen' : 'Full screen map'}
            className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!MAPS_API_KEY ? (
        <div
          className={`${isFullscreen ? 'flex-1' : heightClass} w-full rounded-xl bg-[#F4F0FA] border border-[#7025C8]/20 flex flex-col items-center justify-center p-6 text-center`}
        >
          <Compass className="w-8 h-8 text-[#7025C8] mb-2" />
          <p className="text-sm font-semibold text-[#24123B]">Google Maps Platform Key Pending</p>
          <p className="text-xs text-slate-600 mt-1 max-w-md">
            Configure VITE_GOOGLE_MAPS_API_KEY to render live Lagos vector maps, vehicle markers, and Routes API dispatch paths.
          </p>
        </div>
      ) : (
        <div
          className={`relative w-full ${isFullscreen ? 'flex-1' : heightClass} rounded-xl overflow-hidden border border-slate-200 bg-slate-100`}
        >
          <APIProvider apiKey={MAPS_API_KEY} language="en" region="NG">
            <GoogleMap
              defaultCenter={selectedEmergency ? { lat: selectedEmergency.lat, lng: selectedEmergency.lng } : LAGOS_CENTER}
              defaultZoom={12}
              mapId="DEMO_MAP_ID"
              gestureHandling="greedy"
              disableDefaultUI={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              <MapCameraController focusPoint={focusPoint} focusTick={focusTick} />

              {visibleEmergencies.map((em) => (
                <EmergencyMarkerPin
                  key={em.id}
                  emergency={em}
                  selected={selectedEmergency?.id === em.id}
                  onSelect={() => onSelectEmergency(em)}
                />
              ))}

              {visibleAmbulances.map((amb) => (
                <AmbulanceMarkerPin
                  key={amb.id}
                  ambulance={amb}
                  selected={selectedAmbulance?.id === amb.id}
                  onSelect={() => onSelectAmbulance?.(amb)}
                />
              ))}

              {visibleHospitals.map((hosp) => (
                <HospitalMarkerPin
                  key={hosp.id}
                  hospital={hosp}
                  selected={selectedHospital?.id === hosp.id}
                  onSelect={() => onSelectHospital?.(hosp)}
                />
              ))}

              {showResponders &&
                firstResponders.map((resp) => (
                  <ResponderMarkerPin key={resp.id} responder={resp} />
                ))}

              {showRoute && selectedEmergency && assignedAmb && (
                <RouteOverlay
                  origin={{ lat: assignedAmb.lat, lng: assignedAmb.lng }}
                  destination={{ lat: selectedEmergency.lat, lng: selectedEmergency.lng }}
                  strokeColor="#7025C8"
                  onRouteComputed={setRouteSummary}
                />
              )}

              {showRoute && selectedEmergency && targetHosp && (
                <RouteOverlay
                  origin={{ lat: selectedEmergency.lat, lng: selectedEmergency.lng }}
                  destination={{ lat: targetHosp.lat, lng: targetHosp.lng }}
                  strokeColor="#168A50"
                />
              )}
            </GoogleMap>
          </APIProvider>

          {showRoute && routeSummary && selectedEmergency && assignedAmb && (
            <div className="absolute bottom-3 left-3 bg-white/95 backdrop-blur rounded-lg px-3 py-2 shadow border border-slate-200 text-xs">
              <p className="font-semibold text-[#24123B]">
                Route: {assignedAmb.unitCode} → {selectedEmergency.referenceCode}
                {targetHosp ? ` → ${targetHosp.name.split(',')[0]}` : ''}
              </p>
              <p className="text-slate-600 tabular-nums mt-0.5">
                {(routeSummary.distanceMeters / 1000).toFixed(1)} km ·{' '}
                {Math.max(1, Math.round(routeSummary.durationMillis / 60000))} min live route
              </p>
            </div>
          )}

          {/* Compact Map Legend */}
          <div className="absolute top-3 left-3 bg-white/90 backdrop-blur rounded-lg px-2.5 py-1.5 border border-slate-200 text-[10px] font-semibold text-slate-700 flex flex-wrap items-center gap-3 shadow-sm">
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#E53935]" /> Critical / Conflict</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#168A50]" /> Live Ready</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#7025C8]" /> Live Active</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#F0A51B]" /> Stale</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-slate-600" /> Offline</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#24123B]" /> Hospital</span>
          </div>
        </div>
      )}
    </div>
  );
};

export const LiveTrackingMap: React.FC<{
  emergency: EmergencyRequest;
  ambulance: AmbulanceRecord | null;
  hospital: HospitalRecord | null;
}> = ({ emergency, ambulance, hospital }) => {
  const [routeSummary, setRouteSummary] = useState<{ distanceMeters: number; durationMillis: number } | null>(null);

  if (!MAPS_API_KEY) {
    return (
      <div className="h-[340px] w-full rounded-xl bg-[#F4F0FA] border border-[#7025C8]/20 flex flex-col items-center justify-center p-6 text-center">
        <Navigation className="w-7 h-7 text-[#7025C8] mb-2" />
        <p className="text-sm font-semibold text-[#24123B]">Live GPS Coordinates</p>
        <p className="text-xs text-slate-600 tabular-nums mt-1">
          Patient: {emergency.lat.toFixed(4)}, {emergency.lng.toFixed(4)}
          {ambulance ? ` · Ambulance ${ambulance.unitCode}: ${ambulance.lat.toFixed(4)}, ${ambulance.lng.toFixed(4)}` : ''}
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-[340px] rounded-xl overflow-hidden border border-slate-200">
      <APIProvider apiKey={MAPS_API_KEY} language="en" region="NG">
        <GoogleMap
          defaultCenter={{ lat: emergency.lat, lng: emergency.lng }}
          defaultZoom={13}
          mapId="DEMO_MAP_ID"
          gestureHandling="greedy"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%' }}
        >
          <EmergencyMarkerPin emergency={emergency} selected={true} onSelect={() => {}} />
          {ambulance && <AmbulanceMarkerPin ambulance={ambulance} />}
          {hospital && <HospitalMarkerPin hospital={hospital} />}
          {ambulance && (
            <RouteOverlay
              origin={{ lat: ambulance.lat, lng: ambulance.lng }}
              destination={{ lat: emergency.lat, lng: emergency.lng }}
              onRouteComputed={setRouteSummary}
            />
          )}
        </GoogleMap>
      </APIProvider>
      {routeSummary && ambulance && (
        <div className="absolute bottom-3 left-3 bg-white/95 rounded-lg px-3 py-2 shadow border border-slate-200 text-xs">
          <span className="font-bold text-[#7025C8]">{ambulance.unitCode}</span>
          <span className="text-slate-600 ml-2 tabular-nums">
            {(routeSummary.distanceMeters / 1000).toFixed(1)} km · {Math.max(1, Math.round(routeSummary.durationMillis / 60000))} min route
          </span>
        </div>
      )}
    </div>
  );
};
