import React, { useEffect, useState } from 'react';
import { ScanLine, Check, Edit3, AlertCircle } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, ViolationRecord } from '../types';

interface AnprViewProps {
  user: AuthUser;
  onChanged: () => void;
}

export const AnprView: React.FC<AnprViewProps> = ({ user, onChanged }) => {
  const [records, setRecords] = useState<ViolationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [plateDraft, setPlateDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'recognized' | 'unrecognized'>('all');

  const loadRecords = async () => {
    setLoading(true);
    try {
      const res = await api.getViolations();
      setRecords(res.violations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ANPR records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRecords();
  }, []);

  const handleSavePlate = async (id: string) => {
    if (!plateDraft.trim()) return;
    setError(null);
    try {
      const res = await api.updateViolation(id, { vehiclePlate: plateDraft.trim().toUpperCase() });
      setRecords((prev) => prev.map((r) => (r.id === id ? res.violation : r)));
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update license plate.');
    }
  };

  const filtered = records.filter((r) => {
    const recognized = r.vehiclePlate !== 'Number Plate Not Recognized';
    if (filterMode === 'recognized') return recognized;
    if (filterMode === 'unrecognized') return !recognized;
    return true;
  });

  const recognizedCount = records.filter(
    (r) => r.vehiclePlate !== 'Number Plate Not Recognized'
  ).length;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Automatic Number Plate Recognition (ANPR)
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Inspect extracted vehicle plate crops, OCR confidence scores, and apply manual officer corrections where plates are partially obscured.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              filterMode === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            All ({records.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('recognized')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              filterMode === 'recognized' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Recognized ({recognizedCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('unrecognized')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              filterMode === 'unrecognized' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Unrecognized ({records.length - recognizedCount})
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          Loading ANPR detections...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          <ScanLine className="w-7 h-7 mx-auto text-slate-400 mb-2" />
          No number plate records available in this filter view.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((rec) => {
            const isUnrecognized = rec.vehiclePlate === 'Number Plate Not Recognized';
            const isEditing = editingId === rec.id;

            return (
              <div
                key={rec.id}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-slate-900">{rec.id}</span>
                  <span
                    className={`font-medium ${
                      rec.isViolation ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {rec.violationType}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-slate-950 rounded-lg overflow-hidden h-24 flex items-center justify-center">
                    {rec.plateCropUrl ? (
                      <img
                        src={rec.plateCropUrl}
                        alt={`Plate crop ${rec.id}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-[11px] text-slate-400">No plate crop</span>
                    )}
                  </div>
                  <div className="bg-slate-950 rounded-lg overflow-hidden h-24 flex items-center justify-center">
                    {rec.evidenceImageUrl ? (
                      <img
                        src={rec.evidenceImageUrl}
                        alt={`Vehicle evidence ${rec.id}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[11px] text-slate-400">No frame</span>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-2">
                  {isEditing ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={plateDraft}
                        onChange={(e) => setPlateDraft(e.target.value)}
                        placeholder="Enter plate (e.g. LD68JKV)"
                        className="flex-1 px-2.5 py-1.5 text-xs font-mono uppercase border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => handleSavePlate(rec.id)}
                        className="px-2.5 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Save
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-mono font-semibold truncate ${
                            isUnrecognized ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {rec.vehiclePlate}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          OCR Confidence: {rec.plateConfidence}%
                          {rec.plateCorrected ? ' · Manually Corrected' : ''}
                        </p>
                      </div>
                      {user.role !== 'analyst' && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(rec.id);
                            setPlateDraft(isUnrecognized ? '' : rec.vehiclePlate);
                          }}
                          className="px-2.5 py-1.5 text-xs text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Correct</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
