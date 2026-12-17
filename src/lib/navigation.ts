import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Ambulance,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Droplets,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Fuel,
  HeartPulse,
  HelpCircle,
  History,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  Map as MapIcon,
  MapPin,
  Navigation as NavigationIcon,
  Package,
  PhoneCall,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Stethoscope,
  Ticket,
  Truck,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  Wind,
  Wrench,
} from 'lucide-react';
import type React from 'react';
import { getPortalFromPathname, type PermissionKey, type PortalKey, type RoleKey } from './rbac.ts';

export type NavIconComponent = React.ComponentType<{ className?: string }>;

export interface PortalNavItem {
  id: string;
  path: string;
  label: string;
  group: string;
  icon: NavIconComponent;
  parentPath?: string;
  requiredPermissions?: PermissionKey[];
  allowedRoles?: RoleKey[];
  matchPrefixes?: string[];
  unavailableReason?: string;
}

export interface BreadcrumbSegment {
  label: string;
  path?: string;
  isCurrent: boolean;
}

export const PORTAL_META: Record<
  Exclude<PortalKey, 'public'>,
  {
    portalLabel: string;
    dashboardPath: string;
    profilePath: string;
    settingsPath: string;
    notificationsPath: string;
    searchPlaceholder?: string;
  }
> = {
  patient: {
    portalLabel: 'Patient Portal',
    dashboardPath: '/patient/dashboard',
    profilePath: '/patient/account',
    settingsPath: '/patient/settings',
    notificationsPath: '/patient/notifications',
    searchPlaceholder: 'Search emergencies, hospitals...',
  },
  provider: {
    portalLabel: 'Provider Portal',
    dashboardPath: '/provider/dashboard',
    profilePath: '/provider/organisation',
    settingsPath: '/provider/settings',
    notificationsPath: '/provider/notifications',
    searchPlaceholder: 'Search units, crew, trips...',
  },
  fleet: {
    portalLabel: 'Owned Fleet Portal',
    dashboardPath: '/fleet/dashboard',
    profilePath: '/fleet/schedules',
    settingsPath: '/fleet/settings',
    notificationsPath: '/fleet/compliance',
    searchPlaceholder: 'Search owned units, logs...',
  },
  hospital: {
    portalLabel: 'Hospital Portal',
    dashboardPath: '/hospital/dashboard',
    profilePath: '/hospital/profile',
    settingsPath: '/hospital/settings',
    notificationsPath: '/hospital/notifications',
    searchPlaceholder: 'Search referrals, wards...',
  },
  logistics: {
    portalLabel: 'Medical Logistics',
    dashboardPath: '/logistics/dashboard',
    profilePath: '/logistics/profile',
    settingsPath: '/logistics/settings',
    notificationsPath: '/logistics/orders',
    searchPlaceholder: 'Search stock, orders...',
  },
  dispatch: {
    portalLabel: 'Dispatch Centre',
    dashboardPath: '/dispatch/dashboard',
    profilePath: '/dispatch/profile',
    settingsPath: '/dispatch/settings',
    notificationsPath: '/dispatch/notifications',
    searchPlaceholder: 'Search ref codes, callers, units...',
  },
  corporate: {
    portalLabel: 'Corporate Portal',
    dashboardPath: '/corporate/dashboard',
    profilePath: '/corporate/profile',
    settingsPath: '/corporate/settings',
    notificationsPath: '/corporate/notifications',
    searchPlaceholder: 'Search staff, standby, incidents...',
  },
  responder: {
    portalLabel: 'First Responders',
    dashboardPath: '/responder/dashboard',
    profilePath: '/responder/profile',
    settingsPath: '/responder/settings',
    notificationsPath: '/responder/notifications',
    searchPlaceholder: 'Search alerts, credentials...',
  },
  admin: {
    portalLabel: 'Super Admin',
    dashboardPath: '/admin/dashboard',
    profilePath: '/admin/users',
    settingsPath: '/admin/settings',
    notificationsPath: '/admin/notifications',
    searchPlaceholder: 'Search users, providers, audit logs...',
  },
};

