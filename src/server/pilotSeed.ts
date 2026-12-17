import { count } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  ambulances,
  auditLogs,
  bloodBanks,
  bloodRequests,
  corporateAccounts,
  corporateEmployees,
  corporateStandbyRequests,
  crewMembers,
  dispatchNotificationLogs,
  dispatcherShifts,
  emergencyAssignments,
  emergencyCommunications,
  emergencyRequests,
  emergencyTriageAssessments,
  firstResponders,
  fleetMaintenanceLogs,
  gpsLocationHistory,
  hospitalReferrals,
  hospitals,
  incidentEvents,
  ledgerTransactions,
  medicalProducts,
  oxygenOrders,
  oxygenSuppliers,
  providers,
  standbyRecommendations,
  supportTickets,
  systemSettings,
} from '../db/schema.ts';

export async function seedLagosPilotTerritory(): Promise<{ seeded: boolean; message: string }> {
  const existingHospitals = await db.select({ value: count() }).from(hospitals);
  if (Number(existingHospitals[0]?.value ?? 0) > 0) {
    return { seeded: false, message: 'Pilot territory records already exist in PostgreSQL.' };
  }

  const insertedProviders = await db
    .insert(providers)
    .values([
      {
        businessName: 'EkoMed EMS Partners Ltd',
        cacNumber: 'RC-1849201',
        contactPerson: 'Dr. Tunde Bakare',
        phone: '+234 803 412 8890',
        email: 'ops@ekomedems.ng',
        officeAddress: '14 Admiralty Way, Lekki Phase 1, Lagos',
        territory: 'Lagos Island & Lekki',
        verificationStatus: 'APPROVED',
        insuranceStatus: 'VALID',
        licenceRef: 'LASAMBUS-P-014',
        bankName: 'Zenith Bank',
        accountNumberMasked: '****4921',
        acceptanceRate: 96.4,
        rating: 4.9,
        totalEarningsNgn: '1240000.00',
      },
      {
        businessName: 'Mainland Critical Rescue Services',
        cacNumber: 'RC-1903422',
        contactPerson: 'Folake Adeyemi',
        phone: '+234 809 773 2104',
        email: 'dispatch@mainlandrescue.ng',
        officeAddress: '28 Isaac John Street, Ikeja GRA, Lagos',
        territory: 'Ikeja & Surulere',
        verificationStatus: 'APPROVED',
        insuranceStatus: 'VALID',
        licenceRef: 'LASAMBUS-P-029',
        bankName: 'GTBank',
        accountNumberMasked: '****8810',
        acceptanceRate: 92.8,
        rating: 4.7,
        totalEarningsNgn: '845000.00',
      },
      {
        businessName: 'Delta Coastal MedEvac Ventures',
        cacNumber: 'RC-2041188',
        contactPerson: 'Capt. Ikenna Okafor',
        phone: '+234 812 554 9001',
        email: 'compliance@deltacoastal.ng',
        officeAddress: '7 Marina Pier, Victoria Island, Lagos',
        territory: 'Lagos Lagoon & Apapa',
        verificationStatus: 'UNDER_REVIEW',
        insuranceStatus: 'PENDING_RENEWAL',
        licenceRef: 'NIMASA-MED-08',
        bankName: 'Access Bank',
        accountNumberMasked: '****3302',
        acceptanceRate: 88.0,
        rating: 4.5,
        totalEarningsNgn: '0.00',
      },
    ])
    .returning();

  const [ekoMed, mainlandRescue] = insertedProviders;

  const insertedAmbulances = await db
    .insert(ambulances)
    .values([
      {
        unitCode: 'RA-101',
        ownershipType: 'COMPANY_OWNED',
        providerId: null,
        registrationNumber: 'LND-402RA',
        makeModel: 'Mercedes-Benz Sprinter 316 CDI',
        vehicleYear: 2024,
        category: 'ALS',
        status: 'EN_ROUTE',
        baseLocation: 'Ikoyi Dispatch Hub',
        territory: 'Lagos',
        lat: 6.4549,
        lng: 3.4346,
        equipmentSummary: 'Biphasic Defibrillator, Ventilator, 12-Lead ECG, Oxygen, Trauma Pack',
        fuelLevelPct: 82,
        mileageKm: 14220,
      },
      {
        unitCode: 'RA-102',
        ownershipType: 'COMPANY_OWNED',
        providerId: null,
        registrationNumber: 'LND-405RA',
        makeModel: 'Ford Transit Custom Medical',
        vehicleYear: 2024,
        category: 'BLS',
        status: 'AVAILABLE',
        baseLocation: 'Victoria Island Hub',
        territory: 'Lagos',
        lat: 6.4281,
        lng: 3.4219,
        equipmentSummary: 'AED, Oxygen Cylinders, Suction Unit, Splint & Spine Board',
        fuelLevelPct: 94,
        mileageKm: 9840,
      },
      {
        unitCode: 'RA-103',
        ownershipType: 'COMPANY_OWNED',
        providerId: null,
        registrationNumber: 'LND-409RA',
        makeModel: 'Toyota HiAce ICU Conversion',
        vehicleYear: 2023,
        category: 'NEONATAL',
        status: 'AVAILABLE',
        baseLocation: 'Ikeja GRA Station',
        territory: 'Lagos',
        lat: 6.5833,
        lng: 3.3565,
        equipmentSummary: 'Transport Incubator, Neonatal Ventilator, Syringe Pumps, Pulse Ox',
        fuelLevelPct: 76,
        mileageKm: 19400,
      },
      {
        unitCode: 'RA-104',
        ownershipType: 'THIRD_PARTY',
        providerId: ekoMed.id,
        registrationNumber: 'KJA-882EK',
        makeModel: 'Mercedes-Benz Sprinter ALS',
        vehicleYear: 2023,
        category: 'ALS',
        status: 'AVAILABLE',
        baseLocation: 'Lekki Phase 1 Gate',
        territory: 'Lagos',
        lat: 6.4474,
        lng: 3.4723,
        equipmentSummary: 'Multiparameter Monitor, Defibrillator, Oxygen, IV Infusion Kit',
        fuelLevelPct: 88,
        mileageKm: 31150,
      },
      {
        unitCode: 'RA-105',
        ownershipType: 'THIRD_PARTY',
        providerId: ekoMed.id,
        registrationNumber: 'KJA-890EK',
        makeModel: 'Volkswagen Crafter Maternity',
        vehicleYear: 2023,
        category: 'MATERNITY',
        status: 'AVAILABLE',
        baseLocation: 'Ajah Roundabout Bay',
        territory: 'Lagos',
        lat: 6.4698,
        lng: 3.5852,
        equipmentSummary: 'Obstetric Delivery Kit, Fetal Doppler, Oxygen, Warm Resuscitator',
        fuelLevelPct: 79,
        mileageKm: 28900,
      },
      {
        unitCode: 'RA-106',
        ownershipType: 'THIRD_PARTY',
        providerId: mainlandRescue.id,
        registrationNumber: 'APP-314ML',
        makeModel: 'Toyota HiAce BLS',
        vehicleYear: 2022,
        category: 'BLS',
        status: 'AVAILABLE',
        baseLocation: 'Surulere National Stadium Bay',
        territory: 'Lagos',
        lat: 6.4972,
        lng: 3.3586,
        equipmentSummary: 'AED, Trauma Kit, Oxygen Manifold, Scoop Stretcher',
        fuelLevelPct: 68,
        mileageKm: 44800,
      },
      {
        unitCode: 'RA-107',
        ownershipType: 'THIRD_PARTY',
        providerId: mainlandRescue.id,
        registrationNumber: 'APP-319ML',
        makeModel: 'Ford Transit ALS',
        vehicleYear: 2023,
        category: 'ALS',
        status: 'MAINTENANCE',
        baseLocation: 'Yaba Fleet Workshop',
        territory: 'Lagos',
        lat: 6.5095,
        lng: 3.3711,
        equipmentSummary: 'Scheduled brake caliper & oxygen regulator inspection',
        fuelLevelPct: 50,
        mileageKm: 39200,
      },
    ])
    .returning();

  const [amb101, amb102, amb103, amb104, amb105, amb106] = insertedAmbulances;

  await db.insert(crewMembers).values([
    {
      providerId: null,
      ownershipType: 'COMPANY_OWNED',
      ambulanceId: amb101.id,
      fullName: 'Chinedu Adebayo',
      roleType: 'PARAMEDIC',
      licenceNumber: 'MDCN-PM-4410',
      qualificationSummary: 'ACLS, PHTLS, Critical Care Transport',
      dutyStatus: 'ON_TRIP',
      verificationStatus: 'VERIFIED',
      phone: '+234 802 110 4421',
      rating: 4.9,
    },
    {
      providerId: null,
      ownershipType: 'COMPANY_OWNED',
      ambulanceId: amb101.id,
      fullName: 'Sadiq Ibrahim',
      roleType: 'DRIVER',
      licenceNumber: 'FRSC-EV-9021',
      qualificationSummary: 'Emergency Vehicle Operator Certified',
      dutyStatus: 'ON_TRIP',
      verificationStatus: 'VERIFIED',
      phone: '+234 803 998 1120',
      rating: 4.8,
    },
    {
      providerId: ekoMed.id,
      ownershipType: 'THIRD_PARTY',
      ambulanceId: amb104.id,
      fullName: 'Nurse Ngozi Okafor',
      roleType: 'NURSE',
      licenceNumber: 'NMCN-RN-77213',
      qualificationSummary: 'Emergency & Trauma Nursing, ACLS',
      dutyStatus: 'ON_DUTY',
      verificationStatus: 'VERIFIED',
      phone: '+234 805 667 3012',
      rating: 4.9,
    },
    {
      providerId: mainlandRescue.id,
      ownershipType: 'THIRD_PARTY',
      ambulanceId: amb106.id,
      fullName: 'Yusuf Bello',
      roleType: 'PARAMEDIC',
      licenceNumber: 'PM-NG-2291',
      qualificationSummary: 'BLS / Trauma Stabilization',
      dutyStatus: 'ON_DUTY',
      verificationStatus: 'VERIFIED',
      phone: '+234 806 234 5511',
      rating: 4.7,
    },
  ]);

  const insertedHospitals = await db
    .insert(hospitals)
    .values([
      {
        name: 'City Care Hospital, Lagos',
        territory: 'Lagos',
        address: '22 Bourdillon Road, Ikoyi, Lagos',
        phone: '+234 1 271 8800',
        emergencyContact: '+234 800 248 9227',
        lat: 6.4521,
        lng: 3.4389,
        verificationStatus: 'VERIFIED',
        receivingStatus: 'RECEIVING',
        servicesJson: ['Trauma Care', 'ICU', 'Cardiac Care', 'Maternity', 'Neonatal', 'Diagnostics'],
        icuBedsAvailable: 4,
        icuStatus: 'CONFIRMED_AVAILABLE',
        generalBedsAvailable: 18,
        generalStatus: 'CONFIRMED_AVAILABLE',
        maternityBedsAvailable: 6,
        maternityStatus: 'CONFIRMED_AVAILABLE',
        neonatalBedsAvailable: 2,
        neonatalStatus: 'CONFIRMED_AVAILABLE',
        theatreAvailable: true,
      },
      {
        name: 'Evercare Specialist Hospital, Lekki',
        territory: 'Lagos',
        address: '1 Admiralty Way, Lekki Phase 1, Lagos',
        phone: '+234 1 888 0099',
        emergencyContact: '+234 813 987 4000',
        lat: 6.4493,
        lng: 3.4614,
        verificationStatus: 'VERIFIED',
        receivingStatus: 'RECEIVING',
        servicesJson: ['Trauma Care', 'Cardiac Care', 'Surgery', 'ICU', 'Diagnostics'],
        icuBedsAvailable: 5,
        icuStatus: 'CONFIRMED_AVAILABLE',
        generalBedsAvailable: 22,
        generalStatus: 'CONFIRMED_AVAILABLE',
        maternityBedsAvailable: 4,
        maternityStatus: 'REPORTED_AVAILABLE',
        neonatalBedsAvailable: 3,
        neonatalStatus: 'CONFIRMED_AVAILABLE',
        theatreAvailable: true,
      },
      {
        name: 'Reddington Multi-Specialist Hospital',
        territory: 'Lagos',
        address: '12 Idowu Martins Street, Victoria Island, Lagos',
        phone: '+234 1 271 5341',
        emergencyContact: '+234 802 290 1122',
        lat: 6.4297,
        lng: 3.4184,
        verificationStatus: 'VERIFIED',
        receivingStatus: 'RECEIVING',
        servicesJson: ['Cardiac Care', 'Stroke Unit', 'ICU', 'General Emergency'],
        icuBedsAvailable: 3,
        icuStatus: 'CONFIRMED_AVAILABLE',
        generalBedsAvailable: 12,
        generalStatus: 'CONFIRMED_AVAILABLE',
        maternityBedsAvailable: 3,
        maternityStatus: 'CONFIRMED_AVAILABLE',
        neonatalBedsAvailable: 1,
        neonatalStatus: 'REPORTED_AVAILABLE',
        theatreAvailable: true,
      },
      {
        name: 'Lagos University Teaching Hospital (LUTH)',
        territory: 'Lagos',
        address: 'Ishaga Road, Idi-Araba, Surulere, Lagos',
        phone: '+234 1 800 5884',
        emergencyContact: '+234 809 112 7788',
        lat: 6.5173,
        lng: 3.3536,
        verificationStatus: 'VERIFIED',
        receivingStatus: 'LIMITED',
        servicesJson: ['Trauma Care', 'Burns', 'Surgery', 'Maternity', 'Neonatal', 'Paediatrics'],
        icuBedsAvailable: 1,
        icuStatus: 'REPORTED_AVAILABLE',
        generalBedsAvailable: 14,
        generalStatus: 'REPORTED_AVAILABLE',
        maternityBedsAvailable: 5,
        maternityStatus: 'CONFIRMED_AVAILABLE',
        neonatalBedsAvailable: 2,
        neonatalStatus: 'UNKNOWN',
        theatreAvailable: true,
      },
      {
        name: 'Lagoon Hospital, Ikeja',
        territory: 'Lagos',
        address: '91 Obafemi Awolowo Way, Ikeja, Lagos',
        phone: '+234 1 280 9500',
        emergencyContact: '+234 803 300 9500',
        lat: 6.6018,
        lng: 3.3515,
        verificationStatus: 'VERIFIED',
        receivingStatus: 'RECEIVING',
        servicesJson: ['Trauma Care', 'Orthopaedics', 'General Emergency', 'Diagnostics'],
        icuBedsAvailable: 2,
        icuStatus: 'CONFIRMED_AVAILABLE',
        generalBedsAvailable: 15,
        generalStatus: 'CONFIRMED_AVAILABLE',
        maternityBedsAvailable: 4,
        maternityStatus: 'CONFIRMED_AVAILABLE',
        neonatalBedsAvailable: 0,
        neonatalStatus: 'UNAVAILABLE',
        theatreAvailable: true,
      },
    ])
    .returning();

  const [cityCare, evercare] = insertedHospitals;

  const insertedEmergencies = await db
    .insert(emergencyRequests)
    .values([
      {
        referenceCode: 'RA-89234',
        callerName: 'Olumide Martins',
        callerPhone: '+234 803 551 0912',
        category: 'Cardiac emergency',
        patientCount: 1,
        priority: 'CRITICAL',
        addressText: '18 Gerrard Road, Ikoyi, Lagos',
        landmark: 'Opposite Ikoyi Club Gate 2',
        description: '61-year-old male experiencing acute chest pain and shortness of breath.',
        lat: 6.4581,
        lng: 3.4375,
        status: 'EN_ROUTE_TO_PATIENT',
        assignedAmbulanceId: amb101.id,
        assignedDispatcherName: 'Amina Yusuf (Lead Dispatcher)',
        targetHospitalId: cityCare.id,
        paymentCoverage: 'CORPORATE',
        etaMinutes: 6,
      },
      {
        referenceCode: 'RA-89233',
        callerName: 'Kemi Adeleke',
        callerPhone: '+234 818 220 4490',
        category: 'Road accident',
        patientCount: 2,
        priority: 'HIGH',
        addressText: 'Lekki-Epe Expressway by Chevron Drive',
        landmark: 'Under Chevron pedestrian bridge',
        description: 'Two-vehicle collision; 2 conscious occupants with limb lacerations.',
        lat: 6.4392,
        lng: 3.5321,
        status: 'AWAITING_ASSIGNMENT',
        assignedAmbulanceId: null,
        assignedDispatcherName: 'Tobi Ogunleye',
        targetHospitalId: evercare.id,
        paymentCoverage: 'POST_SERVICE',
        etaMinutes: null,
      },
      {
        referenceCode: 'RA-89232',
        callerName: 'Bisi Olatunji',
        callerPhone: '+234 706 892 3310',
        category: 'Maternity emergency',
        patientCount: 1,
        priority: 'HIGH',
        addressText: '44 Bode Thomas Street, Surulere, Lagos',
        landmark: 'Near Bode Thomas Pharmacy',
        description: 'Active labour at 38 weeks with elevated blood pressure.',
        lat: 6.4926,
        lng: 3.3568,
        status: 'TRIAGED',
        assignedAmbulanceId: null,
        assignedDispatcherName: 'Amina Yusuf (Lead Dispatcher)',
        targetHospitalId: null,
        paymentCoverage: 'SPONSORED',
        etaMinutes: null,
      },
    ])
    .returning();

  const [em1, em2, em3] = insertedEmergencies;

  await db.insert(emergencyAssignments).values({
    emergencyId: em1.id,
    ambulanceId: amb101.id,
    providerId: null,
    dispatcherName: 'Amina Yusuf (Lead Dispatcher)',
    matchScore: 96.2,
    status: 'ACCEPTED',
    respondedAt: new Date(),
    timeoutAt: new Date(Date.now() + 90_000),
  });

  await db.insert(incidentEvents).values([
    {
      emergencyId: em1.id,
      eventType: 'EMERGENCY_RECEIVED',
      fromStatus: '',
      toStatus: 'NEW_REQUEST',
      actorName: 'Olumide Martins',
      actorRole: 'GUEST_CALLER',
      notes: 'Emergency request submitted via web SOS.',
      lat: 6.4581,
      lng: 3.4375,
    },
    {
      emergencyId: em1.id,
      eventType: 'AMBULANCE_ASSIGNED',
      fromStatus: 'AWAITING_ASSIGNMENT',
      toStatus: 'ASSIGNED',
      actorName: 'Amina Yusuf',
      actorRole: 'DISPATCHER',
      notes: 'Assigned RA-101 (ALS) based on 6 min ETA and cardiac equipment.',
    },
    {
      emergencyId: em1.id,
      eventType: 'EN_ROUTE_TO_PATIENT',
      fromStatus: 'CREW_ACCEPTED',
      toStatus: 'EN_ROUTE_TO_PATIENT',
      actorName: 'Chinedu Adebayo',
      actorRole: 'PARAMEDIC',
      notes: 'Crew departed Ikoyi Dispatch Hub with live GPS telemetry active.',
      lat: 6.4549,
      lng: 3.4346,
    },
    {
      emergencyId: em2.id,
      eventType: 'EMERGENCY_RECEIVED',
      fromStatus: '',
      toStatus: 'AWAITING_ASSIGNMENT',
      actorName: 'Kemi Adeleke',
      actorRole: 'GUEST_CALLER',
      notes: 'Road traffic collision logged on Lekki-Epe Expressway.',
      lat: 6.4392,
      lng: 3.5321,
    },
    {
      emergencyId: em3.id,
      eventType: 'TRIAGED',
      fromStatus: 'NEW_REQUEST',
      toStatus: 'TRIAGED',
      actorName: 'Amina Yusuf',
      actorRole: 'DISPATCHER',
      notes: 'Prioritised as high-risk obstetric transport.',
    },
  ]);

  await db.insert(hospitalReferrals).values([
    {
      emergencyId: em1.id,
      hospitalId: cityCare.id,
      ambulanceId: amb101.id,
      status: 'ACCEPTED',
      clinicalNotes: '61yo male, acute chest pain, SpO2 93%. Preparing cardiac resuscitation bay.',
      expectedArrivalAt: new Date(Date.now() + 18 * 60_000),
    },
    {
      emergencyId: em2.id,
      hospitalId: evercare.id,
      ambulanceId: amb104.id,
      status: 'PENDING',
      clinicalNotes: 'Pre-alert: 2 road traffic trauma patients pending ambulance pickup.',
      expectedArrivalAt: new Date(Date.now() + 25 * 60_000),
    },
  ]);

  const insertedBanks = await db
    .insert(bloodBanks)
    .values([
      {
        name: 'Lagos State Blood Transfusion Service (LSBTS) — Ikeja',
        territory: 'Lagos Mainland',
        licenceNumber: 'LSBTS-LIC-001',
        address: 'LASUTH Complex, Oba Akinjobi Way, Ikeja',
        phone: '+234 803 711 9920',
        aPosUnits: 28,
        aNegUnits: 6,
        bPosUnits: 19,
        bNegUnits: 4,
        oPosUnits: 42,
        oNegUnits: 9,
        abPosUnits: 11,
        abNegUnits: 3,
      },
      {
        name: 'LifeBank Screened Blood Hub — Victoria Island',
        territory: 'Lagos Island',
        licenceNumber: 'NBSC-LAG-042',
        address: '15 Akin Adesola Street, Victoria Island, Lagos',
        phone: '+234 809 445 0011',
        aPosUnits: 16,
        aNegUnits: 5,
        bPosUnits: 14,
        bNegUnits: 3,
        oPosUnits: 31,
        oNegUnits: 12,
        abPosUnits: 7,
        abNegUnits: 2,
      },
    ])
    .returning();

  await db.insert(bloodRequests).values({
    bloodBankId: insertedBanks[1].id,
    hospitalName: 'City Care Hospital, Lagos',
    bloodGroup: 'O-',
    units: 3,
    urgency: 'EMERGENCY',
    status: 'RESERVED',
    requestedBy: 'Dr. Adebisi (ER Lead)',
  });

  const insertedOxygen = await db
    .insert(oxygenSuppliers)
    .values([
      {
        name: 'AirMed Cryogenic & Oxygen Nigeria Ltd',
        territory: 'Lagos Industrial & Island',
        phone: '+234 802 889 4500',
        cylinder50LStock: 64,
        cylinder10LStock: 110,
        concentratorStock: 18,
        pricePerRefillNgn: '18500.00',
        status: 'APPROVED',
      },
      {
        name: 'PulseGas Medical Gases',
        territory: 'Ikeja & Apapa',
        phone: '+234 803 440 2299',
        cylinder50LStock: 42,
        cylinder10LStock: 75,
        concentratorStock: 12,
        pricePerRefillNgn: '17000.00',
        status: 'APPROVED',
      },
    ])
    .returning();

  await db.insert(oxygenOrders).values({
    supplierId: insertedOxygen[0].id,
    facilityName: 'Evercare Specialist Hospital, Lekki',
    cylinderType: '50L Medical Oxygen Cylinder',
    quantity: 12,
    deliveryStatus: 'IN_TRANSIT',
    totalNgn: '222000.00',
  });

  await db.insert(medicalProducts).values([
    {
      vendorName: 'MedEquip West Africa',
      productName: 'Automated External Defibrillator (AED) Pro',
      category: 'Cardiac & Resuscitation',
      unitPriceNgn: '1450000.00',
      stockQty: 14,
      leadTimeHours: 6,
      verified: true,
    },
    {
      vendorName: 'NaijaCare Clinical Supplies',
      productName: 'Ambulance Trauma & Burn Sterile Kit (50-Piece)',
      category: 'Trauma & First Aid',
      unitPriceNgn: '92500.00',
      stockQty: 85,
      leadTimeHours: 3,
      verified: true,
    },
    {
      vendorName: 'MedEquip West Africa',
      productName: 'Portable Patient Multiparameter Monitor',
      category: 'Diagnostics',
      unitPriceNgn: '780000.00',
      stockQty: 9,
      leadTimeHours: 12,
      verified: true,
    },
  ]);

  await db.insert(firstResponders).values([
    {
      fullName: 'Dr. Chidi Nwosu',
      phone: '+234 803 812 4401',
      territory: 'Ikoyi & Victoria Island',
      qualification: 'Emergency Physician (MBBS, ACLS)',
      licenceRef: 'MDCN-FR-8820',
      verificationStatus: 'VERIFIED',
      availabilityStatus: 'AVAILABLE',
      lat: 6.4511,
      lng: 3.4312,
      completedResponses: 19,
    },
    {
      fullName: 'Aisha Mohammed, RN',
      phone: '+234 805 319 8872',
      territory: 'Lekki Phase 1',
      qualification: 'Registered Trauma Nurse (NMCN)',
      licenceRef: 'NMCN-FR-3104',
      verificationStatus: 'VERIFIED',
      availabilityStatus: 'AVAILABLE',
      lat: 6.4455,
      lng: 3.4791,
      completedResponses: 14,
    },
  ]);

  const insertedCorps = await db
    .insert(corporateAccounts)
    .values([
      {
        companyName: 'Rivers Energy Limited',
        industry: 'Oil and Gas',
        contactPerson: 'Engr. Damilola Ade',
        email: 'hse@riversenergy.ng',
        phone: '+234 803 000 7741',
        locationsSummary: 'Victoria Island HQ, Bonny Terminal, Port Harcourt Base',
        planTier: 'ENTERPRISE',
        coveragePct: 100,
        employeeCount: 420,
        standbyBookings: 2,
        validUntil: '2027-12-31',
        status: 'ACTIVE',
      },
      {
        companyName: 'Zenith Infrastructure Builders',
        industry: 'Construction',
        contactPerson: 'Suleiman Garba',
        email: 'safety@zenithbuilders.ng',
        phone: '+234 809 321 6600',
        locationsSummary: 'Lekki Deep Sea Corridor Site & Ikeja Yard',
        planTier: 'BUSINESS_PLUS',
        coveragePct: 100,
        employeeCount: 185,
        standbyBookings: 1,
        validUntil: '2027-08-31',
        status: 'ACTIVE',
      },
    ])
    .returning();

  await db.insert(corporateStandbyRequests).values({
    corporateId: insertedCorps[0].id,
    eventTitle: 'Offshore Safety Drill & Executive Townhall',
    location: 'Eko Hotel Convention Centre, Victoria Island',
    startDate: '2026-12-20',
    ambulanceCategory: 'ALS',
    status: 'SCHEDULED',
  });

  await db.insert(corporateEmployees).values([
    {
      corporateId: insertedCorps[0].id,
      fullName: 'Engr. Tunde Balogun',
      email: 'tunde.balogun@riversenergy.ng',
      phone: '+234 803 111 2201',
      department: 'Offshore Operations',
      employeeCode: 'REL-0412',
      emergencyContactName: 'Funke Balogun',
      emergencyContactPhone: '+234 803 111 2299',
      status: 'ACTIVE',
    },
    {
      corporateId: insertedCorps[1].id,
      fullName: 'Kelechi Eze',
      email: 'kelechi.eze@zenithbuilders.ng',
      phone: '+234 809 555 8810',
      department: 'Site Safety HSE',
      employeeCode: 'ZIB-0109',
      emergencyContactName: 'Nneka Eze',
      emergencyContactPhone: '+234 809 555 8811',
      status: 'ACTIVE',
    },
  ]);

  await db.insert(ledgerTransactions).values([
    {
      referenceCode: 'TXN-MNF-90211',
      category: 'CORPORATE_SUBSCRIPTION',
      description: 'Rivers Energy Limited — Enterprise Annual Retainer',
      debitAccount: '1010-MONNIFY-CLEARING',
      creditAccount: '4030-CORPORATE-SUBSCRIPTIONS',
      amountNgn: '4500000.00',
      gateway: 'MONNIFY',
      monnifyReference: 'MNFY|20261214|90211',
      status: 'VERIFIED',
    },
    {
      referenceCode: 'TXN-MNF-90212',
      category: 'THIRD_PARTY_TRIP',
      description: 'EkoMed EMS Dispatch RA-88120 Settlement (85% Provider / 15% Commission)',
      debitAccount: '1010-MONNIFY-CLEARING',
      creditAccount: '2010-PROVIDER-PAYABLES',
      amountNgn: '148750.00',
      gateway: 'MONNIFY',
      monnifyReference: 'MNFY|20261214|90212',
      status: 'SETTLED',
    },
    {
      referenceCode: 'TXN-MNF-90213',
      category: 'PLATFORM_COMMISSION',
      description: 'Platform Dispatch Commission (15%) — RA-88120',
      debitAccount: '2010-PROVIDER-PAYABLES',
      creditAccount: '4020-PLATFORM-COMMISSIONS',
      amountNgn: '26250.00',
      gateway: 'INTERNAL_LEDGER',
      monnifyReference: '',
      status: 'VERIFIED',
    },
    {
      referenceCode: 'TXN-MNF-90214',
      category: 'COMPANY_AMBULANCE',
      description: 'Owned Fleet ALS Transport Fee — RA-89104',
      debitAccount: '1010-MONNIFY-CLEARING',
      creditAccount: '4010-OWNED-FLEET-REVENUE',
      amountNgn: '185000.00',
      gateway: 'MONNIFY',
      monnifyReference: 'MNFY|20261214|90214',
      status: 'VERIFIED',
    },
  ]);

  await db.insert(fleetMaintenanceLogs).values([
    {
      ambulanceId: amb101.id,
      logType: 'FUEL',
      description: 'Full diesel refill at Ikoyi Station (68L)',
      costNgn: '81600.00',
    },
    {
      ambulanceId: amb102.id,
      logType: 'INSPECTION',
      description: 'Bi-weekly clinical oxygen & AED battery readiness check passed',
      costNgn: '15000.00',
    },
  ]);

  await db.insert(supportTickets).values([
    {
      ticketRef: 'SUP-4102',
      reporterName: 'Kemi Adeleke',
      roleType: 'PATIENT',
      subject: 'Requesting copy of corporate emergency trip receipt',
      priority: 'MEDIUM',
      status: 'OPEN',
    },
    {
      ticketRef: 'SUP-4103',
      reporterName: 'EkoMed EMS Partners Ltd',
      roleType: 'PROVIDER',
      subject: 'Update settlement bank branch code',
      priority: 'LOW',
      status: 'IN_PROGRESS',
    },
  ]);

  await db.insert(auditLogs).values([
    {
      actorEmail: 'system@rapidambulance.ng',
      actorRole: 'SUPER_ADMIN',
      action: 'PILOT_TERRITORY_INITIALIZED',
      targetEntity: 'System',
      targetId: 'LAGOS-PILOT-01',
      detailsJson: { territory: 'Lagos Pilot Corridor', ambulances: 7, hospitals: 5 },
    },
  ]);

  await db.insert(systemSettings).values([
    {
      settingKey: 'DISPATCH_RANKING_WEIGHTS',
      settingValueJson: {
        etaWeight: 40,
        clinicalSuitabilityWeight: 25,
        crewReadinessWeight: 15,
        equipmentReadinessWeight: 10,
        providerReliabilityWeight: 10,
        assignmentTimeoutSeconds: 90,
      },
      updatedBy: 'Operations Control',
    },
    {
      settingKey: 'PILOT_TERRITORY',
      settingValueJson: {
        activeTerritory: 'Lagos State Pilot Corridor (Island, Lekki, Ikeja, Surulere)',
        nationalEmergencyFallback: '112',
        ndpaComplianceVersion: 'NDPA-2023-v1.2',
      },
      updatedBy: 'Compliance Officer',
    },
  ]);

  await ensureAdvancedDispatchSeedData();

  return { seeded: true, message: 'Lagos Pilot Territory data seeded into PostgreSQL.' };
}

