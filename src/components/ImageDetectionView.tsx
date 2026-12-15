import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  ScanSearch,
  Save,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Download,
  ShieldAlert,
  ShieldCheck,
  HelpCircle,
  ClipboardList,
  Lightbulb,
  Loader2,
} from 'lucide-react';
import {
  analyzeCanvasFrame,
  applyVerifiedDetections,
  createCompactVerificationDataUrl,
  preloadVisionModels,
  runPlateOcrPass,
} from '../lib/visionPipeline';
import { buildLocalOffenseAssessment } from '../lib/offenseAdvisor';
import { api } from '../lib/api';
import type { AnalysisResult, AuthUser, OffenseAssessment, SystemSettings } from '../types';

interface ImageDetectionViewProps {
  settings: SystemSettings;
  user: AuthUser;
  onSaved: () => void;
}

const TEST_SCENES = [
  {
    id: 'helmet',
    label: 'Helmet Compliant Rider',
    src: '/src/assets/images/sample_helmet_compliant_1797212059470.jpg',
  },
  {
    id: 'no-helmet',
    label: 'No Helmet Violation',
    src: '/src/assets/images/sample_no_helmet_violation_1797212059269.jpg',
  },
  {
    id: 'triple',
    label: 'Triple Riding (3 Persons)',
    src: '/src/assets/images/sample_triple_riding_1797212060259.jpg',
  },
  {
    id: 'night',
    label: 'Night Intersection (Multi-Bike)',
    src: '/src/assets/images/sample_night_multi_bike_1797212060508.jpg',
  },
];

function getSeverityTextColor(severity: string): string {
  switch (severity) {
    case 'Critical':
    case 'High':
      return 'text-red-700';
    case 'Moderate':
    case 'Review Required':
      return 'text-amber-700';
    default:
      return 'text-emerald-700';
  }
}

function getSeveritySurface(severity: string): string {
  switch (severity) {
    case 'Critical':
    case 'High':
      return 'bg-red-50 border-red-200';
    case 'Moderate':
    case 'Review Required':
      return 'bg-amber-50 border-amber-200';
    default:
      return 'bg-emerald-50 border-emerald-200';
  }
}