export const PORTAL_NAVIGATION_CONFIG: Record<Exclude<PortalKey, 'public'>, PortalNavItem[]> = {
  patient: [
    { id: 'overview', path: '/patient/dashboard', label: 'Dashboard', group: 'Care & Dispatch', icon: LayoutDashboard },
    { id: 'sos', path: '/patient/emergencies/request', label: 'Request Ambulance', group: 'Care & Dispatch', icon: AlertCircle },
    { id: 'my-emergencies', path: '/patient/emergencies', label: 'My Emergencies', group: 'Care & Dispatch', icon: Activity, parentPath: '/patient/dashboard' },
    { id: 'track', path: '/patient/track', label: 'Track Ambulance', group: 'Care & Dispatch', icon: MapPin, parentPath: '/patient/emergencies' },
    { id: 'hospitals', path: '/patient/hospitals', label: 'Find Hospitals', group: 'Care & Dispatch', icon: Building2, parentPath: '/patient/dashboard' },
    { id: 'transport', path: '/patient/transport', label: 'Medical Transport', group: 'Care & Dispatch', icon: Ambulance, parentPath: '/patient/dashboard' },
    { id: 'contacts', path: '/patient/contacts', label: 'Emergency Contacts', group: 'Family & Health', icon: PhoneCall, parentPath: '/patient/dashboard' },
    { id: 'dependants', path: '/patient/dependants', label: 'Family and Dependants', group: 'Family & Health', icon: Users, parentPath: '/patient/dashboard' },
    { id: 'profile', path: '/patient/profile', label: 'Medical Profile', group: 'Family & Health', icon: Stethoscope, parentPath: '/patient/dashboard' },
    { id: 'history', path: '/patient/history', label: 'Booking History', group: 'Records', icon: History, parentPath: '/patient/dashboard' },
    { id: 'payments', path: '/patient/payments', label: 'Payments and Receipts', group: 'Records', icon: Receipt, parentPath: '/patient/history' },
    { id: 'notifications', path: '/patient/notifications', label: 'Notifications', group: 'Account', icon: Bell, parentPath: '/patient/dashboard' },
    { id: 'support', path: '/patient/support', label: 'Help and Support', group: 'Account', icon: HelpCircle, parentPath: '/patient/dashboard' },
    { id: 'account', path: '/patient/account', label: 'My Profile', group: 'Account', icon: UserCheck, parentPath: '/patient/dashboard' },
    { id: 'settings', path: '/patient/settings', label: 'Settings', group: 'Account', icon: Settings, parentPath: '/patient/dashboard' },
  ],

  provider: [
    { id: 'overview', path: '/provider/dashboard', label: 'Dashboard', group: 'Operations', icon: LayoutDashboard },
    { id: 'organisation', path: '/provider/organisation', label: 'My Organisation', group: 'Operations', icon: Building2, parentPath: '/provider/dashboard' },
    { id: 'assignments', path: '/provider/assignments', label: 'Assignments', group: 'Operations', icon: ClipboardList, parentPath: '/provider/dashboard' },
    { id: 'availability', path: '/provider/availability', label: 'Availability', group: 'Operations', icon: CheckSquare, parentPath: '/provider/ambulances' },
    { id: 'areas', path: '/provider/service-areas', label: 'Service Areas', group: 'Operations', icon: MapPin, parentPath: '/provider/organisation' },
    { id: 'ambulances', path: '/provider/ambulances', label: 'Ambulances', group: 'Fleet & Crew', icon: Truck, parentPath: '/provider/dashboard' },
    {
      id: 'crew',
      path: '/provider/crew',
      label: 'Crew Management',
      group: 'Fleet & Crew',
      icon: Users,
      parentPath: '/provider/dashboard',
      requiredPermissions: ['crew:manage_organisation', 'provider:read_own'],
    },
    { id: 'documents', path: '/provider/compliance', label: 'Verification Documents', group: 'Compliance', icon: FileCheck2, parentPath: '/provider/dashboard' },
    {
      id: 'earnings',
      path: '/provider/earnings',
      label: 'Earnings',
      group: 'Finance',
      icon: Wallet,
      parentPath: '/provider/dashboard',
      requiredPermissions: ['finance:read_own'],
    },
    {
      id: 'settlements',
      path: '/provider/settlements',
      label: 'Settlements',
      group: 'Finance',
      icon: CreditCard,
      parentPath: '/provider/earnings',
      requiredPermissions: ['finance:read_own'],
    },
    { id: 'reports', path: '/provider/reports', label: 'Performance Reports', group: 'Finance', icon: BarChart3, parentPath: '/provider/dashboard' },
    { id: 'notifications', path: '/provider/notifications', label: 'Notifications', group: 'Account', icon: Bell, parentPath: '/provider/dashboard' },
    { id: 'support', path: '/provider/support', label: 'Support', group: 'Account', icon: LifeBuoy, parentPath: '/provider/dashboard' },
    { id: 'settings', path: '/provider/settings', label: 'Settings', group: 'Account', icon: Settings, parentPath: '/provider/dashboard' },
  ],

  fleet: [
    { id: 'overview', path: '/fleet/dashboard', label: 'Dashboard', group: 'Fleet', icon: LayoutDashboard },
    { id: 'fleet-overview', path: '/fleet/overview', label: 'Fleet Overview', group: 'Fleet', icon: Activity, parentPath: '/fleet/dashboard' },
    { id: 'vehicles', path: '/fleet/vehicles', label: 'Ambulances', group: 'Fleet', icon: Truck, parentPath: '/fleet/dashboard' },
    { id: 'vehicle-details', path: '/fleet/vehicle-details', label: 'Vehicle Details', group: 'Fleet', icon: FileText, parentPath: '/fleet/vehicles' },
    {
      id: 'drivers',
      path: '/fleet/drivers',
      label: 'Drivers',
      group: 'Crew & Duty',
      icon: UserCog,
      parentPath: '/fleet/dashboard',
      requiredPermissions: ['crew:manage_organisation', 'fleet:manage_owned'],
    },
    {
      id: 'crew',
      path: '/fleet/crew',
      label: 'Crew Management',
      group: 'Crew & Duty',
      icon: Users,
      parentPath: '/fleet/dashboard',
      requiredPermissions: ['crew:manage_organisation', 'fleet:manage_owned'],
    },
    { id: 'schedules', path: '/fleet/schedules', label: 'Duty Schedules', group: 'Crew & Duty', icon: CalendarClock, parentPath: '/fleet/dashboard' },
    {
      id: 'maintenance',
      path: '/fleet/maintenance',
      label: 'Vehicle Maintenance',
      group: 'Maintenance & Telemetry',
      icon: Wrench,
      parentPath: '/fleet/vehicles',
      requiredPermissions: ['fleet:maintenance_log', 'fleet:manage_owned'],
    },
    {
      id: 'fuel',
      path: '/fleet/fuel',
      label: 'Fuel Records',
      group: 'Maintenance & Telemetry',
      icon: Fuel,
      parentPath: '/fleet/maintenance',
      requiredPermissions: ['fleet:maintenance_log', 'fleet:manage_owned'],
    },
    { id: 'inspections', path: '/fleet/compliance', label: 'Inspections', group: 'Maintenance & Telemetry', icon: ShieldAlert, parentPath: '/fleet/vehicles' },
    { id: 'gps', path: '/fleet/gps', label: 'GPS Tracking', group: 'Maintenance & Telemetry', icon: NavigationIcon, parentPath: '/fleet/vehicles' },
    { id: 'reports', path: '/fleet/reports', label: 'Fleet Reports', group: 'Governance', icon: BarChart3, parentPath: '/fleet/dashboard' },
    { id: 'settings', path: '/fleet/settings', label: 'Settings', group: 'Governance', icon: Settings, parentPath: '/fleet/dashboard' },
  ],

  hospital: [
    { id: 'overview', path: '/hospital/dashboard', label: 'Dashboard', group: 'Emergency Desk', icon: LayoutDashboard },
    { id: 'profile', path: '/hospital/profile', label: 'Hospital Profile', group: 'Emergency Desk', icon: Building2, parentPath: '/hospital/dashboard' },
    { id: 'referrals', path: '/hospital/referrals', label: 'Incoming Referrals', group: 'Emergency Desk', icon: ClipboardCheck, parentPath: '/hospital/dashboard' },
    { id: 'active-referrals', path: '/hospital/arrivals', label: 'Active Referrals', group: 'Emergency Desk', icon: Ambulance, parentPath: '/hospital/referrals' },
    {
      id: 'receiving',
      path: '/hospital/receiving',
      label: 'Emergency Receiving',
      group: 'Clinical Readiness',
      icon: HeartPulse,
      parentPath: '/hospital/dashboard',
    },
    {
      id: 'capacity',
      path: '/hospital/capacity',
      label: 'Bed Capacity',
      group: 'Clinical Readiness',
      icon: Sliders,
      parentPath: '/hospital/dashboard',
      requiredPermissions: ['hospital:manage_own'],
    },
    { id: 'services', path: '/hospital/services', label: 'Hospital Services', group: 'Clinical Readiness', icon: Stethoscope, parentPath: '/hospital/profile' },
    { id: 'handover', path: '/hospital/handover', label: 'Patient Handover', group: 'Clinical Readiness', icon: Activity, parentPath: '/hospital/referrals' },
    { id: 'reports', path: '/hospital/reports', label: 'Hospital Reports', group: 'Administration', icon: BarChart3, parentPath: '/hospital/dashboard' },
    { id: 'notifications', path: '/hospital/notifications', label: 'Notifications', group: 'Administration', icon: Bell, parentPath: '/hospital/dashboard' },
    {
      id: 'staff',
      path: '/hospital/staff',
      label: 'Staff Management',
      group: 'Administration',
      icon: Users,
      parentPath: '/hospital/dashboard',
      requiredPermissions: ['hospital:manage_own'],
    },
    { id: 'settings', path: '/hospital/settings', label: 'Settings', group: 'Administration', icon: Settings, parentPath: '/hospital/dashboard' },
  ],

  logistics: [
    { id: 'overview', path: '/logistics/dashboard', label: 'Dashboard', group: 'Overview', icon: LayoutDashboard },
    { id: 'profile', path: '/logistics/profile', label: 'Organisation Profile', group: 'Overview', icon: Building2, parentPath: '/logistics/dashboard' },
    { id: 'inventory', path: '/logistics/inventory', label: 'Inventory', group: 'Stock & Modules', icon: Package, parentPath: '/logistics/dashboard' },
    {
      id: 'blood-bank',
      path: '/logistics/blood-bank',
      label: 'Blood Bank Management',
      group: 'Stock & Modules',
      icon: Droplets,
      parentPath: '/logistics/inventory',
      allowedRoles: ['BLOOD_BANK_ADMIN', 'SUPER_ADMIN'],
    },
    {
      id: 'oxygen',
      path: '/logistics/oxygen',
      label: 'Oxygen Management',
      group: 'Stock & Modules',
      icon: Wind,
      parentPath: '/logistics/inventory',
      allowedRoles: ['OXYGEN_SUPPLIER', 'SUPER_ADMIN'],
    },
    {
      id: 'supplies',
      path: '/logistics/supplies',
      label: 'Medical Supplies',
      group: 'Stock & Modules',
      icon: Stethoscope,
      parentPath: '/logistics/inventory',
      allowedRoles: ['MEDICAL_VENDOR', 'SUPER_ADMIN'],
    },
    { id: 'requests', path: '/logistics/requests', label: 'Incoming Requests', group: 'Fulfilment', icon: ClipboardList, parentPath: '/logistics/dashboard' },
    { id: 'orders', path: '/logistics/orders', label: 'Orders', group: 'Fulfilment', icon: FileSpreadsheet, parentPath: '/logistics/dashboard' },
    { id: 'deliveries', path: '/logistics/deliveries', label: 'Deliveries', group: 'Fulfilment', icon: Truck, parentPath: '/logistics/orders' },
    { id: 'quotations', path: '/logistics/quotations', label: 'Quotations', group: 'Finance', icon: FileText, parentPath: '/logistics/orders' },
    {
      id: 'invoices',
      path: '/logistics/invoices',
      label: 'Invoices',
      group: 'Finance',
      icon: Receipt,
      parentPath: '/logistics/orders',
      requiredPermissions: ['finance:read_own', 'logistics:read_own'],
    },
    {
      id: 'settlements',
      path: '/logistics/settlements',
      label: 'Settlements',
      group: 'Finance',
      icon: CreditCard,
      parentPath: '/logistics/invoices',
      requiredPermissions: ['finance:read_own'],
    },
    { id: 'reports', path: '/logistics/reports', label: 'Reports', group: 'Administration', icon: BarChart3, parentPath: '/logistics/dashboard' },
    { id: 'settings', path: '/logistics/settings', label: 'Settings', group: 'Administration', icon: Settings, parentPath: '/logistics/dashboard' },
  ],

  dispatch: [
    { id: 'overview', path: '/dispatch/dashboard', label: 'Dashboard', group: 'Live Command', icon: LayoutDashboard },
    { id: 'requests', path: '/dispatch/queue', label: 'Emergency Queue', group: 'Live Command', icon: AlertTriangle, parentPath: '/dispatch/dashboard', matchPrefixes: ['/dispatch/requests'] },
    { id: 'map', path: '/dispatch/map', label: 'Live Dispatch Map', group: 'Live Command', icon: MapIcon, parentPath: '/dispatch/dashboard' },
    { id: 'active', path: '/dispatch/active', label: 'Active Emergencies', group: 'Live Command', icon: Activity, parentPath: '/dispatch/queue' },
    { id: 'ambulances', path: '/dispatch/ambulances', label: 'Ambulance Availability', group: 'Coordination', icon: Truck, parentPath: '/dispatch/dashboard' },
    {
      id: 'assignments',
      path: '/dispatch/assignments',
      label: 'Assignments',
      group: 'Coordination',
      icon: ClipboardCheck,
      parentPath: '/dispatch/queue',
    },
    { id: 'hospitals', path: '/dispatch/hospitals', label: 'Hospital Coordination', group: 'Coordination', icon: Building2, parentPath: '/dispatch/dashboard' },
    {
      id: 'escalations',
      path: '/dispatch/escalations',
      label: 'Escalations',
      group: 'Oversight',
      icon: ShieldAlert,
      parentPath: '/dispatch/queue',
      requiredPermissions: ['emergency:escalate'],
    },
    {
      id: 'mci',
      path: '/dispatch/mass-casualty',
      label: 'Mass Casualty',
      group: 'Oversight',
      icon: AlertCircle,
      parentPath: '/dispatch/escalations',
      requiredPermissions: ['emergency:escalate'],
    },
    { id: 'shifts', path: '/dispatch/shifts', label: 'Shifts & Handovers', group: 'Oversight', icon: CalendarClock, parentPath: '/dispatch/dashboard' },
    { id: 'history', path: '/dispatch/history', label: 'Incident History', group: 'Oversight', icon: History, parentPath: '/dispatch/dashboard', matchPrefixes: ['/dispatch/incidents'] },
    { id: 'reports', path: '/dispatch/reports', label: 'Dispatch Reports', group: 'Oversight', icon: BarChart3, parentPath: '/dispatch/dashboard' },
    { id: 'notifications', path: '/dispatch/notifications', label: 'Notifications', group: 'Account', icon: Bell, parentPath: '/dispatch/dashboard' },
    { id: 'profile', path: '/dispatch/profile', label: 'Profile', group: 'Account', icon: UserCheck, parentPath: '/dispatch/dashboard' },
    { id: 'settings', path: '/dispatch/settings', label: 'Settings', group: 'Account', icon: Settings, parentPath: '/dispatch/dashboard' },
  ],

  corporate: [
    { id: 'overview', path: '/corporate/dashboard', label: 'Dashboard', group: 'Organisation', icon: LayoutDashboard },
    { id: 'profile', path: '/corporate/profile', label: 'Organisation Profile', group: 'Organisation', icon: Building2, parentPath: '/corporate/dashboard' },
    {
      id: 'employees',
      path: '/corporate/employees',
      label: 'Employees',
      group: 'Workforce',
      icon: Users,
      parentPath: '/corporate/dashboard',
      requiredPermissions: ['corporate:manage_own'],
    },
    {
      id: 'contacts',
      path: '/corporate/contacts',
      label: 'Emergency Contacts',
      group: 'Workforce',
      icon: PhoneCall,
      parentPath: '/corporate/employees',
      requiredPermissions: ['corporate:manage_own', 'corporate:read_own'],
    },
    { id: 'coverage', path: '/corporate/coverage', label: 'Coverage Plans', group: 'Protection', icon: ShieldCheck, parentPath: '/corporate/dashboard' },
    {
      id: 'standby',
      path: '/corporate/standby',
      label: 'Ambulance Standby',
      group: 'Protection',
      icon: CalendarClock,
      parentPath: '/corporate/coverage',
      requiredPermissions: ['corporate:standby_request'],
    },
    { id: 'incidents', path: '/corporate/incidents', label: 'Emergency Incidents', group: 'Protection', icon: AlertCircle, parentPath: '/corporate/dashboard' },
    {
      id: 'invoices',
      path: '/corporate/invoices',
      label: 'Invoices',
      group: 'Billing',
      icon: Receipt,
      parentPath: '/corporate/dashboard',
      requiredPermissions: ['finance:read_own'],
    },
    {
      id: 'subscriptions',
      path: '/corporate/subscriptions',
      label: 'Subscriptions',
      group: 'Billing',
      icon: CreditCard,
      parentPath: '/corporate/coverage',
      requiredPermissions: ['finance:read_own'],
    },
    { id: 'reports', path: '/corporate/reports', label: 'Usage Reports', group: 'Account', icon: BarChart3, parentPath: '/corporate/dashboard' },
    { id: 'notifications', path: '/corporate/notifications', label: 'Notifications', group: 'Account', icon: Bell, parentPath: '/corporate/dashboard' },
    { id: 'settings', path: '/corporate/settings', label: 'Settings', group: 'Account', icon: Settings, parentPath: '/corporate/dashboard' },
  ],

  responder: [
    { id: 'desk', path: '/responder/dashboard', label: 'Dashboard', group: 'Response', icon: LayoutDashboard },
    { id: 'assignments', path: '/responder/assignments', label: 'My Assignments', group: 'Response', icon: ClipboardCheck, parentPath: '/responder/dashboard' },
    { id: 'available-requests', path: '/responder/requests', label: 'Available Requests', group: 'Response', icon: AlertCircle, parentPath: '/responder/dashboard' },
    { id: 'availability', path: '/responder/availability', label: 'Availability Status', group: 'Response', icon: MapPin, parentPath: '/responder/dashboard' },
    { id: 'qualifications', path: '/responder/qualifications', label: 'Qualification Records', group: 'Credentials', icon: ShieldCheck, parentPath: '/responder/profile' },
    { id: 'training', path: '/responder/training', label: 'Training Records', group: 'Credentials', icon: FileCheck2, parentPath: '/responder/profile' },
    { id: 'history', path: '/responder/history', label: 'Response History', group: 'Records', icon: History, parentPath: '/responder/dashboard' },
    { id: 'notifications', path: '/responder/notifications', label: 'Notifications', group: 'Account', icon: Bell, parentPath: '/responder/dashboard' },
    { id: 'profile', path: '/responder/profile', label: 'Profile', group: 'Account', icon: UserCheck, parentPath: '/responder/dashboard' },
    { id: 'settings', path: '/responder/settings', label: 'Settings', group: 'Account', icon: Settings, parentPath: '/responder/dashboard' },
  ],

  admin: [
    { id: 'overview', path: '/admin/dashboard', label: 'Dashboard', group: 'Command & Overview', icon: LayoutDashboard },
    { id: 'users', path: '/admin/users', label: 'User Management', group: 'Access & Identity', icon: Users, parentPath: '/admin/dashboard', requiredPermissions: ['users:manage'] },
    { id: 'roles', path: '/admin/roles', label: 'Roles and Permissions', group: 'Access & Identity', icon: KeyRound, parentPath: '/admin/users', matchPrefixes: ['/admin/permissions'], requiredPermissions: ['roles:manage', 'permissions:manage'] },
    { id: 'emergencies', path: '/admin/emergencies', label: 'Emergency Management', group: 'Operations Oversight', icon: AlertTriangle, parentPath: '/admin/dashboard', requiredPermissions: ['emergency:read_all'] },
    { id: 'dispatch', path: '/admin/dispatch-oversight', label: 'Dispatch Oversight', group: 'Operations Oversight', icon: Activity, parentPath: '/admin/emergencies', requiredPermissions: ['emergency:read_all'] },
    { id: 'providers', path: '/admin/providers', label: 'Providers', group: 'Network & Supply', icon: Truck, parentPath: '/admin/dashboard', requiredPermissions: ['provider:approve'] },
    { id: 'ambulances', path: '/admin/ambulances', label: 'Ambulances', group: 'Network & Supply', icon: Ambulance, parentPath: '/admin/providers', requiredPermissions: ['ambulance:read_all'] },
    { id: 'fleet', path: '/admin/fleet', label: 'Fleet Management', group: 'Network & Supply', icon: Wrench, parentPath: '/admin/ambulances', requiredPermissions: ['fleet:manage_owned'] },
    { id: 'hospitals', path: '/admin/hospitals', label: 'Hospitals', group: 'Network & Supply', icon: Building2, parentPath: '/admin/dashboard', requiredPermissions: ['hospital:approve'] },
    { id: 'logistics', path: '/admin/logistics', label: 'Medical Logistics', group: 'Network & Supply', icon: Package, parentPath: '/admin/dashboard', requiredPermissions: ['finance:manage', 'logistics:read_own'] },
    { id: 'corporate', path: '/admin/corporate', label: 'Corporate Accounts', group: 'Network & Supply', icon: Users, parentPath: '/admin/dashboard', requiredPermissions: ['finance:manage', 'corporate:read_own'] },
    { id: 'responders', path: '/admin/responders', label: 'First Responders', group: 'Network & Supply', icon: UserCheck, parentPath: '/admin/dashboard', requiredPermissions: ['responder:approve', 'users:manage'] },
    { id: 'payments', path: '/admin/finance', label: 'Payments', group: 'Finance', icon: Wallet, parentPath: '/admin/dashboard', requiredPermissions: ['finance:manage'] },
    { id: 'settlements', path: '/admin/settlements', label: 'Settlements', group: 'Finance', icon: CreditCard, parentPath: '/admin/finance', requiredPermissions: ['finance:manage'] },
    { id: 'subscriptions', path: '/admin/subscriptions', label: 'Subscriptions', group: 'Finance', icon: Receipt, parentPath: '/admin/finance', requiredPermissions: ['finance:manage'] },
    { id: 'reports', path: '/admin/reports', label: 'Reports and Analytics', group: 'Governance', icon: BarChart3, parentPath: '/admin/dashboard', requiredPermissions: ['finance:manage', 'audit:read'] },
    { id: 'compliance', path: '/admin/compliance', label: 'Compliance', group: 'Governance', icon: ShieldCheck, parentPath: '/admin/dashboard', requiredPermissions: ['provider:approve', 'audit:read'] },
    { id: 'tickets', path: '/admin/support', label: 'Support Tickets', group: 'Governance', icon: Ticket, parentPath: '/admin/dashboard', requiredPermissions: ['users:manage', 'audit:read'] },
    { id: 'notifications', path: '/admin/notifications', label: 'Notifications', group: 'System', icon: Bell, parentPath: '/admin/dashboard', requiredPermissions: ['audit:read'] },
    { id: 'settings', path: '/admin/settings', label: 'System Settings', group: 'System', icon: Sliders, parentPath: '/admin/dashboard', requiredPermissions: ['settings:manage'] },
    { id: 'audit', path: '/admin/audit-logs', label: 'Audit Logs', group: 'System', icon: Lock, parentPath: '/admin/dashboard', requiredPermissions: ['audit:read'] },
  ],
};

