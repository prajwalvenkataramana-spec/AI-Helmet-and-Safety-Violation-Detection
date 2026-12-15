import React, { useRef, useState } from 'react';
import { Save, Upload, CheckCircle2, AlertCircle } from 'lucide-react';
import { api } from '../lib/api';
import { getLoadedModelStatus, loadCustomOnnxModel } from '../lib/visionPipeline';
import type { AuthUser, SystemSettings } from '../types';

interface SettingsViewProps {
  settings: SystemSettings;
  user: AuthUser;
  onUpdated: (next: SystemSettings) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  user,
  onUpdated,
}) => {
  const onnxInputRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState<SystemSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const modelStatus = getLoadedModelStatus();

  const isAdmin = user.role === 'admin';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateSettings(draft);
      setDraft(res.settings);
      onUpdated(res.settings);
      setNotice('System thresholds and model configuration updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleOnnxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.onnx')) {
      setError('Please select a valid .onnx trained YOLOv8/YOLO11 helmet detection model file.');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const loadedName = await loadCustomOnnxModel(file);
      const nextDraft: SystemSettings = {
        ...draft,
        inferenceEngine: 'onnx_custom',
        customOnnxModelName: loadedName,
      };
      setDraft(nextDraft);
      if (isAdmin) {
        const res = await api.updateSettings(nextDraft);
        onUpdated(res.settings);
      }
      setNotice(`Loaded ONNX Runtime session for "${loadedName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ONNX model.');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Detection Confidence &amp; Safety Rules
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Calibrate sensitivity thresholds. Detections below the helmet threshold are marked Uncertain instead of falsely accusing riders.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700 mb-1.5">
                <span>Helmet Threshold</span>
                <span className="font-mono">{Math.round(draft.helmetConfidenceThreshold * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.35}
                max={0.9}
                step={0.01}
                disabled={!isAdmin}
                value={draft.helmetConfidenceThreshold}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, helmetConfidenceThreshold: Number(e.target.value) }))
                }
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700 mb-1.5">
                <span>Motorcycle Threshold</span>
                <span className="font-mono">{Math.round(draft.motorcycleConfidenceThreshold * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.25}
                max={0.85}
                step={0.01}
                disabled={!isAdmin}
                value={draft.motorcycleConfidenceThreshold}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    motorcycleConfidenceThreshold: Number(e.target.value),
                  }))
                }
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700 mb-1.5">
                <span>ANPR OCR Threshold</span>
                <span className="font-mono">{draft.ocrConfidenceThreshold}%</span>
              </div>
              <input
                type="range"
                min={25}
                max={90}
                step={1}
                disabled={!isAdmin}
                value={draft.ocrConfidenceThreshold}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, ocrConfidenceThreshold: Number(e.target.value) }))
                }
                className="w-full"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={draft.tripleRidingEnabled}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, tripleRidingEnabled: e.target.checked }))
                }
                className="mt-0.5"
              />
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  Triple Riding Violation Rule
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Flag motorcycles carrying 3 or more associated seated riders.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={draft.safetyEquipmentCheckEnabled}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, safetyEquipmentCheckEnabled: e.target.checked }))
                }
                className="mt-0.5"
              />
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  Protective Safety Gear Advisory
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Evaluate torso region for protective riding apparel vs. minimal coverage.
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Model & Backend Engine Configuration */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              AI Model &amp; Inference Engine Configuration
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Use the built-in browser neural engine, load a custom trained YOLOv8 ONNX weights file, or point to the optional Python FastAPI service in <code className="font-mono">/python_backend</code>.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Active Detection Pipeline
              </label>
              <select
                disabled={!isAdmin}
                value={draft.inferenceEngine}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    inferenceEngine: e.target.value as SystemSettings['inferenceEngine'],
                  }))
                }
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="tfjs_coco_cv">
                  TensorFlow.js MobileNetV2-SSD + Head-ROI CV + Tesseract ANPR
                </option>
                <option value="onnx_custom">
                  Custom Trained YOLOv8 ONNX Model (onnxruntime-web)
                </option>
                <option value="python_fastapi">
                  External Python FastAPI (YOLOv8 + OpenCV + EasyOCR)
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Database Storage Driver
              </label>
              <div className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-700">
                {draft.databaseMode === 'postgresql'
                  ? 'PostgreSQL (via DATABASE_URL)'
                  : 'SQLite Local Store (./data/traffic_safety.db)'}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-800">
                Custom YOLOv8 Helmet ONNX Weights
              </p>
              <p className="text-[11px] text-slate-500">
                {modelStatus.customOnnxLoaded
                  ? `Session active: ${modelStatus.customOnnxName}`
                  : draft.customOnnxModelName
                    ? `Configured: ${draft.customOnnxModelName} (re-upload .onnx file to activate browser session)`
                    : 'No custom .onnx weights uploaded'}
              </p>
            </div>
            <div>
              <input
                ref={onnxInputRef}
                type="file"
                accept=".onnx"
                onChange={handleOnnxUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={!isAdmin}
                onClick={() => onnxInputRef.current?.click()}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Load .ONNX Model</span>
              </button>
            </div>
          </div>

          {draft.inferenceEngine === 'python_fastapi' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Python FastAPI Inference Endpoint URL
              </label>
              <input
                type="url"
                disabled={!isAdmin}
                value={draft.pythonApiUrl}
                onChange={(e) => setDraft((d) => ({ ...d, pythonApiUrl: e.target.value }))}
                placeholder="http://localhost:8000"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
              />
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
            {!isAdmin ? (
              <span className="text-xs text-slate-500">
                Read-only view. Only administrators can modify system configuration.
              </span>
            ) : (
              <span className="text-xs text-slate-500">
                Changes apply immediately to subsequent image, video, and live camera detections.
              </span>
            )}
            {isAdmin && (
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2.5 bg-[#0B162C] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
