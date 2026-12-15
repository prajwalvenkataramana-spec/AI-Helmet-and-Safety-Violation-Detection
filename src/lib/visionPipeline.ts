import type * as cocoSsd from '@tensorflow-models/coco-ssd';
import type { Worker as TesseractWorker } from 'tesseract.js';
import type {
  AnalysisResult,
  BoundingBox,
  FrameQualityMetrics,
  MotorcycleDetection,
  PedestrianDetection,
  RiderDetection,
  SourceType,
  SystemSettings,
  ViolationCategory,
} from '../types';

interface OnnxSessionHandle {
  inputNames?: readonly string[];
  outputNames?: readonly string[];
}

let cocoModelPromise: Promise<cocoSsd.ObjectDetection> | null = null;
let ocrWorkerPromise: Promise<TesseractWorker> | null = null;
let customOnnxSession: OnnxSessionHandle | null = null;
let customOnnxName = '';

export async function ensureVisionModelsLoaded(): Promise<cocoSsd.ObjectDetection> {
  if (!cocoModelPromise) {
    cocoModelPromise = (async () => {
      const [tf, coco] = await Promise.all([
        import('@tensorflow/tfjs'),
        import('@tensorflow-models/coco-ssd'),
      ]);
      try {
        await tf.setBackend('webgl');
      } catch {
        await tf.setBackend('cpu');
      }
      await tf.ready();
      try {
        return await coco.load({ base: 'mobilenet_v2' });
      } catch {
        return await coco.load({ base: 'lite_mobilenet_v2' });
      }
    })();
  }
  return cocoModelPromise;
}

async function ensureOcrWorker(): Promise<TesseractWorker> {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = (async () => {
      const { createWorker, PSM } = await import('tesseract.js');
      const worker = await createWorker('eng');
      await worker.setParameters({
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ',
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      });
      return worker;
    })();
  }
  return ocrWorkerPromise;
}

export function preloadVisionModels(): void {
  void ensureVisionModelsLoaded().catch(() => {
    // Warmup errors will surface cleanly if/when user triggers inference
  });
}

export function createCompactVerificationDataUrl(
  sourceCanvas: HTMLCanvasElement,
  maxDim = 768
): string {
  const maxSide = Math.max(sourceCanvas.width, sourceCanvas.height);
  if (maxSide <= maxDim) {
    return sourceCanvas.toDataURL('image/jpeg', 0.74);
  }
  const scale = maxDim / maxSide;
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(sourceCanvas.width * scale));
  out.height = Math.max(1, Math.round(sourceCanvas.height * scale));
  const ctx = out.getContext('2d');
  if (!ctx) return sourceCanvas.toDataURL('image/jpeg', 0.74);
  ctx.drawImage(sourceCanvas, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.74);
}

export async function loadCustomOnnxModel(file: File): Promise<string> {
  const ortUrl = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.mjs';
  const ort = (await import(/* @vite-ignore */ ortUrl)) as {
    env: { wasm: { wasmPaths: string } };
    InferenceSession: { create: (buf: ArrayBuffer) => Promise<OnnxSessionHandle> };
  };
  ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
  const buffer = await file.arrayBuffer();
  customOnnxSession = await ort.InferenceSession.create(buffer);
  customOnnxName = file.name;
  return file.name;
}

export function getLoadedModelStatus(): {
  cocoLoaded: boolean;
  customOnnxLoaded: boolean;
  customOnnxName: string;
} {
  return {
    cocoLoaded: Boolean(cocoModelPromise),
    customOnnxLoaded: Boolean(customOnnxSession),
    customOnnxName,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function computeIoU(a: BoundingBox, b: BoundingBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  const inter = (x2 - x1) * (y2 - y1);
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function dedupeDetectionsByIoU(
  preds: cocoSsd.DetectedObject[],
  iouThreshold: number
): cocoSsd.DetectedObject[] {
  const sorted = [...preds].sort((a, b) => b.score - a.score);
  const kept: cocoSsd.DetectedObject[] = [];
  for (const cand of sorted) {
    const cBox: BoundingBox = {
      x: cand.bbox[0],
      y: cand.bbox[1],
      width: cand.bbox[2],
      height: cand.bbox[3],
    };
    const overlaps = kept.some((k) => {
      const kBox: BoundingBox = {
        x: k.bbox[0],
        y: k.bbox[1],
        width: k.bbox[2],
        height: k.bbox[3],
      };
      return computeIoU(cBox, kBox) > iouThreshold;
    });
    if (!overlaps) {
      kept.push(cand);
    }
  }
  return kept;
}

export function assessFrameQuality(canvas: HTMLCanvasElement): FrameQualityMetrics {
  const sampleW = Math.min(320, canvas.width);
  const sampleH = Math.max(1, Math.round((canvas.height / Math.max(1, canvas.width)) * sampleW));
  const off = document.createElement('canvas');
  off.width = sampleW;
  off.height = sampleH;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      meanLuminance: 128,
      sharpnessVariance: 120,
      isLowLight: false,
      isBlurry: false,
      qualityLabel: 'Clear',
    };
  }
  ctx.drawImage(canvas, 0, 0, sampleW, sampleH);
  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);
  const gray = new Float32Array(sampleW * sampleH);
  let lumSum = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray[p] = lum;
    lumSum += lum;
  }

  const meanLuminance = lumSum / Math.max(1, gray.length);
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;

  for (let y = 1; y < sampleH - 1; y++) {
    for (let x = 1; x < sampleW - 1; x++) {
      const idx = y * sampleW + x;
      const lap =
        4 * gray[idx] -
        gray[idx - 1] -
        gray[idx + 1] -
        gray[idx - sampleW] -
        gray[idx + sampleW];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount++;
    }
  }

  const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
  const sharpnessVariance = lapCount > 0 ? lapSqSum / lapCount - lapMean * lapMean : 100;

  const isLowLight = meanLuminance < 52;
  const isBlurry = sharpnessVariance < 55;
  let qualityLabel: FrameQualityMetrics['qualityLabel'] = 'Clear';
  if (isLowLight && isBlurry) qualityLabel = 'Low Light & Blurry';
  else if (isLowLight) qualityLabel = 'Low Light';
  else if (isBlurry) qualityLabel = 'Blurry';

  return {
    meanLuminance: Math.round(meanLuminance * 10) / 10,
    sharpnessVariance: Math.round(sharpnessVariance * 10) / 10,
    isLowLight,
    isBlurry,
    qualityLabel,
  };
}

