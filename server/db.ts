import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function resolveDataDir(): string {
  const preferred = path.resolve(process.cwd(), 'data');
  try {
    fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = path.resolve(os.tmpdir(), 'traffic_safety_data');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

const DATA_DIR = resolveDataDir();
export const EVIDENCE_DIR = path.resolve(DATA_DIR, 'evidence');
const DB_PATH = path.resolve(DATA_DIR, 'traffic_safety.db');

fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'officer', 'analyst')) DEFAULT 'officer',
    badge_id TEXT NOT NULL DEFAULT '',
    department TEXT NOT NULL DEFAULT 'Traffic Enforcement Division',
    status TEXT NOT NULL CHECK(status IN ('active', 'disabled')) DEFAULT 'active',
    reset_token_hash TEXT,
    reset_expires_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS detections (
    id TEXT PRIMARY KEY,
    source_type TEXT NOT NULL CHECK(source_type IN ('image', 'video', 'webcam')),
    source_name TEXT NOT NULL,
    media_width INTEGER NOT NULL DEFAULT 0,
    media_height INTEGER NOT NULL DEFAULT 0,
    motorcycles_count INTEGER NOT NULL DEFAULT 0,
    riders_count INTEGER NOT NULL DEFAULT 0,
    compliant_count INTEGER NOT NULL DEFAULT 0,
    violation_count INTEGER NOT NULL DEFAULT 0,
    uncertain_count INTEGER NOT NULL DEFAULT 0,
    triple_riding_count INTEGER NOT NULL DEFAULT 0,
    plate_detections_count INTEGER NOT NULL DEFAULT 0,
    processing_ms INTEGER NOT NULL DEFAULT 0,
    image_quality_note TEXT NOT NULL DEFAULT 'Clear',
    evidence_image_url TEXT,
    raw_summary_json TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS violations (
    id TEXT PRIMARY KEY,
    detection_id TEXT NOT NULL,
    vehicle_plate TEXT NOT NULL DEFAULT 'Number Plate Not Recognized',
    plate_confidence REAL NOT NULL DEFAULT 0,
    plate_corrected INTEGER NOT NULL DEFAULT 0,
    violation_type TEXT NOT NULL,
    is_violation INTEGER NOT NULL DEFAULT 1,
    confidence REAL NOT NULL DEFAULT 0,
    uncertainty_reason TEXT,
    source_type TEXT NOT NULL CHECK(source_type IN ('image', 'video', 'webcam')),
    timestamp_in_video TEXT,
    evidence_image_url TEXT,
    plate_crop_url TEXT,
    bbox_json TEXT,
    review_status TEXT NOT NULL CHECK(review_status IN ('Pending', 'Verified', 'Rejected')) DEFAULT 'Pending',
    reviewed_by TEXT,
    reviewed_at TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (detection_id) REFERENCES detections(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    report_type TEXT NOT NULL CHECK(report_type IN ('daily', 'weekly', 'monthly', 'custom')),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    metrics_json TEXT NOT NULL,
    ai_summary TEXT NOT NULL,
    recommendations_json TEXT NOT NULL,
    evidence_samples_json TEXT NOT NULL,
    generated_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

const defaultSettings: Record<string, string> = {
  helmetConfidenceThreshold: '0.62',
  motorcycleConfidenceThreshold: '0.42',
  ocrConfidenceThreshold: '55',
  tripleRidingEnabled: 'true',
  safetyEquipmentCheckEnabled: 'true',
  inferenceEngine: 'tfjs_coco_cv',
  pythonApiUrl: 'http://localhost:8000',
  customOnnxModelName: '',
};

const insertSettingStmt = db.prepare(
  'INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)'
);
for (const [k, v] of Object.entries(defaultSettings)) {
  insertSettingStmt.run(k, v);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function saveEvidenceImage(dataUrl: string | undefined | null, prefix: string): string | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const base64Body = match[2];
  if (base64Body.length > 8 * 1024 * 1024) {
    return null;
  }
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'ev';
  const filename = `${safePrefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const targetPath = path.resolve(EVIDENCE_DIR, filename);
  if (!targetPath.startsWith(EVIDENCE_DIR + path.sep)) {
    return null;
  }
  fs.writeFileSync(targetPath, Buffer.from(base64Body, 'base64'));
  return `/api/evidence/${filename}`;
}

export function deleteEvidenceFileIfLocal(evidenceUrl: string | null | undefined): void {
  if (!evidenceUrl || !evidenceUrl.startsWith('/api/evidence/')) return;
  const filename = path.basename(evidenceUrl);
  const targetPath = path.resolve(EVIDENCE_DIR, filename);
  if (targetPath.startsWith(EVIDENCE_DIR + path.sep) && fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // Ignore cleanup errors on already-removed files
    }
  }
}

export function nextPrefixedId(prefix: string, table: 'detections' | 'violations' | 'reports'): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${year}-${suffix}`;
}
