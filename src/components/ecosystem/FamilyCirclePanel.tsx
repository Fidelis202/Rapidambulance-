import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Plus, Trash2, Users } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';

interface FamilyMemberItem {
  id: string;
  fullName: string;
  relationship: string;
  phone: string;
  email: string;
  bloodGroup: string;
  isDependant: boolean;
  canTrackEmergencies: boolean;
  canViewMedicalSummary: boolean;
  notifyOnSos: boolean;
  consentStatus: string;
}

interface FamilyNotifItem {
  id: string;
  recipientName: string;
  channel: string;
  messageBody: string;
  deliveryStatus: string;
  createdAt: string;
}

export const FamilyCirclePanel: React.FC = () => {
  const [groupName, setGroupName] = useState('');
  const [members, setMembers] = useState<FamilyMemberItem[]>([]);
  const [notifications, setNotifications] = useState<FamilyNotifItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({
    fullName: '',
    relationship: 'SPOUSE',
    phone: '',
    email: '',
    bloodGroup: '',
    isDependant: false,
    canTrackEmergencies: true,
    canViewMedicalSummary: false,
    notifyOnSos: true,
  });
  const [notice, setNotice] = useState<string | null>(null);

  const loadCircle = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/v1/family');
      if (res.ok) {
        const data = await res.json();
        setGroupName(data.group?.groupName ?? '');
        setMembers(data.members ?? []);
        setNotifications(data.notifications ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCircle();
  }, [loadCircle]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await authFetch('/api/v1/family/members', {
      method: 'POST',
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setForm({
        fullName: '',
        relationship: 'SPOUSE',
        phone: '',
        email: '',
        bloodGroup: '',
        isDependant: false,
        canTrackEmergencies: true,
        canViewMedicalSummary: false,
        notifyOnSos: true,
      });
      setNotice('Family circle member added with explicit sharing permissions.');
      await loadCircle();
    }
  };

  const toggleFlag = async (m: FamilyMemberItem, field: 'canTrackEmergencies' | 'canViewMedicalSummary' | 'notifyOnSos') => {
    await authFetch(`/api/v1/family/members/${m.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ [field]: !m[field] }),
    });
    await loadCircle();
  };

  const removeMember = async (id: string) => {
    await authFetch(`/api/v1/family/members/${id}`, { method: 'DELETE' });
    await loadCircle();
  };

  if (loading) return <div className="p-4 text-xs text-slate-500">Loading Family Emergency Circle...</div>;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
        <h3 className="text-base font-bold text-[#24123B] flex items-center gap-2">
          <Users className="w-5 h-5 text-[#7025C8]" /> {groupName || 'Family Emergency Circle'}
        </h3>
        <p className="text-xs text-slate-600">
          Add spouse, children, parents, or authorised caregivers. Medical record sharing is strictly opt-in per member — family members never automatically receive private health details.
        </p>
      </div>

      {notice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      <form onSubmit={handleAddMember} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
        <div className="font-bold text-[#24123B] flex items-center gap-1.5">
          <Plus className="w-4 h-4 text-[#7025C8]" /> Add Family Member / Dependant
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            required
            placeholder="Full Name"
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            className="rounded-xl border border-slate-200 px-3 py-2"
          />
          <select
            value={form.relationship}
            onChange={(e) => setForm({ ...form, relationship: e.target.value })}
            className="rounded-xl border border-slate-200 px-3 py-2"
          >
            {['SPOUSE', 'CHILD', 'PARENT', 'SIBLING', 'DEPENDANT', 'CAREGIVER', 'OTHER'].map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <input
            required
            placeholder="Phone (+234...)"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="rounded-xl border border-slate-200 px-3 py-2"
          />
        </div>
        <div className="flex flex-wrap items-center gap-4 pt-1">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.isDependant} onChange={(e) => setForm({ ...form, isDependant: e.target.checked })} /> Dependant</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.notifyOnSos} onChange={(e) => setForm({ ...form, notifyOnSos: e.target.checked })} /> Notify on SOS</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.canTrackEmergencies} onChange={(e) => setForm({ ...form, canTrackEmergencies: e.target.checked })} /> Time-limited Tracking</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.canViewMedicalSummary} onChange={(e) => setForm({ ...form, canViewMedicalSummary: e.target.checked })} /> Share Medical Summary</label>
        </div>
        <div className="flex justify-end">
          <button type="submit" className="rounded-xl bg-[#7025C8] px-4 py-2 font-bold text-white hover:bg-[#5c1da8] cursor-pointer">
            Add to Circle
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Circle Members ({members.length})</h4>
          {members.length === 0 ? (
            <div className="text-xs text-slate-500 py-4 text-center">No family members registered yet.</div>
          ) : (
            <div className="space-y-2.5">
              {members.map((m) => (
                <div key={m.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-[#24123B]">{m.fullName}</div>
                      <div className="text-[11px] text-slate-500">{m.relationship} • {m.phone}</div>
                    </div>
                    <button type="button" onClick={() => removeMember(m.id)} className="text-slate-400 hover:text-red-600 cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => toggleFlag(m, 'notifyOnSos')} className={`rounded-md px-2 py-0.5 text-[10px] font-bold cursor-pointer ${m.notifyOnSos ? 'bg-purple-100 text-[#7025C8]' : 'bg-slate-200 text-slate-600'}`}>
                      SOS Alert: {m.notifyOnSos ? 'ON' : 'OFF'}
                    </button>
                    <button type="button" onClick={() => toggleFlag(m, 'canTrackEmergencies')} className={`rounded-md px-2 py-0.5 text-[10px] font-bold cursor-pointer ${m.canTrackEmergencies ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>
                      Tracking: {m.canTrackEmergencies ? 'ON' : 'OFF'}
                    </button>
                    <button type="button" onClick={() => toggleFlag(m, 'canViewMedicalSummary')} className={`rounded-md px-2 py-0.5 text-[10px] font-bold cursor-pointer ${m.canViewMedicalSummary ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-600'}`}>
                      Medical Share: {m.canViewMedicalSummary ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Bell className="w-3.5 h-3.5" /> Alert Delivery Log
          </h4>
          {notifications.length === 0 ? (
            <div className="text-xs text-slate-500 py-4 text-center">No family alerts triggered yet.</div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {notifications.map((n) => (
                <div key={n.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs space-y-1">
                  <div className="flex justify-between font-bold text-[#24123B]">
                    <span>{n.recipientName}</span>
                    <span className="text-[10px] text-slate-500">{n.deliveryStatus}</span>
                  </div>
                  <div className="text-[11px] text-slate-600">{n.messageBody}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
