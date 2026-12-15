import React, { useEffect, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Camera,
  Video,
  FileImage,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  ArrowUpRight,
  MessageSquareText,
  Send,
  AlertCircle,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, DashboardMetrics } from '../types';

export type NavPageId =
  | 'dashboard'
  | 'image-detect'
  | 'video-analysis'
  | 'live-camera'
  | 'violations'
  | 'anpr'
  | 'analytics'
  | 'reports'
  | 'chatbot'
  | 'users'
  | 'settings';

interface DashboardViewProps {
  user: AuthUser;
  metrics: DashboardMetrics | null;
  loading: boolean;
  onNavigate: (page: NavPageId) => void;
}

interface HomeChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
}

const QUICK_PROMPTS = [
  'Summarize current violations and compliance rate',
  'Which records are pending review?',
  'Explain uncertain detection thresholds',
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  metrics,
  loading,
  onNavigate,
}) => {
  const [chatMessages, setChatMessages] = useState<HomeChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, chatSending]);

  const sendDashboardChat = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || chatSending) return;
    setChatError(null);

    const userMsg: HomeChatMessage = {
      id: `home_u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);
    setChatInput('');
    setChatSending(true);

    try {
      const res = await api.chatWithAssistant(
        nextHistory.map((m) => ({ role: m.role, text: m.text }))
      );
      setChatMessages((prev) => [
        ...prev,
        {
          id: `home_m_${Date.now()}`,
          role: 'model',
          text: res.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to reach AI Safety Assistant.');
    } finally {
      setChatSending(false);
    }
  };
  if (loading && !metrics) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="h-80 rounded-xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  const data = metrics ?? {
    totalVehiclesDetected: 0,
    totalRidersAnalyzed: 0,
    totalHelmetViolations: 0,
    totalCompliantRiders: 0,
    totalTripleRiding: 0,
    totalUncertainDetections: 0,
    numberPlateDetections: 0,
    todayViolations: 0,
    violationPercentage: 0,
    compliancePercentage: 0,
    categoryBreakdown: [],
    dailyTrend: [],
    weeklyTrend: [],
    monthlyTrend: [],
    sourceBreakdown: [],
    recentDetections: [],
    recentViolations: [],
  };

  const hasData = data.totalVehiclesDetected > 0 || data.recentViolations.length > 0;

  return (
    <div className="space-y-6">
      {/* Empty State Onboarding Banner when no detections have been persisted yet */}
      {!hasData && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold text-slate-900">
              No Traffic Detections Recorded Yet
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              Dashboard statistics reflect verified records stored in the database. Analyze a traffic photograph, surveillance video, or live camera stream to populate helmet compliance metrics, triple-riding counts, and ANPR records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('image-detect')}
              className="px-4 py-2.5 bg-[#0B162C] hover:bg-slate-800 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <FileImage className="w-4 h-4" />
              <span>Analyze Image</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('video-analysis')}
              className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-medium rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Video className="w-4 h-4" />
              <span>Analyze Video</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('live-camera')}
              className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-medium rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>Live Camera</span>
            </button>
          </div>
        </div>
      )}

      {/* Primary KPI Grid (all figures sourced strictly from SQLite) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Vehicles Detected</p>
          <p className="text-3xl font-semibold font-mono tabular-nums text-slate-900 mt-2">
            {data.totalVehiclesDetected}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {data.totalRidersAnalyzed} associated riders analyzed
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Helmet Violations</p>
            <ShieldAlert className="w-4 h-4 text-red-600" />
          </div>
          <p className="text-3xl font-semibold font-mono tabular-nums text-red-600 mt-2">
            {data.totalHelmetViolations}
          </p>
          <p className="text-xs text-red-700 mt-2">
            {data.violationPercentage}% vehicle violation rate
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Total Compliant Riders</p>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-3xl font-semibold font-mono tabular-nums text-emerald-600 mt-2">
            {data.totalCompliantRiders}
          </p>
          <p className="text-xs text-emerald-700 mt-2">
            {data.compliancePercentage}% verified helmet compliance
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Triple-Riding Violations</p>
            <AlertTriangle className="w-4 h-4 text-red-600" />
          </div>
          <p className="text-3xl font-semibold font-mono tabular-nums text-red-600 mt-2">
            {data.totalTripleRiding}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            3+ riders detected on single motorcycle
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Number Plate Detections</p>
          <p className="text-3xl font-semibold font-mono tabular-nums text-slate-900 mt-2">
            {data.numberPlateDetections}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            Plates extracted via ANPR OCR
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Today&apos;s Violation Count</p>
          <p className="text-3xl font-semibold font-mono tabular-nums text-slate-900 mt-2">
            {data.todayViolations}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            Active violations logged today
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Uncertain / Manual Review</p>
          <p className="text-3xl font-semibold font-mono tabular-nums text-amber-600 mt-2">
            {data.totalUncertainDetections}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            Flagged for officer verification
          </p>
        </div>

        <div className="bg-[#0B162C] border border-slate-800 rounded-xl p-5 text-white flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-slate-300">Violation Percentage</p>
            <p className="text-3xl font-semibold font-mono tabular-nums text-white mt-2">
              {data.violationPercentage}%
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('analytics')}
            className="text-xs text-slate-300 hover:text-white flex items-center gap-1 mt-2 w-fit cursor-pointer"
          >
            <span>Open full analytics</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Trend & Weekly/Monthly Graphs */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Daily Violation &amp; Compliance Trend
              </h3>
              <p className="text-xs text-slate-500">
                Daily breakdown from persisted detection runs
              </p>
            </div>
          </div>
          {data.dailyTrend.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
              No daily trend data yet. Run an image, video, or webcam analysis to populate charts.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.dailyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area
                    type="monotone"
                    dataKey="violations"
                    name="Violations"
                    stroke="#DC2626"
                    fill="#FEE2E2"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="compliant"
                    name="Compliant Riders"
                    stroke="#16A34A"
                    fill="#DCFCE7"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-base font-semibold text-slate-900">Weekly &amp; Monthly Summary</h3>
          <p className="text-xs text-slate-500 mb-4">
            Weekly detection totals across recorded periods
          </p>
          {data.weeklyTrend.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg text-center px-4">
              Weekly statistics will appear here once detections are saved.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.weeklyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="week" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="violations" name="Violations" fill="#DC2626" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="compliant" name="Compliant" fill="#16A34A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Recent Detection Activity & Recent Violation Queue */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Recent Detection Activity</h3>
              <p className="text-xs text-slate-500">Latest processed image, video, and live feeds</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('image-detect')}
              className="text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              New Analysis
            </button>
          </div>
          {data.recentDetections.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No detection runs stored yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Run ID</th>
                    <th className="py-2.5 px-4 font-medium">Source</th>
                    <th className="py-2.5 px-4 font-medium text-right">Bikes</th>
                    <th className="py-2.5 px-4 font-medium text-right">Violations</th>
                    <th className="py-2.5 px-4 font-medium text-right">Compliant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentDetections.map((det) => (
                    <tr key={det.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-800">{det.id}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        <span className="font-medium text-slate-800 capitalize">{det.sourceType}</span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="truncate max-w-[140px] inline-block align-bottom">
                          {det.sourceName}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                        {det.motorcyclesCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-red-600 font-medium">
                        {det.violationCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-emerald-600 font-medium">
                        {det.compliantCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Recent Violation Records</h3>
              <p className="text-xs text-slate-500">Latest citations &amp; verification statuses</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('violations')}
              className="text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              View All Records
            </button>
          </div>
          {data.recentViolations.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No violation records saved yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Violation ID</th>
                    <th className="py-2.5 px-4 font-medium">Plate</th>
                    <th className="py-2.5 px-4 font-medium">Category</th>
                    <th className="py-2.5 px-4 font-medium text-right">Conf.</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentViolations.map((vio) => (
                    <tr key={vio.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-800">{vio.id}</td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700">
                        {vio.vehiclePlate}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-xs font-medium ${
                          vio.isViolation
                            ? 'text-red-700'
                            : vio.violationType === 'Uncertain Helmet Status'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {vio.violationType}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                        {vio.confidence}%
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">{vio.reviewStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Embedded AI Safety Assistant Chatbot on Home Screen */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#0B162C] text-white flex items-center justify-center shrink-0">
              <MessageSquareText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                AI Safety Assistant
              </h3>
              <p className="text-xs text-slate-500">
                Ask questions about live violations, ANPR plates, compliance rates, or road safety rules
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {chatMessages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setChatMessages([]);
                  setChatError(null);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('chatbot')}
              className="text-xs font-medium text-slate-700 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
            >
              <span>Open Full Assistant</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="p-5 bg-slate-50/60 space-y-4">
          {chatMessages.length === 0 ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <p className="text-xs text-slate-600">
                Quick prompts grounded in your live database records:
              </p>
              <div className="flex flex-wrap gap-2">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={chatSending}
                    onClick={() => void sendDashboardChat(prompt)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:border-slate-400 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
              {chatMessages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-4 py-2.5 text-xs leading-relaxed ${
                        isUser
                          ? 'bg-[#0B162C] text-white'
                          : 'bg-white border border-slate-200 text-slate-800'
                      }`}
                    >
                      <p className={`text-[11px] mb-1 ${isUser ? 'text-slate-300' : 'text-slate-500'}`}>
                        {isUser ? user.name : 'Safety Assistant'} · <span className="font-mono">{msg.timestamp}</span>
                      </p>
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                    </div>
                  </div>
                );
              })}
              {chatSending && (
                <div className="text-xs text-slate-500">
                  Querying live records and preparing response...
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
          )}

          {chatError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{chatError}</span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendDashboardChat(chatInput);
            }}
            className="flex items-center gap-2.5"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              disabled={chatSending}
              placeholder="Ask the AI Safety Assistant about violations, plates, or compliance..."
              className="flex-1 px-3.5 py-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-100"
            />
            <button
              type="submit"
              disabled={chatSending || !chatInput.trim()}
              className="px-4 py-2.5 bg-[#0B162C] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