export async function ensureAdvancedDispatchSeedData(): Promise<void> {
  try {
    const [shiftsCount, standbyCount, triageCount, gpsCount, notifCount] = await Promise.all([
      db.select({ value: count() }).from(dispatcherShifts),
      db.select({ value: count() }).from(standbyRecommendations),
      db.select({ value: count() }).from(emergencyTriageAssessments),
      db.select({ value: count() }).from(gpsLocationHistory),
      db.select({ value: count() }).from(dispatchNotificationLogs),
    ]);

    const allEmergencies = await db.select().from(emergencyRequests);
    const allAmbulances = await db.select().from(ambulances);

    if (Number(shiftsCount[0]?.value ?? 0) === 0) {
      const now = Date.now();
      await db.insert(dispatcherShifts).values([
        {
          dispatcherName: 'Amina Yusuf (Lead Dispatcher)',
          role: 'DISPATCH_SUPERVISOR',
          territory: 'Lagos Island & Lekki',
          shiftName: 'Alpha Command Watch (07:00 - 15:00 WAT)',
          shiftStart: new Date(now - 3 * 3600_000),
          shiftEnd: new Date(now + 5 * 3600_000),
          attendanceStatus: 'ACTIVE',
        },
        {
          dispatcherName: 'Tobi Ogunleye',
          role: 'DISPATCHER',
          territory: 'Ikeja & Mainland Corridor',
          shiftName: 'Alpha Command Watch (07:00 - 15:00 WAT)',
          shiftStart: new Date(now - 3 * 3600_000),
          shiftEnd: new Date(now + 5 * 3600_000),
          attendanceStatus: 'ACTIVE',
        },
        {
          dispatcherName: 'Ibrahim Musa',
          role: 'DISPATCHER',
          territory: 'Lagos State Corridor',
          shiftName: 'Bravo Evening Watch (15:00 - 23:00 WAT)',
          shiftStart: new Date(now + 5 * 3600_000),
          shiftEnd: new Date(now + 13 * 3600_000),
          attendanceStatus: 'SCHEDULED',
        },
      ]);
    }

    if (Number(standbyCount[0]?.value ?? 0) === 0) {
      await db.insert(standbyRecommendations).values([
        {
          territory: 'Lagos',
          zoneName: 'Lekki-Epe Expressway / Chevron Corridor',
          lat: 6.4405,
          lng: 3.5245,
          recommendedUnits: 1,
          demandScore: 89.4,
          rationale: 'Peak evening traffic trauma volume & 14 min average gap from Ikoyi hub.',
          status: 'PROPOSED',
        },
        {
          territory: 'Lagos',
          zoneName: 'Surulere / Idi-Araba Junction',
          lat: 6.5062,
          lng: 3.3551,
          recommendedUnits: 1,
          demandScore: 81.2,
          rationale: 'Elevated obstetric & medical dispatch density; reduces mainland arrival latency by ~6 min.',
          status: 'PROPOSED',
        },
      ]);
    }

    if (Number(triageCount[0]?.value ?? 0) === 0 && allEmergencies.length > 0) {
      for (const em of allEmergencies.slice(0, 6)) {
        const cat = em.category.toLowerCase();
        await db
          .insert(emergencyTriageAssessments)
          .values({
            emergencyId: em.id,
            reportedSymptoms: em.description || em.category,
            consciousness: cat.includes('unconscious') ? 'UNCONSCIOUS' : 'ALERT',
            breathingStatus: cat.includes('cardiac') || cat.includes('breathing') ? 'DIFFICULT' : 'NORMAL',
            severeBleeding: cat.includes('road') || cat.includes('injury'),
            seriousInjury: cat.includes('road') || cat.includes('injury'),
            maternityStatus: cat.includes('maternity'),
            ageGroup: cat.includes('child') ? 'CHILD' : cat.includes('elderly') ? 'ELDERLY' : 'ADULT',
            highRiskFlagsJson:
              em.priority === 'CRITICAL'
                ? ['High-acuity intake escalation']
                : em.priority === 'HIGH'
                  ? ['Priority emergency transport advised']
                  : [],
            recommendedPriority: em.priority,
            confirmedPriority: em.priority,
            clinicalAssistanceRequested: em.priority === 'CRITICAL',
            assessedBy: em.assignedDispatcherName || 'Intake Desk',
          })
          .onConflictDoNothing();
      }
    }

    if (Number(gpsCount[0]?.value ?? 0) === 0 && allAmbulances.length > 0) {
      const gpsRows = allAmbulances.slice(0, 4).flatMap((amb) => [
        {
          ambulanceId: amb.id,
          lat: Number((amb.lat - 0.004).toFixed(5)),
          lng: Number((amb.lng - 0.003).toFixed(5)),
          heading: 42,
          speedKmh: 34,
          accuracyMeters: 10,
          gpsSource: amb.gpsSource,
          recordedAt: new Date(Date.now() - 4 * 60_000),
        },
        {
          ambulanceId: amb.id,
          lat: amb.lat,
          lng: amb.lng,
          heading: 65,
          speedKmh: amb.status === 'EN_ROUTE' ? 46 : 0,
          accuracyMeters: 8,
          gpsSource: amb.gpsSource,
          recordedAt: new Date(Date.now() - 30_000),
        },
      ]);
      await db.insert(gpsLocationHistory).values(gpsRows);
    }

    if (Number(notifCount[0]?.value ?? 0) === 0 && allEmergencies.length > 0) {
      const em = allEmergencies[0];
      await db.insert(dispatchNotificationLogs).values([
        {
          idempotencyKey: `seed-sos-${em.id}`,
          eventType: 'emergency.created',
          emergencyId: em.id,
          channel: 'IN_APP',
          recipientRole: 'DISPATCHER',
          title: `SOS Intake ${em.referenceCode} (${em.priority})`,
          body: `${em.category} at ${em.addressText}`,
          status: 'DELIVERED',
          attempts: 1,
        },
      ]);

      await db.insert(emergencyCommunications).values([
        {
          emergencyId: em.id,
          channel: 'IN_APP',
          recipientType: 'AMBULANCE_CREW',
          recipientName: 'RA-101 Crew (Chinedu Adebayo)',
          recipientContact: '+234 802 110 4421',
          messageBody: 'Proceed via Bourdillon Road; City Care ER Trauma Bay 2 confirmed ready.',
          deliveryStatus: 'IN_APP_DELIVERED',
          senderName: 'Amina Yusuf',
          senderRole: 'DISPATCH_SUPERVISOR',
        },
      ]);
    }
  } catch (err) {
    console.warn('Advanced dispatch seed check skipped:', err);
  }
}
