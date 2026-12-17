import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Building2,
  ClipboardList,
  CreditCard,
  Droplets,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  Stethoscope,
  Truck,
  Wind,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useNavigation } from '../context/NavigationContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { DashboardShell, type SidebarNavItem } from './DashboardShell.tsx';
import { formatNgn } from '../types/rapid.ts';

interface BloodBankItem {
  id: string;
  name: string;
  territory: string;
  licenceNumber: string;
  phone: string;
  aPosUnits: number;
  aNegUnits: number;
  bPosUnits: number;
  bNegUnits: number;
  oPosUnits: number;
  oNegUnits: number;
  abPosUnits: number;
  abNegUnits: number;
  updatedAt: string;
}

interface BloodRequestItem {
  id: string;
  hospitalName: string;
  bloodGroup: string;
  units: number;
  urgency: string;
  status: string;
  requestedBy: string;
  createdAt: string;
}

interface OxygenSupplierItem {
  id: string;
  name: string;
  territory: string;
  phone: string;
  cylinder50LStock: number;
  cylinder10LStock: number;
  concentratorStock: number;
  pricePerRefillNgn: string;
}

interface OxygenOrderItem {
  id: string;
  facilityName: string;
  cylinderType: string;
  quantity: number;
  totalNgn: string;
  deliveryStatus: string;
  createdAt: string;
}

interface MedicalProductItem {
  id: string;
  vendorName: string;
  productName: string;
  category: string;
  unitPriceNgn: string;
  stockQty: number;
  leadTimeHours: number;
}

interface SupplyOrderItem {
  id: string;
  buyerName: string;
  quantity: number;
  totalNgn: string;
  status: string;
  createdAt: string;
}

interface MedicalLogisticsPortalProps {
  pathname: string;
  onNavigate: (path: string) => void;
}

type LogisticsSection =
  | 'overview'
  | 'profile'
  | 'inventory'
  | 'blood-bank'
  | 'oxygen'
  | 'supplies'
  | 'requests'
  | 'orders'
  | 'deliveries'
  | 'quotations'
  | 'invoices'
  | 'settlements'
  | 'reports'
  | 'settings';

