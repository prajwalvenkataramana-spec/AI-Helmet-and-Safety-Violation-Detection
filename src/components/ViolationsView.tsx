import React, { useEffect, useState } from 'react';
import {
  Search,
  CheckCircle2,
  XCircle,
  Trash2,
  Eye,
  Download,
  FileText,
  X,
  AlertCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { exportViolationsToCsv, exportViolationsToPdf } from '../lib/exportUtils';
import type { AuthUser, ViolationRecord } from '../types';

interface ViolationsViewProps {
  user: AuthUser;
  onChanged: () => void;
}

export const ViolationsView: React.FC<ViolationsViewProps> = ({ user, onChanged }) => {
  const [violations, setViolations] = useState<ViolationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Modal & inline delete confirmation
  const [selected, setSelected] = useState<ViolationRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  const loadViolations = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getViolations({
        search,
        type: typeFilter,
        status: statusFilter,
        dateFrom,
        dateTo,
      });
      setViolations(res.violations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load violation records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadViolations();
  }, [typeFilter, statusFilter, dateFrom, dateTo]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadViolations();
  };

  const handleReview = async (id: string, reviewStatus: 'Verified' | 'Rejected') => {
    setBusyId(id);
    setError(null);
    try {
      const res = await api.updateViolation(id, { reviewStatus });
      setViolations((prev) => prev.map((v) => (v.id === id ? res.violation : v)));
      if (selected?.id === id) setSelected(res.violation);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveNote = async () => {
    if (!selected) return;
    setBusyId(selected.id);
    try {
      const res = await api.updateViolation(selected.id, { notes: noteDraft });
      setViolations((prev) => prev.map((v) => (v.id === selected.id ? res.violation : v)));
      setSelected(res.violation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save officer note.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      await api.deleteViolation(id);
      setViolations((prev) => prev.filter((v) => v.id !== id));
      setConfirmDeleteId(null);
      if (selected?.id === id) setSelected(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete record.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Search, Filter & Export Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <form onSubmit={handleSearchSubmit} className="flex-1 flex items-center gap-2 max-w-lg">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID, registration plate, or violation type..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <button
              type="submit"
              className="px-3.5 py-2 bg-[#0B162C] hover:bg-slate-800 text-white text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
            >
              Search
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={violations.length === 0}
              onClick={() => exportViolationsToCsv(violations)}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              disabled={violations.length === 0}
              onClick={() => exportViolationsToPdf(violations)}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Violation Category
            </label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="All">All Categories</option>
              <option value="No Helmet">No Helmet</option>
              <option value="Triple Riding">Triple Riding</option>
              <option value="No Helmet & Triple Riding">No Helmet &amp; Triple Riding</option>
              <option value="Uncertain Helmet Status">Uncertain Helmet Status</option>
              <option value="Compliant Check">Compliant Check</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Review Status
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="All">All Statuses</option>
              <option value="Pending">Pending Review</option>
              <option value="Verified">Verified</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Violations Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Loading violation records...
          </div>
        ) : violations.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No matching violation records found. Adjust filters or analyze new traffic media.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-medium">Violation ID</th>
                  <th className="py-3 px-4 font-medium">Date &amp; Time</th>
                  <th className="py-3 px-4 font-medium">Vehicle Plate</th>
                  <th className="py-3 px-4 font-medium">Violation Type</th>
                  <th className="py-3 px-4 font-medium text-right">Conf.</th>
                  <th className="py-3 px-4 font-medium">Evidence</th>
                  <th className="py-3 px-4 font-medium">Source</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {violations.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-medium text-slate-900">{v.id}</td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {new Date(v.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-800">{v.vehiclePlate}</td>
                    <td
                      className={`py-3 px-4 font-medium ${
                        v.isViolation
                          ? 'text-red-700'
                          : v.violationType === 'Uncertain Helmet Status'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {v.violationType}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {v.confidence}%
                    </td>
                    <td className="py-3 px-4">
                      {v.evidenceImageUrl ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(v);
                            setNoteDraft(v.notes || '');
                          }}
                          className="block rounded overflow-hidden border border-slate-200 hover:border-slate-400 cursor-pointer"
                        >
                          <img
                            src={v.evidenceImageUrl}
                            alt={`Evidence ${v.id}`}
                            referrerPolicy="no-referrer"
                            className="w-14 h-9 object-cover"
                          />
                        </button>
                      ) : (
                        <span className="text-slate-400">None</span>
                      )}
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-600">
                      {v.sourceType}
                      {v.timestampInVideo ? ` (${v.timestampInVideo})` : ''}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-medium ${
                          v.reviewStatus === 'Verified'
                            ? 'text-emerald-700'
                            : v.reviewStatus === 'Rejected'
                              ? 'text-slate-500'
                              : 'text-amber-700'
                        }`}
                      >
                        {v.reviewStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          title="View Evidence"
                          onClick={() => {
                            setSelected(v);
                            setNoteDraft(v.notes || '');
                          }}
                          className="p-1.5 rounded hover:bg-slate-200 text-slate-700 cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {user.role !== 'analyst' && (
                          <>
                            <button
                              type="button"
                              title="Mark Verified"
                              disabled={busyId === v.id}
                              onClick={() => handleReview(v.id, 'Verified')}
                              className="p-1.5 rounded hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              title="Mark Rejected"
                              disabled={busyId === v.id}
                              onClick={() => handleReview(v.id, 'Rejected')}
                              className="p-1.5 rounded hover:bg-amber-100 text-amber-700 cursor-pointer"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>

                            {confirmDeleteId === v.id ? (
                              <span className="inline-flex items-center gap-1 ml-1">
                                <button
                                  type="button"
                                  disabled={busyId === v.id}
                                  onClick={() => handleDelete(v.id)}
                                  className="px-2 py-1 bg-red-600 text-white rounded text-[11px] font-medium cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[11px] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                title="Delete Record"
                                onClick={() => setConfirmDeleteId(v.id)}
                                className="p-1.5 rounded hover:bg-red-100 text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detailed Evidence Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Evidence Record {selected.id}
                </h3>
                <p className="text-xs text-slate-500">
                  Detection {selected.detectionId} · {new Date(selected.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {selected.evidenceImageUrl && (
                <div className="bg-slate-950 rounded-lg overflow-hidden flex justify-center p-2">
                  <img
                    src={selected.evidenceImageUrl}
                    alt={`Violation ${selected.id}`}
                    referrerPolicy="no-referrer"
                    className="max-h-80 object-contain"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-slate-500">Violation Category</span>
                  <p className="text-sm font-semibold text-slate-900">{selected.violationType}</p>
                  <p className="text-slate-600 font-mono">Confidence: {selected.confidence}%</p>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-3">
                  {selected.plateCropUrl && (
                    <img
                      src={selected.plateCropUrl}
                      alt="Plate ROI"
                      referrerPolicy="no-referrer"
                      className="w-24 h-12 object-cover rounded border border-slate-300 bg-white"
                    />
                  )}
                  <div>
                    <span className="text-slate-500">ANPR Plate</span>
                    <p className="text-sm font-mono font-semibold text-slate-900">
                      {selected.vehiclePlate}
                    </p>
                    <p className="text-slate-600 font-mono">OCR: {selected.plateConfidence}%</p>
                  </div>
                </div>
              </div>

              {selected.uncertaintyReason && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  Uncertainty Notice: {selected.uncertaintyReason}
                </div>
              )}

              {user.role !== 'analyst' && (
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Officer Verification Notes
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Add verification observations..."
                        className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={handleSaveNote}
                        className="px-3.5 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg cursor-pointer"
                      >
                        Save Note
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={() => handleReview(selected.id, 'Verified')}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-lg cursor-pointer"
                      >
                        Mark as Verified
                      </button>
                      <button
                        type="button"
                        disabled={busyId === selected.id}
                        onClick={() => handleReview(selected.id, 'Rejected')}
                        className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-medium rounded-lg cursor-pointer"
                      >
                        Mark as Rejected
                      </button>
                    </div>
                    <span className="text-xs text-slate-500">
                      Current Status: <strong>{selected.reviewStatus}</strong>
                      {selected.reviewedBy ? ` by ${selected.reviewedBy}` : ''}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
