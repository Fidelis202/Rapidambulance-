import React, { useEffect, useState } from 'react';
import { PhoneCall, Radio, Smartphone, WifiOff } from 'lucide-react';

interface ChannelStatusPayload {
  channels: {
    mobileWebSos: { status: string; description: string };
    smsIntake: { status: string; formatExample: string; note: string };
    ussdIntake: { status: string; sampleCode: string };
    whatsappIntake: { status: string; note: string };
    voiceFallback: { status: string; nationalEmergencyLine: string; note: string };
  };
}

export const LowNetworkChannelsPanel: React.FC = () => {
  const [data, setData] = useState<ChannelStatusPayload | null>(null);

  useEffect(() => {
    fetch('/api/v1/emergency-channels/status')
      .then((r) => r.json())
      .then((d) => setData(d))
      .catch(() => setData(null));
  }, []);

  const badge = (s?: string) => {
    if (s === 'ACTIVE' || s === 'CONFIGURED') return 'bg-emerald-100 text-emerald-800';
    return 'bg-amber-100 text-amber-800';
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[#24123B] flex items-center gap-2">
          <WifiOff className="w-4 h-4 text-[#7025C8]" /> Low-Network Emergency Access Channels
        </h3>
        <a href="tel:112" className="inline-flex items-center gap-1 rounded-lg bg-[#E53935] px-3 py-1 text-xs font-bold text-white">
          <PhoneCall className="w-3.5 h-3.5" /> Dial 112
        </a>
      </div>

      {data && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 space-y-1">
            <div className="flex justify-between font-bold text-[#24123B]">
              <span className="flex items-center gap-1.5"><Smartphone className="w-3.5 h-3.5 text-[#7025C8]" /> SMS Emergency Intake</span>
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${badge(data.channels.smsIntake.status)}`}>{data.channels.smsIntake.status}</span>
            </div>
            <div className="font-mono text-[11px] bg-white rounded border border-slate-200 px-2 py-1">{data.channels.smsIntake.formatExample}</div>
            <p className="text-[11px] text-slate-500">{data.channels.smsIntake.note}</p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 space-y-1">
            <div className="flex justify-between font-bold text-[#24123B]">
              <span className="flex items-center gap-1.5"><Radio className="w-3.5 h-3.5 text-[#7025C8]" /> USSD Emergency Code</span>
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${badge(data.channels.ussdIntake.status)}`}>{data.channels.ussdIntake.status}</span>
            </div>
            <div className="font-mono text-[11px]">{data.channels.ussdIntake.sampleCode}</div>
            <p className="text-[11px] text-slate-500">Backend state machine ready for telecom aggregator activation.</p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 space-y-1">
            <div className="flex justify-between font-bold text-[#24123B]">
              <span>WhatsApp Business Intake</span>
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${badge(data.channels.whatsappIntake.status)}`}>{data.channels.whatsappIntake.status}</span>
            </div>
            <p className="text-[11px] text-slate-500">{data.channels.whatsappIntake.note}</p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5 space-y-1">
            <div className="flex justify-between font-bold text-[#24123B]">
              <span>Voice & National 112 Fallback</span>
              <span className="rounded px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800">ACTIVE</span>
            </div>
            <p className="text-[11px] text-slate-500">{data.channels.voiceFallback.note}</p>
          </div>
        </div>
      )}
    </div>
  );
};
