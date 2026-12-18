import React, { useState } from 'react';
import { Globe, MessageSquare, Mic, PhoneCall, Send, Volume2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';

interface RapidAssistWidgetProps {
  onNavigateSos?: () => void;
}

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  urgency?: string;
  detectedCategory?: string;
}

export const RapidAssistWidget: React.FC<RapidAssistWidgetProps> = ({ onNavigateSos }) => {
  const [language, setLanguage] = useState<'en' | 'pcm'>('en');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      text: 'I am RapidAssist (non-diagnostic helper). Share what happened and your nearest landmark — or tap SOS / dial 112 immediately for life-threatening emergencies.',
    },
  ]);
  const [sending, setSending] = useState(false);

  const speak = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-NG';
    window.speechSynthesis.speak(u);
  };

  const handleVoiceInput = () => {
    const SpeechRecognitionCtor =
      (window as unknown as { SpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void }; webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) return;
    const rec = new SpeechRecognitionCtor();
    rec.lang = 'en-NG';
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) setInput(transcript);
    };
    rec.start();
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || sending) return;
    const userMsg = input.trim();
    setMessages((prev) => [...prev, { role: 'user', text: userMsg }]);
    setInput('');
    setSending(true);
    try {
      const res = await authFetch('/api/v1/rapidassist/chat', {
        method: 'POST',
        body: JSON.stringify({ message: userMsg, language }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', text: data.error || 'Unable to reach RapidAssist. Please submit SOS or dial 112.' },
        ]);
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.reply,
          urgency: data.urgencySignal,
          detectedCategory: data.detectedCategory,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="bg-[#24123B] px-5 py-3.5 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-purple-300" />
          <div>
            <div className="text-sm font-bold leading-none">RapidAssist Intake Helper</div>
            <div className="text-[10px] text-purple-200 mt-0.5">Non-diagnostic AI • Never delays SOS</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg bg-white/10 p-0.5 text-[11px] font-bold">
            <Globe className="w-3.5 h-3.5 ml-1.5 text-purple-200" />
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`rounded-md px-2 py-1 cursor-pointer ${language === 'en' ? 'bg-white text-[#24123B]' : 'text-purple-100'}`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLanguage('pcm')}
              className={`rounded-md px-2 py-1 cursor-pointer ${language === 'pcm' ? 'bg-white text-[#24123B]' : 'text-purple-100'}`}
            >
              Pidgin
            </button>
          </div>
          {onNavigateSos && (
            <button
              type="button"
              onClick={onNavigateSos}
              className="rounded-lg bg-[#E53935] hover:bg-[#c62828] px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
            >
              Jump to SOS
            </button>
          )}
        </div>
      </div>

      <div className="p-4 space-y-3 max-h-72 overflow-y-auto bg-[#F5F6F8]">
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1 ${
                m.role === 'user' ? 'bg-[#7025C8] text-white' : 'bg-white border border-slate-200 text-[#24123B]'
              }`}
            >
              <p className="leading-relaxed">{m.text}</p>
              {m.role === 'assistant' && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] text-slate-500">
                  <span>{m.detectedCategory ? `Category: ${m.detectedCategory}` : ''} {m.urgency ? `• ${m.urgency}` : ''}</span>
                  <button type="button" onClick={() => speak(m.text)} className="inline-flex items-center gap-0.5 text-[#7025C8] font-semibold cursor-pointer">
                    <Volume2 className="w-3 h-3" /> Read
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <form onSubmit={handleSend} className="border-t border-slate-200 p-3 flex items-center gap-2 bg-white">
        <button
          type="button"
          onClick={handleVoiceInput}
          title="Voice input (where supported by browser)"
          className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:text-[#7025C8] cursor-pointer"
        >
          <Mic className="w-4 h-4" />
        </button>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={language === 'pcm' ? 'Tell us wetin happen and your area...' : 'Describe situation & nearest landmark...'}
          className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-[#7025C8] focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending}
          className="rounded-xl bg-[#7025C8] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#5c1da8] disabled:opacity-60 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
      <div className="px-4 py-2 bg-amber-50 border-t border-amber-100 flex items-center justify-between text-[11px] text-amber-900">
        <span>Not medical advice or diagnosis. Human dispatcher escalation always available.</span>
        <a href="tel:112" className="inline-flex items-center gap-1 font-bold text-red-700 hover:underline">
          <PhoneCall className="w-3 h-3" /> Call 112
        </a>
      </div>
    </div>
  );
};