function isSkinTonePixel(r: number, g: number, b: number): boolean {
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return y > 45 && cb >= 77 && cb <= 128 && cr >= 133 && cr <= 176;
}

function analyzeHeadRegionForHelmet(
  sourceCanvas: HTMLCanvasElement,
  personBox: BoundingBox,
  personConfidence: number,
  quality: FrameQualityMetrics,
  helmetThreshold: number
): {
  headBbox: BoundingBox;
  helmetStatus: 'helmet' | 'no_helmet' | 'uncertain';
  helmetConfidence: number;
  uncertaintyReason?: string;
} {
  const headW = clamp(Math.round(personBox.width * 0.46), 8, sourceCanvas.width);
  const headH = clamp(Math.round(personBox.height * 0.24), 8, sourceCanvas.height);
  const headX = clamp(
    Math.round(personBox.x + (personBox.width - headW) / 2),
    0,
    Math.max(0, sourceCanvas.width - headW)
  );
  const headY = clamp(Math.round(personBox.y), 0, Math.max(0, sourceCanvas.height - headH));

  const headBbox: BoundingBox = { x: headX, y: headY, width: headW, height: headH };

  if (headW < 15 || headH < 15) {
    return {
      headBbox,
      helmetStatus: 'uncertain',
      helmetConfidence: Math.round(personConfidence * 45),
      uncertaintyReason: `Head crop resolution too small (${headW}x${headH}px) for reliable helmet verification.`,
    };
  }

  const cropCanvas = document.createElement('canvas');
  const normSize = 48;
  cropCanvas.width = normSize;
  cropCanvas.height = normSize;
  const ctx = cropCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      headBbox,
      helmetStatus: 'uncertain',
      helmetConfidence: 50,
      uncertaintyReason: 'Canvas pixel context unavailable.',
    };
  }

  ctx.drawImage(sourceCanvas, headX, headY, headW, headH, 0, 0, normSize, normSize);
  const { data } = ctx.getImageData(0, 0, normSize, normSize);

  let totalPixels = 0;
  let skinPixels = 0;
  let lowerZoneCount = 0;
  let lowerSkinPixels = 0;
  let crownLumSum = 0;
  let crownLumSqSum = 0;
  let crownCount = 0;
  let crownMaxLum = 0;
  let crownMinLum = 255;
  let crownEdgeSum = 0;
  let crownEdgeCount = 0;
  let brightShellPixels = 0;
  let darkVisorPixels = 0;
  let visorZoneCount = 0;

  const gray = new Float32Array(normSize * normSize);

  for (let y = 0; y < normSize; y++) {
    for (let x = 0; x < normSize; x++) {
      const idx = (y * normSize + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      gray[y * normSize + x] = lum;

      // Focus on central oval of the head ROI to avoid background clutter
      const dx = (x - normSize / 2) / (normSize * 0.40);
      const dy = (y - normSize / 2) / (normSize * 0.46);
      if (dx * dx + dy * dy > 1) continue;

      totalPixels++;
      const isSkin = isSkinTonePixel(r, g, b);
      if (isSkin) {
        skinPixels++;
      }

      // Lower-head / cheek / nape-neck zone (crucial for rear-view bare hair vs full-face helmet)
      if (y >= normSize * 0.58) {
        lowerZoneCount++;
        if (isSkin) lowerSkinPixels++;
      }

      if (y < normSize * 0.48) {
        crownLumSum += lum;
        crownLumSqSum += lum * lum;
        crownCount++;
        if (lum > crownMaxLum) crownMaxLum = lum;
        if (lum < crownMinLum) crownMinLum = lum;

        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
        if (lum > 175 || (sat > 0.32 && lum > 85)) {
          brightShellPixels++;
        }
      }

      if (y >= normSize * 0.34 && y <= normSize * 0.60) {
        visorZoneCount++;
        if (lum < 58) {
          darkVisorPixels++;
        }
      }
    }
  }

  for (let y = 2; y < Math.floor(normSize * 0.46); y++) {
    for (let x = 6; x < normSize - 6; x++) {
      const gx = Math.abs(gray[y * normSize + (x + 1)] - gray[y * normSize + (x - 1)]);
      const gy = Math.abs(gray[(y + 1) * normSize + x] - gray[(y - 1) * normSize + x]);
      crownEdgeSum += gx + gy;
      crownEdgeCount++;
    }
  }

  const skinRatio = totalPixels > 0 ? skinPixels / totalPixels : 0;
  const lowerSkinRatio = lowerZoneCount > 0 ? lowerSkinPixels / lowerZoneCount : 0;
  const crownMean = crownCount > 0 ? crownLumSum / crownCount : 100;
  const crownStd =
    crownCount > 0 ? Math.sqrt(Math.max(0, crownLumSqSum / crownCount - crownMean * crownMean)) : 30;
  const crownRange = crownMaxLum - crownMinLum;
  const crownEdgeDensity = crownEdgeCount > 0 ? crownEdgeSum / (crownEdgeCount * 2) : 20;
  const brightShellRatio = crownCount > 0 ? brightShellPixels / crownCount : 0;
  const visorDarkRatio = visorZoneCount > 0 ? darkVisorPixels / visorZoneCount : 0;

  // Score helmet protective shell cues vs bare head/hair/skin cues
  let helmetEvidence = 0.46;

  // Exposed facial, ear, or rear-neck skin strongly indicates no full-face helmet
  if (skinRatio > 0.20 || lowerSkinRatio > 0.24) {
    helmetEvidence -= 0.30;
  } else if (skinRatio > 0.11 || lowerSkinRatio > 0.14) {
    helmetEvidence -= 0.16;
  }

  // Bright/colored helmet shell (white, yellow, red, blue, silver)
  if (brightShellRatio > 0.34) {
    helmetEvidence += 0.28;
  } else if (brightShellRatio > 0.18 && lowerSkinRatio < 0.12) {
    helmetEvidence += 0.14;
  }

  // Smooth glossy dome highlight (e.g., black polycarbonate helmet has specular reflection arc + smooth surface)
  const hasSpecularHighlight = crownMaxLum > 125 && crownRange > 45 && crownEdgeDensity < 15;
  if (hasSpecularHighlight && lowerSkinRatio < 0.12) {
    helmetEvidence += 0.18;
  } else if (crownStd < 22 && crownEdgeDensity < 13 && lowerSkinRatio < 0.10) {
    helmetEvidence += 0.12;
  }

  // Dark visor band paired with low exposed skin
  if (visorDarkRatio > 0.42 && skinRatio < 0.08 && crownEdgeDensity < 17) {
    helmetEvidence += 0.12;
  }

  // Matte dark hair texture: high micro-edge density without bright shell or specular dome
  if (crownEdgeDensity > 18 && brightShellRatio < 0.15) {
    helmetEvidence -= 0.16;
  }
  if (crownMean < 75 && crownRange < 38 && crownEdgeDensity > 14 && brightShellRatio < 0.10) {
    helmetEvidence -= 0.12;
  }

  // Low-light / blur penalty increases uncertainty
  const qualityPenalty = (quality.isLowLight ? 0.12 : 0) + (quality.isBlurry ? 0.14 : 0);
  const rawHelmetProb = clamp(helmetEvidence, 0.06, 0.95);
  const rawNoHelmetProb = 1 - rawHelmetProb;
  const winningConfidence =
    Math.max(rawHelmetProb, rawNoHelmetProb) * (0.76 + 0.24 * personConfidence) - qualityPenalty;
  const margin = Math.abs(rawHelmetProb - rawNoHelmetProb);

  if (winningConfidence < helmetThreshold || margin < 0.12) {
    const reasons: string[] = [];
    if (quality.isBlurry) reasons.push('Motion blur detected');
    if (quality.isLowLight) reasons.push('Low-light illumination');
    if (margin < 0.12) reasons.push('Ambiguous head-region contrast');
    if (reasons.length === 0) reasons.push('Confidence below threshold');

    return {
      headBbox,
      helmetStatus: 'uncertain',
      helmetConfidence: Math.round(clamp(winningConfidence, 0.25, 0.89) * 100),
      uncertaintyReason: `${reasons.join('; ')} — manual review recommended.`,
    };
  }

  return {
    headBbox,
    helmetStatus: rawHelmetProb >= rawNoHelmetProb ? 'helmet' : 'no_helmet',
    helmetConfidence: Math.round(clamp(winningConfidence, 0.42, 0.98) * 100),
  };
}