export const ImageDetectionView: React.FC<ImageDetectionViewProps> = ({
  settings,
  user,
  onSaved,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const runIdRef = useRef(0);
  const [sourceName, setSourceName] = useState<string>('');
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [verifyingOffenses, setVerifyingOffenses] = useState(false);
  const [saving, setSaving] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [offenseAssessment, setOffenseAssessment] = useState<OffenseAssessment | null>(null);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);
  const [geminiSummary, setGeminiSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    preloadVisionModels();
  }, []);

  const runAnalysisOnImageSrc = async (src: string, name: string) => {
    const currentRunId = ++runIdRef.current;
    setError(null);
    setSaveMessage(null);
    setVerificationNotice(null);
    setGeminiSummary(null);
    setResult(null);
    setOffenseAssessment(null);
    setPreviewSrc(src);
    setSourceName(name);
    setAnalyzing(true);
    setVerifyingOffenses(false);

    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () =>
          reject(new Error('Failed to decode image file. Please verify it is a valid JPG or PNG.'));
        img.src = src;
      });

      const canvas = document.createElement('canvas');
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      // Fast CV detection pass without blocking on Tesseract WASM init
      const analysis = await analyzeCanvasFrame(canvas, {
        sourceType: 'image',
        sourceName: name,
        settings,
        includeOcr: false,
      });

      if (currentRunId !== runIdRef.current) return;

      // Render immediate CV bounding boxes + Offense Classification & Tailored Suggestions
      setResult(analysis);
      setOffenseAssessment(buildLocalOffenseAssessment(analysis));
      setAnalyzing(false);

      // Run fast Gemini multimodal verification + local Tesseract ANPR OCR in parallel
      setVerifyingOffenses(true);
      const compactImageDataUrl = createCompactVerificationDataUrl(canvas, 768);
      const ocrPromise =
        analysis.motorcycles.length > 0
          ? runPlateOcrPass(canvas, analysis.motorcycles, settings.ocrConfidenceThreshold)
          : Promise.resolve(new Map<string, { plateNumber: string; plateConfidence: number }>());

      let latestPatches: Parameters<typeof applyVerifiedDetections>[2] = [];
      let latestOcrPlates = new Map<string, { plateNumber: string; plateConfidence: number }>();

      const geminiPromise = api
        .analyzeOffense({
          imageDataUrl: compactImageDataUrl,
          imageWidth: analysis.width,
          imageHeight: analysis.height,
          sourceName: analysis.sourceName,
          qualityLabel: analysis.quality.qualityLabel,
          tripleRidingEnabled: settings.tripleRidingEnabled,
          safetyEquipmentCheckEnabled: settings.safetyEquipmentCheckEnabled,
          motorcycles: analysis.motorcycles.map((m) => ({
            id: m.id,
            bbox: m.bbox,
            riderCount: m.riderCount,
            plateNumber: m.plateNumber,
            plateConfidence: m.plateConfidence,
            riders: m.riders.map((r) => ({
              id: r.id,
              bbox: r.bbox,
              headBbox: r.headBbox,
              helmetStatus: r.helmetStatus,
              helmetConfidence: r.helmetConfidence,
              safetyGearStatus: r.safetyGearStatus,
            })),
          })),
        })
        .then((verified) => {
          if (currentRunId !== runIdRef.current) return;
          latestPatches = verified.motorcyclePatches;
          const refined = applyVerifiedDetections(
            analysis,
            canvas,
            latestPatches,
            settings,
            latestOcrPlates
          );
          setResult(refined);
          setOffenseAssessment({
            ...verified.assessment,
            verificationSource: 'CV + Gemini Vision',
          });
        })
        .catch((verifyErr) => {
          if (currentRunId !== runIdRef.current) return;
          const msg =
            verifyErr instanceof Error
              ? verifyErr.message
              : 'Multimodal verification service unavailable.';
          setVerificationNotice(
            `${msg} Showing local computer-vision offense classification and suggestions.`
          );
        })
        .finally(() => {
          if (currentRunId === runIdRef.current) {
            setVerifyingOffenses(false);
          }
        });

      const ocrApplyPromise = ocrPromise
        .then((ocrMap) => {
          if (currentRunId !== runIdRef.current || ocrMap.size === 0) return;
          latestOcrPlates = ocrMap;
          const merged = applyVerifiedDetections(
            analysis,
            canvas,
            latestPatches,
            settings,
            latestOcrPlates
          );
          setResult(merged);
        })
        .catch(() => {
          // OCR failure leaves plate as "Number Plate Not Recognized"
        });

      await Promise.all([geminiPromise, ocrApplyPromise]);
    } catch (err) {
      if (currentRunId === runIdRef.current) {
        setError(err instanceof Error ? err.message : 'Image analysis failed.');
        setAnalyzing(false);
        setVerifyingOffenses(false);
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png'];
    if (!validTypes.includes(file.type.toLowerCase()) && !/\.(jpe?g|png)$/i.test(file.name)) {
      setError('Unsupported file format. Please upload a JPG, JPEG, or PNG image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        runAnalysisOnImageSrc(reader.result, file.name);
      }
    };
    reader.onerror = () => setError('Could not read uploaded image file.');
    reader.readAsDataURL(file);
  };

  const handleSaveToDb = async () => {
    if (!result) return;
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      const res = await api.saveDetection(result);
      setSaveMessage(
        `Saved detection ${res.detection.id} with ${res.violations.length} vehicle record(s) to database.`
      );
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save detection.');
    } finally {
      setSaving(false);
    }
  };

  const handleExplainWithGemini = async () => {
    if (!result) return;
    setExplaining(true);
    setError(null);
    try {
      const res = await api.explainDetection({
        sourceName: result.sourceName,
        sourceType: result.sourceType,
        qualityLabel: result.quality.qualityLabel,
        motorcyclesCount: result.summary.motorcyclesCount,
        ridersCount: result.summary.ridersCount,
        compliantCount: result.summary.compliantCount,
        helmetViolationsCount: result.summary.helmetViolationsCount,
        tripleRidingCount: result.summary.tripleRidingCount,
        uncertainCount: result.summary.uncertainCount,
        plates: result.motorcycles.map((m) => ({
          plate: m.plateNumber,
          confidence: m.plateConfidence,
        })),
        findings: result.motorcycles.map((m) => ({
          violationCategory: m.violationCategory,
          confidence: m.overallConfidence,
          riderCount: m.riderCount,
          uncertaintyNotes: m.uncertaintyNotes,
        })),
      });
      setGeminiSummary(res.explanation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gemini explanation failed.');
    } finally {
      setExplaining(false);
    }
  };

  const downloadAnnotated = () => {
    if (!result?.annotatedImageDataUrl) return;
    const link = document.createElement('a');
    link.href = result.annotatedImageDataUrl;
    link.download = `annotated_${sourceName || 'detection'}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Upload & Test Scene Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              AI Helmet &amp; Safety Offense Detection (Image Upload)
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Upload JPG, JPEG, or PNG traffic images to detect motorcycles, verify helmets, identify the traffic offense, and get tailored corrective suggestions.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,image/jpeg,image/png"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={analyzing}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2.5 bg-[#0B162C] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>{analyzing ? 'Analyzing Frame...' : 'Upload Image (JPG / PNG)'}</span>
            </button>
          </div>
        </div>

        {/* Sample Traffic Surveillance Frames */}
        <div className="mt-5 pt-5 border-t border-slate-100">
          <p className="text-xs font-medium text-slate-600 mb-3">
            Reference Surveillance Test Frames (Real CV Inference Runs Live)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {TEST_SCENES.map((scene) => (
              <button
                key={scene.id}
                type="button"
                disabled={analyzing}
                onClick={() => runAnalysisOnImageSrc(scene.src, `${scene.id}_sample.jpg`)}
                className="group text-left border border-slate-200 hover:border-slate-400 rounded-lg overflow-hidden bg-slate-50 transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="aspect-video bg-slate-200 overflow-hidden">
                  <img
                    src={scene.src}
                    alt={scene.label}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                </div>
                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-800 truncate">
                    {scene.label}
                  </span>
                  <ScanSearch className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {saveMessage && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
          <span>{saveMessage}</span>
        </div>
      )}

      {/* Analysis Workspace */}
      {(previewSrc || analyzing) && (
        <div className="space-y-6">
          {/* Automatic Offense Classification & Tailored Suggestions Card */}
          {(offenseAssessment || verifyingOffenses) && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-[#0B162C] text-white">
                <div className="flex items-center gap-2.5">
                  <ClipboardList className="w-4 h-4 text-slate-200 shrink-0" />
                  <div>
                    <h3 className="text-sm font-semibold">
                      Detected Offense Classification &amp; Tailored Suggestions
                    </h3>
                    <p className="text-[11px] text-slate-300">
                      Automatic violation identification and corrective recommendations for uploaded image
                    </p>
                  </div>
                </div>
                <div className="text-xs text-slate-200 flex items-center gap-2">
                  {verifyingOffenses ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
                      <span>Verifying helmet &amp; offense details...</span>
                    </>
                  ) : (
                    offenseAssessment && (
                      <span className="font-medium">
                        Source: {offenseAssessment.verificationSource}
                      </span>
                    )
                  )}
                </div>
              </div>

              {verificationNotice && (
                <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-800 flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                  <span>{verificationNotice}</span>
                </div>
              )}

              {offenseAssessment && (
                <div className="p-5 space-y-5">
                  {/* Top Offense Banner */}
                  <div
                    className={`p-4 rounded-lg border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${getSeveritySurface(
                      offenseAssessment.severity
                    )}`}
                  >
                    <div className="flex items-start gap-3">
                      {offenseAssessment.overallStatus === 'Violation Detected' ? (
                        <ShieldAlert className="w-5 h-5 text-red-600 mt-0.5 shrink-0" />
                      ) : offenseAssessment.overallStatus === 'Review Required' ? (
                        <HelpCircle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
                      ) : (
                        <ShieldCheck className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
                      )}
                      <div>
                        <p className="text-xs uppercase tracking-wider font-semibold text-slate-500">
                          Primary Offense Result
                        </p>
                        <h4
                          className={`text-base font-bold mt-0.5 ${getSeverityTextColor(
                            offenseAssessment.severity
                          )}`}
                        >
                          {offenseAssessment.primaryOffense}
                        </h4>
                        <p className="text-xs text-slate-700 mt-1">
                          {offenseAssessment.sceneSummary}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-left sm:text-right">
                      <span className="text-[11px] uppercase tracking-wider text-slate-500 block">
                        Severity Level
                      </span>
                      <span
                        className={`text-sm font-bold ${getSeverityTextColor(
                          offenseAssessment.severity
                        )}`}
                      >
                        {offenseAssessment.severity}
                      </span>
                    </div>
                  </div>

                  {/* Per-Vehicle Offense Breakdown & Specific Suggestions */}
                  {offenseAssessment.offenses.length > 0 ? (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {offenseAssessment.offenses.map((offense, index) => (
                        <div
                          key={`${offense.vehicleRef}-${index}`}
                          className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p
                                className={`text-sm font-semibold ${getSeverityTextColor(
                                  offense.severity
                                )}`}
                              >
                                {offense.offenseType}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                                {offense.vehicleRef} · Plate: {offense.plateNumber} · Severity:{' '}
                                {offense.severity}
                              </p>
                            </div>
                          </div>

                          <p className="text-xs text-slate-700 leading-relaxed">
                            {offense.description}
                          </p>

                          <div className="pt-2.5 border-t border-slate-200">
                            <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5 mb-2">
                              <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>Suggestions for This Offense</span>
                            </p>
                            <ul className="space-y-1.5">
                              {offense.suggestions.map((suggestion, sIdx) => (
                                <li
                                  key={sIdx}
                                  className="text-xs text-slate-700 flex items-start gap-2"
                                >
                                  <span className="text-slate-400 font-mono mt-0.5">
                                    {sIdx + 1}.
                                  </span>
                                  <span>{suggestion}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-lg p-4 bg-slate-50">
                      <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5 mb-2">
                        <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Recommended Suggestions</span>
                      </p>
                      <ul className="space-y-1.5">
                        {offenseAssessment.generalSuggestions.map((s, idx) => (
                          <li key={idx} className="text-xs text-slate-700 flex items-start gap-2">
                            <span className="text-slate-400 font-mono">{idx + 1}.</span>
                            <span>{s}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            {/* Annotated Output Canvas */}
            <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Annotated Detection Output
                  </h3>
                  <p className="text-xs text-slate-500">
                    {sourceName}
                    {result && (
                      <>
                        <span className="mx-1.5">·</span>
                        <span className="font-mono">
                          {result.width}x{result.height}
                        </span>
                        <span className="mx-1.5">·</span>
                        <span>Quality: {result.quality.qualityLabel}</span>
                        <span className="mx-1.5">·</span>
                        <span className="font-mono">{result.processingMs}ms</span>
                      </>
                    )}
                  </p>
                </div>
                {result && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={downloadAnnotated}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export Image</span>
                    </button>
                    {user.role !== 'analyst' && (
                      <button
                        type="button"
                        disabled={saving || verifyingOffenses}
                        onClick={handleSaveToDb}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg flex items-center gap-1.5 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{saving ? 'Saving...' : 'Save to Violation Records'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="bg-slate-950 flex items-center justify-center min-h-[340px] p-4">
                {analyzing ? (
                  <div className="text-center text-slate-300 text-sm space-y-2">
                    <div className="w-8 h-8 border-2 border-white border-t-transparent rounded-full animate-spin mx-auto" />
                    <p>Running neural object detection, rider-geometry matching &amp; ANPR OCR...</p>
                  </div>
                ) : (
                  <img
                    src={result?.annotatedImageDataUrl || previewSrc || ''}
                    alt="Annotated traffic detection"
                    referrerPolicy="no-referrer"
                    className="max-h-[540px] w-auto object-contain rounded"
                  />
                )}
              </div>

              {result && (
                <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>Engine: {result.modelEngine}</span>
                  <span>
                    Non-rider pedestrians excluded: {result.pedestrians.length} · Other vehicles:{' '}
                    {result.otherVehiclesCount}
                  </span>
                </div>
              )}
            </div>

            {/* Structured Detection Breakdown & Gemini Explanation */}
            <div className="space-y-6">
              {result && (
                <>
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <h3 className="text-sm font-semibold text-slate-900 mb-3">
                      Frame Summary Metrics
                    </h3>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                        <span className="text-slate-500">Motorcycles</span>
                        <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                          {result.summary.motorcyclesCount}
                        </p>
                      </div>
                      <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                        <span className="text-slate-500">Seated Riders</span>
                        <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                          {result.summary.ridersCount}
                        </p>
                      </div>
                      <div className="p-3 bg-red-50 rounded-lg border border-red-200">
                        <span className="text-red-700">No-Helmet Riders</span>
                        <p className="text-xl font-semibold font-mono tabular-nums text-red-700 mt-1">
                          {result.summary.helmetViolationsCount}
                        </p>
                      </div>
                      <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200">
                        <span className="text-emerald-700">Compliant Riders</span>
                        <p className="text-xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
                          {result.summary.compliantCount}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                      <span>
                        Triple Riding Detected:{' '}
                        <strong className="font-mono tabular-nums text-slate-900">
                          {result.summary.tripleRidingCount}
                        </strong>
                      </span>
                      <span>
                        Uncertain:{' '}
                        <strong className="font-mono tabular-nums text-amber-700">
                          {result.summary.uncertainCount}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* Per-Motorcycle Findings */}
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Detected Motorcycles ({result.motorcycles.length})
                      </h3>
                    </div>

                    {result.motorcycles.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No motorcycles met the configured confidence threshold (
                        {Math.round(settings.motorcycleConfidenceThreshold * 100)}%).
                      </p>
                    ) : (
                      <div className="space-y-4">
                        {result.motorcycles.map((moto) => (
                          <div
                            key={moto.id}
                            className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                {moto.isViolation ? (
                                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                                ) : moto.isUncertain ? (
                                  <HelpCircle className="w-4 h-4 text-amber-600 shrink-0" />
                                ) : (
                                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                                )}
                                <span
                                  className={`text-xs font-semibold ${
                                    moto.isViolation
                                      ? 'text-red-700'
                                      : moto.isUncertain
                                        ? 'text-amber-700'
                                        : 'text-emerald-700'
                                  }`}
                                >
                                  {moto.violationCategory}
                                </span>
                              </div>
                              <span className="text-xs font-mono tabular-nums text-slate-700">
                                {moto.overallConfidence}% conf.
                              </span>
                            </div>

                            <div className="text-xs text-slate-600">
                              <span>
                                Riders: <strong className="text-slate-900">{moto.riderCount}</strong>
                              </span>
                              <span className="mx-1.5">·</span>
                              <span>
                                Bike Conf:{' '}
                                <strong className="font-mono tabular-nums">{moto.confidence}%</strong>
                              </span>
                            </div>

                            {/* Rider Head Statuses */}
                            <div className="space-y-1">
                              {moto.riders.map((r, idx) => (
                                <div key={r.id} className="text-xs flex items-center justify-between">
                                  <span className="text-slate-700">
                                    Rider {idx + 1}:{' '}
                                    <strong
                                      className={
                                        r.helmetStatus === 'no_helmet'
                                          ? 'text-red-700'
                                          : r.helmetStatus === 'helmet'
                                            ? 'text-emerald-700'
                                            : 'text-amber-700'
                                      }
                                    >
                                      {r.helmetStatus === 'helmet'
                                        ? 'Helmet Worn'
                                        : r.helmetStatus === 'no_helmet'
                                          ? 'No Helmet'
                                          : 'Uncertain'}
                                    </strong>
                                  </span>
                                  <span className="font-mono tabular-nums text-slate-600">
                                    {r.helmetConfidence}%
                                  </span>
                                </div>
                              ))}
                            </div>

                            {/* Plate Crop + OCR */}
                            <div className="pt-2 border-t border-slate-200 flex items-center gap-3">
                              {moto.plateCropDataUrl && (
                                <img
                                  src={moto.plateCropDataUrl}
                                  alt="Plate crop"
                                  referrerPolicy="no-referrer"
                                  className="w-20 h-10 object-cover rounded border border-slate-300 bg-white shrink-0"
                                />
                              )}
                              <div className="min-w-0">
                                <p className="text-[11px] text-slate-500">ANPR Plate Reading</p>
                                <p className="text-xs font-mono font-semibold text-slate-900 truncate">
                                  {moto.plateNumber}
                                </p>
                                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  OCR Confidence: {moto.plateConfidence}%
                                </p>
                              </div>
                            </div>

                            {moto.uncertaintyNotes.length > 0 && (
                              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                                {moto.uncertaintyNotes.join(' ')}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Gemini AI Explanation */}
                  <div className="bg-white border border-slate-200 rounded-xl p-5">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <h3 className="text-sm font-semibold text-slate-900">
                        AI Enforcement Briefing
                      </h3>
                      <button
                        type="button"
                        disabled={explaining}
                        onClick={handleExplainWithGemini}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{explaining ? 'Generating...' : 'Explain with Gemini'}</span>
                      </button>
                    </div>
                    {geminiSummary ? (
                      <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                        {geminiSummary}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">
                        Click &ldquo;Explain with Gemini&rdquo; to generate an officer briefing grounded strictly in the verified detections above.
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
