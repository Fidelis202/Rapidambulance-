import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  ambulanceLocations,
  ambulances,
  crewMembers,
  driverTrackingSessions,
  emergencyAssignments,
  emergencyRequests,
  gpsDeviceProviders,
  gpsDevices,
  gpsLocationHistory,
  hospitals,
  locationDiscrepancies,
  providers,
  trackingDeviceHealth,
  trackingWebhookEvents,
} from '../db/schema.ts';
import {
  authenticateUser,
  requireActiveSession,
  requireRole,
  type AuthRequest,
} from '../middleware/auth.ts';
import { recordSecurityAudit } from './audit.ts';
import {
  GPS_ADAPTER_REGISTRY,
  checkTrackingRateLimit,
  generateDeviceSecret,
  getRecommendedReportingIntervalSec,
  hashDeviceSecret,
  maskImei,
  reconcileAmbulanceLocation,
  timingSafeEqualStr,
  validateCoordinateReading,
  verifyWebhookHmac,
} from './trackingEngine.ts';

type BroadcastFn = (eventName: string, payload: unknown, room?: string) => void;

const ALL_TRACKING_VIEW_ROLES = [
  'DISPATCHER',
  'DISPATCH_SUPERVISOR',
  'OPERATIONS_MANAGER',
  'SUPER_ADMIN',
  'FLEET_MANAGER',
  'FLEET_DRIVER',
  'AMBULANCE_CREW',
  'AMBULANCE_PROVIDER_OWNER',
  'PROVIDER_MANAGER',
  'PROVIDER_STAFF',
] as const;

const MANAGE_DEVICES_ROLES = [
  'FLEET_MANAGER',
  'OPERATIONS_MANAGER',
  'SUPER_ADMIN',
  'AMBULANCE_PROVIDER_OWNER',
  'PROVIDER_MANAGER',
] as const;

async function ensureGpsProvidersSeeded(): Promise<void> {
  const existing = await db.select({ key: gpsDeviceProviders.providerKey }).from(gpsDeviceProviders);
  const existingSet = new Set(existing.map((r) => r.key));
  const defaults = [
    {
      providerKey: 'GENERIC_WEBHOOK',
      displayName: 'Generic Secure JSON Webhook',
      protocolType: 'HTTP_WEBHOOK',
      authScheme: 'HMAC_SHA256',
      signatureHeader: 'x-gps-signature',
      status: 'ACTIVE',
      configMetaJson: { note: 'Accepts signed JSON POST from any custom vehicle tracker bridge.' },
    },
    {
      providerKey: 'TRACCAR_HTTP',
      displayName: 'Traccar Server Forwarding Adapter',
      protocolType: 'HTTP_WEBHOOK',
      authScheme: 'BEARER_DEVICE_TOKEN',
      signatureHeader: 'authorization',
      status: 'ACTIVE',
      configMetaJson: { note: 'Normalizes Traccar JSON forwarding (knots -> km/h). Requires registered device token.' },
    },
    {
      providerKey: 'TELTONIKA_GATEWAY',
      displayName: 'Teltonika Codec8/8E Gateway Bridge',
      protocolType: 'TCP_GATEWAY',
      authScheme: 'HMAC_SHA256',
      signatureHeader: 'x-teltonika-signature',
      status: 'PENDING_CREDENTIALS',
      configMetaJson: { note: 'Requires external TCP-to-HTTP gateway (e.g. Traccar/Flespi) forwarding signed packets.' },
    },
    {
      providerKey: 'QUECLINK_API',
      displayName: 'Queclink / Manufacturer Cloud API',
      protocolType: 'CLOUD_API',
      authScheme: 'API_KEY_HEADER',
      signatureHeader: 'x-api-key',
      status: 'PENDING_CREDENTIALS',
      configMetaJson: { note: 'Configure manufacturer cloud API webhook key before live activation.' },
    },
  ];
  for (const row of defaults) {
    if (!existingSet.has(row.providerKey)) {
      await db.insert(gpsDeviceProviders).values(row).onConflictDoNothing();
    }
  }
}