function analyzeSafetyGear(
  sourceCanvas: HTMLCanvasElement,
  personBox: BoundingBox
): 'adequate' | 'minimal' | 'uncertain' {
  const torsoW = clamp(Math.round(personBox.width * 0.55), 8, sourceCanvas.width);
  const torsoH = clamp(Math.round(personBox.height * 0.35), 8, sourceCanvas.height);
  const torsoX = clamp(
    Math.round(personBox.x + (personBox.width - torsoW) / 2),
    0,
    Math.max(0, sourceCanvas.width - torsoW)
  );
  const torsoY = clamp(
    Math.round(personBox.y + personBox.height * 0.26),
    0,
    Math.max(0, sourceCanvas.height - torsoH)
  );

  if (torsoW < 14 || torsoH < 14) return 'uncertain';

  const off = document.createElement('canvas');
  off.width = 32;
  off.height = 32;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 'uncertain';

  ctx.drawImage(sourceCanvas, torsoX, torsoY, torsoW, torsoH, 0, 0, 32, 32);
  const { data } = ctx.getImageData(0, 0, 32, 32);
  let skinCount = 0;
  const total = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    if (isSkinTonePixel(data[i], data[i + 1], data[i + 2])) {
      skinCount++;
    }
  }
  const skinRatio = skinCount / Math.max(1, total);
  return skinRatio > 0.22 ? 'minimal' : 'adequate';
}

function preprocessPlateCanvas(
  sourceCanvas: HTMLCanvasElement,
  roi: BoundingBox
): { cropDataUrl: string; ocrCanvas: HTMLCanvasElement } {
  const scale = 3;
  const outW = clamp(Math.round(roi.width * scale), 90, 420);
  const outH = clamp(Math.round(roi.height * scale), 45, 220);

  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = outW;
  previewCanvas.height = outH;
  const pCtx = previewCanvas.getContext('2d');
  if (pCtx) {
    pCtx.imageSmoothingEnabled = true;
    pCtx.drawImage(sourceCanvas, roi.x, roi.y, roi.width, roi.height, 0, 0, outW, outH);
  }

  const ocrCanvas = document.createElement('canvas');
  ocrCanvas.width = outW;
  ocrCanvas.height = outH;
  const ctx = ocrCanvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.drawImage(previewCanvas, 0, 0);
    const img = ctx.getImageData(0, 0, outW, outH);
    const d = img.data;
    let minL = 255;
    let maxL = 0;
    const lums = new Float32Array(outW * outH);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      lums[p] = l;
      if (l < minL) minL = l;
      if (l > maxL) maxL = l;
    }
    const range = Math.max(20, maxL - minL);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const norm = clamp(((lums[p] - minL) / range) * 255, 0, 255);
      const stretched = norm > 135 ? 255 : norm < 75 ? 0 : norm;
      d[i] = stretched;
      d[i + 1] = stretched;
      d[i + 2] = stretched;
    }
    ctx.putImageData(img, 0, 0);
  }

  return {
    cropDataUrl: previewCanvas.toDataURL('image/jpeg', 0.88),
    ocrCanvas,
  };
}

function sanitizePlateCandidate(rawText: string): string | null {
  const cleaned = rawText
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .trim();
  if (cleaned.length < 4 || cleaned.length > 11) return null;
  const hasLetter = /[A-Z]/.test(cleaned);
  const hasDigit = /[0-9]/.test(cleaned);
  if (!hasLetter || !hasDigit) return null;
  return cleaned;
}

