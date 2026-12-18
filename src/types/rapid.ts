export type { PermissionKey, PortalKey, RoleKey } from '../lib/rbac.ts';

export interface TriageAssessmentRecord {
  id: string;
  emergencyId: string;
  reportedSymptoms: string;
  consciousness: string;
  breathingStatus: string;
  severeBleeding: boolean;
  seriousInjury: boolean;
  maternityStatus: boolean;
  ageGroup: string;
  knownMedicalInfo: string;
  specialTransportReq: string;
  highRiskFlagsJson: string[];
  recommendedPriority: string;
  confirmedPriority: string;
  priorityChangeReason: string;
  clinicalAssistanceRequested: boolean;
  assessedBy: string;
  updatedAt: string;
}

export interface EmergencyAssignmentRecord {
  id: string;
  emergencyId: string;
  ambulanceId: string;
  providerId: string | null;
  dispatcherName: string;
  matchScore: number;
  overrideReason: string;
  attemptNumber: number;
  status: string;
  assignedAt: string;
  respondedAt: string | null;
  timedOutAt: string | null;
  timeoutAt: string;
}

export interface HospitalReferralRecord {
  id: string;
  emergencyId: string;
  hospitalId: string;
  ambulanceId: string;
  status: string;
  rejectionReason: string;
  clinicalNotes: string;
  expectedArrivalAt: string | null;
  handoverSummary: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExcludedAmbulanceReason {
  ambulanceId: string;
  unitCode: string;
  category: string;
  status: string;
  reasons: string[];
}

export interface EmergencyRequest {
  id: string;
  referenceCode: string;
  callerName: string;
  callerPhone: string;
  category: string;
  patientCount: number;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'STANDARD' | string;
  addressText: string;
  landmark: string;
  description: string;
  lat: number;
  lng: number;
  status: string;
  assignedAmbulanceId: string | null;
  assignedDispatcherName: string;
  targetHospitalId: string | null;
  paymentCoverage: string;
  state?: string;
  lga?: string;
  territory?: string;
  etaMinutes: number | null;
  escalatedReason: string;
  acknowledgedAt?: string | null;
  arrivedAtSceneAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  triage?: TriageAssessmentRecord | null;
  pendingAssignment?: EmergencyAssignmentRecord | null;
  referrals?: HospitalReferralRecord[];
  recommendations?: AmbulanceMatchCandidate[];
  excludedUnits?: ExcludedAmbulanceReason[];
}

export interface AmbulanceMatchCandidate {
  ambulanceId: string;
  unitCode: string;
  category: string;
  ownershipType: string;
  providerName: string;
  baseLocation: string;
  distanceKm: number;
  etaMinutes: number;
  gpsAgeMinutes?: number;
  isGpsStale?: boolean;
  totalScore: number;
  reasonSummary?: string;
  breakdown: {
    etaScore: number;
    clinicalScore: number;
    crewScore: number;
    equipmentScore: number;
    reliabilityScore: number;
  };
}

export interface AmbulanceCrewSummary {
  id: string;
  fullName: string;
  roleType: string;
  dutyStatus: string;
  qualificationSummary: string;
  certificationExpiresAt: string;
  phone: string;
  verificationStatus: string;
}

export interface AmbulanceRecord {
  id: string;
  unitCode: string;
  ownershipType: 'COMPANY_OWNED' | 'THIRD_PARTY' | string;
  providerId: string | null;
  providerName?: string;
  providerVerified?: boolean;
  registrationNumber: string;
  makeModel: string;
  vehicleYear: number;
  category: string;
  status: string;
  baseLocation: string;
  territory: string;
  lat: number;
  lng: number;
  heading?: number;
  connectivityStatus?: string;
  equipmentChecklistOk?: boolean;
  gpsUpdatedAt: string;
  gpsSource: string;
  equipmentSummary: string;
  roadworthyUntil: string;
  insuranceUntil: string;
  fuelLevelPct: number;
  mileageKm: number;
  crewReadyCount?: number;
  crewMembers?: AmbulanceCrewSummary[];
  gpsAgeMinutes?: number;
  isGpsStale?: boolean;
  readinessAlerts?: string[];
  locationConfidence?: string;
  currentAccuracyMeters?: number;
  currentSpeedKmh?: number;
  lastVehicleGpsAt?: string | null;
  lastPhoneGpsAt?: string | null;
  trackingDiscrepancyActive?: boolean;
  activeDriverId?: string | null;
  activeDutySessionId?: string | null;
  discrepancyMeters?: number | null;
  recommendedIntervalSec?: number;
  selectedSource?: string;
  driverName?: string | null;
  currentAssignmentRef?: string | null;
  destinationName?: string | null;
  etaMinutes?: number | null;
}

export interface HospitalRecord {
  id: string;
  name: string;
  territory: string;
  address: string;
  phone: string;
  emergencyContact: string;
  lat: number;
  lng: number;
  verificationStatus: string;
  receivingStatus: string;
  servicesJson: string[];
  icuBedsAvailable: number;
  icuStatus: string;
  generalBedsAvailable: number;
  generalStatus: string;
  maternityBedsAvailable: number;
  maternityStatus: string;
  neonatalBedsAvailable: number;
  neonatalStatus: string;
  theatreAvailable: boolean;
  capacityUpdatedAt: string;
  distanceKm?: number;
  etaMinutes?: number;
}

export interface FirstResponderRecord {
  id: string;
  fullName: string;
  phone: string;
  territory: string;
  qualification: string;
  licenceRef: string;
  verificationStatus: string;
  availabilityStatus: string;
  lat: number;
  lng: number;
  completedResponses: number;
}

export interface IncidentEventRecord {
  id: string;
  emergencyId: string;
  eventType: string;
  fromStatus: string;
  toStatus: string;
  actorName: string;
  actorRole: string;
  notes: string;
  createdAt: string;
}

export interface EmergencyCommunicationRecord {
  id: string;
  emergencyId: string;
  channel: string;
  recipientType: string;
  recipientName: string;
  recipientContact: string;
  messageBody: string;
  deliveryStatus: string;
  externalProviderRef: string;
  senderName: string;
  senderRole: string;
  createdAt: string;
}

export interface DispatchOverviewKpis {
  activeEmergencies: number;
  awaitingDispatch: number;
  criticalEmergencies: number;
  availableAmbulances: number;
  totalAmbulances: number;
  ambulancesEnRoute: number;
  receivingHospitals: number;
  totalHospitals: number;
  pendingHospitalReferrals: number;
  avgAckMinutes: number | null;
  avgArrivalMinutes: number | null;
  completedToday: number;
  escalatedIncidents: number;
  failedOrTimedOutAssignments: number;
  activeMassCasualtyIncidents: number;
}

export interface StandbyRecommendationRecord {
  id: string;
  territory: string;
  zoneName: string;
  lat: number;
  lng: number;
  recommendedUnits: number;
  demandScore: number;
  rationale: string;
  status: string;
  reviewedBy: string;
  reviewedAt: string | null;
}

export interface DispatcherShiftRecord {
  id: string;
  dispatcherName: string;
  role: string;
  territory: string;
  shiftName: string;
  shiftStart: string;
  shiftEnd: string;
  attendanceStatus: string;
}

export interface DispatcherHandoverRecord {
  id: string;
  outgoingDispatcherName: string;
  incomingDispatcherName: string;
  territory: string;
  unresolvedCount: number;
  pendingAssignmentsCount: number;
  escalatedCount: number;
  pendingReferralsCount: number;
  handoverNotes: string;
  status: string;
  acknowledgedBy: string;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface MassCasualtyPatientRecord {
  id: string;
  incidentId: string;
  tagCode: string;
  triageColor: string;
  ageGroup: string;
  conditionSummary: string;
  assignedAmbulanceId: string | null;
  destinationHospitalId: string | null;
  status: string;
}

export interface MassCasualtyIncidentRecord {
  id: string;
  incidentCode: string;
  title: string;
  location: string;
  territory: string;
  lat: number;
  lng: number;
  estimatedPatients: number;
  stagingArea: string;
  commanderName: string;
  status: string;
  assignedAmbulanceIdsJson: string[];
  participatingHospitalIdsJson: string[];
  assignedResponderIdsJson: string[];
  notes: string;
  createdAt: string;
  patients: MassCasualtyPatientRecord[];
}

export interface ProviderRecord {
  id: string;
  businessName: string;
  cacNumber: string;
  contactPerson: string;
  phone: string;
  email: string;
  officeAddress: string;
  territory: string;
  verificationStatus: string;
  insuranceStatus: string;
  licenceRef: string;
  bankName: string;
  accountNumberMasked: string;
  acceptanceRate: number;
  rating: number;
  totalEarningsNgn: string;
}

export const EMERGENCY_CATEGORIES = [
  'Road accident',
  'Serious injury',
  'Breathing difficulty',
  'Cardiac emergency',
  'Stroke symptoms',
  'Maternity emergency',
  'Child emergency',
  'Elderly patient emergency',
  'Unconscious patient',
  'Burns',
  'Drowning',
  'Other or unknown emergency',
] as const;

export const WORKFLOW_STEPS = [
  { key: 'NEW_REQUEST', label: 'Request Received' },
  { key: 'TRIAGED', label: 'Triaged' },
  { key: 'AWAITING_ASSIGNMENT', label: 'Awaiting Dispatch' },
  { key: 'ASSIGNED', label: 'Assigned' },
  { key: 'CREW_ACCEPTED', label: 'Crew Accepted' },
  { key: 'EN_ROUTE_TO_PATIENT', label: 'En Route' },
  { key: 'ARRIVED_AT_SCENE', label: 'At Scene' },
  { key: 'PATIENT_ONBOARD', label: 'Patient Onboard' },
  { key: 'EN_ROUTE_TO_HOSPITAL', label: 'Transporting' },
  { key: 'ARRIVED_AT_HOSPITAL', label: 'At Hospital' },
  { key: 'HANDOVER_COMPLETED', label: 'Handover Complete' },
  { key: 'CLOSED', label: 'Closed' },
] as const;

export function formatNgn(value: number | string): string {
  const num = typeof value === 'string' ? Number(value) : value;
  if (Number.isNaN(num)) return '₦0';
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(num);
}
