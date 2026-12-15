import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquareText,
  Send,
  Trash2,
  Copy,
  Check,
  AlertCircle,
  ShieldAlert,
  User,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, DashboardMetrics, SystemSettings } from '../types';

interface ChatbotViewProps {
  user: AuthUser;
  metrics: DashboardMetrics | null;
  settings: SystemSettings;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
}

const STARTER_PROMPTS = [
  'Summarize current helmet compliance and violation totals from the database.',
  'List any pending violation records and license plates that need review.',
  'Explain how uncertain detections and blurry or low-light frames are handled.',
  'Draft a short enforcement briefing for triple-riding and helmet safety.',
];

export const ChatbotView: React.FC<ChatbotViewProps> = ({
  user,
  metrics,
  settings,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const sendMessageText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending) return;

    setError(null);
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    try {
      const res = await api.chatWithAssistant(
        nextHistory.map((m) => ({ role: m.role, text: m.text }))
      );
      const modelMsg: ChatMessage = {
        id: `m_${Date.now()}`,
        role: 'model',
        text: res.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, modelMsg]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reach AI Safety Assistant.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessageText(input);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const pendingCount =
    metrics?.recentViolations.filter((v) => v.reviewStatus === 'Pending').length ?? 0;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-4 gap-6 items-start">
      {/* Main Conversation Column */}
      <div className="xl:col-span-3 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[580px] max-h-[calc(100vh-11rem)]">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">
              AI Safety Enforcement Assistant
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ask questions about stored violation records, ANPR detections, compliance trends, or road safety protocols.
            </p>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setError(null);
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Chat</span>
            </button>
          )}
        </div>

        {/* Scrollable Message Thread */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/50">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col justify-center items-center text-center max-w-xl mx-auto py-8">
              <div className="w-11 h-11 rounded-xl bg-[#0B162C] text-white flex items-center justify-center mb-4">
                <MessageSquareText className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-slate-900">
                Traffic Safety Intelligence Chat
              </h3>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed mb-6">
                Grounded in your live SQLite enforcement database and active vision thresholds. Select a prompt below or ask your own question.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full text-left">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendMessageText(prompt)}
                    className="p-3.5 rounded-lg bg-white border border-slate-200 hover:border-slate-400 text-xs text-slate-800 leading-relaxed transition-colors text-left cursor-pointer disabled:opacity-60"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-4 py-3 ${
                        isUser
                          ? 'bg-[#0B162C] text-white'
                          : 'bg-white border border-slate-200 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-4 mb-1.5">
                        <span
                          className={`text-[11px] font-medium flex items-center gap-1.5 ${
                            isUser ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          {isUser ? (
                            <>
                              <User className="w-3 h-3" />
                              <span>{user.name}</span>
                            </>
                          ) : (
                            <>
                              <ShieldAlert className="w-3 h-3 text-red-600" />
                              <span>Safety Assistant</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{msg.timestamp}</span>
                        </span>

                        {!isUser && (
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.text)}
                            className="text-slate-400 hover:text-slate-700 cursor-pointer"
                            title="Copy response"
                          >
                            {copiedId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>

                      <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                    </div>
                  </div>
                );
              })}

              {sending && (
                <div className="flex justify-start">
                  <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-500">
                    Analyzing live records and preparing response...
                  </div>
                </div>
              )}
              <div ref={endRef} />
            </>
          )}
        </div>

        {error && (
          <div className="mx-5 mt-3 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Composer */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 bg-white rounded-b-xl">
          <div className="flex items-center gap-2.5">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder="Ask about violations, compliance rates, ANPR plates, or safety protocols..."
              className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="px-4 py-2.5 bg-[#0B162C] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Send</span>
            </button>
          </div>
        </form>
      </div>

      {/* Live Database Grounding Context Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Live Context Snapshot</h3>
          <p className="text-xs text-slate-500 mt-1">
            Database figures supplied to the assistant on every turn.
          </p>
        </div>

        <div className="space-y-2.5 text-xs">
          <div className="flex items-center justify-between py-2 border-b border-slate-100">
            <span className="text-slate-600">Vehicles Detected</span>
            <span className="font-mono font-semibold text-slate-900">
              {metrics?.totalVehiclesDetected ?? 0}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 border-b border-slate-100">
            <span className="text-slate-600">Helmet Violations</span>
            <span className="font-mono font-semibold text-red-600">
              {metrics?.totalHelmetViolations ?? 0}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 border-b border-slate-100">
            <span className="text-slate-600">Compliant Riders</span>
            <span className="font-mono font-semibold text-emerald-600">
              {metrics?.totalCompliantRiders ?? 0}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 border-b border-slate-100">
            <span className="text-slate-600">Triple Riding</span>
            <span className="font-mono font-semibold text-slate-900">
              {metrics?.totalTripleRiding ?? 0}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 border-b border-slate-100">
            <span className="text-slate-600">Recent Pending Reviews</span>
            <span className="font-mono font-semibold text-amber-700">{pendingCount}</span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-slate-600">Helmet Threshold</span>
            <span className="font-mono font-semibold text-slate-900">
              {Math.round(settings.helmetConfidenceThreshold * 100)}%
            </span>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100">
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Responses are grounded strictly in saved database records. Run detections in Image, Video, or Live Camera modules to update context.
          </p>
        </div>
      </div>
    </div>
  );
};