function canUserAccessAmbulance(req: AuthRequest, amb: typeof ambulances.$inferSelect): boolean {
  const role = req.activeRole ?? '';
  if (['SUPER_ADMIN', 'DISPATCHER', 'DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER'].includes(role)) {
    return true;
  }
  if (['FLEET_MANAGER', 'FLEET_DRIVER', 'AMBULANCE_CREW'].includes(role)) {
    if (req.activeOrganisationType === 'PROVIDER' && req.activeOrganisationId) {
      return amb.providerId === req.activeOrganisationId;
    }
    return amb.ownershipType === 'COMPANY_OWNED';
  }
  if (['AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'PROVIDER_STAFF'].includes(role)) {
    return Boolean(req.activeOrganisationId) && amb.providerId === req.activeOrganisationId;
  }
  return false;
}

async function applyReconciledUpdate(params: {
  ambulance: typeof ambulances.$inferSelect;
  source: 'VEHICLE_GPS' | 'DRIVER_PHONE_GPS' | 'ANDROID_BACKGROUND' | 'MANUAL_FALLBACK';
  lat: number;
  lng: number;
  accuracyMeters: number;
  speedKmh: number;
  heading: number;
  recordedAt: Date;
  driverId?: string | null;
  dutySessionId?: string | null;
  assignmentId?: string | null;
  deviceId?: string | null;
  isBuffered?: boolean;
  broadcastEvent: BroadcastFn;
}) {
  const { ambulance: amb, source, lat, lng, accuracyMeters, speedKmh, heading, recordedAt, broadcastEvent } = params;
  const now = new Date();

  const [existingLoc] = await db
    .select()
    .from(ambulanceLocations)
    .where(eq(ambulanceLocations.ambulanceId, amb.id))
    .limit(1);

  const isVehicle = source === 'VEHICLE_GPS';
  const isPhone = source === 'DRIVER_PHONE_GPS' || source === 'ANDROID_BACKGROUND';

  // Anti-spoofing check against last coordinate from the SAME source
  const validation = validateCoordinateReading({
    lat,
    lng,
    recordedAt,
    accuracyMeters,
    speedKmh,
    isBuffered: params.isBuffered,
    previousLat: isVehicle ? existingLoc?.vehicleGpsLat : isPhone ? existingLoc?.phoneGpsLat : null,
    previousLng: isVehicle ? existingLoc?.vehicleGpsLng : isPhone ? existingLoc?.phoneGpsLng : null,
    previousRecordedAt: isVehicle ? existingLoc?.vehicleGpsAt : isPhone ? existingLoc?.phoneGpsAt : null,
    now,
  });

  // Always preserve historical audit record (even rejected/buffered readings)
  await db.insert(gpsLocationHistory).values({
    ambulanceId: amb.id,
    emergencyId: params.assignmentId ?? null,
    assignmentId: params.assignmentId ?? null,
    driverId: params.driverId ?? null,
    dutySessionId: params.dutySessionId ?? null,
    deviceId: params.deviceId ?? null,
    lat,
    lng,
    heading,
    speedKmh,
    accuracyMeters: Math.round(accuracyMeters),
    gpsSource: source,
    isBuffered: Boolean(validation.isBufferedHistoryOnly || params.isBuffered),
    isRejected: !validation.valid,
    rejectionReason: validation.reason ?? '',
    discrepancyFlag: false,
    recordedAt,
    receivedAt: now,
  });

  if (!validation.valid) {
    return { accepted: false, rejectedReason: validation.reason, bufferedOnly: false };
  }

  // Delayed buffered coordinates NEVER overwrite current live position
  if (validation.isBufferedHistoryOnly) {
    return { accepted: true, bufferedOnly: true, reason: 'BUFFERED_STORED_IN_HISTORY_ONLY' };
  }

  const nextVehicleLat = isVehicle ? lat : existingLoc?.vehicleGpsLat ?? null;
  const nextVehicleLng = isVehicle ? lng : existingLoc?.vehicleGpsLng ?? null;
  const nextVehicleAcc = isVehicle ? accuracyMeters : existingLoc?.vehicleGpsAccuracy ?? null;
  const nextVehicleAt = isVehicle ? recordedAt : existingLoc?.vehicleGpsAt ?? null;

  const nextPhoneLat = isPhone ? lat : existingLoc?.phoneGpsLat ?? null;
  const nextPhoneLng = isPhone ? lng : existingLoc?.phoneGpsLng ?? null;
  const nextPhoneAcc = isPhone ? accuracyMeters : existingLoc?.phoneGpsAccuracy ?? null;
  const nextPhoneAt = isPhone ? recordedAt : existingLoc?.phoneGpsAt ?? null;

  const reconciled =
    source === 'MANUAL_FALLBACK'
      ? {
          lat,
          lng,
          selectedSource: 'MANUAL_FALLBACK' as const,
          confidence: 'LOW' as const,
          accuracyMeters: Math.max(accuracyMeters, 150),
          recordedAt,
          isStale: false,
          isOffline: false,
          hasDiscrepancy: false,
          discrepancyMeters: null,
          discrepancySeverity: null,
        }
      : reconcileAmbulanceLocation({
          vehicleLat: nextVehicleLat,
          vehicleLng: nextVehicleLng,
          vehicleAccuracy: nextVehicleAcc,
          vehicleRecordedAt: nextVehicleAt,
          phoneLat: nextPhoneLat,
          phoneLng: nextPhoneLng,
          phoneAccuracy: nextPhoneAcc,
          phoneRecordedAt: nextPhoneAt,
          fallbackLat: amb.lat,
          fallbackLng: amb.lng,
          fallbackSource: amb.gpsSource,
          fallbackRecordedAt: amb.gpsUpdatedAt,
          now,
        });

  const recommendedIntervalSec = getRecommendedReportingIntervalSec(amb.status);

  // Upsert authoritative current ambulance location
  await db
    .insert(ambulanceLocations)
    .values({
      ambulanceId: amb.id,
      lat: reconciled.lat,
      lng: reconciled.lng,
      selectedSource: reconciled.selectedSource,
      confidence: reconciled.confidence,
      accuracyMeters: reconciled.accuracyMeters,
      speedKmh,
      heading,
      recordedAt: reconciled.recordedAt,
      receivedAt: now,
      driverId: params.driverId ?? existingLoc?.driverId ?? null,
      dutySessionId: params.dutySessionId ?? existingLoc?.dutySessionId ?? null,
      assignmentId: params.assignmentId ?? existingLoc?.assignmentId ?? null,
      vehicleGpsLat: nextVehicleLat,
      vehicleGpsLng: nextVehicleLng,
      vehicleGpsAccuracy: nextVehicleAcc,
      vehicleGpsAt: nextVehicleAt,
      phoneGpsLat: nextPhoneLat,
      phoneGpsLng: nextPhoneLng,
      phoneGpsAccuracy: nextPhoneAcc,
      phoneGpsAt: nextPhoneAt,
      isStale: reconciled.isStale,
      hasDiscrepancy: reconciled.hasDiscrepancy,
      discrepancyMeters: reconciled.discrepancyMeters,
      recommendedIntervalSec,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: ambulanceLocations.ambulanceId,
      set: {
        lat: reconciled.lat,
        lng: reconciled.lng,
        selectedSource: reconciled.selectedSource,
        confidence: reconciled.confidence,
        accuracyMeters: reconciled.accuracyMeters,
        speedKmh,
        heading,
        recordedAt: reconciled.recordedAt,
        receivedAt: now,
        driverId: params.driverId ?? existingLoc?.driverId ?? null,
        dutySessionId: params.dutySessionId ?? existingLoc?.dutySessionId ?? null,
        assignmentId: params.assignmentId ?? existingLoc?.assignmentId ?? null,
        vehicleGpsLat: nextVehicleLat,
        vehicleGpsLng: nextVehicleLng,
        vehicleGpsAccuracy: nextVehicleAcc,
        vehicleGpsAt: nextVehicleAt,
        phoneGpsLat: nextPhoneLat,
        phoneGpsLng: nextPhoneLng,
        phoneGpsAccuracy: nextPhoneAcc,
        phoneGpsAt: nextPhoneAt,
        isStale: reconciled.isStale,
        hasDiscrepancy: reconciled.hasDiscrepancy,
        discrepancyMeters: reconciled.discrepancyMeters,
        recommendedIntervalSec,
        updatedAt: now,
      },
    });

  // Record discrepancy without silently overwriting conflicting coordinates
  if (reconciled.hasDiscrepancy && nextVehicleLat != null && nextVehicleLng != null && nextPhoneLat != null && nextPhoneLng != null) {
    const [existingDisc] = await db
      .select()
      .from(locationDiscrepancies)
      .where(and(eq(locationDiscrepancies.ambulanceId, amb.id), eq(locationDiscrepancies.status, 'OPEN')))
      .limit(1);

    if (existingDisc) {
      await db
        .update(locationDiscrepancies)
        .set({
          vehicleLat: nextVehicleLat,
          vehicleLng: nextVehicleLng,
          vehicleRecordedAt: nextVehicleAt ?? now,
          phoneLat: nextPhoneLat,
          phoneLng: nextPhoneLng,
          phoneRecordedAt: nextPhoneAt ?? now,
          distanceMeters: reconciled.discrepancyMeters ?? 0,
          severity: reconciled.discrepancySeverity ?? 'WARNING',
        })
        .where(eq(locationDiscrepancies.id, existingDisc.id));
    } else {
      await db.insert(locationDiscrepancies).values({
        ambulanceId: amb.id,
        vehicleLat: nextVehicleLat,
        vehicleLng: nextVehicleLng,
        vehicleRecordedAt: nextVehicleAt ?? now,
        phoneLat: nextPhoneLat,
        phoneLng: nextPhoneLng,
        phoneRecordedAt: nextPhoneAt ?? now,
        distanceMeters: reconciled.discrepancyMeters ?? 0,
        severity: reconciled.discrepancySeverity ?? 'WARNING',
        status: 'OPEN',
        notes: `Vehicle GPS and driver phone GPS differ by ${reconciled.discrepancyMeters}m. Verify ambulance position before rerouting.`,
      });
    }

    broadcastEvent('tracking.discrepancy', {
      ambulanceId: amb.id,
      unitCode: amb.unitCode,
      distanceMeters: reconciled.discrepancyMeters,
      severity: reconciled.discrepancySeverity,
    });
  }

  // Sync fast-read summary on ambulances table
  const [updatedAmb] = await db
    .update(ambulances)
    .set({
      lat: reconciled.lat,
      lng: reconciled.lng,
      heading,
      gpsUpdatedAt: reconciled.recordedAt,
      gpsSource: reconciled.selectedSource,
      connectivityStatus: reconciled.isOffline ? 'OFFLINE' : 'ONLINE',
      locationConfidence: reconciled.confidence,
      currentAccuracyMeters: reconciled.accuracyMeters,
      currentSpeedKmh: speedKmh,
      lastVehicleGpsAt: nextVehicleAt,
      lastPhoneGpsAt: nextPhoneAt,
      trackingDiscrepancyActive: reconciled.hasDiscrepancy,
      ...(params.driverId ? { activeDriverId: params.driverId } : {}),
      ...(params.dutySessionId ? { activeDutySessionId: params.dutySessionId } : {}),
    })
    .where(eq(ambulances.id, amb.id))
    .returning();

  // Broadcast minimal sanitized payload to Dispatch Command Centre
  broadcastEvent('ambulance.location_updated', {
    id: updatedAmb.id,
    unitCode: updatedAmb.unitCode,
    lat: updatedAmb.lat,
    lng: updatedAmb.lng,
    heading: updatedAmb.heading,
    speedKmh,
    accuracyMeters: reconciled.accuracyMeters,
    selectedSource: reconciled.selectedSource,
    gpsSource: reconciled.selectedSource,
    confidence: reconciled.confidence,
    locationConfidence: reconciled.confidence,
    isStale: reconciled.isStale,
    hasDiscrepancy: reconciled.hasDiscrepancy,
    discrepancyMeters: reconciled.discrepancyMeters,
    gpsUpdatedAt: reconciled.recordedAt.toISOString(),
  });
  broadcastEvent('gps:updated', {
    ambulanceId: updatedAmb.id,
    lat: updatedAmb.lat,
    lng: updatedAmb.lng,
    gpsSource: reconciled.selectedSource,
    confidence: reconciled.confidence,
  });

  // Notify any active emergency room linked to this ambulance (sanitized — NO driver personal info!)
  const activeEms = await db
    .select({ referenceCode: emergencyRequests.referenceCode, status: emergencyRequests.status })
    .from(emergencyRequests)
    .where(eq(emergencyRequests.assignedAmbulanceId, amb.id));
  for (const em of activeEms) {
    if (!['COMPLETED', 'CLOSED', 'CANCELLED', 'HANDED_OVER'].includes(em.status)) {
      broadcastEvent(
        'gps:updated',
        {
          ambulanceId: updatedAmb.id,
          unitCode: updatedAmb.unitCode,
          lat: updatedAmb.lat,
          lng: updatedAmb.lng,
          heading: updatedAmb.heading,
          speedKmh,
          gpsUpdatedAt: reconciled.recordedAt.toISOString(),
          locationConfidence: reconciled.confidence,
        },
        `emergency:${em.referenceCode}`,
      );
    }
  }

  return {
    accepted: true,
    bufferedOnly: false,
    reconciled,
    recommendedIntervalSec,
    ambulance: updatedAmb,
  };
}

export function registerTrackingRoutes(app: Express, broadcastEvent: BroadcastFn): void {
  ensureGpsProvidersSeeded().catch((err) => console.warn('GPS providers seed skipped:', err));

  // 1. List GPS device integration adapters / providers
  app.get(
    '/api/v1/tracking/providers',
    authenticateUser,
    requireActiveSession,
    requireRole(...ALL_TRACKING_VIEW_ROLES),
    async (_req: AuthRequest, res: Response) => {
      const list = await db.select().from(gpsDeviceProviders).orderBy(gpsDeviceProviders.displayName);
      res.json({ providers: list });
    },
  );

  // 2. Duty Tracking Sessions (Start / Stop / Active)
  app.get(
    '/api/v1/tracking/sessions/me',
    authenticateUser,
    requireActiveSession,
    async (req: AuthRequest, res: Response) => {
      const sessions = await db
        .select()
        .from(driverTrackingSessions)
        .where(eq(driverTrackingSessions.driverUserId, req.dbUser!.id))
        .orderBy(desc(driverTrackingSessions.startedAt))
        .limit(10);
      res.json({
        activeSession: sessions.find((s) => s.status === 'ACTIVE') ?? null,
        recentSessions: sessions,
      });
    },
  );

  app.post(
    '/api/v1/tracking/sessions/start',
    authenticateUser,
    requireActiveSession,
    requireRole(
      'FLEET_DRIVER',
      'AMBULANCE_CREW',
      'FLEET_MANAGER',
      'AMBULANCE_PROVIDER_OWNER',
      'PROVIDER_MANAGER',
      'PROVIDER_STAFF',
      'OPERATIONS_MANAGER',
      'SUPER_ADMIN',
    ),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          ambulanceId: z.string().uuid(),
          deviceIdentifier: z.string().max(120).optional().default(''),
          trackingSource: z.enum(['DRIVER_PHONE_GPS', 'ANDROID_BACKGROUND']).optional().default('DRIVER_PHONE_GPS'),
          backgroundSupported: z.boolean().optional().default(false),
          policyAcknowledged: z.boolean().refine((v) => v === true, 'Driver duty tracking notice must be acknowledged.'),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Valid ambulanceId and policy acknowledgement are required.' });
          return;
        }

        const [amb] = await db.select().from(ambulances).where(eq(ambulances.id, parsed.data.ambulanceId)).limit(1);
        if (!amb) {
          res.status(404).json({ error: 'Ambulance not found' });
          return;
        }
        if (!canUserAccessAmbulance(req, amb)) {
          res.status(403).json({ error: 'Forbidden: You are not authorised to start tracking for this ambulance.' });
          return;
        }

        // Enforce ambulance-to-driver assignment for field drivers/crew
        let crewMemberId: string | null = null;
        if (['FLEET_DRIVER', 'AMBULANCE_CREW', 'PROVIDER_STAFF'].includes(req.activeRole ?? '')) {
          const linkedCrew = await db
            .select()
            .from(crewMembers)
            .where(and(eq(crewMembers.userId, req.dbUser!.id), eq(crewMembers.ambulanceId, amb.id)))
            .limit(1);
          if (linkedCrew.length === 0 && amb.activeDriverId && amb.activeDriverId !== req.dbUser!.id) {
            res.status(403).json({
              error: 'Forbidden: Another driver is currently assigned to this ambulance. Contact your fleet manager for reassignment.',
            });
            return;
          }
          crewMemberId = linkedCrew[0]?.id ?? null;
        }

        // Close any previous active sessions for this driver or this ambulance
        const now = new Date();
        await db
          .update(driverTrackingSessions)
          .set({ status: 'STOPPED', stoppedAt: now, stopReason: 'SUPERSEDED_BY_NEW_SESSION' })
          .where(
            and(
              eq(driverTrackingSessions.driverUserId, req.dbUser!.id),
              eq(driverTrackingSessions.status, 'ACTIVE'),
            ),
          );

        const intervalSec = getRecommendedReportingIntervalSec(amb.status === 'OFFLINE' ? 'AVAILABLE' : amb.status) || 30;
        const [session] = await db
          .insert(driverTrackingSessions)
          .values({
            ambulanceId: amb.id,
            driverUserId: req.dbUser!.id,
            crewMemberId,
            providerId: amb.providerId,
            ownershipType: amb.ownershipType,
            deviceIdentifier: parsed.data.deviceIdentifier || `web-${crypto.randomBytes(6).toString('hex')}`,
            trackingSource: parsed.data.trackingSource,
            status: 'ACTIVE',
            policyAcknowledged: true,
            consentTimestamp: now,
            reportingIntervalSec: intervalSec,
            backgroundSupported: parsed.data.backgroundSupported,
            startedAt: now,
          })
          .returning();

        await db
          .update(ambulances)
          .set({
            activeDriverId: req.dbUser!.id,
            activeDutySessionId: session.id,
            connectivityStatus: 'ONLINE',
          })
          .where(eq(ambulances.id, amb.id));

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole ?? 'FLEET_DRIVER',
            action: 'DRIVER_TRACKING_SESSION_STARTED',
            targetEntity: 'Ambulance',
            targetId: amb.id,
            result: 'SUCCESS',
            details: { sessionId: session.id, source: parsed.data.trackingSource, policyAcknowledged: true },
          },
          req,
        );

        broadcastEvent('tracking.session_started', {
          sessionId: session.id,
          ambulanceId: amb.id,
          unitCode: amb.unitCode,
          reportingIntervalSec: intervalSec,
        });

        res.status(201).json({ session, reportingIntervalSec: intervalSec });
      } catch (error) {
        console.error('Start tracking session error:', error);
        res.status(500).json({ error: 'Failed to start duty tracking session' });
      }
    },
  );

  app.post(
    '/api/v1/tracking/sessions/stop',
    authenticateUser,
    requireActiveSession,
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          sessionId: z.string().uuid().optional(),
          ambulanceId: z.string().uuid().optional(),
          reason: z.string().max(200).optional().default('DUTY_ENDED'),
        });
        const parsed = schema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid stop request' });
          return;
        }

        const now = new Date();
        const conditions = [eq(driverTrackingSessions.status, 'ACTIVE')];
        if (parsed.data.sessionId) {
          conditions.push(eq(driverTrackingSessions.id, parsed.data.sessionId));
        } else if (parsed.data.ambulanceId) {
          conditions.push(eq(driverTrackingSessions.ambulanceId, parsed.data.ambulanceId));
        } else {
          conditions.push(eq(driverTrackingSessions.driverUserId, req.dbUser!.id));
        }

        const matches = await db.select().from(driverTrackingSessions).where(and(...conditions));
        if (matches.length === 0) {
          res.json({ stopped: 0 });
          return;
        }

        for (const s of matches) {
          const isOwner = s.driverUserId === req.dbUser!.id;
          const isSupervisor = ['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'FLEET_MANAGER', 'AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER'].includes(req.activeRole ?? '');
          if (!isOwner && !isSupervisor) {
            res.status(403).json({ error: 'Forbidden: Cannot stop another driver session.' });
            return;
          }
          await db
            .update(driverTrackingSessions)
            .set({ status: 'STOPPED', stoppedAt: now, stopReason: parsed.data.reason })
            .where(eq(driverTrackingSessions.id, s.id));
          await db
            .update(ambulances)
            .set({ activeDutySessionId: null })
            .where(and(eq(ambulances.id, s.ambulanceId), eq(ambulances.activeDutySessionId, s.id)));
          broadcastEvent('tracking.session_stopped', {
            sessionId: s.id,
            ambulanceId: s.ambulanceId,
            reason: parsed.data.reason,
          });
        }

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole ?? 'FLEET_DRIVER',
            action: 'DRIVER_TRACKING_SESSION_STOPPED',
            targetEntity: 'DriverTrackingSession',
            targetId: matches[0].id,
            result: 'SUCCESS',
            details: { reason: parsed.data.reason },
          },
          req,
        );

        res.json({ stopped: matches.length });
      } catch (error) {
        console.error('Stop tracking session error:', error);
        res.status(500).json({ error: 'Failed to stop duty tracking session' });
      }
    },
  );

  // 3. Driver Smartphone GPS Submission (Enforces active duty session + assignment + rate limit + anti-spoofing)
  app.post(
    '/api/v1/tracking/driver/location',
    authenticateUser,
    requireActiveSession,
    requireRole(
      'FLEET_DRIVER',
      'AMBULANCE_CREW',
      'FLEET_MANAGER',
      'AMBULANCE_PROVIDER_OWNER',
      'PROVIDER_MANAGER',
      'PROVIDER_STAFF',
      'OPERATIONS_MANAGER',
      'SUPER_ADMIN',
    ),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          ambulanceId: z.string().uuid(),
          dutySessionId: z.string().uuid().optional(),
          assignmentId: z.string().uuid().optional().nullable(),
          lat: z.number().min(-90).max(90),
          lng: z.number().min(-180).max(180),
          accuracyMeters: z.number().min(0).max(10000).optional().default(15),
          speedKmh: z.number().min(0).max(250).optional().default(0),
          heading: z.number().min(0).max(360).optional().default(0),
          recordedAt: z.string().optional(),
          trackingSource: z.enum(['DRIVER_PHONE_GPS', 'ANDROID_BACKGROUND', 'MANUAL_FALLBACK']).optional().default('DRIVER_PHONE_GPS'),
          isBuffered: z.boolean().optional().default(false),
          networkStatus: z.string().max(30).optional().default('ONLINE'),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid GPS reading payload', details: parsed.error.flatten() });
          return;
        }

        if (!checkTrackingRateLimit(`drv:${req.dbUser!.id}:${parsed.data.ambulanceId}`, 30, 60000)) {
          res.status(429).json({ error: 'Location update rate limit exceeded. Wait before sending again.' });
          return;
        }

        const [amb] = await db.select().from(ambulances).where(eq(ambulances.id, parsed.data.ambulanceId)).limit(1);
        if (!amb) {
          res.status(404).json({ error: 'Ambulance not found' });
          return;
        }
        if (!canUserAccessAmbulance(req, amb)) {
          res.status(403).json({ error: 'Forbidden: Ambulance outside your organisation or assignment.' });
          return;
        }

        // Enforce active duty session (off-duty operational tracking is blocked!)
        let activeSession: typeof driverTrackingSessions.$inferSelect | undefined;
        if (parsed.data.dutySessionId) {
          const [s] = await db
            .select()
            .from(driverTrackingSessions)
            .where(eq(driverTrackingSessions.id, parsed.data.dutySessionId))
            .limit(1);
          if (!s || s.status !== 'ACTIVE' || s.ambulanceId !== amb.id) {
            res.status(403).json({ error: 'Off-duty or invalid tracking session. Start a duty session first.' });
            return;
          }
          if (s.driverUserId !== req.dbUser!.id && !['SUPER_ADMIN', 'FLEET_MANAGER', 'AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER'].includes(req.activeRole ?? '')) {
            res.status(403).json({ error: 'Forbidden: Duty session belongs to another driver.' });
            return;
          }
          activeSession = s;
        } else {
          const [s] = await db
            .select()
            .from(driverTrackingSessions)
            .where(
              and(
                eq(driverTrackingSessions.ambulanceId, amb.id),
                eq(driverTrackingSessions.driverUserId, req.dbUser!.id),
                eq(driverTrackingSessions.status, 'ACTIVE'),
              ),
            )
            .limit(1);
          if (!s) {
            res.status(403).json({
              error: 'No active duty tracking session. Start your duty session and acknowledge the tracking notice first.',
            });
            return;
          }
          activeSession = s;
        }

        const recordedAt = parsed.data.recordedAt ? new Date(parsed.data.recordedAt) : new Date();
        const result = await applyReconciledUpdate({
          ambulance: amb,
          source: parsed.data.trackingSource,
          lat: parsed.data.lat,
          lng: parsed.data.lng,
          accuracyMeters: parsed.data.accuracyMeters,
          speedKmh: parsed.data.speedKmh,
          heading: parsed.data.heading,
          recordedAt,
          driverId: activeSession.driverUserId,
          dutySessionId: activeSession.id,
          assignmentId: parsed.data.assignmentId ?? null,
          isBuffered: parsed.data.isBuffered,
          broadcastEvent,
        });

        if (!result.accepted) {
          res.status(400).json({ error: 'GPS reading rejected', reason: result.rejectedReason });
          return;
        }

        await db
          .update(driverTrackingSessions)
          .set({
            lastHeartbeatAt: new Date(),
            networkStatus: parsed.data.networkStatus,
            reportingIntervalSec: getRecommendedReportingIntervalSec(amb.status) || 30,
            ...(!result.bufferedOnly
              ? { lastLat: parsed.data.lat, lastLng: parsed.data.lng, lastAccuracyMeters: parsed.data.accuracyMeters }
              : {}),
          })
          .where(eq(driverTrackingSessions.id, activeSession.id));

        res.json({
          accepted: true,
          bufferedHistoryOnly: result.bufferedOnly,
          recommendedIntervalSec: getRecommendedReportingIntervalSec(amb.status) || 30,
          reconciled: result.reconciled ?? null,
        });
      } catch (error) {
        console.error('Driver GPS ingest error:', error);
        res.status(500).json({ error: 'Failed to process driver location update' });
      }
    },
  );

  // 4. Register / List Dedicated Vehicle GPS Hardware Devices
  app.get(
    '/api/v1/tracking/devices',
    authenticateUser,
    requireActiveSession,
    requireRole(...ALL_TRACKING_VIEW_ROLES),
    async (req: AuthRequest, res: Response) => {
      const role = req.activeRole ?? '';
      let devices = await db.select().from(gpsDevices).orderBy(desc(gpsDevices.createdAt));
      if (['AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'PROVIDER_STAFF'].includes(role)) {
        devices = devices.filter((d) => d.providerId === req.activeOrganisationId);
      } else if (role === 'FLEET_MANAGER') {
        devices = devices.filter((d) => d.ownershipType === 'COMPANY_OWNED');
      }
      // Never leak secret hashes
      const safe = devices.map(({ deviceSecretHash: _h, ...rest }) => rest);
      res.json({ devices: safe });
    },
  );

  app.post(
    '/api/v1/tracking/devices',
    authenticateUser,
    requireActiveSession,
    requireRole(...MANAGE_DEVICES_ROLES),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          deviceRef: z.string().min(3).max(80),
          imei: z.string().max(30).optional().default(''),
          ambulanceId: z.string().uuid(),
          providerKey: z.enum(['GENERIC_WEBHOOK', 'TRACCAR_HTTP', 'TELTONIKA_GATEWAY', 'QUECLINK_API']).default('GENERIC_WEBHOOK'),
          simStatus: z.enum(['ACTIVE', 'LOW_DATA', 'INACTIVE', 'UNKNOWN']).optional().default('ACTIVE'),
          installationStatus: z.enum(['PENDING_INSTALL', 'INSTALLED', 'REMOVED', 'FAULTY']).optional().default('INSTALLED'),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid GPS device payload', details: parsed.error.flatten() });
          return;
        }

        const [amb] = await db.select().from(ambulances).where(eq(ambulances.id, parsed.data.ambulanceId)).limit(1);
        if (!amb) {
          res.status(404).json({ error: 'Ambulance not found' });
          return;
        }
        if (!canUserAccessAmbulance(req, amb)) {
          res.status(403).json({ error: 'Forbidden: Cannot register tracker for an ambulance outside your organisation.' });
          return;
        }

        const [intProv] = await db
          .select()
          .from(gpsDeviceProviders)
          .where(eq(gpsDeviceProviders.providerKey, parsed.data.providerKey))
          .limit(1);

        const { rawSecret, secretHash, last4 } = generateDeviceSecret();
        const [created] = await db
          .insert(gpsDevices)
          .values({
            deviceRef: parsed.data.deviceRef.trim(),
            imeiMasked: maskImei(parsed.data.imei),
            ambulanceId: amb.id,
            providerId: amb.providerId,
            ownershipType: amb.ownershipType,
            integrationProviderId: intProv?.id ?? null,
            providerKey: parsed.data.providerKey,
            simStatus: parsed.data.simStatus,
            installationStatus: parsed.data.installationStatus,
            deviceStatus: 'ONLINE',
            deviceSecretHash: secretHash,
            deviceSecretLast4: last4,
          })
          .returning();

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole ?? 'FLEET_MANAGER',
            action: 'GPS_DEVICE_REGISTERED',
            targetEntity: 'GpsDevice',
            targetId: created.id,
            result: 'SUCCESS',
            details: { deviceRef: created.deviceRef, ambulanceId: amb.id, providerKey: created.providerKey },
          },
          req,
        );

        const { deviceSecretHash: _h, ...safe } = created;
        res.status(201).json({
          device: safe,
          // Shown ONCE at creation for configuring tracker gateway HMAC/token auth
          deviceSecret: rawSecret,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('unique')) {
          res.status(409).json({ error: 'A GPS device with this deviceRef already exists.' });
          return;
        }
        console.error('Register GPS device error:', err);
        res.status(500).json({ error: 'Failed to register GPS device' });
      }
    },
  );

  // 5. Dedicated Vehicle GPS Hardware Webhook (Signature / Device Token Verified, Idempotent, Adapter-Normalized)
  app.post('/api/v1/tracking/device/webhook', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const providerKey = String(req.headers['x-gps-provider'] ?? body.providerKey ?? 'GENERIC_WEBHOOK').toUpperCase();
      const adapter = GPS_ADAPTER_REGISTRY[providerKey] ?? GPS_ADAPTER_REGISTRY.GENERIC_WEBHOOK;

      const normalized = adapter.normalize(body);
      if (!normalized || !normalized.deviceRef) {
        res.status(400).json({ error: 'Invalid tracker payload or missing deviceRef.' });
        return;
      }

      const [device] = await db
        .select()
        .from(gpsDevices)
        .where(eq(gpsDevices.deviceRef, normalized.deviceRef))
        .limit(1);

      const idempotencyKey = `${adapter.providerKey}:${normalized.deviceRef}:${normalized.eventId ?? crypto.createHash('sha256').update(`${normalized.lat.toFixed(5)}:${normalized.lng.toFixed(5)}:${normalized.recordedAt.toISOString()}`).digest('hex').slice(0, 20)}`;

      if (!device || device.deviceStatus === 'DISABLED') {
        await db
          .insert(trackingWebhookEvents)
          .values({
            idempotencyKey: `rej:${idempotencyKey}:${crypto.randomBytes(3).toString('hex')}`,
            providerKey: adapter.providerKey,
            deviceRef: normalized.deviceRef,
            signatureVerified: false,
            processingStatus: 'REJECTED',
            rejectionReason: !device ? 'UNREGISTERED_DEVICE' : 'DEVICE_DISABLED',
            payloadJson: { lat: normalized.lat, lng: normalized.lng },
          })
          .onConflictDoNothing();
        res.status(401).json({ error: 'Unauthorized: Unregistered or disabled GPS tracking device.' });
        return;
      }

      // Verify webhook authentication: either per-device bearer token, global GPS_WEBHOOK_SECRET HMAC, or per-device signature
      const rawBody = JSON.stringify(req.body ?? {});
      const authHeader = String(req.headers['authorization'] ?? '');
      const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
      const deviceTokenHeader = String(req.headers['x-device-token'] ?? req.headers['x-api-key'] ?? '').trim();
      const sigHeader = String(
        req.headers[adapter.signatureHeader] ??
          req.headers['x-gps-signature'] ??
          req.headers['x-webhook-signature'] ??
          '',
      ).trim();

      const globalSecret = process.env['GPS_WEBHOOK_SECRET']?.trim();
      let verified = false;
      if (bearerToken && timingSafeEqualStr(hashDeviceSecret(bearerToken), device.deviceSecretHash)) {
        verified = true;
      } else if (deviceTokenHeader && timingSafeEqualStr(hashDeviceSecret(deviceTokenHeader), device.deviceSecretHash)) {
        verified = true;
      } else if (globalSecret && sigHeader && verifyWebhookHmac(rawBody, sigHeader, globalSecret)) {
        verified = true;
      }

      if (!verified) {
        await db
          .insert(trackingWebhookEvents)
          .values({
            idempotencyKey: `unauth:${idempotencyKey}:${crypto.randomBytes(3).toString('hex')}`,
            providerKey: adapter.providerKey,
            deviceRef: device.deviceRef,
            ambulanceId: device.ambulanceId,
            signatureVerified: false,
            processingStatus: 'REJECTED',
            rejectionReason: 'INVALID_DEVICE_AUTH_OR_SIGNATURE',
            payloadJson: { lat: normalized.lat, lng: normalized.lng },
          })
          .onConflictDoNothing();
        res.status(401).json({ error: 'Unauthorized: Invalid GPS device token or HMAC signature.' });
        return;
      }

      // Deduplicate webhook retries
      const dup = await db
        .select()
        .from(trackingWebhookEvents)
        .where(eq(trackingWebhookEvents.idempotencyKey, idempotencyKey))
        .limit(1);
      if (dup.length > 0) {
        res.json({ accepted: true, deduplicated: true });
        return;
      }

      if (!checkTrackingRateLimit(`dev:${device.id}`, 60, 60000)) {
        res.status(429).json({ error: 'Device rate limit exceeded.' });
        return;
      }

      const [amb] = await db.select().from(ambulances).where(eq(ambulances.id, device.ambulanceId)).limit(1);
      if (!amb) {
        res.status(404).json({ error: 'Linked ambulance no longer exists.' });
        return;
      }

      const result = await applyReconciledUpdate({
        ambulance: amb,
        source: 'VEHICLE_GPS',
        lat: normalized.lat,
        lng: normalized.lng,
        accuracyMeters: normalized.accuracyMeters,
        speedKmh: normalized.speedKmh,
        heading: normalized.heading,
        recordedAt: normalized.recordedAt,
        deviceId: device.id,
        isBuffered: normalized.isBuffered,
        broadcastEvent,
      });

      await db.insert(trackingWebhookEvents).values({
        idempotencyKey,
        providerKey: adapter.providerKey,
        deviceRef: device.deviceRef,
        ambulanceId: amb.id,
        signatureVerified: true,
        processingStatus: result.accepted ? 'ACCEPTED' : 'REJECTED',
        rejectionReason: result.rejectedReason ?? '',
        payloadJson: {
          lat: normalized.lat,
          lng: normalized.lng,
          speedKmh: normalized.speedKmh,
          accuracyMeters: normalized.accuracyMeters,
          isBuffered: Boolean(normalized.isBuffered),
        },
      });

      if (result.accepted) {
        const now = new Date();
        await db
          .update(gpsDevices)
          .set({
            deviceStatus: 'ONLINE',
            lastReportAt: now,
            lastLat: normalized.lat,
            lastLng: normalized.lng,
            updatedAt: now,
          })
          .where(eq(gpsDevices.id, device.id));

        if (
          normalized.batteryPct !== undefined ||
          normalized.signalStrength !== undefined ||
          normalized.satelliteCount !== undefined
        ) {
          await db.insert(trackingDeviceHealth).values({
            deviceId: device.id,
            ambulanceId: amb.id,
            batteryPct: normalized.batteryPct ?? null,
            signalStrength: normalized.signalStrength ?? null,
            satelliteCount: normalized.satelliteCount ?? null,
            onlineStatus: 'ONLINE',
          });
        }
      }

      if (!result.accepted) {
        res.status(400).json({ error: 'GPS packet rejected', reason: result.rejectedReason });
        return;
      }

      res.status(200).json({
        accepted: true,
        bufferedHistoryOnly: result.bufferedOnly,
        ambulanceId: amb.id,
        unitCode: amb.unitCode,
        reconciled: result.reconciled ?? null,
      });
    } catch (error) {
      console.error('Device webhook error:', error);
      res.status(500).json({ error: 'Failed to process GPS device webhook' });
    }
  });

  // 6. Hybrid Ambulance Location List (with optional PostGIS radius query)
  app.get(
    '/api/v1/tracking/ambulances',
    authenticateUser,
    requireActiveSession,
    requireRole(...ALL_TRACKING_VIEW_ROLES),
    async (req: AuthRequest, res: Response) => {
      try {
        const role = req.activeRole ?? '';
        const nearLat = req.query.lat !== undefined ? Number(req.query.lat) : null;
        const nearLng = req.query.lng !== undefined ? Number(req.query.lng) : null;
        const radiusKm = req.query.radiusKm !== undefined ? Number(req.query.radiusKm) : null;

        let allAmbs = await db.select().from(ambulances).orderBy(ambulances.unitCode);
        if (['AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'PROVIDER_STAFF'].includes(role)) {
          allAmbs = allAmbs.filter((a) => a.providerId === req.activeOrganisationId);
        } else if (['FLEET_MANAGER', 'FLEET_DRIVER', 'AMBULANCE_CREW'].includes(role) && req.activeOrganisationType !== 'PROVIDER') {
          allAmbs = allAmbs.filter((a) => a.ownershipType === 'COMPANY_OWNED');
        }

        const [locs, devs, activeSessions, activeEms, hosps, allCrew, provs] = await Promise.all([
          db.select().from(ambulanceLocations),
          db.select({ id: gpsDevices.id, ambulanceId: gpsDevices.ambulanceId, deviceRef: gpsDevices.deviceRef, deviceStatus: gpsDevices.deviceStatus, lastReportAt: gpsDevices.lastReportAt }).from(gpsDevices),
          db.select().from(driverTrackingSessions).where(eq(driverTrackingSessions.status, 'ACTIVE')),
          db.select().from(emergencyRequests),
          db.select({ id: hospitals.id, name: hospitals.name }).from(hospitals),
          db.select().from(crewMembers),
          db.select({ id: providers.id, businessName: providers.businessName }).from(providers),
        ]);

        const locMap = new Map(locs.map((l) => [l.ambulanceId, l]));
        const devMap = new Map(devs.map((d) => [d.ambulanceId, d]));
        const sessMap = new Map(activeSessions.map((s) => [s.ambulanceId, s]));
        const hospMap = new Map(hosps.map((h) => [h.id, h.name]));
        const provMap = new Map(provs.map((p) => [p.id, p.businessName]));

        // Optional PostGIS geography distance calculation
        let pgDistMap = new Map<string, number>();
        if (
          nearLat !== null &&
          nearLng !== null &&
          Number.isFinite(nearLat) &&
          Number.isFinite(nearLng)
        ) {
          const rows = await db.execute(sql`
            SELECT id, ROUND(ST_Distance(
              ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography,
              ST_SetSRID(ST_MakePoint(${nearLng}, ${nearLat}), 4326)::geography
            )) AS distance_meters
            FROM ambulances
          `);
          for (const r of (rows.rows ?? []) as Array<{ id: string; distance_meters: number }>) {
            pgDistMap.set(r.id, Number(r.distance_meters));
          }
        }

        const now = Date.now();
        let items = allAmbs.map((amb) => {
          const loc = locMap.get(amb.id);
          const dev = devMap.get(amb.id);
          const sess = sessMap.get(amb.id);
          const crew = allCrew.filter((c) => c.ambulanceId === amb.id);
          const driverCrew = crew.find((c) => c.roleType === 'DRIVER');
          const em = activeEms.find(
            (e) =>
              e.assignedAmbulanceId === amb.id &&
              !['COMPLETED', 'CLOSED', 'CANCELLED', 'HANDED_OVER'].includes(e.status),
          );

          const lastAt = loc?.recordedAt ? new Date(loc.recordedAt) : new Date(amb.gpsUpdatedAt);
          const ageSec = Math.max(0, Math.round((now - lastAt.getTime()) / 1000));
          const isStale = ageSec > 120;
          const isOffline = ageSec > 600 || amb.connectivityStatus === 'OFFLINE';

          return {
            ...amb,
            gpsAgeMinutes: Math.round(ageSec / 60),
            gpsAgeSeconds: ageSec,
            isGpsStale: isStale,
            selectedSource: loc?.selectedSource ?? amb.gpsSource,
            locationConfidence: loc?.hasDiscrepancy
              ? 'CONFLICTING'
              : isOffline
                ? 'OFFLINE'
                : isStale
                  ? 'STALE'
                  : (loc?.confidence ?? amb.locationConfidence),
            currentAccuracyMeters: loc?.accuracyMeters ?? amb.currentAccuracyMeters,
            currentSpeedKmh: loc?.speedKmh ?? amb.currentSpeedKmh,
            trackingDiscrepancyActive: Boolean(loc?.hasDiscrepancy || amb.trackingDiscrepancyActive),
            discrepancyMeters: loc?.discrepancyMeters ?? null,
            recommendedIntervalSec: getRecommendedReportingIntervalSec(amb.status),
            vehicleGpsPresent: Boolean(dev),
            vehicleDeviceStatus: dev?.deviceStatus ?? null,
            activeSessionId: sess?.id ?? null,
            activeSessionSource: sess?.trackingSource ?? null,
            providerName: amb.providerId ? (provMap.get(amb.providerId) ?? 'Partner Provider') : 'RapidAmbulance Fleet',
            driverName: driverCrew?.fullName ?? null,
            crewReadyCount: crew.filter((c) => c.dutyStatus === 'ON_DUTY').length,
            crewSummary: crew.map((c) => `${c.fullName} (${c.roleType})`).join(', '),
            currentAssignmentRef: em?.referenceCode ?? null,
            destinationName: em?.targetHospitalId ? (hospMap.get(em.targetHospitalId) ?? null) : null,
            etaMinutes: em?.etaMinutes ?? null,
            distanceMeters: pgDistMap.get(amb.id) ?? null,
          };
        });

        if (radiusKm !== null && Number.isFinite(radiusKm) && pgDistMap.size > 0) {
          items = items
            .filter((i) => i.distanceMeters !== null && i.distanceMeters <= radiusKm * 1000)
            .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
        }

        res.json({ ambulances: items, postgisEnabled: true });
      } catch (error) {
        console.error('Tracking list error:', error);
        res.status(500).json({ error: 'Failed to load hybrid ambulance tracking list' });
      }
    },
  );

  // 7. Single Ambulance Reconciled Location + Both Raw Sources
  app.get(
    '/api/v1/tracking/ambulances/:id/location',
    authenticateUser,
    requireActiveSession,
    requireRole(...ALL_TRACKING_VIEW_ROLES),
    async (req: AuthRequest, res: Response) => {
      const [amb] = await db.select().from(ambulances).where(eq(ambulances.id, req.params.id)).limit(1);
      if (!amb) {
        res.status(404).json({ error: 'Ambulance not found' });
        return;
      }
      if (!canUserAccessAmbulance(req, amb)) {
        res.status(403).json({ error: 'Forbidden: Ambulance outside your organisation.' });
        return;
      }
      const [loc] = await db.select().from(ambulanceLocations).where(eq(ambulanceLocations.ambulanceId, amb.id)).limit(1);
      const discrepancies = await db
        .select()
        .from(locationDiscrepancies)
        .where(and(eq(locationDiscrepancies.ambulanceId, amb.id), eq(locationDiscrepancies.status, 'OPEN')))
        .orderBy(desc(locationDiscrepancies.detectedAt));
      res.json({ ambulance: amb, location: loc ?? null, openDiscrepancies: discrepancies });
    },
  );

  // 8. Audited Location History (Strictly Authenticated & Scoped; Never Public)
  app.get(
    '/api/v1/tracking/ambulances/:id/history',
    authenticateUser,
    requireActiveSession,
    requireRole(...ALL_TRACKING_VIEW_ROLES),
    async (req: AuthRequest, res: Response) => {
      const [amb] = await db.select().from(ambulances).where(eq(ambulances.id, req.params.id)).limit(1);
      if (!amb) {
        res.status(404).json({ error: 'Ambulance not found' });
        return;
      }
      if (!canUserAccessAmbulance(req, amb)) {
        res.status(403).json({ error: 'Forbidden: Cannot access another organisation vehicle history.' });
        return;
      }

      const limit = Math.min(Math.max(Number(req.query.limit ?? 100), 1), 500);
      const history = await db
        .select()
        .from(gpsLocationHistory)
        .where(eq(gpsLocationHistory.ambulanceId, amb.id))
        .orderBy(desc(gpsLocationHistory.recordedAt))
        .limit(limit);

      await recordSecurityAudit(
        {
          userId: req.dbUser!.id,
          actorEmail: req.dbUser!.email,
          actorRole: req.activeRole ?? 'USER',
          action: 'LOCATION_HISTORY_ACCESSED',
          targetEntity: 'Ambulance',
          targetId: amb.id,
          result: 'SUCCESS',
          details: { recordsReturned: history.length },
        },
        req,
      );

      res.json({ ambulanceId: amb.id, unitCode: amb.unitCode, history });
    },
  );

  // 9. Tracking System Health, Discrepancies & Device Diagnostics
  app.get(
    '/api/v1/tracking/health',
    authenticateUser,
    requireActiveSession,
    requireRole(...ALL_TRACKING_VIEW_ROLES),
    async (req: AuthRequest, res: Response) => {
      const role = req.activeRole ?? '';
      let ambList = await db.select().from(ambulances);
      if (['AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'PROVIDER_STAFF'].includes(role)) {
        ambList = ambList.filter((a) => a.providerId === req.activeOrganisationId);
      } else if (['FLEET_MANAGER', 'FLEET_DRIVER', 'AMBULANCE_CREW'].includes(role) && req.activeOrganisationType !== 'PROVIDER') {
        ambList = ambList.filter((a) => a.ownershipType === 'COMPANY_OWNED');
      }
      const allowedAmbIds = new Set(ambList.map((a) => a.id));

      const since1h = new Date(Date.now() - 3600000);
      const [devices, sessions, discrepancies, recentWebhooks] = await Promise.all([
        db.select({ id: gpsDevices.id, deviceRef: gpsDevices.deviceRef, ambulanceId: gpsDevices.ambulanceId, providerKey: gpsDevices.providerKey, simStatus: gpsDevices.simStatus, deviceStatus: gpsDevices.deviceStatus, lastReportAt: gpsDevices.lastReportAt }).from(gpsDevices),
        db.select().from(driverTrackingSessions).where(eq(driverTrackingSessions.status, 'ACTIVE')),
        db.select().from(locationDiscrepancies).where(eq(locationDiscrepancies.status, 'OPEN')).orderBy(desc(locationDiscrepancies.detectedAt)),
        db.select().from(trackingWebhookEvents).where(gte(trackingWebhookEvents.receivedAt, since1h)).orderBy(desc(trackingWebhookEvents.receivedAt)).limit(30),
      ]);

      const scopedDevices = devices.filter((d) => allowedAmbIds.has(d.ambulanceId));
      const scopedSessions = sessions.filter((s) => allowedAmbIds.has(s.ambulanceId));
      const scopedDiscrepancies = discrepancies.filter((d) => allowedAmbIds.has(d.ambulanceId));

      const now = Date.now();
      let liveCount = 0;
      let staleCount = 0;
      let offlineCount = 0;
      for (const a of ambList) {
        const ageSec = (now - new Date(a.gpsUpdatedAt).getTime()) / 1000;
        if (ageSec <= 120 && a.connectivityStatus !== 'OFFLINE') liveCount++;
        else if (ageSec <= 600) staleCount++;
        else offlineCount++;
      }

      res.json({
        postgisActive: true,
        retentionDays: Number(process.env['GPS_RETENTION_DAYS'] || 90),
        globalWebhookSecretConfigured: Boolean(process.env['GPS_WEBHOOK_SECRET']?.trim()),
        summary: {
          totalAmbulances: ambList.length,
          liveAmbulances: liveCount,
          staleAmbulances: staleCount,
          offlineAmbulances: offlineCount,
          registeredDevices: scopedDevices.length,
          activeDutySessions: scopedSessions.length,
          openDiscrepancies: scopedDiscrepancies.length,
          recentWebhookEvents1h: recentWebhooks.length,
        },
        devices: scopedDevices,
        activeSessions: scopedSessions.map((s) => ({
          id: s.id,
          ambulanceId: s.ambulanceId,
          trackingSource: s.trackingSource,
          reportingIntervalSec: s.reportingIntervalSec,
          networkStatus: s.networkStatus,
          lastHeartbeatAt: s.lastHeartbeatAt,
          startedAt: s.startedAt,
        })),
        openDiscrepancies: scopedDiscrepancies,
      });
    },
  );

  // 10. Resolve a location discrepancy (Dispatcher / Supervisor / Fleet Manager / Admin)
  app.patch(
    '/api/v1/tracking/discrepancies/:id/resolve',
    authenticateUser,
    requireActiveSession,
    requireRole('DISPATCHER', 'DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER', 'FLEET_MANAGER', 'SUPER_ADMIN'),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        status: z.enum(['ACKNOWLEDGED', 'RESOLVED']).default('RESOLVED'),
        notes: z.string().max(400).optional().default('Verified with crew'),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid resolve payload' });
        return;
      }

      const [updated] = await db
        .update(locationDiscrepancies)
        .set({
          status: parsed.data.status,
          notes: parsed.data.notes,
          resolvedAt: parsed.data.status === 'RESOLVED' ? new Date() : null,
          resolvedBy: req.dbUser!.fullName,
        })
        .where(eq(locationDiscrepancies.id, req.params.id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Discrepancy record not found' });
        return;
      }

      // Check if any other open discrepancy remains on this ambulance
      const remaining = await db
        .select()
        .from(locationDiscrepancies)
        .where(and(eq(locationDiscrepancies.ambulanceId, updated.ambulanceId), eq(locationDiscrepancies.status, 'OPEN')));
      if (remaining.length === 0) {
        await db
          .update(ambulances)
          .set({ trackingDiscrepancyActive: false })
          .where(eq(ambulances.id, updated.ambulanceId));
        await db
          .update(ambulanceLocations)
          .set({ hasDiscrepancy: false, discrepancyMeters: null })
          .where(eq(ambulanceLocations.ambulanceId, updated.ambulanceId));
      }

      res.json({ discrepancy: updated });
    },
  );
}
