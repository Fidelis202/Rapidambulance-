import crypto from 'node:crypto';

export type TrackingSourceType =
  | 'VEHICLE_GPS'
  | 'DRIVER_PHONE_GPS'
  | 'ANDROID_BACKGROUND'
  | 'MANUAL_FALLBACK'
  | 'ONBOARD_TELEMETRY';

export type LocationConfidence =
  | 'HIGH'
  | 'MEDIUM'
  | 'LOW'
  | 'STALE'
  | 'CONFLICTING'
  | 'OFFLINE'
  | 'UNKNOWN';

export interface CanonicalLocationReading {
  deviceRef?: string;
  providerKey: string;
  lat: number;
  lng: number;
  accuracyMeters: number;
  speedKmh: number;
  heading: number;
  recordedAt: Date;
  batteryPct?: number;
  signalStrength?: number;
  satelliteCount?: number;
  eventId?: string;
  isBuffered?: boolean;
  rawPayload?: Record<string, unknown>;
}

export interface GpsTrackerAdapter {
  providerKey: string;
  displayName: string;
  protocolType: 'HTTP_WEBHOOK' | 'REST_POLLING' | 'TCP_GATEWAY' | 'CLOUD_API';
  authScheme: 'HMAC_SHA256' | 'BEARER_DEVICE_TOKEN' | 'API_KEY_HEADER';
  signatureHeader: string;
  normalize: (body: Record<string, unknown>) => CanonicalLocationReading | null;
}

export const FRESH_THRESHOLD_SEC = 120;
export const OFFLINE_THRESHOLD_SEC = 600;
export const DISCREPANCY_WARNING_METERS = 500;
export const DISCREPANCY_CRITICAL_METERS = 2000;
export const MAX_PLAUSIBLE_SPEED_KMH = 220;

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function generateDeviceSecret(): { rawSecret: string; secretHash: string; last4: string } {
  const rawSecret = `rgps_${crypto.randomBytes(24).toString('base64url')}`;
  return {
    rawSecret,
    secretHash: hashDeviceSecret(rawSecret),
    last4: rawSecret.slice(-4),
  };
}

export function hashDeviceSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyWebhookHmac(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const cleanSig = signature.replace(/^sha256=/i, '').trim();
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return timingSafeEqualStr(cleanSig.toLowerCase(), expected.toLowerCase());
}

/**
 * Adaptive reporting interval policy (seconds) based on ambulance operational status.
 */
export function getRecommendedReportingIntervalSec(status: string): number {
  switch (status.toUpperCase()) {
    case 'TRANSPORTING':
    case 'TRANSPORTING_TO_HOSPITAL':
    case 'EN_ROUTE':
    case 'EN_ROUTE_TO_PATIENT':
      return 4;
    case 'ASSIGNED':
    case 'EMERGENCY_ASSIGNED':
    case 'DISPATCHED':
      return 8;
    case 'AT_SCENE':
    case 'ON_SCENE':
      return 12;
    case 'AVAILABLE':
    case 'ON_DUTY':
      return 30;
    case 'OFF_DUTY':
    case 'OFFLINE':
    case 'MAINTENANCE':
    default:
      return 0;
  }
}

export interface ValidationOutcome {
  valid: boolean;
  reason?: string;
  isBufferedHistoryOnly?: boolean;
}

