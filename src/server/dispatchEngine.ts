export const EMERGENCY_STATES = [
  'NEW_REQUEST',
  'TRIAGED',
  'AWAITING_ASSIGNMENT',
  'ASSIGNED',
  'CREW_ACCEPTED',
  'EN_ROUTE_TO_PATIENT',
  'ARRIVED_AT_SCENE',
  'PATIENT_ONBOARD',
  'EN_ROUTE_TO_HOSPITAL',
  'ARRIVED_AT_HOSPITAL',
  'HANDOVER_COMPLETED',
  'CLOSED',
] as const;

export const EXCEPTION_STATES = [
  'CANCELLED',
  'DUPLICATE',
  'FALSE_ALARM',
  'FAILED_ASSIGNMENT',
  'UNABLE_TO_LOCATE_PATIENT',
  'ESCALATED',
] as const;

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  NEW_REQUEST: ['TRIAGED', 'AWAITING_ASSIGNMENT', 'ASSIGNED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM', 'ESCALATED'],
  TRIAGED: ['AWAITING_ASSIGNMENT', 'ASSIGNED', 'CANCELLED', 'ESCALATED'],
  AWAITING_ASSIGNMENT: ['ASSIGNED', 'FAILED_ASSIGNMENT', 'CANCELLED', 'ESCALATED'],
  ASSIGNED: ['CREW_ACCEPTED', 'AWAITING_ASSIGNMENT', 'ASSIGNED', 'CANCELLED', 'ESCALATED'],
  CREW_ACCEPTED: ['EN_ROUTE_TO_PATIENT', 'AWAITING_ASSIGNMENT', 'ASSIGNED', 'CANCELLED', 'ESCALATED'],
  EN_ROUTE_TO_PATIENT: ['ARRIVED_AT_SCENE', 'UNABLE_TO_LOCATE_PATIENT', 'CANCELLED', 'ESCALATED'],
  ARRIVED_AT_SCENE: ['PATIENT_ONBOARD', 'UNABLE_TO_LOCATE_PATIENT', 'HANDOVER_COMPLETED', 'CANCELLED', 'ESCALATED'],
  PATIENT_ONBOARD: ['EN_ROUTE_TO_HOSPITAL', 'ARRIVED_AT_HOSPITAL', 'ESCALATED'],
  EN_ROUTE_TO_HOSPITAL: ['ARRIVED_AT_HOSPITAL', 'ESCALATED'],
  ARRIVED_AT_HOSPITAL: ['HANDOVER_COMPLETED', 'CLOSED'],
  HANDOVER_COMPLETED: ['CLOSED'],
  ESCALATED: ['AWAITING_ASSIGNMENT', 'ASSIGNED', 'CREW_ACCEPTED', 'CANCELLED', 'CLOSED'],
  FAILED_ASSIGNMENT: ['AWAITING_ASSIGNMENT', 'ASSIGNED', 'ESCALATED', 'CANCELLED'],
  UNABLE_TO_LOCATE_PATIENT: ['EN_ROUTE_TO_PATIENT', 'CANCELLED', 'CLOSED', 'ESCALATED'],
  CANCELLED: [],
  DUPLICATE: [],
  FALSE_ALARM: [],
  CLOSED: [],
};

