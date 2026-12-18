import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatNgn } from '../../types/rapid.ts';

interface PlanItem {
  id: string;
  planCode: string;
  name: string;
  membershipType: string;
  priceNgn: string;
  billingCycle: string;
  maxBeneficiaries: number;
  benefitsJson: string[];
  coverageLimitsText: string;
}

interface UserMembership {
  id: string;
  status: string;
  sponsorName: string;
  expiresAt: string;
  paymentReference: string;
  autoDebitAuthorized: boolean;
  plan: PlanItem | null;
}

export const RapidCareMembershipPanel: React.FC = () => {
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [memberships, setMemberships] = useState<UserMembership[]>([]);
  const [policyNotice, setPolicyNotice] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, mRes] = await Promise.all([
        fetch('/api/v1/memberships/plans'),
        authFetch('/api/v1/memberships/me'),
      ]);
      if (pRes.ok) {
        const pd = await pRes.json();
        setPlans(pd.plans ?? []);
        setPolicyNotice(pd.policyNotice ?? '');
      }
      if (mRes.ok) {
        const md = await mRes.json();
        setMemberships(md.memberships ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleEnroll = async (planId: string) => {
    const res = await authFetch('/api/v1/memberships/enroll', {
      method: 'POST',
      body: JSON.stringify({ planId, autoDebitAuthorized: false }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(data.paymentNotice || 'Enrollment created.');
      await loadData();
    }
  };

  if (loading) return <div className="p-4 text-xs text-slate-500">Loading RapidCare coverage plans...</div>;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[#7025C8]/20 bg-[#F4F0FA] p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#7025C8] shrink-0 mt-0.5" />
        <div className="text-xs text-[#24123B] space-y-1">
          <div className="font-bold">RapidCare Membership & Non-Discrimination Policy</div>
          <p className="text-slate-700">
            {policyNotice || 'Emergency assistance is never withheld because a person is not a member. Membership never overrides clinically more urgent emergencies.'}
          </p>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
          {notice}
        </div>
      )}

      {memberships.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">My Memberships</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {memberships.map((m) => (
              <div key={m.id} className="rounded-xl border border-slate-200 p-4 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#24123B]">{m.plan?.name ?? 'RapidCare Plan'}</span>
                  <span className="rounded-md bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-[#7025C8]">{m.status}</span>
                </div>
                <div className="text-slate-600">Sponsor: {m.sponsorName}</div>
                <div className="text-slate-600">Ref: <span className="font-mono">{m.paymentReference}</span></div>
                <div className="text-[11px] text-slate-500">
                  Valid until {new Date(m.expiresAt).toLocaleDateString()} • Auto-debit: {m.autoDebitAuthorized ? 'Authorised' : 'Off'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {plans.map((p) => (
          <div key={p.id} className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#7025C8]">{p.membershipType}</span>
                <span className="text-[11px] font-semibold text-slate-500">Up to {p.maxBeneficiaries} beneficiary(ies)</span>
              </div>
              <h4 className="text-base font-extrabold text-[#24123B]">{p.name}</h4>
              <div className="text-xl font-black text-[#7025C8]">
                {formatNgn(Number(p.priceNgn))} <span className="text-xs font-semibold text-slate-500">/ {p.billingCycle.toLowerCase()}</span>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-700 pt-1">
                {(p.benefitsJson ?? []).map((b, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-slate-500 pt-1">{p.coverageLimitsText}</p>
            </div>
            <button
              type="button"
              onClick={() => handleEnroll(p.id)}
              className="w-full rounded-xl bg-[#7025C8] py-2 text-xs font-bold text-white hover:bg-[#5c1da8] cursor-pointer"
            >
              Request Enrollment (No Auto-Debit)
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