export function validateCoordinateReading(params: {
  lat: number;
  lng: number;
  recordedAt: Date;
  accuracyMeters?: number;
  speedKmh?: number;
  isBuffered?: boolean;
  previousLat?: number | null;
  previousLng?: number | null;
  previousRecordedAt?: Date | null;
  now?: Date;
}): ValidationOutcome {
  const { lat, lng, recordedAt, accuracyMeters = 10, speedKmh = 0, isBuffered = false } = params;
  const now = params.now ?? new Date();

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { valid: false, reason: 'NON_FINITE_COORDINATES' };
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { valid: false, reason: 'COORDINATES_OUT_OF_RANGE' };
  }
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) {
    return { valid: false, reason: 'NULL_ISLAND_REJECTED' };
  }
  if (Number.isNaN(recordedAt.getTime())) {
    return { valid: false, reason: 'INVALID_TIMESTAMP' };
  }
  const ageSec = (now.getTime() - recordedAt.getTime()) / 1000;
  if (ageSec < -120) {
    return { valid: false, reason: 'FUTURE_TIMESTAMP_REJECTED' };
  }
  if (ageSec > 86400) {
    return { valid: false, reason: 'TIMESTAMP_TOO_OLD' };
  }
  if (speedKmh < 0 || speedKmh > MAX_PLAUSIBLE_SPEED_KMH) {
    return { valid: false, reason: 'IMPOSSIBLE_SPEED_VALUE' };
  }
  if (accuracyMeters < 0 || accuracyMeters > 10000) {
    return { valid: false, reason: 'INVALID_ACCURACY' };
  }

  // Delayed/offline buffered packets are preserved in history only, NEVER live.
  if (isBuffered || ageSec > FRESH_THRESHOLD_SEC) {
    return { valid: true, isBufferedHistoryOnly: true };
  }

  // Anti-spoofing jump check against previous fresh point from the same source
  if (
    params.previousLat !== undefined &&
    params.previousLat !== null &&
    params.previousLng !== undefined &&
    params.previousLng !== null &&
    params.previousRecordedAt
  ) {
    const dtSec = (recordedAt.getTime() - params.previousRecordedAt.getTime()) / 1000;
    if (dtSec >= 1 && dtSec <= 600) {
      const distMeters = haversineMeters(params.previousLat, params.previousLng, lat, lng);
      const impliedKmh = (distMeters / 1000) / (dtSec / 3600);
      if (distMeters > 500 && impliedKmh > MAX_PLAUSIBLE_SPEED_KMH) {
        return {
          valid: false,
          reason: `IMPOSSIBLE_SPEED_JUMP_${Math.round(impliedKmh)}KMH`,
        };
      }
    }
  }

  return { valid: true, isBufferedHistoryOnly: false };
}

export interface ReconciliationInput {
  vehicleLat?: number | null;
  vehicleLng?: number | null;
  vehicleAccuracy?: number | null;
  vehicleRecordedAt?: Date | null;
  phoneLat?: number | null;
  phoneLng?: number | null;
  phoneAccuracy?: number | null;
  phoneRecordedAt?: Date | null;
  fallbackLat: number;
  fallbackLng: number;
  fallbackSource: string;
  fallbackRecordedAt: Date;
  now?: Date;
}

export interface ReconciliationResult {
  lat: number;
  lng: number;
  selectedSource: TrackingSourceType;
  confidence: LocationConfidence;
  accuracyMeters: number;
  recordedAt: Date;
  isStale: boolean;
  isOffline: boolean;
  hasDiscrepancy: boolean;
  discrepancyMeters: number | null;
  discrepancySeverity: 'WARNING' | 'CRITICAL' | null;
}

/**
 * Hybrid Source-Selection & Reconciliation Engine.
 * Priority:
 *   1. Fresh, valid dedicated vehicle GPS.
 *   2. Fresh, valid driver phone GPS.
 *   3. Compare both when both are fresh; flag discrepancies > 500m (never silently overwrite).
 *   4. Mark stale (>120s) or offline (>600s) explicitly — never present stale as live.
 */