export function canTransitionEmergencyStatus(fromStatus: string, toStatus: string): boolean {
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  if (!allowed) return false;
  return allowed.includes(toStatus);
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function estimateLagosEtaMinutes(distanceKm: number): number {
  // Realistic urban Lagos emergency travel speed (~26 km/h average with siren priority)
  return Math.max(3, Math.round((distanceKm / 26) * 60));
}

export interface RankingWeights {
  etaWeight: number;
  clinicalSuitabilityWeight: number;
  crewReadinessWeight: number;
  equipmentReadinessWeight: number;
  providerReliabilityWeight: number;
}

export const DEFAULT_RANKING_WEIGHTS: RankingWeights = {
  etaWeight: 40,
  clinicalSuitabilityWeight: 25,
  crewReadinessWeight: 15,
  equipmentReadinessWeight: 10,
  providerReliabilityWeight: 10,
};

export interface AmbulanceMatchCandidate {
  ambulanceId: string;
  unitCode: string;
  category: string;
  ownershipType: string;
  providerName: string;
  baseLocation: string;
  distanceKm: number;
  etaMinutes: number;
  gpsAgeMinutes: number;
  isGpsStale: boolean;
  totalScore: number;
  reasonSummary: string;
  breakdown: {
    etaScore: number;
    clinicalScore: number;
    crewScore: number;
    equipmentScore: number;
    reliabilityScore: number;
  };
}

export interface ExcludedAmbulanceReason {
  ambulanceId: string;
  unitCode: string;
  category: string;
  status: string;
  reasons: string[];
}

export interface MatchCandidateInput {
  id: string;
  unitCode: string;
  category: string;
  ownershipType: string;
  status: string;
  baseLocation: string;
  lat: number;
  lng: number;
  gpsUpdatedAt?: Date | string;
  connectivityStatus?: string;
  equipmentChecklistOk?: boolean;
  providerName: string;
  providerVerified: boolean;
  providerAcceptanceRate: number;
  crewReadyCount: number;
  equipmentSummary: string;
}

export interface MatchingResult {
  candidates: AmbulanceMatchCandidate[];
  excludedUnits: ExcludedAmbulanceReason[];
  weightsUsed: RankingWeights;
}

export function evaluateAmbulanceMatching(
  emergency: { lat: number; lng: number; category: string; priority?: string },
  candidateAmbulances: MatchCandidateInput[],
  weights: RankingWeights = DEFAULT_RANKING_WEIGHTS,
  options: { staleGpsThresholdMinutes?: number; excludeStaleGps?: boolean } = {},
): MatchingResult {
  const staleThreshold = options.staleGpsThresholdMinutes ?? 5;
  const excludeStaleGps = options.excludeStaleGps ?? false;

  const catLower = emergency.category.toLowerCase();
  const needsAls =
    catLower.includes('cardiac') ||
    catLower.includes('stroke') ||
    catLower.includes('unconscious') ||
    catLower.includes('breathing') ||
    catLower.includes('road accident') ||
    catLower.includes('serious injury') ||
    emergency.priority === 'CRITICAL';
  const needsMaternity = catLower.includes('maternity');
  const needsNeonatal = catLower.includes('child') || catLower.includes('neonatal');

  const excludedUnits: ExcludedAmbulanceReason[] = [];
  const eligible: Array<{ amb: MatchCandidateInput; gpsAgeMinutes: number; isGpsStale: boolean }> = [];

  for (const amb of candidateAmbulances) {
    const reasons: string[] = [];
    const updatedMs = amb.gpsUpdatedAt ? new Date(amb.gpsUpdatedAt).getTime() : Date.now();
    const gpsAgeMinutes = Math.max(0, Math.round((Date.now() - updatedMs) / 60_000));
    const isGpsStale = gpsAgeMinutes > staleThreshold;

    if (amb.status !== 'AVAILABLE') {
      reasons.push(`Current status is ${amb.status.replace(/_/g, ' ')}`);
    }
    if (amb.connectivityStatus === 'OFFLINE') {
      reasons.push('Telemetry offline');
    }
    if (excludeStaleGps && isGpsStale) {
      reasons.push(`Stale GPS telemetry (${gpsAgeMinutes} min old)`);
    }
    if (amb.ownershipType !== 'COMPANY_OWNED' && !amb.providerVerified) {
      reasons.push('Provider verification incomplete');
    }
    if (amb.equipmentChecklistOk === false) {
      reasons.push('Pre-shift equipment checklist incomplete');
    }
    if (amb.crewReadyCount <= 0) {
      reasons.push('No active on-duty crew assigned');
    }
    if (needsNeonatal && !['NEONATAL', 'ALS'].includes(amb.category)) {
      reasons.push(`Category ${amb.category} lacks neonatal / ALS life-support equipment`);
    } else if (needsMaternity && !['MATERNITY', 'ALS'].includes(amb.category)) {
      reasons.push(`Category ${amb.category} lacks obstetric / ALS capability`);
    }

    if (reasons.length > 0) {
      excludedUnits.push({
        ambulanceId: amb.id,
        unitCode: amb.unitCode,
        category: amb.category,
        status: amb.status,
        reasons,
      });
    } else {
      eligible.push({ amb, gpsAgeMinutes, isGpsStale });
    }
  }

  const totalWeight =
    weights.etaWeight +
    weights.clinicalSuitabilityWeight +
    weights.crewReadinessWeight +
    weights.equipmentReadinessWeight +
    weights.providerReliabilityWeight || 100;

  const candidates = eligible
    .map(({ amb, gpsAgeMinutes, isGpsStale }) => {
      const distanceKm = Number(haversineKm(emergency.lat, emergency.lng, amb.lat, amb.lng).toFixed(2));
      const etaMinutes = estimateLagosEtaMinutes(distanceKm);

      const etaScore = Math.max(0, Math.min(100, 100 - etaMinutes * 2.2));

      let clinicalScore = 72;
      if (needsMaternity && amb.category === 'MATERNITY') clinicalScore = 100;
      else if (needsMaternity && amb.category === 'ALS') clinicalScore = 92;
      else if (needsNeonatal && amb.category === 'NEONATAL') clinicalScore = 100;
      else if (needsNeonatal && amb.category === 'ALS') clinicalScore = 92;
      else if (needsAls && amb.category === 'ALS') clinicalScore = 100;
      else if (!needsAls && (amb.category === 'BLS' || amb.category === 'ALS')) clinicalScore = 94;

      const crewScore = amb.crewReadyCount >= 2 ? 100 : amb.crewReadyCount === 1 ? 80 : 40;
      const equipmentScore = amb.equipmentChecklistOk === false ? 40 : amb.equipmentSummary.length > 20 ? 96 : 78;
      const reliabilityScore = Math.max(50, Math.min(100, amb.providerAcceptanceRate));

      const weightedSum =
        etaScore * weights.etaWeight +
        clinicalScore * weights.clinicalSuitabilityWeight +
        crewScore * weights.crewReadinessWeight +
        equipmentScore * weights.equipmentReadinessWeight +
        reliabilityScore * weights.providerReliabilityWeight;

      const totalScore = Number((weightedSum / totalWeight).toFixed(1));
      const reasonSummary = `${etaMinutes} min ETA (${distanceKm} km) · ${amb.category} clinical match (${Math.round(clinicalScore)}%) · ${amb.crewReadyCount} crew on duty${isGpsStale ? ' · GPS check advised' : ''}`;

      return {
        ambulanceId: amb.id,
        unitCode: amb.unitCode,
        category: amb.category,
        ownershipType: amb.ownershipType,
        providerName: amb.providerName,
        baseLocation: amb.baseLocation,
        distanceKm,
        etaMinutes,
        gpsAgeMinutes,
        isGpsStale,
        totalScore,
        reasonSummary,
        breakdown: {
          etaScore: Math.round(etaScore),
          clinicalScore: Math.round(clinicalScore),
          crewScore: Math.round(crewScore),
          equipmentScore: Math.round(equipmentScore),
          reliabilityScore: Math.round(reliabilityScore),
        },
      };
    })
    .sort((a, b) => b.totalScore - a.totalScore);

  return { candidates, excludedUnits, weightsUsed: weights };
}

export function rankAmbulancesForEmergency(
  emergency: { lat: number; lng: number; category: string; priority?: string },
  candidateAmbulances: MatchCandidateInput[],
  weights?: RankingWeights,
): AmbulanceMatchCandidate[] {
  return evaluateAmbulanceMatching(emergency, candidateAmbulances, weights).candidates;
}

export function evaluateTriageAssessment(input: {
  category: string;
  consciousness: string;
  breathingStatus: string;
  severeBleeding: boolean;
  seriousInjury: boolean;
  maternityStatus: boolean;
  ageGroup: string;
  reportedSymptoms: string;
}): {
  highRiskFlags: string[];
  recommendedPriority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'STANDARD';
  clinicalAssistanceRecommended: boolean;
} {
  const highRiskFlags: string[] = [];
  const cat = input.category.toLowerCase();
  const sym = input.reportedSymptoms.toLowerCase();

  if (input.consciousness === 'UNCONSCIOUS' || input.consciousness === 'UNRESPONSIVE') {
    highRiskFlags.push('Altered or absent consciousness');
  }
  if (input.breathingStatus === 'ABSENT' || input.breathingStatus === 'SEVERE_DISTRESS') {
    highRiskFlags.push('Severe respiratory compromise');
  }
  if (input.severeBleeding) {
    highRiskFlags.push('Uncontrolled or severe bleeding');
  }
  if (cat.includes('cardiac') || sym.includes('chest pain')) {
    highRiskFlags.push('Suspected acute cardiac presentation');
  }
  if (cat.includes('stroke') || sym.includes('slurred') || sym.includes('weakness')) {
    highRiskFlags.push('Acute neurological / stroke warning signs');
  }
  if (input.maternityStatus || cat.includes('maternity')) {
    highRiskFlags.push('High-acuity obstetric / maternal alert');
  }
  if (input.seriousInjury || cat.includes('road')) {
    highRiskFlags.push('Major trauma / mechanism of injury');
  }
  if (input.ageGroup === 'INFANT' || input.ageGroup === 'ELDERLY') {
    highRiskFlags.push(`Vulnerable age cohort (${input.ageGroup.toLowerCase()})`);
  }

  let recommendedPriority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'STANDARD' = 'MEDIUM';
  if (
    input.consciousness === 'UNCONSCIOUS' ||
    input.consciousness === 'UNRESPONSIVE' ||
    input.breathingStatus === 'ABSENT' ||
    input.breathingStatus === 'SEVERE_DISTRESS' ||
    input.severeBleeding ||
    cat.includes('cardiac') ||
    cat.includes('stroke')
  ) {
    recommendedPriority = 'CRITICAL';
  } else if (input.maternityStatus || input.seriousInjury || highRiskFlags.length >= 2 || cat.includes('burns')) {
    recommendedPriority = 'HIGH';
  } else if (cat.includes('other') && highRiskFlags.length === 0) {
    recommendedPriority = 'STANDARD';
  }

  return {
    highRiskFlags,
    recommendedPriority,
    clinicalAssistanceRecommended: recommendedPriority === 'CRITICAL' || highRiskFlags.length >= 2,
  };
}
