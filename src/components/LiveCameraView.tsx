import React, { useEffect, useRef, useState } from 'react';
import { Camera, Play, Square, Save, AlertCircle, CheckCircle2 } from 'lucide-react';
import { analyzeCanvasFrame, ensureVisionModelsLoaded } from '../lib/visionPipeline';
import { api } from '../lib/api';
import type { AnalysisResult, AuthUser, SystemSettings } from '../types';

interface LiveCameraViewProps {
  settings: SystemSettings;
  user: AuthUser;
  onSaved: () => void;
}

export const LiveCameraView: React.FC<LiveCameraViewProps> = ({
  settings,
  user,
  onSaved,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const runningRef = useRef(false);

  const [isDetecting, setIsDetecting] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [latestResult, setLatestResult] = useState<AnalysisResult | null>(null);
  const [fps, setFps] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const stopDetection = () => {
    runningRef.current = false;
    setIsDetecting(false);
    setCameraReady(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    return () => {
      stopDetection();
    };
  }, []);

  const drawLiveOverlay = (result: AnalysisResult) => {
    const overlay = overlayCanvasRef.current;
    const video = videoRef.current;
    if (!overlay || !video) return;
    overlay.width = video.videoWidth || result.width;
    overlay.height = video.videoHeight || result.height;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, overlay.width, overlay.height);

    ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';

    for (const moto of result.motorcycles) {
      const color = moto.isViolation ? '#DC2626' : moto.isUncertain ? '#D97706' : '#16A34A';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(moto.bbox.x, moto.bbox.y, moto.bbox.width, moto.bbox.height);

      const label = `${moto.violationCategory} (${moto.overallConfidence}%)`;
      const tw = ctx.measureText(label).width;
      const ly = Math.max(0, moto.bbox.y - 22);
      ctx.fillStyle = color;
      ctx.fillRect(moto.bbox.x, ly, tw + 14, 22);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, moto.bbox.x + 7, ly + 15);

      for (const rider of moto.riders) {
        const rc =
          rider.helmetStatus === 'no_helmet'
            ? '#DC2626'
            : rider.helmetStatus === 'helmet'
              ? '#16A34A'
              : '#D97706';
        ctx.strokeStyle = rc;
        ctx.lineWidth = 2;
        ctx.strokeRect(rider.headBbox.x, rider.headBbox.y, rider.headBbox.width, rider.headBbox.height);
      }
    }
  };

  const detectionLoop = async () => {
    while (runningRef.current) {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) {
        await new Promise((r) => setTimeout(r, 120));
        continue;
      }

      if (!captureCanvasRef.current) {
        captureCanvasRef.current = document.createElement('canvas');
      }
      const canvas = captureCanvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) break;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const t0 = performance.now();
      try {
        const res = await analyzeCanvasFrame(canvas, {
          sourceType: 'webcam',
          sourceName: 'Live Camera Feed',
          settings,
          includeOcr: false,
        });
        if (!runningRef.current) break;
        setLatestResult(res);
        drawLiveOverlay(res);
        const dt = Math.max(1, performance.now() - t0);
        setFps(Math.round((1000 / dt) * 10) / 10);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Live frame inference error.');
        break;
      }

      await new Promise((r) => setTimeout(r, 80));
    }
  };

  const startDetection = async () => {
    setError(null);
    setSaveMessage(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('Camera access API is unavailable in this browser context.');
      return;
    }

    try {
      await ensureVisionModelsLoaded();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraReady(true);
      runningRef.current = true;
      setIsDetecting(true);
      void detectionLoop();
    } catch (err) {
      stopDetection();
      setError(
        err instanceof Error
          ? `Unable to access webcam: ${err.message}`
          : 'Webcam permission denied or no camera device detected.'
      );
    }
  };

  const handleCaptureAndLog = async () => {
    if (!captureCanvasRef.current || !cameraReady) return;
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      const fullRes = await analyzeCanvasFrame(captureCanvasRef.current, {
        sourceType: 'webcam',
        sourceName: `Live Camera Snapshot (${new Date().toLocaleTimeString()})`,
        settings,
        includeOcr: true,
      });
      setLatestResult(fullRes);
      const saved = await api.saveDetection(fullRes);
      setSaveMessage(
        `Logged snapshot ${saved.detection.id} (${saved.violations.length} vehicle record(s)) with ANPR OCR.`
      );
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to capture and log snapshot.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Live Camera Helmet &amp; Safety Monitoring
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Real-time webcam inference highlighting violations in red, compliant riders in green, and uncertain frames in amber.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {!isDetecting ? (
            <button
              type="button"
              onClick={startDetection}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-lg flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>Start Detection</span>
            </button>
          ) : (
            <>
              {user.role !== 'analyst' && (
                <button
                  type="button"
                  disabled={saving || !cameraReady}
                  onClick={handleCaptureAndLog}
                  className="px-4 py-2.5 bg-[#0B162C] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Logging...' : 'Capture & Log Frame'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={stopDetection}
                className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-medium rounded-lg flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Square className="w-4 h-4" />
                <span>Stop Detection</span>
              </button>
            </>
          )}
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

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-slate-950 border border-slate-800 rounded-xl overflow-hidden relative min-h-[380px] flex items-center justify-center">
          <video
            ref={videoRef}
            muted
            playsInline
            className={`w-full max-h-[540px] object-contain ${isDetecting ? 'block' : 'hidden'}`}
          />
          <canvas
            ref={overlayCanvasRef}
            className={`absolute inset-0 w-full h-full object-contain pointer-events-none ${
              isDetecting ? 'block' : 'hidden'
            }`}
          />

          {!isDetecting && (
            <div className="text-center p-8 text-slate-400 max-w-md space-y-3">
              <Camera className="w-10 h-10 mx-auto text-slate-500" />
              <p className="text-sm font-medium text-slate-200">
                Camera Feed Inactive
              </p>
              <p className="text-xs text-slate-400">
                Click &ldquo;Start Detection&rdquo; to grant webcam permission and run live bounding-box helmet detection on incoming frames.
              </p>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">Live Frame Telemetry</h3>
            <span className="text-xs font-mono text-slate-600">
              {isDetecting ? `${fps} FPS` : 'Standby'}
            </span>
          </div>

          {latestResult ? (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-500">Motorcycles</span>
                  <p className="text-lg font-mono font-semibold text-slate-900">
                    {latestResult.summary.motorcyclesCount}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-slate-500">Riders</span>
                  <p className="text-lg font-mono font-semibold text-slate-900">
                    {latestResult.summary.ridersCount}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-red-50 border border-red-200">
                  <span className="text-red-700">Violations</span>
                  <p className="text-lg font-mono font-semibold text-red-700">
                    {latestResult.summary.helmetViolationsCount + latestResult.summary.tripleRidingCount}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                  <span className="text-emerald-700">Compliant</span>
                  <p className="text-lg font-mono font-semibold text-emerald-700">
                    {latestResult.summary.compliantCount}
                  </p>
                </div>
              </div>
              <p className="text-slate-600">
                Frame Quality: <strong className="text-slate-900">{latestResult.quality.qualityLabel}</strong> · Latency: <span className="font-mono">{latestResult.processingMs}ms</span>
              </p>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Start live detection to observe motorcycle counts, rider helmet classifications, and real-time bounding boxes.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