export const MedicalLogisticsPortal: React.FC<MedicalLogisticsPortalProps> = ({
  pathname,
  onNavigate,
}) => {
  const { user } = useAuth();
  const { portalSearchQuery } = useNavigation();
  const role = user?.role ?? 'MEDICAL_VENDOR';
  const perms = user?.permissions ?? [];
  const isBloodBank = role === 'BLOOD_BANK_ADMIN';
  const isOxygen = role === 'OXYGEN_SUPPLIER';
  const isVendor = role === 'MEDICAL_VENDOR';
  const isFullLogistics = !isBloodBank && !isOxygen && !isVendor;
  const canReadFinance = perms.includes('finance:read_own') || perms.includes('logistics:read_own');

  const cleanPath = pathname.split('?')[0].toLowerCase().replace(/\/+$/, '') || '/logistics/dashboard';
  const section: LogisticsSection = cleanPath.startsWith('/logistics/profile')
    ? 'profile'
    : cleanPath.startsWith('/logistics/blood-bank')
      ? 'blood-bank'
      : cleanPath.startsWith('/logistics/oxygen')
        ? 'oxygen'
        : cleanPath.startsWith('/logistics/supplies')
          ? 'supplies'
          : cleanPath.startsWith('/logistics/inventory')
            ? 'inventory'
            : cleanPath.startsWith('/logistics/requests')
              ? 'requests'
              : cleanPath.startsWith('/logistics/orders')
                ? 'orders'
                : cleanPath.startsWith('/logistics/deliveries')
                  ? 'deliveries'
                  : cleanPath.startsWith('/logistics/quotations')
                    ? 'quotations'
                    : cleanPath.startsWith('/logistics/invoices')
                      ? 'invoices'
                      : cleanPath.startsWith('/logistics/settlements')
                        ? 'settlements'
                        : cleanPath.startsWith('/logistics/reports')
                          ? 'reports'
                          : cleanPath.startsWith('/logistics/settings')
                            ? 'settings'
                            : 'overview';

  const [bloodBanks, setBloodBanks] = useState<BloodBankItem[]>([]);
  const [bloodRequests, setBloodRequests] = useState<BloodRequestItem[]>([]);
  const [oxygenSuppliers, setOxygenSuppliers] = useState<OxygenSupplierItem[]>([]);
  const [oxygenOrders, setOxygenOrders] = useState<OxygenOrderItem[]>([]);
  const [products, setProducts] = useState<MedicalProductItem[]>([]);
  const [supplyOrders, setSupplyOrders] = useState<SupplyOrderItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [bloodForm, setBloodForm] = useState({
    bloodBankId: '',
    hospitalName: 'City Care Hospital, Lagos',
    bloodGroup: 'O-',
    units: 2,
    urgency: 'EMERGENCY',
    requestedBy: 'ER Blood Desk',
  });

  const [oxyForm, setOxyForm] = useState({
    supplierId: '',
    facilityName: 'Evercare Specialist Hospital, Lekki',
    cylinderType: '50L Medical Oxygen Cylinder',
    quantity: 5,
  });

  const loadAll = useCallback(async () => {
    const res = await authFetch('/api/v1/logistics/overview');
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Access denied loading supplier inventory.');
      return;
    }
    setErrorMsg(null);
    setBloodBanks(data.bloodBanks ?? []);
    setBloodRequests(data.bloodRequests ?? []);
    setOxygenSuppliers(data.oxygenSuppliers ?? []);
    setOxygenOrders(data.oxygenOrders ?? []);
    setProducts(data.medicalProducts ?? []);
    setSupplyOrders(data.supplyOrders ?? []);
    if (data.bloodBanks?.[0] && !bloodForm.bloodBankId) {
      setBloodForm((p) => ({ ...p, bloodBankId: data.bloodBanks[0].id }));
    }
    if (data.oxygenSuppliers?.[0] && !oxyForm.supplierId) {
      setOxyForm((p) => ({ ...p, supplierId: data.oxygenSuppliers[0].id }));
    }
  }, [bloodForm.bloodBankId, oxyForm.supplierId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const submitBloodRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/logistics/blood-requests', { method: 'POST', body: JSON.stringify(bloodForm) });
    const data = await res.json();
    if (res.ok) {
      setNotice('Hospital blood reservation logged with your licensed blood bank.');
      loadAll();
    } else {
      setNotice(data.error || 'Reservation failed.');
    }
  };

  const submitOxygenOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/v1/logistics/oxygen-orders', { method: 'POST', body: JSON.stringify(oxyForm) });
    const data = await res.json();
    if (res.ok) {
      setNotice('Oxygen cylinder refill & delivery scheduled.');
      loadAll();
    } else {
      setNotice(data.error || 'Oxygen order failed.');
    }
  };

  const orderMedicalProduct = async (productId: string, productName: string) => {
    const res = await authFetch('/api/v1/logistics/supply-orders', {
      method: 'POST',
      body: JSON.stringify({ productId, buyerName: user?.fullName || 'RapidAmbulance Fleet Logistics', quantity: 1 }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Supply order placed for ${productName}.`);
      loadAll();
    } else {
      setNotice(data.error || 'Could not place supply order.');
    }
  };

  const q = portalSearchQuery.trim().toLowerCase();
  const filteredProducts = useMemo(
    () => (q ? products.filter((p) => `${p.productName} ${p.category} ${p.vendorName}`.toLowerCase().includes(q)) : products),
    [products, q],
  );
  const totalOrders =
    isBloodBank ? bloodRequests.length : isOxygen ? oxygenOrders.length : isVendor ? supplyOrders.length : bloodRequests.length + oxygenOrders.length + supplyOrders.length;

  const supplierSubtitle = isBloodBank
    ? 'Licensed blood screening stock & hospital blood reservations'
    : isOxygen
      ? 'Medical oxygen cylinder stock & hospital refill deliveries'
      : isVendor
        ? 'Medical equipment catalog & hospital/fleet supply orders'
        : 'Licensed blood banks, oxygen depots, and medical equipment supply';

  const navItems: SidebarNavItem[] = [
    { id: 'overview', path: '/logistics/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'profile', path: '/logistics/profile', label: 'Organisation Profile', icon: Building2 },
    { id: 'inventory', path: '/logistics/inventory', label: 'Inventory', icon: Package },
    ...(isBloodBank || isFullLogistics ? [{ id: 'blood-bank', path: '/logistics/blood-bank', label: 'Blood Bank Management', icon: Droplets }] : []),
    ...(isOxygen || isFullLogistics ? [{ id: 'oxygen', path: '/logistics/oxygen', label: 'Oxygen Management', icon: Wind }] : []),
    ...(isVendor || isFullLogistics ? [{ id: 'supplies', path: '/logistics/supplies', label: 'Medical Supplies', icon: Stethoscope }] : []),
    { id: 'requests', path: '/logistics/requests', label: 'Incoming Requests', icon: ClipboardList },
    { id: 'orders', path: '/logistics/orders', label: 'Orders', icon: FileSpreadsheet, badge: totalOrders || undefined },
    { id: 'deliveries', path: '/logistics/deliveries', label: 'Deliveries', icon: Truck },
    { id: 'quotations', path: '/logistics/quotations', label: 'Quotations', icon: FileText },
    ...(canReadFinance ? [{ id: 'invoices', path: '/logistics/invoices', label: 'Invoices', icon: Receipt }] : []),
    ...(perms.includes('finance:read_own') ? [{ id: 'settlements', path: '/logistics/settlements', label: 'Settlements', icon: CreditCard }] : []),
    { id: 'reports', path: '/logistics/reports', label: 'Reports', icon: BarChart3 },
    { id: 'settings', path: '/logistics/settings', label: 'Settings', icon: Settings },
  ];

  const showInventoryBlock = section === 'inventory' || section === 'blood-bank' || section === 'oxygen' || section === 'supplies';

  return (
    <DashboardShell
      portalId="logistics"
      portalLabel={isBloodBank ? 'Blood Bank Portal' : isOxygen ? 'Oxygen Supplier Portal' : isVendor ? 'Medical Vendor Portal' : 'Medical Logistics'}
      pageTitle={
        isBloodBank
          ? bloodBanks[0]?.name || 'Blood Bank Operations'
          : isOxygen
            ? oxygenSuppliers[0]?.name || 'Medical Oxygen Depot'
            : isVendor
              ? 'Medical Equipment & Supply Vendor'
              : 'Blood, Oxygen & Clinical Supply Chain'
      }
      pageSubtitle={supplierSubtitle}
      navItems={navItems}
      activeNavId={section}
      notificationCount={totalOrders}
      badges={{ orders: totalOrders || undefined, requests: totalOrders || undefined }}
      onSelectNav={(_id, path) => path && onNavigate(path)}
      onNavigate={onNavigate}
      sidebarFooterNote="Strict supplier-category & organisation isolation: you only view inventory and orders belonging to your entity."
    >
      <div className="space-y-6">
        {errorMsg && <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-semibold text-[#E53935]">{errorMsg}</div>}
        {notice && (
          <div className="rounded-xl bg-[#168A50]/10 border border-[#168A50]/25 px-4 py-3 text-xs font-semibold text-[#168A50] flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="underline cursor-pointer">Dismiss</button>
          </div>
        )}

        {section === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
              {(isBloodBank || isFullLogistics) && (
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <p className="text-xs text-slate-500">Scoped Blood Banks</p>
                  <p className="text-2xl font-extrabold text-[#E53935] tabular-nums mt-1">{bloodBanks.length}</p>
                </div>
              )}
              {(isOxygen || isFullLogistics) && (
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <p className="text-xs text-slate-500">Scoped Oxygen Depots</p>
                  <p className="text-2xl font-extrabold text-[#7025C8] tabular-nums mt-1">{oxygenSuppliers.length}</p>
                </div>
              )}
              {(isVendor || isFullLogistics) && (
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <p className="text-xs text-slate-500">Scoped Catalog Items</p>
                  <p className="text-2xl font-extrabold text-[#24123B] tabular-nums mt-1">{products.length}</p>
                </div>
              )}
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Active Orders</p>
                <p className="text-2xl font-extrabold text-[#168A50] tabular-nums mt-1">{totalOrders}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {(isBloodBank || isFullLogistics) && bloodBanks.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#24123B]">Blood Stock Highlights</h2>
                    <button type="button" onClick={() => onNavigate('/logistics/blood-bank')} className="text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">Open Blood Bank →</button>
                  </div>
                  {bloodBanks.map((b) => (
                    <div key={b.id} className="rounded-xl bg-[#F4F0FA]/60 p-3 text-xs">
                      <p className="font-bold text-[#24123B]">{b.name}</p>
                      <p className="text-slate-600 tabular-nums mt-1">O+: {b.oPosUnits}u · O-: {b.oNegUnits}u · A+: {b.aPosUnits}u</p>
                    </div>
                  ))}
                </div>
              )}

              {(isOxygen || isFullLogistics) && oxygenSuppliers.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#24123B]">Oxygen Depot Stock</h2>
                    <button type="button" onClick={() => onNavigate('/logistics/oxygen')} className="text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">Manage Cylinders →</button>
                  </div>
                  {oxygenSuppliers.map((s) => (
                    <div key={s.id} className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs">
                      <p className="font-bold text-[#24123B]">{s.name}</p>
                      <p className="text-slate-600 tabular-nums mt-1">50L Cyl: {s.cylinder50LStock} · 10L Cyl: {s.cylinder10LStock}</p>
                    </div>
                  ))}
                </div>
              )}

              {(isVendor || isFullLogistics) && products.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-[#24123B]">Equipment Catalog</h2>
                    <button type="button" onClick={() => onNavigate('/logistics/supplies')} className="text-xs font-semibold text-[#7025C8] hover:underline cursor-pointer">View Supplies →</button>
                  </div>
                  {products.slice(0, 4).map((p) => (
                    <div key={p.id} className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs flex items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-[#24123B]">{p.productName}</p>
                        <p className="text-slate-500">{p.vendorName}</p>
                      </div>
                      <span className="font-bold text-[#7025C8] tabular-nums">{formatNgn(p.unitPriceNgn)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {showInventoryBlock && (
          <div className="space-y-6">
            {(section === 'blood-bank' || (section === 'inventory' && (isBloodBank || isFullLogistics))) && (isBloodBank || isFullLogistics) && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 space-y-4">
                  <div className="rounded-xl bg-[#F4F0FA] border border-[#7025C8]/20 p-4 text-xs text-[#24123B]">
                    <strong>Regulatory Safeguard:</strong> Only LSBTS / NBSC licensed blood banks handle screening, storage, and hospital unit reservations.
                  </div>
                  {bloodBanks.map((b) => (
                    <div key={b.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-base font-bold text-[#24123B]">{b.name}</h2>
                          <p className="text-xs text-slate-500">Licence: {b.licenceNumber} · {b.territory} · {b.phone}</p>
                        </div>
                        <span className="text-[11px] text-slate-500 tabular-nums">Updated {new Date(b.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 text-center text-xs tabular-nums">
                        {[['A+', b.aPosUnits], ['A-', b.aNegUnits], ['B+', b.bPosUnits], ['B-', b.bNegUnits], ['O+', b.oPosUnits], ['O-', b.oNegUnits], ['AB+', b.abPosUnits], ['AB-', b.abNegUnits]].map(([grp, units]) => (
                          <div key={String(grp)} className="rounded-xl bg-slate-50 border border-slate-200 p-2">
                            <p className="font-bold text-[#E53935]">{grp}</p>
                            <p className="font-extrabold text-[#24123B] mt-0.5">{units}u</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {bloodBanks.length > 0 && (
                  <form onSubmit={submitBloodRequest} className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs h-fit">
                    <h3 className="text-sm font-bold text-[#24123B]">Log Blood Reservation</h3>
                    <select value={bloodForm.bloodBankId} onChange={(e) => setBloodForm({ ...bloodForm, bloodBankId: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                      {bloodBanks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                    <input required value={bloodForm.hospitalName} onChange={(e) => setBloodForm({ ...bloodForm, hospitalName: e.target.value })} placeholder="Receiving Hospital" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    <div className="grid grid-cols-2 gap-2">
                      <select value={bloodForm.bloodGroup} onChange={(e) => setBloodForm({ ...bloodForm, bloodGroup: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 bg-white">
                        {['O-', 'O+', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((g) => <option key={g} value={g}>{g}</option>)}
                      </select>
                      <input type="number" min={1} max={20} value={bloodForm.units} onChange={(e) => setBloodForm({ ...bloodForm, units: Number(e.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 tabular-nums" />
                    </div>
                    <button type="submit" className="w-full rounded-xl bg-[#7025C8] py-2.5 text-white font-bold cursor-pointer">Reserve Screened Units</button>
                  </form>
                )}
              </div>
            )}

            {(section === 'oxygen' || (section === 'inventory' && (isOxygen || isFullLogistics))) && (isOxygen || isFullLogistics) && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {oxygenSuppliers.map((sup) => (
                    <div key={sup.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                      <h2 className="text-base font-bold text-[#24123B]">{sup.name}</h2>
                      <p className="text-xs text-slate-500">{sup.territory} · {sup.phone}</p>
                      <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                        <div className="rounded-xl bg-[#F4F0FA] p-2.5"><p className="text-slate-600">50L Cyl</p><p className="text-base font-bold text-[#24123B]">{sup.cylinder50LStock}</p></div>
                        <div className="rounded-xl bg-[#F4F0FA] p-2.5"><p className="text-slate-600">10L Cyl</p><p className="text-base font-bold text-[#24123B]">{sup.cylinder10LStock}</p></div>
                        <div className="rounded-xl bg-slate-50 p-2.5"><p className="text-slate-600">Concentrator</p><p className="text-base font-bold text-[#24123B]">{sup.concentratorStock}</p></div>
                      </div>
                      <p className="text-xs font-bold text-[#7025C8] tabular-nums">Refill Rate: {formatNgn(sup.pricePerRefillNgn)}</p>
                    </div>
                  ))}
                </div>

                {oxygenSuppliers.length > 0 && (
                  <form onSubmit={submitOxygenOrder} className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs h-fit">
                    <h3 className="text-sm font-bold text-[#24123B]">Schedule Oxygen Delivery</h3>
                    <select value={oxyForm.supplierId} onChange={(e) => setOxyForm({ ...oxyForm, supplierId: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                      {oxygenSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <input required value={oxyForm.facilityName} onChange={(e) => setOxyForm({ ...oxyForm, facilityName: e.target.value })} placeholder="Hospital or Ambulance Bay" className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                    <input type="number" min={1} max={100} value={oxyForm.quantity} onChange={(e) => setOxyForm({ ...oxyForm, quantity: Number(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums" />
                    <button type="submit" className="w-full rounded-xl bg-[#7025C8] py-2.5 text-white font-bold cursor-pointer">Schedule Refill Dispatch</button>
                  </form>
                )}
              </div>
            )}

            {(section === 'supplies' || (section === 'inventory' && (isVendor || isFullLogistics))) && (isVendor || isFullLogistics) && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {filteredProducts.map((prod) => (
                  <div key={prod.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between">
                    <div>
                      <p className="text-xs font-semibold text-[#7025C8]">{prod.category} · {prod.vendorName}</p>
                      <h2 className="text-base font-bold text-[#24123B] mt-1">{prod.productName}</h2>
                      <p className="text-xs text-slate-500 mt-2 tabular-nums">In Stock: {prod.stockQty} · Delivery: {prod.leadTimeHours}h</p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-base font-extrabold text-[#24123B] tabular-nums">{formatNgn(prod.unitPriceNgn)}</span>
                      <button type="button" onClick={() => orderMedicalProduct(prod.id, prod.productName)} className="rounded-lg bg-[#7025C8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#5c1da8] cursor-pointer">
                        Log Order
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {(section === 'requests' || section === 'orders' || section === 'deliveries' || section === 'quotations' || section === 'invoices' || section === 'settlements') && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {(isBloodBank || isFullLogistics) && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
                <h2 className="text-sm font-bold text-[#24123B]">Blood Reservations ({bloodRequests.length})</h2>
                {bloodRequests.length === 0 ? (
                  <p className="text-slate-500">No blood reservations yet.</p>
                ) : bloodRequests.map((r) => (
                  <div key={r.id} className="border-b border-slate-100 pb-2 last:border-0">
                    <p className="font-bold text-[#24123B]">{r.hospitalName} · {r.units}x {r.bloodGroup}</p>
                    <p className="text-slate-500">{r.urgency} · {r.status}</p>
                  </div>
                ))}
              </div>
            )}

            {(isOxygen || isFullLogistics) && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
                <h2 className="text-sm font-bold text-[#24123B]">Oxygen Deliveries ({oxygenOrders.length})</h2>
                {oxygenOrders.length === 0 ? (
                  <p className="text-slate-500">No oxygen orders yet.</p>
                ) : oxygenOrders.map((o) => (
                  <div key={o.id} className="border-b border-slate-100 pb-2 last:border-0">
                    <p className="font-bold text-[#24123B]">{o.facilityName} · {o.quantity}x</p>
                    <p className="text-slate-500 tabular-nums">{formatNgn(o.totalNgn)} · {o.deliveryStatus}</p>
                  </div>
                ))}
              </div>
            )}

            {(isVendor || isFullLogistics) && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs">
                <h2 className="text-sm font-bold text-[#24123B]">Medical Supply Orders ({supplyOrders.length})</h2>
                {supplyOrders.length === 0 ? (
                  <p className="text-slate-500">No supply orders yet.</p>
                ) : supplyOrders.map((s) => (
                  <div key={s.id} className="border-b border-slate-100 pb-2 last:border-0">
                    <p className="font-bold text-[#24123B]">{s.buyerName} · Qty {s.quantity}</p>
                    <p className="text-slate-500 tabular-nums">{formatNgn(s.totalNgn)} · {s.status}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {(section === 'profile' || section === 'reports' || section === 'settings') && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
            <h2 className="text-base font-bold text-[#24123B]">
              {section === 'reports' ? 'Supplier Fulfilment Reports' : section === 'settings' ? 'Supplier Portal Settings' : 'Organisation Profile'}
            </h2>
            <p className="text-slate-600"><strong>Account:</strong> {user?.fullName} ({user?.role})</p>
            <p className="text-slate-600"><strong>Entity Boundary:</strong> Strictly scoped to your licensed supplier category.</p>
            <p className="text-slate-600"><strong>Total Active Orders / Reservations:</strong> {totalOrders}</p>
          </div>
        )}
      </div>
    </DashboardShell>
  );
};