export function getAuthorizedNavItems(
  portal: Exclude<PortalKey, 'public'>,
  role: RoleKey | string | undefined,
  permissions: PermissionKey[] = [],
): PortalNavItem[] {
  const raw = PORTAL_NAVIGATION_CONFIG[portal] ?? [];
  return raw.filter((item) => {
    if (item.allowedRoles && role && !item.allowedRoles.includes(role as RoleKey)) {
      return false;
    }
    if (item.requiredPermissions && item.requiredPermissions.length > 0) {
      const hasAny = item.requiredPermissions.some((p) => permissions.includes(p));
      if (!hasAny) return false;
    }
    return true;
  });
}

export function isValidPortalPathname(portal: Exclude<PortalKey, 'public'>, path: string): boolean {
  const clean = path.split('?')[0].toLowerCase();
  return getPortalFromPathname(clean) === portal;
}

export function findMatchingNavItem(
  portal: Exclude<PortalKey, 'public'>,
  pathname: string,
  items: PortalNavItem[],
): { activeItem: PortalNavItem | null; unauthorizedRoute: boolean } {
  const clean = pathname.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/';

  // Longest matching prefix wins (e.g., /patient/emergencies/request beats /patient/emergencies)
  const scoreItem = (item: PortalNavItem): number => {
    const candidates = [item.path, ...(item.matchPrefixes ?? [])].map((p) => p.toLowerCase());
    let best = -1;
    for (const c of candidates) {
      if (clean === c || clean.startsWith(`${c}/`)) {
        best = Math.max(best, c.length);
      }
    }
    return best;
  };

  let bestAuth: PortalNavItem | null = null;
  let bestAuthScore = -1;
  for (const item of items) {
    const s = scoreItem(item);
    if (s > bestAuthScore) {
      bestAuth = item;
      bestAuthScore = s;
    }
  }

  // Check all configured items for this portal in case the URL matches a restricted item
  const allPortalItems = PORTAL_NAVIGATION_CONFIG[portal] ?? [];
  let bestAny: PortalNavItem | null = null;
  let bestAnyScore = -1;
  for (const item of allPortalItems) {
    const s = scoreItem(item);
    if (s > bestAnyScore) {
      bestAny = item;
      bestAnyScore = s;
    }
  }

  if (bestAny && bestAnyScore > bestAuthScore) {
    return { activeItem: null, unauthorizedRoute: true };
  }

  return {
    activeItem: bestAuth ?? items[0] ?? null,
    unauthorizedRoute: false,
  };
}