function getPlateRegionAndCrop(
  sourceCanvas: HTMLCanvasElement,
  motoBox: BoundingBox
): { roi: BoundingBox; cropDataUrl: string; ocrCanvas: HTMLCanvasElement } {
  const roi: BoundingBox = {
    x: clamp(Math.round(motoBox.x + motoBox.width * 0.12), 0, sourceCanvas.width - 10),
    y: clamp(Math.round(motoBox.y + motoBox.height * 0.48), 0, sourceCanvas.height - 10),
    width: clamp(Math.round(motoBox.width * 0.78), 20, sourceCanvas.width),
    height: clamp(Math.round(motoBox.height * 0.42), 16, sourceCanvas.height),
  };
  roi.width = Math.min(roi.width, sourceCanvas.width - roi.x);
  roi.height = Math.min(roi.height, sourceCanvas.height - roi.y);
  const { cropDataUrl, ocrCanvas } = preprocessPlateCanvas(sourceCanvas, roi);
  return { roi, cropDataUrl, ocrCanvas };
}

async function recognizePlateFromCanvas(
  ocrCanvas: HTMLCanvasElement,
  ocrThreshold: number
): Promise<{ plateNumber: string; plateConfidence: number }> {
  try {
    const worker = await ensureOcrWorker();
    const res = await worker.recognize(ocrCanvas);
    const lines = (res.data.text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const joined = sanitizePlateCandidate(lines.join(''));
    const bestLine = lines.map(sanitizePlateCandidate).find(Boolean) || null;
    const candidate = joined || bestLine;
    const rawConf = Math.round(res.data.confidence || 0);

    if (candidate && rawConf >= ocrThreshold) {
      return { plateNumber: candidate, plateConfidence: rawConf };
    }
    return {
      plateNumber: 'Number Plate Not Recognized',
      plateConfidence: candidate ? rawConf : 0,
    };
  } catch {
    return { plateNumber: 'Number Plate Not Recognized', plateConfidence: 0 };
  }
}

async function detectAndReadLicensePlate(
  sourceCanvas: HTMLCanvasElement,
  motoBox: BoundingBox,
  ocrThreshold: number
): Promise<{
  plateNumber: string;
  plateConfidence: number;
  plateBbox: BoundingBox;
  plateCropDataUrl: string;
}> {
  const { roi, cropDataUrl, ocrCanvas } = getPlateRegionAndCrop(sourceCanvas, motoBox);
  const ocrRes = await recognizePlateFromCanvas(ocrCanvas, ocrThreshold);
  return {
    plateNumber: ocrRes.plateNumber,
    plateConfidence: ocrRes.plateConfidence,
    plateBbox: roi,
    plateCropDataUrl: cropDataUrl,
  };
}

export async function runPlateOcrPass(
  sourceCanvas: HTMLCanvasElement,
  motorcycles: MotorcycleDetection[],
  ocrThreshold: number
): Promise<Map<string, { plateNumber: string; plateConfidence: number }>> {
  const out = new Map<string, { plateNumber: string; plateConfidence: number }>();
  for (const moto of motorcycles) {
    const { ocrCanvas } = getPlateRegionAndCrop(sourceCanvas, moto.bbox);
    const ocrRes = await recognizePlateFromCanvas(ocrCanvas, ocrThreshold);
    out.set(moto.id, ocrRes);
  }
  return out;
}

export function renderAnnotatedCanvas(
  sourceCanvas: HTMLCanvasElement,
  motorcycles: MotorcycleDetection[],
  pedestrians: PedestrianDetection[]
): string {
  const out = document.createElement('canvas');
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) return sourceCanvas.toDataURL('image/jpeg', 0.85);

  ctx.drawImage(sourceCanvas, 0, 0);

  // Draw pedestrians unobtrusively
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#94A3B8';
  for (const ped of pedestrians) {
    ctx.strokeRect(ped.bbox.x, ped.bbox.y, ped.bbox.width, ped.bbox.height);
  }
  ctx.restore();

  const fontSize = Math.max(12, Math.round(sourceCanvas.width / 85));
  ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;

  for (const moto of motorcycles) {
    const color = moto.isViolation ? '#DC2626' : moto.isUncertain ? '#D97706' : '#16A34A';
    ctx.lineWidth = Math.max(2.5, Math.round(sourceCanvas.width / 380));
    ctx.strokeStyle = color;
    ctx.strokeRect(moto.bbox.x, moto.bbox.y, moto.bbox.width, moto.bbox.height);

    const prefix = moto.trackId ? `${moto.trackId} · ` : '';
    const label = `${prefix}${moto.violationCategory} (${moto.overallConfidence}%)`;
    const metrics = ctx.measureText(label);
    const padX = 8;
    const boxH = fontSize + 10;
    const labelY = Math.max(0, moto.bbox.y - boxH - 2);

    ctx.fillStyle = color;
    ctx.fillRect(moto.bbox.x, labelY, metrics.width + padX * 2, boxH);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(label, moto.bbox.x + padX, labelY + fontSize + 1);

    for (const rider of moto.riders) {
      const rColor =
        rider.helmetStatus === 'no_helmet'
          ? '#DC2626'
          : rider.helmetStatus === 'helmet'
            ? '#16A34A'
            : '#D97706';

      ctx.lineWidth = 2;
      ctx.strokeStyle = rColor;
      ctx.strokeRect(rider.headBbox.x, rider.headBbox.y, rider.headBbox.width, rider.headBbox.height);

      const headTag =
        rider.helmetStatus === 'helmet'
          ? `Helmet ${rider.helmetConfidence}%`
          : rider.helmetStatus === 'no_helmet'
            ? `No Helmet ${rider.helmetConfidence}%`
            : `Uncertain ${rider.helmetConfidence}%`;
      const hm = ctx.measureText(headTag);
      const hy = Math.max(0, rider.headBbox.y - boxH);
      ctx.fillStyle = rColor;
      ctx.fillRect(rider.headBbox.x, hy, hm.width + 10, boxH - 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(headTag, rider.headBbox.x + 5, hy + fontSize - 1);
    }

    if (moto.plateBbox) {
      ctx.save();
      ctx.strokeStyle = moto.plateNumber === 'Number Plate Not Recognized' ? '#F59E0B' : '#38BDF8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(moto.plateBbox.x, moto.plateBbox.y, moto.plateBbox.width, moto.plateBbox.height);
      ctx.restore();
    }
  }

  return out.toDataURL('image/jpeg', 0.88);
}

export async function analyzeCanvasFrame(
  sourceCanvas: HTMLCanvasElement,
  options: {
    sourceType: SourceType;
    sourceName: string;
    settings: SystemSettings;
    includeOcr?: boolean;
  }
): Promise<AnalysisResult> {
  const startMs = performance.now();
  const model = await ensureVisionModelsLoaded();
  const quality = assessFrameQuality(sourceCanvas);

  const rawDetections = await model.detect(sourceCanvas, 40, 0.20);

  const rawMotoCandidates = rawDetections.filter(
    (d) =>
      (d.class === 'motorcycle' || d.class === 'bicycle') &&
      d.score >=
        (d.class === 'motorcycle'
          ? options.settings.motorcycleConfidenceThreshold
          : Math.max(0.50, options.settings.motorcycleConfidenceThreshold))
  );
  const motoPreds = dedupeDetectionsByIoU(rawMotoCandidates, 0.50);

  const rawPersonCandidates = rawDetections.filter((d) => d.class === 'person' && d.score >= 0.34);
  const personPreds = dedupeDetectionsByIoU(rawPersonCandidates, 0.58);

  const otherVehiclesCount = rawDetections.filter(
    (d) => (d.class === 'car' || d.class === 'truck' || d.class === 'bus') && d.score >= 0.35
  ).length;

  const motoBoxes: BoundingBox[] = motoPreds.map((m) => ({
    x: m.bbox[0],
    y: m.bbox[1],
    width: m.bbox[2],
    height: m.bbox[3],
  }));

  // Associate each person with at most one motorcycle using refined riding-geometry criteria
  const ridersByMoto = new Map<number, Array<{ pred: cocoSsd.DetectedObject; box: BoundingBox }>>();
  const pedestrians: PedestrianDetection[] = [];

  personPreds.forEach((p, idx) => {
    const pBox: BoundingBox = {
      x: p.bbox[0],
      y: p.bbox[1],
      width: p.bbox[2],
      height: p.bbox[3],
    };
    const pCenterX = pBox.x + pBox.width / 2;
    const pBottom = pBox.y + pBox.height;

    let bestMotoIdx = -1;
    let bestScore = 0;

    motoBoxes.forEach((mBox, mIdx) => {
      const horizMatch =
        pCenterX >= mBox.x - mBox.width * 0.28 && pCenterX <= mBox.x + mBox.width * 1.28;
      const vertStraddle =
        pBottom >= mBox.y + mBox.height * 0.12 &&
        pBottom <= mBox.y + mBox.height * 1.25 &&
        pBox.y < mBox.y + mBox.height * 0.65;
      const heightRatio = pBox.height / Math.max(1, mBox.height);
      const validScale = heightRatio >= 0.38 && heightRatio <= 3.3;

      if (horizMatch && vertStraddle && validScale) {
        const iou = computeIoU(pBox, mBox);
        const centerDist = Math.abs(pCenterX - (mBox.x + mBox.width / 2)) / Math.max(1, mBox.width);
        const score = iou + (1 - centerDist) * 0.55;
        if (score > bestScore) {
          bestScore = score;
          bestMotoIdx = mIdx;
        }
      }
    });

    if (bestMotoIdx >= 0) {
      const existing = ridersByMoto.get(bestMotoIdx) || [];
      existing.push({ pred: p, box: pBox });
      ridersByMoto.set(bestMotoIdx, existing);
    } else {
      pedestrians.push({
        id: `PED-${idx + 1}`,
        bbox: pBox,
        confidence: Math.round(p.score * 100),
      });
    }
  });

  const motorcycles: MotorcycleDetection[] = [];
  let totalRiders = 0;
  let compliantCount = 0;
  let helmetViolationsCount = 0;
  let tripleRidingCount = 0;
  let uncertainCount = 0;
  let plateDetectionsCount = 0;

  for (let i = 0; i < motoPreds.length; i++) {
    const mPred = motoPreds[i];
    const mBox = motoBoxes[i];
    const associated = ridersByMoto.get(i) || [];

    const riders: RiderDetection[] = associated.map((item, rIdx) => {
      const headRes = analyzeHeadRegionForHelmet(
        sourceCanvas,
        item.box,
        item.pred.score,
        quality,
        options.settings.helmetConfidenceThreshold
      );
      const gearStatus = options.settings.safetyEquipmentCheckEnabled
        ? analyzeSafetyGear(sourceCanvas, item.box)
        : 'adequate';

      return {
        id: `M${i + 1}-R${rIdx + 1}`,
        bbox: item.box,
        headBbox: headRes.headBbox,
        personConfidence: Math.round(item.pred.score * 100),
        helmetStatus: headRes.helmetStatus,
        helmetConfidence: headRes.helmetConfidence,
        uncertaintyReason: headRes.uncertaintyReason,
        safetyGearStatus: gearStatus,
        motorcycleIndex: i,
      };
    });

    const riderCount = riders.length;
    totalRiders += riderCount;

    const noHelmetRiders = riders.filter((r) => r.helmetStatus === 'no_helmet');
    const helmetRiders = riders.filter((r) => r.helmetStatus === 'helmet');
    const uncertainRiders = riders.filter((r) => r.helmetStatus === 'uncertain');
    const minimalGearRiders = riders.filter((r) => r.safetyGearStatus === 'minimal');

    compliantCount += helmetRiders.length;
    helmetViolationsCount += noHelmetRiders.length;
    uncertainCount += uncertainRiders.length;

    const isTripleRiding = options.settings.tripleRidingEnabled && riderCount >= 3;
    if (isTripleRiding) tripleRidingCount++;

    let violationCategory: ViolationCategory = 'Compliant Check';
    let isViolation = false;
    let isUncertain = false;

    if (noHelmetRiders.length > 0 && isTripleRiding) {
      violationCategory = 'No Helmet & Triple Riding';
      isViolation = true;
    } else if (noHelmetRiders.length > 0) {
      violationCategory = 'No Helmet';
      isViolation = true;
    } else if (isTripleRiding) {
      violationCategory = 'Triple Riding';
      isViolation = true;
    } else if (uncertainRiders.length > 0 || riderCount === 0) {
      violationCategory = 'Uncertain Helmet Status';
      isUncertain = true;
    } else if (options.settings.safetyEquipmentCheckEnabled && minimalGearRiders.length > 0 && helmetRiders.length > 0) {
      violationCategory = 'Compliant Check';
    }

    const plateResult =
      options.includeOcr !== false
        ? await detectAndReadLicensePlate(
            sourceCanvas,
            mBox,
            options.settings.ocrConfidenceThreshold
          )
        : (() => {
            const { roi, cropDataUrl } = getPlateRegionAndCrop(sourceCanvas, mBox);
            return {
              plateNumber: 'Number Plate Not Recognized',
              plateConfidence: 0,
              plateBbox: roi,
              plateCropDataUrl: cropDataUrl,
            };
          })();

    if (plateResult.plateNumber !== 'Number Plate Not Recognized') {
      plateDetectionsCount++;
    }

    const uncertaintyNotes: string[] = [];
    if (riderCount === 0) {
      uncertaintyNotes.push('Motorcycle detected without clearly visible seated rider.');
    }
    for (const ur of uncertainRiders) {
      if (ur.uncertaintyReason) uncertaintyNotes.push(ur.uncertaintyReason);
    }
    if (quality.isLowLight || quality.isBlurry) {
      uncertaintyNotes.push(`Frame condition: ${quality.qualityLabel}`);
    }

    const riderConfAvg =
      riders.length > 0
        ? riders.reduce((acc, r) => acc + r.helmetConfidence, 0) / riders.length
        : Math.round(mPred.score * 100);

    const overallConfidence = Math.round((mPred.score * 100 + riderConfAvg) / 2);

    motorcycles.push({
      id: `MOTO-${i + 1}`,
      bbox: mBox,
      confidence: Math.round(mPred.score * 100),
      riderCount,
      riders,
      isTripleRiding,
      isMultipleRiders: riderCount >= 2,
      plateNumber: plateResult.plateNumber,
      plateConfidence: plateResult.plateConfidence,
      plateBbox: plateResult.plateBbox,
      plateCropDataUrl: plateResult.plateCropDataUrl,
      violationCategory,
      isViolation,
      isUncertain,
      overallConfidence,
      uncertaintyNotes,
    });
  }

  const annotatedImageDataUrl = renderAnnotatedCanvas(sourceCanvas, motorcycles, pedestrians);
  const processingMs = Math.round(performance.now() - startMs);

  return {
    sourceType: options.sourceType,
    sourceName: options.sourceName,
    width: sourceCanvas.width,
    height: sourceCanvas.height,
    processingMs,
    modelEngine:
      customOnnxSession && options.settings.inferenceEngine === 'onnx_custom'
        ? `Custom ONNX (${customOnnxName}) + COCO-SSD`
        : 'TensorFlow.js MobileNetV2-SSD + Head-ROI CV + Tesseract ANPR',
    quality,
    motorcycles,
    pedestrians,
    otherVehiclesCount,
    summary: {
      motorcyclesCount: motorcycles.length,
      ridersCount: totalRiders,
      compliantCount,
      helmetViolationsCount,
      tripleRidingCount,
      uncertainCount,
      plateDetectionsCount,
    },
    annotatedImageDataUrl,
  };
}

export interface RiderVerificationPatch {
  id: string;
  helmetStatus: 'helmet' | 'no_helmet' | 'uncertain';
  helmetConfidence: number;
  safetyGearStatus?: 'adequate' | 'minimal' | 'uncertain';
  note?: string;
}

export interface MotorcycleVerificationPatch {
  id: string;
  verifiedRiderCount?: number;
  plateNumber?: string;
  plateConfidence?: number;
  riders: RiderVerificationPatch[];
}

export function applyVerifiedDetections(
  baseResult: AnalysisResult,
  sourceCanvas: HTMLCanvasElement,
  patches: MotorcycleVerificationPatch[],
  settings: SystemSettings,
  ocrPlates?: Map<string, { plateNumber: string; plateConfidence: number }>
): AnalysisResult {
  const patchMap = new Map(patches.map((p) => [p.id, p]));

  let totalRiders = 0;
  let compliantCount = 0;
  let helmetViolationsCount = 0;
  let tripleRidingCount = 0;
  let uncertainCount = 0;
  let plateDetectionsCount = 0;

  const updatedMotorcycles: MotorcycleDetection[] = baseResult.motorcycles.map((moto) => {
    const patch = patchMap.get(moto.id);
    const ocrMatch = ocrPlates?.get(moto.id);
    if (!patch) {
      const mergedPlate =
        ocrMatch && ocrMatch.plateNumber !== 'Number Plate Not Recognized'
          ? ocrMatch.plateNumber
          : moto.plateNumber;
      const mergedPlateConf =
        mergedPlate !== moto.plateNumber ? ocrMatch!.plateConfidence : moto.plateConfidence;
      totalRiders += moto.riderCount;
      compliantCount += moto.riders.filter((r) => r.helmetStatus === 'helmet').length;
      helmetViolationsCount += moto.riders.filter((r) => r.helmetStatus === 'no_helmet').length;
      uncertainCount += moto.riders.filter((r) => r.helmetStatus === 'uncertain').length;
      if (moto.isTripleRiding) tripleRidingCount++;
      if (mergedPlate !== 'Number Plate Not Recognized') plateDetectionsCount++;
      return {
        ...moto,
        plateNumber: mergedPlate,
        plateConfidence: mergedPlateConf,
      };
    }

    const riderPatchMap = new Map(patch.riders.map((r) => [r.id, r]));
    const updatedRiders: RiderDetection[] = moto.riders.map((r) => {
      const rp = riderPatchMap.get(r.id);
      if (!rp) return r;
      return {
        ...r,
        helmetStatus: rp.helmetStatus,
        helmetConfidence: clamp(Math.round(rp.helmetConfidence), 20, 99),
        safetyGearStatus: rp.safetyGearStatus ?? r.safetyGearStatus,
        uncertaintyReason:
          rp.helmetStatus === 'uncertain' ? rp.note || r.uncertaintyReason : undefined,
      };
    });

    const riderCount =
      typeof patch.verifiedRiderCount === 'number' && patch.verifiedRiderCount >= 0
        ? Math.max(updatedRiders.length, Math.min(6, Math.round(patch.verifiedRiderCount)))
        : updatedRiders.length;

    totalRiders += riderCount;
    const noHelmetRiders = updatedRiders.filter((r) => r.helmetStatus === 'no_helmet');
    const helmetRiders = updatedRiders.filter((r) => r.helmetStatus === 'helmet');
    const uncertainRiders = updatedRiders.filter((r) => r.helmetStatus === 'uncertain');
    const minimalGearRiders = updatedRiders.filter((r) => r.safetyGearStatus === 'minimal');

    compliantCount += helmetRiders.length;
    helmetViolationsCount += noHelmetRiders.length;
    uncertainCount += uncertainRiders.length;

    const isTripleRiding = settings.tripleRidingEnabled && riderCount >= 3;
    if (isTripleRiding) tripleRidingCount++;

    let violationCategory: ViolationCategory = 'Compliant Check';
    let isViolation = false;
    let isUncertain = false;

    if (noHelmetRiders.length > 0 && isTripleRiding) {
      violationCategory = 'No Helmet & Triple Riding';
      isViolation = true;
    } else if (noHelmetRiders.length > 0) {
      violationCategory = 'No Helmet';
      isViolation = true;
    } else if (isTripleRiding) {
      violationCategory = 'Triple Riding';
      isViolation = true;
    } else if (settings.safetyEquipmentCheckEnabled && minimalGearRiders.length > 0 && noHelmetRiders.length === 0 && helmetRiders.length === 0) {
      violationCategory = 'Safety Equipment Missing';
      isViolation = true;
    } else if (uncertainRiders.length > 0 || riderCount === 0) {
      violationCategory = 'Uncertain Helmet Status';
      isUncertain = true;
    }

    const ocrPlate =
      ocrMatch && ocrMatch.plateNumber !== 'Number Plate Not Recognized'
        ? ocrMatch.plateNumber
        : moto.plateNumber;
    const ocrConf =
      ocrPlate !== moto.plateNumber && ocrMatch ? ocrMatch.plateConfidence : moto.plateConfidence;

    const plateNumber =
      patch.plateNumber &&
      patch.plateNumber !== 'Number Plate Not Recognized' &&
      ocrPlate === 'Number Plate Not Recognized'
        ? patch.plateNumber.toUpperCase().replace(/[^A-Z0-9 -]/g, '').trim()
        : ocrPlate;
    const plateConfidence =
      plateNumber !== ocrPlate && typeof patch.plateConfidence === 'number'
        ? clamp(Math.round(patch.plateConfidence), 40, 98)
        : ocrConf;

    if (plateNumber !== 'Number Plate Not Recognized') {
      plateDetectionsCount++;
    }

    const uncertaintyNotes: string[] = [];
    if (riderCount === 0) {
      uncertaintyNotes.push('Motorcycle detected without clearly visible seated rider.');
    }
    for (const ur of uncertainRiders) {
      if (ur.uncertaintyReason) uncertaintyNotes.push(ur.uncertaintyReason);
    }
    if (baseResult.quality.isLowLight || baseResult.quality.isBlurry) {
      uncertaintyNotes.push(`Frame condition: ${baseResult.quality.qualityLabel}`);
    }

    const riderConfAvg =
      updatedRiders.length > 0
        ? updatedRiders.reduce((acc, r) => acc + r.helmetConfidence, 0) / updatedRiders.length
        : moto.confidence;
    const overallConfidence = Math.round((moto.confidence + riderConfAvg) / 2);

    return {
      ...moto,
      riderCount,
      riders: updatedRiders,
      isTripleRiding,
      isMultipleRiders: riderCount >= 2,
      plateNumber,
      plateConfidence,
      violationCategory,
      isViolation,
      isUncertain,
      overallConfidence,
      uncertaintyNotes,
    };
  });

  const annotatedImageDataUrl = renderAnnotatedCanvas(
    sourceCanvas,
    updatedMotorcycles,
    baseResult.pedestrians
  );

  return {
    ...baseResult,
    modelEngine: `${baseResult.modelEngine} + Multimodal Verification`,
    motorcycles: updatedMotorcycles,
    summary: {
      motorcyclesCount: updatedMotorcycles.length,
      ridersCount: totalRiders,
      compliantCount,
      helmetViolationsCount,
      tripleRidingCount,
      uncertainCount,
      plateDetectionsCount,
    },
    annotatedImageDataUrl,
  };
}

export interface TrackedVideoVehicle {
  trackId: string;
  firstTimestamp: string;
  lastTimestamp: string;
  bestFrameDataUrl: string;
  bestMotorcycle: MotorcycleDetection;
  seenFrames: number;
}

export interface VideoAnalysisOutput {
  durationSec: number;
  framesAnalyzed: number;
  trackedVehicles: TrackedVideoVehicle[];
  violationTimestamps: Array<{
    timestamp: string;
    trackId: string;
    violationCategory: ViolationCategory;
    plateNumber: string;
    confidence: number;
  }>;
  aggregatedResult: AnalysisResult;
}

function formatVideoTimestamp(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

export async function processVideoFile(
  file: File,
  settings: SystemSettings,
  onProgress: (pct: number, statusText: string) => void
): Promise<VideoAnalysisOutput> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Video codec initialization timed out. Format may not be supported by this browser (convert AVI/MOV to H.264 MP4 if needed).'));
      }, 10000);
      video.onloadedmetadata = () => {
        clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('Unsupported video codec or unreadable file. Please upload a standard H.264 MP4 or WebM video.'));
      };
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 360;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Unable to initialize canvas for video frame extraction.');

    await ensureVisionModelsLoaded();

    const maxSamples = 40;
    const stepSec = Math.max(0.45, duration / maxSamples);
    const sampleTimes: number[] = [];
    for (let t = 0.1; t < duration; t += stepSec) {
      sampleTimes.push(Number(t.toFixed(2)));
    }
    if (sampleTimes.length === 0) sampleTimes.push(0.1);

    const activeTracks: Array<{
      trackId: string;
      lastBbox: BoundingBox;
      lastSeenIdx: number;
      firstTimestamp: string;
      lastTimestamp: string;
      bestScore: number;
      bestFrameDataUrl: string;
      bestMotorcycle: MotorcycleDetection;
      seenFrames: number;
    }> = [];

    const violationTimestamps: VideoAnalysisOutput['violationTimestamps'] = [];
    let nextTrackNum = 1;
    let totalProcessingMs = 0;
    let lastQuality: FrameQualityMetrics = {
      meanLuminance: 128,
      sharpnessVariance: 100,
      isLowLight: false,
      isBlurry: false,
      qualityLabel: 'Clear',
    };

    for (let idx = 0; idx < sampleTimes.length; idx++) {
      const t = sampleTimes[idx];
      onProgress(
        Math.round(((idx + 1) / sampleTimes.length) * 95),
        `Analyzing frame ${idx + 1} of ${sampleTimes.length} (${formatVideoTimestamp(t)})`
      );

      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        video.currentTime = t;
      });

      ctx.drawImage(video, 0, 0, width, height);
      const frameResult = await analyzeCanvasFrame(canvas, {
        sourceType: 'video',
        sourceName: file.name,
        settings,
        includeOcr: true,
      });

      totalProcessingMs += frameResult.processingMs;
      lastQuality = frameResult.quality;
      const tsStr = formatVideoTimestamp(t);

      for (const moto of frameResult.motorcycles) {
        let matchedTrack = null as (typeof activeTracks)[number] | null;
        let bestMatchMetric = 0;

        for (const trk of activeTracks) {
          if (idx - trk.lastSeenIdx > 6) continue;
          const iou = computeIoU(moto.bbox, trk.lastBbox);
          const cx1 = moto.bbox.x + moto.bbox.width / 2;
          const cy1 = moto.bbox.y + moto.bbox.height / 2;
          const cx2 = trk.lastBbox.x + trk.lastBbox.width / 2;
          const cy2 = trk.lastBbox.y + trk.lastBbox.height / 2;
          const normDist = Math.hypot(cx1 - cx2, cy1 - cy2) / Math.max(1, width);
          const score = iou > 0.15 ? iou + 0.5 : normDist < 0.16 ? 0.45 - normDist : 0;

          if (score > bestMatchMetric) {
            bestMatchMetric = score;
            matchedTrack = trk;
          }
        }

        if (!matchedTrack) {
          const trackId = `TRK-${String(nextTrackNum++).padStart(2, '0')}`;
          const taggedMoto = { ...moto, trackId };
          const frameShot = renderAnnotatedCanvas(canvas, [taggedMoto], frameResult.pedestrians);

          matchedTrack = {
            trackId,
            lastBbox: moto.bbox,
            lastSeenIdx: idx,
            firstTimestamp: tsStr,
            lastTimestamp: tsStr,
            bestScore: moto.overallConfidence + (moto.isViolation ? 15 : 0),
            bestFrameDataUrl: frameShot,
            bestMotorcycle: taggedMoto,
            seenFrames: 1,
          };
          activeTracks.push(matchedTrack);

          if (moto.isViolation) {
            violationTimestamps.push({
              timestamp: tsStr,
              trackId,
              violationCategory: moto.violationCategory,
              plateNumber: moto.plateNumber,
              confidence: moto.overallConfidence,
            });
          }
        } else {
          matchedTrack.lastBbox = moto.bbox;
          matchedTrack.lastSeenIdx = idx;
          matchedTrack.lastTimestamp = tsStr;
          matchedTrack.seenFrames += 1;

          const candidateScore =
            moto.overallConfidence +
            (moto.isViolation ? 20 : 0) +
            (moto.plateNumber !== 'Number Plate Not Recognized' ? 12 : 0);

          if (candidateScore > matchedTrack.bestScore) {
            const wasViolation = matchedTrack.bestMotorcycle.isViolation;
            const taggedMoto = { ...moto, trackId: matchedTrack.trackId };
            matchedTrack.bestScore = candidateScore;
            matchedTrack.bestMotorcycle = taggedMoto;
            matchedTrack.bestFrameDataUrl = renderAnnotatedCanvas(
              canvas,
              [taggedMoto],
              frameResult.pedestrians
            );
            if (!wasViolation && moto.isViolation) {
              violationTimestamps.push({
                timestamp: tsStr,
                trackId: matchedTrack.trackId,
                violationCategory: moto.violationCategory,
                plateNumber: moto.plateNumber,
                confidence: moto.overallConfidence,
              });
            }
          }
        }
      }
    }

    onProgress(100, 'Video tracking and aggregation complete.');

    const uniqueMotorcycles = activeTracks.map((t) => ({
      ...t.bestMotorcycle,
      timestampInVideo: t.firstTimestamp,
      frameSnapshotDataUrl: t.bestFrameDataUrl,
    }));

    const summary = {
      motorcyclesCount: uniqueMotorcycles.length,
      ridersCount: uniqueMotorcycles.reduce((s, m) => s + m.riderCount, 0),
      compliantCount: uniqueMotorcycles.reduce(
        (s, m) => s + m.riders.filter((r) => r.helmetStatus === 'helmet').length,
        0
      ),
      helmetViolationsCount: uniqueMotorcycles.reduce(
        (s, m) => s + m.riders.filter((r) => r.helmetStatus === 'no_helmet').length,
        0
      ),
      tripleRidingCount: uniqueMotorcycles.filter((m) => m.isTripleRiding).length,
      uncertainCount: uniqueMotorcycles.reduce(
        (s, m) => s + m.riders.filter((r) => r.helmetStatus === 'uncertain').length,
        0
      ),
      plateDetectionsCount: uniqueMotorcycles.filter(
        (m) => m.plateNumber !== 'Number Plate Not Recognized'
      ).length,
    };

    const coverFrame =
      activeTracks.find((t) => t.bestMotorcycle.isViolation)?.bestFrameDataUrl ||
      activeTracks[0]?.bestFrameDataUrl ||
      canvas.toDataURL('image/jpeg', 0.85);

    return {
      durationSec: Math.round(duration * 10) / 10,
      framesAnalyzed: sampleTimes.length,
      trackedVehicles: activeTracks.map((t) => ({
        trackId: t.trackId,
        firstTimestamp: t.firstTimestamp,
        lastTimestamp: t.lastTimestamp,
        bestFrameDataUrl: t.bestFrameDataUrl,
        bestMotorcycle: t.bestMotorcycle,
        seenFrames: t.seenFrames,
      })),
      violationTimestamps,
      aggregatedResult: {
        sourceType: 'video',
        sourceName: file.name,
        width,
        height,
        processingMs: totalProcessingMs,
        modelEngine: 'TensorFlow.js MobileNetV2-SSD + IoU Multi-Frame Tracker + Tesseract ANPR',
        quality: lastQuality,
        motorcycles: uniqueMotorcycles,
        pedestrians: [],
        otherVehiclesCount: 0,
        summary,
        annotatedImageDataUrl: coverFrame,
      },
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