export function reconcileAmbulanceLocation(input: ReconciliationInput): ReconciliationResult {
  const now = input.now ?? new Date();

  const vehicleAgeSec =
    input.vehicleRecordedAt != null ? (now.getTime() - input.vehicleRecordedAt.getTime()) / 1000 : Infinity;
  const phoneAgeSec =
    input.phoneRecordedAt != null ? (now.getTime() - input.phoneRecordedAt.getTime()) / 1000 : Infinity;

  const vehicleValid = input.vehicleLat != null && input.vehicleLng != null && input.vehicleRecordedAt != null;
  const phoneValid = input.phoneLat != null && input.phoneLng != null && input.phoneRecordedAt != null;

  const vehicleFresh = vehicleValid && vehicleAgeSec <= FRESH_THRESHOLD_SEC && vehicleAgeSec >= -120;
  const phoneFresh = phoneValid && phoneAgeSec <= FRESH_THRESHOLD_SEC && phoneAgeSec >= -120;

  let hasDiscrepancy = false;
  let discrepancyMeters: number | null = null;
  let discrepancySeverity: 'WARNING' | 'CRITICAL' | null = null;

  if (vehicleFresh && phoneFresh) {
    discrepancyMeters = Math.round(
      haversineMeters(input.vehicleLat!, input.vehicleLng!, input.phoneLat!, input.phoneLng!),
    );
    if (discrepancyMeters >= DISCREPANCY_CRITICAL_METERS) {
      hasDiscrepancy = true;
      discrepancySeverity = 'CRITICAL';
    } else if (discrepancyMeters >= DISCREPANCY_WARNING_METERS) {
      hasDiscrepancy = true;
      discrepancySeverity = 'WARNING';
    }
  }

  // Rule 1: Prefer fresh vehicle GPS
  if (vehicleFresh) {
    const acc = input.vehicleAccuracy ?? 8;
    const confidence: LocationConfidence = hasDiscrepancy
      ? 'CONFLICTING'
      : acc <= 25
        ? 'HIGH'
        : 'MEDIUM';
    return {
      lat: input.vehicleLat!,
      lng: input.vehicleLng!,
      selectedSource: 'VEHICLE_GPS',
      confidence,
      accuracyMeters: acc,
      recordedAt: input.vehicleRecordedAt!,
      isStale: false,
      isOffline: false,
      hasDiscrepancy,
      discrepancyMeters,
      discrepancySeverity,
    };
  }

  // Rule 2: Fall back to fresh driver phone GPS
  if (phoneFresh) {
    const acc = input.phoneAccuracy ?? 15;
    const confidence: LocationConfidence = acc <= 30 ? 'HIGH' : acc <= 100 ? 'MEDIUM' : 'LOW';
    return {
      lat: input.phoneLat!,
      lng: input.phoneLng!,
      selectedSource: 'DRIVER_PHONE_GPS',
      confidence,
      accuracyMeters: acc,
      recordedAt: input.phoneRecordedAt!,
      isStale: false,
      isOffline: false,
      hasDiscrepancy: false,
      discrepancyMeters: null,
      discrepancySeverity: null,
    };
  }

  // Rule 3: Neither fresh — choose most recent known coordinate and mark STALE or OFFLINE explicitly
  let chosenLat = input.fallbackLat;
  let chosenLng = input.fallbackLng;
  let chosenAt = input.fallbackRecordedAt;
  let chosenSrc: TrackingSourceType =
    input.fallbackSource === 'VEHICLE_GPS'
      ? 'VEHICLE_GPS'
      : input.fallbackSource === 'DRIVER_PHONE_GPS' || input.fallbackSource === 'ANDROID_BACKGROUND'
        ? 'DRIVER_PHONE_GPS'
        : input.fallbackSource === 'MANUAL_FALLBACK'
          ? 'MANUAL_FALLBACK'
          : 'ONBOARD_TELEMETRY';
  let chosenAcc = 50;

  if (vehicleValid && (!phoneValid || input.vehicleRecordedAt! >= input.phoneRecordedAt!)) {
    chosenLat = input.vehicleLat!;
    chosenLng = input.vehicleLng!;
    chosenAt = input.vehicleRecordedAt!;
    chosenSrc = 'VEHICLE_GPS';
    chosenAcc = input.vehicleAccuracy ?? 20;
  } else if (phoneValid) {
    chosenLat = input.phoneLat!;
    chosenLng = input.phoneLng!;
    chosenAt = input.phoneRecordedAt!;
    chosenSrc = 'DRIVER_PHONE_GPS';
    chosenAcc = input.phoneAccuracy ?? 25;
  }

  const ageSec = (now.getTime() - chosenAt.getTime()) / 1000;
  const isOffline = ageSec > OFFLINE_THRESHOLD_SEC;

  return {
    lat: chosenLat,
    lng: chosenLng,
    selectedSource: chosenSrc,
    confidence: isOffline ? 'OFFLINE' : 'STALE',
    accuracyMeters: chosenAcc,
    recordedAt: chosenAt,
    isStale: true,
    isOffline,
    hasDiscrepancy: false,
    discrepancyMeters: null,
    discrepancySeverity: null,
  };
}