export function buildBreadcrumbs(
  portal: Exclude<PortalKey, 'public'>,
  authorizedItems: PortalNavItem[],
  activeItem: PortalNavItem | null,
  detailLabel?: string,
): BreadcrumbSegment[] {
  const meta = PORTAL_META[portal];
  const byPath = new Map(authorizedItems.map((it) => [it.path.toLowerCase(), it]));
  const chain: PortalNavItem[] = [];
  const visited = new Set<string>();

  let cur: PortalNavItem | undefined = activeItem ?? undefined;
  while (cur && !visited.has(cur.path.toLowerCase())) {
    visited.add(cur.path.toLowerCase());
    if (cur.path.toLowerCase() !== meta.dashboardPath.toLowerCase()) {
      chain.unshift(cur);
    }
    cur = cur.parentPath ? byPath.get(cur.parentPath.toLowerCase()) : undefined;
  }

  const segments: BreadcrumbSegment[] = [
    {
      label: meta.portalLabel,
      path: meta.dashboardPath,
      isCurrent: chain.length === 0 && !detailLabel,
    },
  ];

  chain.forEach((item, idx) => {
    const isLast = idx === chain.length - 1 && !detailLabel;
    segments.push({
      label: item.label,
      path: isLast ? undefined : item.path,
      isCurrent: isLast,
    });
  });

  if (detailLabel) {
    segments.push({
      label: detailLabel,
      isCurrent: true,
    });
  }

  return segments;
}

export function groupNavItems(
  items: PortalNavItem[],
): Array<{ group: string; items: PortalNavItem[] }> {
  const byGroup = new Map<string, PortalNavItem[]>();
  for (const item of items) {
    const existing = byGroup.get(item.group);
    if (existing) {
      existing.push(item);
    } else {
      byGroup.set(item.group, [item]);
    }
  }
  return Array.from(byGroup.entries()).map(([group, groupedItems]) => ({
    group,
    items: groupedItems,
  }));
}
