import React, { useRef, useState } from 'react';
import {
  Video,
  Upload,
  Save,
  Clock,
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { processVideoFile } from '../lib/visionPipeline';
import type { VideoAnalysisOutput } from '../lib/visionPipeline';
import { api } from '../lib/api';
import type { AuthUser, SystemSettings } from '../types';

interface VideoAnalysisViewProps {
  settings: SystemSettings;
  user: AuthUser;
  onSaved: () => void;
}

export const VideoAnalysisView: React.FC<VideoAnalysisViewProps> = ({
  settings,
  user,
  onSaved,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoPlayerRef = useRef<HTMLVideoElement | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [processing, setProcessing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [output, setOutput] = useState<VideoAnalysisOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleVideoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!/\.(mp4|mov|avi|webm|mkv)$/i.test(file.name) && !file.type.startsWith('video/')) {
      setError('Unsupported file type. Please upload an MP4, MOV, AVI, or WebM video file.');
      return;
    }

    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
    }

    const nextUrl = URL.createObjectURL(file);
    setVideoUrl(nextUrl);
    setFileName(file.name);
    setOutput(null);
    setError(null);
    setSaveMessage(null);
    setProcessing(true);
    setProgressPct(2);
    setStatusText('Initializing video decoder and neural detection models...');

    try {
      const res = await processVideoFile(file, settings, (pct, text) => {
        setProgressPct(pct);
        setStatusText(text);
      });
      setOutput(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to process video file. Check video codec compatibility.'
      );
    } finally {
      setProcessing(false);
    }
  };

  const jumpToTimestamp = (tsStr: string) => {
    if (!videoPlayerRef.current) return;
    const parts = tsStr.split(':');
    if (parts.length !== 2) return;
    const sec = Number(parts[0]) * 60 + Number(parts[1]);
    if (Number.isFinite(sec)) {
      videoPlayerRef.current.currentTime = sec;
      videoPlayerRef.current.pause();
    }
  };

  const handleSaveAll = async () => {
    if (!output) return;
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      const res = await api.saveDetection(output.aggregatedResult);
      setSaveMessage(
        `Saved video detection ${res.detection.id} (${output.trackedVehicles.length} unique tracked vehicle(s)) to database.`
      );
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save video results.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Video Stream Analysis &amp; Multi-Frame Vehicle Tracking
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Supports MP4, WebM, MOV, and browser-playable AVI streams. Tracks motorcycles across frames using IoU matching to prevent duplicate counts.
            </p>
          </div>
          <div className="shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".mp4,.mov,.avi,.webm,video/*"
              onChange={handleVideoSelect}
              className="hidden"
            />
            <button
              type="button"
              disabled={processing}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2.5 bg-[#0B162C] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>{processing ? 'Processing Video...' : 'Upload Traffic Video'}</span>
            </button>
          </div>
        </div>

        {processing && (
          <div className="mt-5 pt-5 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-700">
              <span>{statusText}</span>
              <span className="font-mono font-semibold">{progressPct}%</span>
            </div>
            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0B162C] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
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

      {videoUrl && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Video Player + Timestamps */}
          <div className="xl:col-span-2 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Source Video Playback</h3>
                  <p className="text-xs text-slate-500">
                    {fileName}
                    {output && ` · ${output.durationSec}s · ${output.framesAnalyzed} sampled frames`}
                  </p>
                </div>
                {output && user.role !== 'analyst' && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveAll}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Save Video Violations'}</span>
                  </button>
                )}
              </div>
              <div className="bg-slate-950 p-3 flex justify-center">
                <video
                  ref={videoPlayerRef}
                  src={videoUrl}
                  controls
                  className="max-h-[420px] w-full rounded"
                />
              </div>
            </div>

            {/* Tracked Unique Vehicles */}
            {output && (
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Unique Tracked Motorcycles ({output.trackedVehicles.length})
                </h3>
                {output.trackedVehicles.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No motorcycles were detected across the sampled video frames.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {output.trackedVehicles.map((trk) => {
                      const m = trk.bestMotorcycle;
                      return (
                        <div
                          key={trk.trackId}
                          className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50"
                        >
                          <img
                            src={trk.bestFrameDataUrl}
                            alt={`Tracked vehicle ${trk.trackId}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-44 object-cover bg-slate-950"
                          />
                          <div className="p-3.5 space-y-1.5 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-semibold text-slate-900">
                                {trk.trackId}
                              </span>
                              <span
                                className={`font-semibold flex items-center gap-1 ${
                                  m.isViolation ? 'text-red-700' : 'text-emerald-700'
                                }`}
                              >
                                {m.isViolation ? (
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                ) : (
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                )}
                                {m.violationCategory}
                              </span>
                            </div>
                            <div className="text-slate-600 flex items-center justify-between">
                              <span>
                                Window: <span className="font-mono">{trk.firstTimestamp} – {trk.lastTimestamp}</span>
                              </span>
                              <span>{trk.seenFrames} frames</span>
                            </div>
                            <div className="text-slate-600 flex items-center justify-between">
                              <span>
                                Plate: <strong className="font-mono text-slate-900">{m.plateNumber}</strong>
                              </span>
                              <span className="font-mono">{m.overallConfidence}% conf.</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Summary & Clickable Violation Timestamps */}
          <div className="space-y-6">
            {output && (
              <>
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">Video Violation Summary</h3>
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between py-1.5 border-b border-slate-100">
                      <span className="text-slate-600">Unique Motorcycles Tracked</span>
                      <span className="font-mono font-semibold">{output.aggregatedResult.summary.motorcyclesCount}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-100">
                      <span className="text-slate-600">Total Seated Riders</span>
                      <span className="font-mono font-semibold">{output.aggregatedResult.summary.ridersCount}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-100">
                      <span className="text-slate-600">No-Helmet Violations</span>
                      <span className="font-mono font-semibold text-red-700">
                        {output.aggregatedResult.summary.helmetViolationsCount}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-slate-100">
                      <span className="text-slate-600">Compliant Riders</span>
                      <span className="font-mono font-semibold text-emerald-700">
                        {output.aggregatedResult.summary.compliantCount}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="text-slate-600">Triple Riding Cases</span>
                      <span className="font-mono font-semibold text-red-700">
                        {output.aggregatedResult.summary.tripleRidingCount}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-slate-900 mb-3">
                    Violation Timestamps ({output.violationTimestamps.length})
                  </h3>
                  {output.violationTimestamps.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No violations detected in this video sequence.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {output.violationTimestamps.map((vt, idx) => (
                        <button
                          key={`${vt.trackId}-${idx}`}
                          type="button"
                          onClick={() => jumpToTimestamp(vt.timestamp)}
                          className="w-full text-left p-3 rounded-lg border border-slate-200 hover:border-slate-400 bg-slate-50 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-semibold text-slate-900 flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-red-600" />
                              {vt.timestamp}
                            </span>
                            <span className="font-mono text-slate-600">{vt.trackId}</span>
                          </div>
                          <p className="text-xs text-red-700 font-medium mt-1">
                            {vt.violationCategory} · {vt.confidence}%
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                            Plate: {vt.plateNumber}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {!output && !processing && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-xs text-slate-500">
                <Video className="w-6 h-6 mx-auto text-slate-400 mb-2" />
                Upload a traffic video to begin frame-by-frame tracking and violation timestamp extraction.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