// ==================== HARDWARE-INDEPENDENT GPS ADAPTER REGISTRY ====================

function toNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function parseTimestamp(v: unknown): Date {
  if (!v) return new Date();
  if (typeof v === 'number') {
    return new Date(v > 1e12 ? v : v * 1000);
  }
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

export const GPS_ADAPTER_REGISTRY: Record<string, GpsTrackerAdapter> = {
  GENERIC_WEBHOOK: {
    providerKey: 'GENERIC_WEBHOOK',
    displayName: 'Generic Secure JSON Webhook',
    protocolType: 'HTTP_WEBHOOK',
    authScheme: 'HMAC_SHA256',
    signatureHeader: 'x-gps-signature',
    normalize: (body) => {
      const lat = toNum(body.lat ?? body.latitude, NaN);
      const lng = toNum(body.lng ?? body.lon ?? body.longitude, NaN);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      return {
        providerKey: 'GENERIC_WEBHOOK',
        deviceRef: String(body.deviceRef ?? body.deviceId ?? body.imei ?? '').trim(),
        lat,
        lng,
        accuracyMeters: toNum(body.accuracyMeters ?? body.accuracy, 10),
        speedKmh: toNum(body.speedKmh ?? body.speed, 0),
        heading: toNum(body.heading ?? body.course ?? body.bearing, 0),
        recordedAt: parseTimestamp(body.recordedAt ?? body.timestamp ?? body.fixTime),
        batteryPct: body.batteryPct !== undefined ? Math.round(toNum(body.batteryPct)) : undefined,
        signalStrength: body.signalStrength !== undefined ? Math.round(toNum(body.signalStrength)) : undefined,
        satelliteCount: body.satelliteCount !== undefined ? Math.round(toNum(body.satelliteCount)) : undefined,
        eventId: body.eventId ? String(body.eventId) : undefined,
        isBuffered: Boolean(body.isBuffered ?? body.buffered ?? false),
        rawPayload: body,
      };
    },
  },
  TRACCAR_HTTP: {
    providerKey: 'TRACCAR_HTTP',
    displayName: 'Traccar Server Forwarding Adapter',
    protocolType: 'HTTP_WEBHOOK',
    authScheme: 'BEARER_DEVICE_TOKEN',
    signatureHeader: 'authorization',
    normalize: (body) => {
      const pos = (body.position ?? body) as Record<string, unknown>;
      const dev = (body.device ?? {}) as Record<string, unknown>;
      const lat = toNum(pos.latitude ?? pos.lat, NaN);
      const lng = toNum(pos.longitude ?? pos.lon ?? pos.lng, NaN);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      const attrs = (pos.attributes ?? {}) as Record<string, unknown>;
      // Traccar speed is in knots
      const speedKnots = toNum(pos.speed, 0);
      return {
        providerKey: 'TRACCAR_HTTP',
        deviceRef: String(dev.uniqueId ?? body.deviceRef ?? body.uniqueId ?? body.deviceId ?? '').trim(),
        lat,
        lng,
        accuracyMeters: toNum(pos.accuracy, 10),
        speedKmh: Math.round(speedKnots * 1.852 * 10) / 10,
        heading: toNum(pos.course, 0),
        recordedAt: parseTimestamp(pos.fixTime ?? pos.deviceTime ?? pos.serverTime),
        batteryPct: attrs.batteryLevel !== undefined ? Math.round(toNum(attrs.batteryLevel)) : undefined,
        signalStrength: attrs.rssi !== undefined ? Math.round(toNum(attrs.rssi)) : undefined,
        satelliteCount: attrs.sat !== undefined ? Math.round(toNum(attrs.sat)) : undefined,
        eventId: pos.id ? `traccar:${pos.id}` : undefined,
        isBuffered: Boolean(attrs.archived ?? false),
        rawPayload: body,
      };
    },
  },
  TELTONIKA_GATEWAY: {
    providerKey: 'TELTONIKA_GATEWAY',
    displayName: 'Teltonika Codec8/8E Gateway Bridge',
    protocolType: 'TCP_GATEWAY',
    authScheme: 'HMAC_SHA256',
    signatureHeader: 'x-teltonika-signature',
    normalize: (body) => {
      const lat = toNum(body.lat ?? body.latitude, NaN);
      const lng = toNum(body.lng ?? body.lon ?? body.longitude, NaN);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      return {
        providerKey: 'TELTONIKA_GATEWAY',
        deviceRef: String(body.imei ?? body.deviceRef ?? '').trim(),
        lat,
        lng,
        accuracyMeters: toNum(body.hdop ? toNum(body.hdop) * 5 : body.accuracyMeters, 8),
        speedKmh: toNum(body.speedKmh ?? body.speed, 0),
        heading: toNum(body.angle ?? body.heading, 0),
        recordedAt: parseTimestamp(body.timestamp ?? body.recordedAt),
        satelliteCount: body.satellites !== undefined ? Math.round(toNum(body.satellites)) : undefined,
        batteryPct: body.batteryPct !== undefined ? Math.round(toNum(body.batteryPct)) : undefined,
        eventId: body.eventId ? String(body.eventId) : undefined,
        isBuffered: Boolean(body.isBuffered ?? false),
        rawPayload: body,
      };
    },
  },
  QUECLINK_API: {
    providerKey: 'QUECLINK_API',
    displayName: 'Queclink / Manufacturer Cloud API',
    protocolType: 'CLOUD_API',
    authScheme: 'API_KEY_HEADER',
    signatureHeader: 'x-api-key',
    normalize: (body) => {
      const lat = toNum(body.lat ?? body.latitude, NaN);
      const lng = toNum(body.lng ?? body.longitude, NaN);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      return {
        providerKey: 'QUECLINK_API',
        deviceRef: String(body.unique_id ?? body.imei ?? body.deviceRef ?? '').trim(),
        lat,
        lng,
        accuracyMeters: toNum(body.accuracy ?? 12),
        speedKmh: toNum(body.speed ?? 0),
        heading: toNum(body.azimuth ?? body.heading ?? 0),
        recordedAt: parseTimestamp(body.gps_time ?? body.recordedAt),
        batteryPct: body.battery !== undefined ? Math.round(toNum(body.battery)) : undefined,
        eventId: body.seq_id ? `queclink:${body.seq_id}` : undefined,
        isBuffered: Boolean(body.is_history ?? false),
        rawPayload: body,
      };
    },
  },
};

export function maskImei(raw: string): string {
  const clean = raw.replace(/\D/g, '');
  if (clean.length <= 4) return clean ? `****${clean}` : '';
  return `${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

// Simple in-memory sliding-window rate limiter for tracking submissions
const rateWindows = new Map<string, number[]>();

export function checkTrackingRateLimit(key: string, maxRequests = 30, windowMs = 60000): boolean {
  const now = Date.now();
  const list = (rateWindows.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= maxRequests) {
    rateWindows.set(key, list);
    return false;
  }
  list.push(now);
  rateWindows.set(key, list);
  return true;
}
