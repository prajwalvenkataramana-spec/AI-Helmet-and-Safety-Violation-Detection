import React, { useEffect, useState } from 'react';
import { Sparkles, Download, FileText, AlertCircle } from 'lucide-react';
import { api } from '../lib/api';
import { exportReportToCsv, exportReportToPdf } from '../lib/exportUtils';
import type { AuthUser, SafetyReport } from '../types';

interface ReportsViewProps {
  user: AuthUser;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ user }) => {
  const [reports, setReports] = useState<SafetyReport[]>([]);
  const [selected, setSelected] = useState<SafetyReport | null>(null);
  const [reportType, setReportType] = useState<'daily' | 'weekly' | 'monthly' | 'custom'>('daily');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [generating, setGenerating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getReports()
      .then((res) => {
        setReports(res.reports);
        if (res.reports.length > 0) setSelected(res.reports[0]);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load reports.'))
      .finally(() => setLoading(false));
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setError(null);
    try {
      const res = await api.generateReport({
        reportType,
        startDate: reportType === 'custom' ? startDate : undefined,
        endDate,
      });
      setReports((prev) => [res.report, ...prev]);
      setSelected(res.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate AI safety report.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Report Generator Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="text-base font-semibold text-slate-900">
          AI-Generated Road Safety Reports
        </h2>
        <p className="text-xs text-slate-500 mt-1 mb-5">
          Compile verified detection records for a selected period and generate executive observations and safety recommendations via Gemini API.
        </p>

        <form onSubmit={handleGenerate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Report Period
            </label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value as typeof reportType)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="daily">Daily Report</option>
              <option value="weekly">Weekly Report (7 Days)</option>
              <option value="monthly">Monthly Report (30 Days)</option>
              <option value="custom">Custom Date Range</option>
            </select>
          </div>

          {reportType === 'custom' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Start Date
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              {reportType === 'daily' ? 'Report Date' : 'End Date'}
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div className="lg:col-span-2 flex justify-start lg:justify-end">
            {user.role !== 'analyst' ? (
              <button
                type="submit"
                disabled={generating}
                className="px-4 py-2.5 bg-[#0B162C] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{generating ? 'Generating AI Report...' : 'Generate Safety Report'}</span>
              </button>
            ) : (
              <p className="text-xs text-slate-500">
                Report generation requires Officer or Admin privileges.
              </p>
            )}
          </div>
        </form>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Saved Report Archive */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Generated Reports</h3>
          {loading ? (
            <p className="text-xs text-slate-500">Loading archive...</p>
          ) : reports.length === 0 ? (
            <p className="text-xs text-slate-500">
              No reports generated yet. Use the form above to compile your first AI-powered safety report.
            </p>
          ) : (
            <div className="space-y-2">
              {reports.map((rpt) => (
                <button
                  key={rpt.id}
                  type="button"
                  onClick={() => setSelected(rpt)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    selected?.id === rpt.id
                      ? 'border-slate-900 bg-slate-50'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-900 truncate">{rpt.title}</p>
                  <p className="text-[11px] font-mono text-slate-500 mt-1">
                    {rpt.id} · {new Date(rpt.createdAt).toLocaleDateString()}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Report Document Viewer */}
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-6">
          {!selected ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Select or generate a report to view detailed metrics, evidence, and AI observations.
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs font-medium text-slate-500">
                    AI-Based Helmet and Safety Violation Detection System
                  </p>
                  <h3 className="text-lg font-semibold text-slate-900 mt-0.5">
                    {selected.title}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 font-mono">
                    {selected.id} · Generated {new Date(selected.createdAt).toLocaleString()} · By {selected.generatedBy}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => exportReportToCsv(selected)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportReportToPdf(selected)}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-[#0B162C] hover:bg-slate-800 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <span className="text-slate-500">Vehicles Detected</span>
                  <p className="text-xl font-mono font-semibold text-slate-900 mt-1">
                    {selected.metrics.totalVehiclesDetected}
                  </p>
                </div>
                <div className="p-3 bg-red-50 rounded-lg border border-red-200">
                  <span className="text-red-700">Total Violations</span>
                  <p className="text-xl font-mono font-semibold text-red-700 mt-1">
                    {selected.metrics.totalViolations}
                  </p>
                </div>
                <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200">
                  <span className="text-emerald-700">Helmet Compliance</span>
                  <p className="text-xl font-mono font-semibold text-emerald-700 mt-1">
                    {selected.metrics.helmetCompliancePct}%
                  </p>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <span className="text-slate-500">Triple Riding</span>
                  <p className="text-xl font-mono font-semibold text-slate-900 mt-1">
                    {selected.metrics.tripleRidingCount}
                  </p>
                </div>
              </div>

              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">
                  AI-Generated Observations
                </h4>
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  {selected.aiSummary}
                </p>
              </div>

              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">
                  Road Safety Recommendations
                </h4>
                <ul className="space-y-2 text-sm text-slate-700 list-decimal list-inside">
                  {selected.recommendations.map((rec, i) => (
                    <li key={i} className="leading-relaxed">
                      {rec}
                    </li>
                  ))}
                </ul>
              </div>

              {selected.evidenceSamples.length > 0 && (
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 mb-3">
                    Violation Evidence Snapshots
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {selected.evidenceSamples.map((ev) => (
                      <div
                        key={ev.id}
                        className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50"
                      >
                        {ev.evidenceImageUrl && (
                          <img
                            src={ev.evidenceImageUrl}
                            alt={`Evidence ${ev.id}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-28 object-cover"
                          />
                        )}
                        <div className="p-2.5 text-xs">
                          <p className="font-medium text-red-700 truncate">{ev.violationType}</p>
                          <p className="font-mono text-slate-600 mt-0.5">
                            {ev.vehiclePlate} · {ev.confidence}%
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
