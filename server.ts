import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import {
  db,
  EVIDENCE_DIR,
  hashPassword,
  verifyPassword,
  saveEvidenceImage,
  deleteEvidenceFileIfLocal,
  nextPrefixedId,
} from './server/db.ts';
import {
  generateDetectionExplanation,
  generateSafetyReportInsights,
  chatWithSafetyAssistant,
  assessImageOffensesWithGemini,
} from './server/gemini.ts';

interface AuthenticatedUser {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'officer' | 'analyst';
  badgeId: string;
  department: string;
  status: 'active' | 'disabled';
  createdAt: string;
}

interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
  authToken?: string;
}

const PORT = Number(process.env.PORT || 3000);
const SESSION_TTL_HOURS = 24;

function createSession(userId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    expiresAt
  );
  return token;
}

function mapUserRow(row: Record<string, unknown>): AuthenticatedUser {
  return {
    id: Number(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role as AuthenticatedUser['role'],
    badgeId: String(row.badge_id || ''),
    department: String(row.department || ''),
    status: row.status as AuthenticatedUser['status'],
    createdAt: String(row.created_at),
  };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Invalid authentication token.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.badge_id, u.department, u.status, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(401).json({ error: 'Session expired or invalid.' });
    return;
  }

  if (new Date(String(row.expires_at)).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  if (row.status !== 'active') {
    res.status(403).json({ error: 'Account is disabled. Contact an administrator.' });
    return;
  }

  req.user = mapUserRow(row);
  req.authToken = token;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

function requireOperator(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'officer')) {
    res.status(403).json({ error: 'Officer or Administrator privileges required for this action.' });
    return;
  }
  next();
}

function getSettingsObject() {
  const rows = db.prepare('SELECT key, value FROM system_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return {
    helmetConfidenceThreshold: Number(map.helmetConfidenceThreshold ?? '0.62'),
    motorcycleConfidenceThreshold: Number(map.motorcycleConfidenceThreshold ?? '0.42'),
    ocrConfidenceThreshold: Number(map.ocrConfidenceThreshold ?? '55'),
    tripleRidingEnabled: (map.tripleRidingEnabled ?? 'true') === 'true',
    safetyEquipmentCheckEnabled: (map.safetyEquipmentCheckEnabled ?? 'true') === 'true',
    inferenceEngine: (map.inferenceEngine ?? 'tfjs_coco_cv') as
      | 'tfjs_coco_cv'
      | 'onnx_custom'
      | 'python_fastapi',
    pythonApiUrl: map.pythonApiUrl ?? 'http://localhost:8000',
    customOnnxModelName: map.customOnnxModelName ?? '',
    databaseMode: process.env.DATABASE_URL ? ('postgresql' as const) : ('sqlite' as const),
  };
}

function mapViolationRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    detectionId: String(r.detection_id),
    vehiclePlate: String(r.vehicle_plate),
    plateConfidence: Number(r.plate_confidence),
    plateCorrected: Boolean(r.plate_corrected),
    violationType: String(r.violation_type),
    isViolation: Boolean(r.is_violation),
    confidence: Number(r.confidence),
    uncertaintyReason: r.uncertainty_reason ? String(r.uncertainty_reason) : null,
    sourceType: String(r.source_type),
    timestampInVideo: r.timestamp_in_video ? String(r.timestamp_in_video) : null,
    evidenceImageUrl: r.evidence_image_url ? String(r.evidence_image_url) : null,
    plateCropUrl: r.plate_crop_url ? String(r.plate_crop_url) : null,
    bboxJson: r.bbox_json ? String(r.bbox_json) : null,
    reviewStatus: String(r.review_status),
    reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
    reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
    notes: r.notes ? String(r.notes) : null,
    createdAt: String(r.created_at),
  };
}

function mapDetectionRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    sourceType: String(r.source_type),
    sourceName: String(r.source_name),
    mediaWidth: Number(r.media_width),
    mediaHeight: Number(r.media_height),
    motorcyclesCount: Number(r.motorcycles_count),
    ridersCount: Number(r.riders_count),
    compliantCount: Number(r.compliant_count),
    violationCount: Number(r.violation_count),
    uncertainCount: Number(r.uncertain_count),
    tripleRidingCount: Number(r.triple_riding_count),
    plateDetectionsCount: Number(r.plate_detections_count),
    processingMs: Number(r.processing_ms),
    imageQualityNote: String(r.image_quality_note),
    evidenceImageUrl: r.evidence_image_url ? String(r.evidence_image_url) : null,
    createdBy: String(r.created_by),
    createdAt: String(r.created_at),
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));

  // Health & public system status
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, database: 'sqlite', timestamp: new Date().toISOString() });
  });

  // Safe evidence image serving with strict path confinement
  app.get('/api/evidence/:filename', (req, res) => {
    const rawName = path.basename(String(req.params.filename || ''));
    if (!rawName || !/^[a-zA-Z0-9_.-]+$/.test(rawName)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const target = path.resolve(EVIDENCE_DIR, rawName);
    if (!target.startsWith(EVIDENCE_DIR + path.sep) || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Evidence asset not found.' });
      return;
    }
    res.sendFile(target);
  });

  // ==================== AUTHENTICATION ====================

  app.get('/api/auth/status', (_req, res) => {
    const row = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
    const envPasscodeSet = Boolean(
      process.env.ADMIN_BOOTSTRAP_PASSCODE && process.env.ADMIN_BOOTSTRAP_PASSCODE.trim()
    );
    res.json({
      initialized: Number(row.count) > 0,
      requiresBootstrapPasscode: envPasscodeSet,
    });
  });

  app.post('/api/auth/setup-admin', (req, res) => {
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
    if (Number(countRow.count) > 0) {
      res.status(409).json({ error: 'Administrator account is already initialized. Please sign in.' });
      return;
    }

    const { name, email, password, badgeId, department, bootstrapPasscode } = req.body ?? {};
    const configuredPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
    if (configuredPasscode) {
      const provided = typeof bootstrapPasscode === 'string' ? bootstrapPasscode : '';
      const a = Buffer.from(provided);
      const b = Buffer.from(configuredPasscode);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(403).json({ error: 'Invalid administrator setup passcode.' });
        return;
      }
    }

    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof password !== 'string' ||
      password.length < 8
    ) {
      res
        .status(400)
        .json({ error: 'Provide a valid name, email address, and password (minimum 8 characters).' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const passwordHash = hashPassword(password);

    const result = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, role, badge_id, department, status)
         VALUES (?, ?, ?, 'admin', ?, ?, 'active')`
      )
      .run(
        name.trim(),
        normalizedEmail,
        passwordHash,
        typeof badgeId === 'string' && badgeId.trim() ? badgeId.trim() : 'CMD-001',
        typeof department === 'string' && department.trim()
          ? department.trim()
          : 'Traffic Command Center'
      );

    const userId = Number(result.lastInsertRowid);
    const token = createSession(userId);
    const userRow = db
      .prepare(
        'SELECT id, name, email, role, badge_id, department, status, created_at FROM users WHERE id = ?'
      )
      .get(userId) as Record<string, unknown>;

    res.status(201).json({ token, user: mapUserRow(userRow) });
  });

  app.post('/api/auth/register', (req, res) => {
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
    if (Number(countRow.count) === 0) {
      res.status(400).json({ error: 'Please initialize the primary administrator account first.' });
      return;
    }

    const { name, email, password, badgeId, department, role } = req.body ?? {};
    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof password !== 'string' ||
      password.length < 8
    ) {
      res
        .status(400)
        .json({ error: 'Provide a valid name, email, and password (minimum 8 characters).' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const assignedRole = role === 'analyst' ? 'analyst' : 'officer';
    const passwordHash = hashPassword(password);

    const result = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, role, badge_id, department, status)
         VALUES (?, ?, ?, ?, ?, ?, 'active')`
      )
      .run(
        name.trim(),
        normalizedEmail,
        passwordHash,
        assignedRole,
        typeof badgeId === 'string' ? badgeId.trim() : '',
        typeof department === 'string' && department.trim()
          ? department.trim()
          : 'Traffic Enforcement Division'
      );

    const userId = Number(result.lastInsertRowid);
    const token = createSession(userId);
    const userRow = db
      .prepare(
        'SELECT id, name, email, role, badge_id, department, status, created_at FROM users WHERE id = ?'
      )
      .get(userId) as Record<string, unknown>;

    res.status(201).json({ token, user: mapUserRow(userRow) });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const userRow = db
      .prepare(
        'SELECT id, name, email, password_hash, role, badge_id, department, status, created_at FROM users WHERE email = ?'
      )
      .get(normalizedEmail) as Record<string, unknown> | undefined;

    if (!userRow || !verifyPassword(password, String(userRow.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (userRow.status !== 'active') {
      res.status(403).json({ error: 'This account has been disabled by an administrator.' });
      return;
    }

    const token = createSession(Number(userRow.id));
    res.json({ token, user: mapUserRow(userRow) });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.authToken) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(req.authToken);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const { email, badgeId } = req.body ?? {};
    if (typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const userRow = db
      .prepare('SELECT id, badge_id FROM users WHERE email = ?')
      .get(normalizedEmail) as { id: number; badge_id: string } | undefined;

    if (!userRow || (badgeId && userRow.badge_id && String(badgeId).trim() !== userRow.badge_id)) {
      res.json({
        ok: true,
        message:
          'If an active account matches those credentials, a recovery request has been logged. Contact your administrator if you need immediate access.',
      });
      return;
    }

    const resetCode = crypto.randomBytes(3).toString('hex').toUpperCase();
    const resetHash = crypto.createHash('sha256').update(resetCode).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    db.prepare('UPDATE users SET reset_token_hash = ?, reset_expires_at = ? WHERE id = ?').run(
      resetHash,
      expiresAt,
      userRow.id
    );

    console.info(`[AUTH RECOVERY] Reset code generated for user ID ${userRow.id}: ${resetCode}`);

    res.json({
      ok: true,
      message:
        'Recovery code generated (valid 15 minutes). Check server logs or request an administrator reset.',
    });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const { email, code, newPassword } = req.body ?? {};
    if (
      typeof email !== 'string' ||
      typeof code !== 'string' ||
      typeof newPassword !== 'string' ||
      newPassword.length < 8
    ) {
      res.status(400).json({ error: 'Email, recovery code, and new password (min 8 chars) are required.' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const userRow = db
      .prepare('SELECT id, reset_token_hash, reset_expires_at FROM users WHERE email = ?')
      .get(normalizedEmail) as
      | { id: number; reset_token_hash: string | null; reset_expires_at: string | null }
      | undefined;

    if (!userRow || !userRow.reset_token_hash || !userRow.reset_expires_at) {
      res.status(400).json({ error: 'Invalid or expired recovery code.' });
      return;
    }

    if (new Date(userRow.reset_expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'Recovery code has expired.' });
      return;
    }

    const candidateHash = crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
    if (candidateHash !== userRow.reset_token_hash) {
      res.status(400).json({ error: 'Invalid recovery code.' });
      return;
    }

    const passwordHash = hashPassword(newPassword);
    db.prepare(
      'UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_expires_at = NULL WHERE id = ?'
    ).run(passwordHash, userRow.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userRow.id);

    res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
  });

  // ==================== USER MANAGEMENT (ADMIN) ====================

  app.get('/api/users', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        'SELECT id, name, email, role, badge_id, department, status, created_at FROM users ORDER BY created_at DESC'
      )
      .all() as Array<Record<string, unknown>>;
    res.json({ users: rows.map(mapUserRow) });
  });

  app.post('/api/users', requireAuth, requireAdmin, (req, res) => {
    const { name, email, password, role, badgeId, department } = req.body ?? {};
    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof password !== 'string' ||
      password.length < 8
    ) {
      res.status(400).json({ error: 'Valid name, email, and password (min 8 chars) required.' });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)) {
      res.status(409).json({ error: 'Email already registered.' });
      return;
    }
    const validRole = role === 'admin' || role === 'analyst' ? role : 'officer';
    const result = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, role, badge_id, department, status)
         VALUES (?, ?, ?, ?, ?, ?, 'active')`
      )
      .run(
        name.trim(),
        normalizedEmail,
        hashPassword(password),
        validRole,
        typeof badgeId === 'string' ? badgeId.trim() : '',
        typeof department === 'string' && department.trim()
          ? department.trim()
          : 'Traffic Enforcement Division'
      );

    const created = db
      .prepare('SELECT id, name, email, role, badge_id, department, status, created_at FROM users WHERE id = ?')
      .get(Number(result.lastInsertRowid)) as Record<string, unknown>;
    res.status(201).json({ user: mapUserRow(created) });
  });

  app.patch('/api/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const existing = db.prepare('SELECT id, role FROM users WHERE id = ?').get(userId) as
      | { id: number; role: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const { role, status, newPassword, department, badgeId } = req.body ?? {};
    if (userId === req.user?.id && (status === 'disabled' || (role && role !== 'admin'))) {
      res.status(400).json({ error: 'You cannot disable or demote your own active admin account.' });
      return;
    }

    if (role && (role === 'admin' || role === 'officer' || role === 'analyst')) {
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId);
    }
    if (status && (status === 'active' || status === 'disabled')) {
      db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, userId);
      if (status === 'disabled') {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      }
    }
    if (typeof department === 'string') {
      db.prepare('UPDATE users SET department = ? WHERE id = ?').run(department.trim(), userId);
    }
    if (typeof badgeId === 'string') {
      db.prepare('UPDATE users SET badge_id = ? WHERE id = ?').run(badgeId.trim(), userId);
    }
    if (typeof newPassword === 'string' && newPassword.length >= 8) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        hashPassword(newPassword),
        userId
      );
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    }

    const updated = db
      .prepare('SELECT id, name, email, role, badge_id, department, status, created_at FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown>;
    res.json({ user: mapUserRow(updated) });
  });

  app.delete('/api/users/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const userId = Number(req.params.id);
    if (userId === req.user?.id) {
      res.status(400).json({ error: 'Cannot delete your own active admin account.' });
      return;
    }
    const info = db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // ==================== SYSTEM SETTINGS ====================

  app.get('/api/settings', requireAuth, (_req, res) => {
    res.json({ settings: getSettingsObject() });
  });

  app.put('/api/settings', requireAuth, requireAdmin, (req, res) => {
    const body = req.body ?? {};
    const upsert = db.prepare(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    );

    if (typeof body.helmetConfidenceThreshold === 'number') {
      const val = Math.min(0.95, Math.max(0.3, body.helmetConfidenceThreshold));
      upsert.run('helmetConfidenceThreshold', String(val));
    }
    if (typeof body.motorcycleConfidenceThreshold === 'number') {
      const val = Math.min(0.9, Math.max(0.2, body.motorcycleConfidenceThreshold));
      upsert.run('motorcycleConfidenceThreshold', String(val));
    }
    if (typeof body.ocrConfidenceThreshold === 'number') {
      const val = Math.min(95, Math.max(20, body.ocrConfidenceThreshold));
      upsert.run('ocrConfidenceThreshold', String(val));
    }
    if (typeof body.tripleRidingEnabled === 'boolean') {
      upsert.run('tripleRidingEnabled', String(body.tripleRidingEnabled));
    }
    if (typeof body.safetyEquipmentCheckEnabled === 'boolean') {
      upsert.run('safetyEquipmentCheckEnabled', String(body.safetyEquipmentCheckEnabled));
    }
    if (
      body.inferenceEngine === 'tfjs_coco_cv' ||
      body.inferenceEngine === 'onnx_custom' ||
      body.inferenceEngine === 'python_fastapi'
    ) {
      upsert.run('inferenceEngine', body.inferenceEngine);
    }
    if (typeof body.pythonApiUrl === 'string') {
      upsert.run('pythonApiUrl', body.pythonApiUrl.trim().slice(0, 240));
    }
    if (typeof body.customOnnxModelName === 'string') {
      upsert.run('customOnnxModelName', body.customOnnxModelName.trim().slice(0, 140));
    }

    res.json({ settings: getSettingsObject() });
  });

  // ==================== DETECTIONS & VIOLATIONS ====================

  app.post('/api/detections', requireAuth, requireOperator, (req: AuthedRequest, res) => {
    const body = req.body ?? {};
    const sourceType =
      body.sourceType === 'video' || body.sourceType === 'webcam' ? body.sourceType : 'image';
    const sourceName =
      typeof body.sourceName === 'string' && body.sourceName.trim()
        ? body.sourceName.trim().slice(0, 180)
        : 'Traffic Capture';

    const motorcycles = Array.isArray(body.motorcycles) ? body.motorcycles : [];
    const summary = body.summary ?? {};

    const detectionId = nextPrefixedId('DET', 'detections');
    const savedEvidenceUrl = saveEvidenceImage(body.annotatedImageDataUrl, detectionId);

    const motorcyclesCount = Number(summary.motorcyclesCount ?? motorcycles.length ?? 0);
    const ridersCount = Number(summary.ridersCount ?? 0);
    const compliantCount = Number(summary.compliantCount ?? 0);
    const helmetViolationsCount = Number(summary.helmetViolationsCount ?? 0);
    const tripleRidingCount = Number(summary.tripleRidingCount ?? 0);
    const uncertainCount = Number(summary.uncertainCount ?? 0);
    const plateDetectionsCount = Number(summary.plateDetectionsCount ?? 0);

    const totalViolationEvents = motorcycles.filter(
      (m: Record<string, unknown>) => Boolean(m.isViolation)
    ).length;

    db.prepare(
      `INSERT INTO detections (
        id, source_type, source_name, media_width, media_height,
        motorcycles_count, riders_count, compliant_count, violation_count,
        uncertain_count, triple_riding_count, plate_detections_count,
        processing_ms, image_quality_note, evidence_image_url, raw_summary_json, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      detectionId,
      sourceType,
      sourceName,
      Number(body.width ?? 0),
      Number(body.height ?? 0),
      motorcyclesCount,
      ridersCount,
      compliantCount,
      totalViolationEvents || helmetViolationsCount,
      uncertainCount,
      tripleRidingCount,
      plateDetectionsCount,
      Number(body.processingMs ?? 0),
      String(body.quality?.qualityLabel ?? 'Clear'),
      savedEvidenceUrl,
      JSON.stringify({
        motorcyclesCount,
        ridersCount,
        compliantCount,
        helmetViolationsCount,
        tripleRidingCount,
        uncertainCount,
        plateDetectionsCount,
      }),
      req.user?.name || 'Officer'
    );

    const createdViolations: Array<ReturnType<typeof mapViolationRow>> = [];
    const insertViolation = db.prepare(
      `INSERT INTO violations (
        id, detection_id, vehicle_plate, plate_confidence, plate_corrected,
        violation_type, is_violation, confidence, uncertainty_reason,
        source_type, timestamp_in_video, evidence_image_url, plate_crop_url,
        bbox_json, review_status
      ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const moto of motorcycles) {
      const plateCropUrl = saveEvidenceImage(
        typeof moto.plateCropDataUrl === 'string' ? moto.plateCropDataUrl : null,
        `PLT_${detectionId}`
      );
      const motoEvidenceUrl =
        typeof moto.frameSnapshotDataUrl === 'string'
          ? saveEvidenceImage(moto.frameSnapshotDataUrl, `FRM_${detectionId}`) || savedEvidenceUrl
          : savedEvidenceUrl;

      const plateText =
        typeof moto.plateNumber === 'string' && moto.plateNumber.trim()
          ? moto.plateNumber.trim()
          : 'Number Plate Not Recognized';

      const violationId = nextPrefixedId('VIO', 'violations');
      const isViol = Boolean(moto.isViolation);
      const isUncertain = Boolean(moto.isUncertain);
      const reviewStatus = isViol || isUncertain ? 'Pending' : 'Verified';
      const uncertaintyNotes = Array.isArray(moto.uncertaintyNotes)
        ? moto.uncertaintyNotes.join('; ')
        : null;

      insertViolation.run(
        violationId,
        detectionId,
        plateText,
        Number(moto.plateConfidence ?? 0),
        String(moto.violationCategory ?? 'Compliant Check'),
        isViol ? 1 : 0,
        Number(moto.overallConfidence ?? 0),
        uncertaintyNotes || null,
        sourceType,
        typeof moto.timestampInVideo === 'string' ? moto.timestampInVideo : null,
        motoEvidenceUrl,
        plateCropUrl,
        JSON.stringify(moto.bbox ?? null),
        reviewStatus
      );

      const inserted = db.prepare('SELECT * FROM violations WHERE id = ?').get(violationId) as Record<
        string,
        unknown
      >;
      createdViolations.push(mapViolationRow(inserted));
    }

    const detectionRow = db.prepare('SELECT * FROM detections WHERE id = ?').get(detectionId) as Record<
      string,
      unknown
    >;

    res.status(201).json({
      detection: mapDetectionRow(detectionRow),
      violations: createdViolations,
    });
  });

  app.get('/api/violations', requireAuth, (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const type = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const source = typeof req.query.source === 'string' ? req.query.source.trim() : '';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
    const onlyViolations = req.query.onlyViolations === 'true';

    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (search) {
      clauses.push(
        '(LOWER(id) LIKE ? OR LOWER(vehicle_plate) LIKE ? OR LOWER(violation_type) LIKE ? OR LOWER(detection_id) LIKE ?)'
      );
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }
    if (type && type !== 'All') {
      clauses.push('violation_type = ?');
      params.push(type);
    }
    if (status && status !== 'All') {
      clauses.push('review_status = ?');
      params.push(status);
    }
    if (source && source !== 'All') {
      clauses.push('source_type = ?');
      params.push(source);
    }
    if (dateFrom) {
      clauses.push('date(created_at) >= date(?)');
      params.push(dateFrom);
    }
    if (dateTo) {
      clauses.push('date(created_at) <= date(?)');
      params.push(dateTo);
    }
    if (onlyViolations) {
      clauses.push('is_violation = 1');
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM violations ${where} ORDER BY created_at DESC LIMIT 500`)
      .all(...params) as Array<Record<string, unknown>>;

    res.json({ violations: rows.map(mapViolationRow) });
  });

  app.patch('/api/violations/:id', requireAuth, requireOperator, (req: AuthedRequest, res) => {
    const id = String(req.params.id || '');
    const existing = db.prepare('SELECT * FROM violations WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Violation record not found.' });
      return;
    }

    const { reviewStatus, vehiclePlate, notes } = req.body ?? {};
    if (reviewStatus && ['Pending', 'Verified', 'Rejected'].includes(reviewStatus)) {
      db.prepare(
        `UPDATE violations
         SET review_status = ?, reviewed_by = ?, reviewed_at = datetime('now')
         WHERE id = ?`
      ).run(reviewStatus, req.user?.name || 'Officer', id);
    }
    if (typeof vehiclePlate === 'string' && vehiclePlate.trim()) {
      const cleanedPlate = vehiclePlate.trim().toUpperCase().slice(0, 24);
      db.prepare(
        'UPDATE violations SET vehicle_plate = ?, plate_corrected = 1 WHERE id = ?'
      ).run(cleanedPlate, id);
    }
    if (typeof notes === 'string') {
      db.prepare('UPDATE violations SET notes = ? WHERE id = ?').run(notes.trim().slice(0, 500), id);
    }

    const updated = db.prepare('SELECT * FROM violations WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    res.json({ violation: mapViolationRow(updated) });
  });

  app.delete('/api/violations/:id', requireAuth, requireOperator, (req, res) => {
    const id = String(req.params.id || '');
    const existing = db
      .prepare('SELECT evidence_image_url, plate_crop_url FROM violations WHERE id = ?')
      .get(id) as { evidence_image_url: string | null; plate_crop_url: string | null } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Violation record not found.' });
      return;
    }

    db.prepare('DELETE FROM violations WHERE id = ?').run(id);
    deleteEvidenceFileIfLocal(existing.plate_crop_url);
    res.json({ ok: true });
  });

  // ==================== DASHBOARD & ANALYTICS ====================

  app.get('/api/dashboard', requireAuth, (_req, res) => {
    const detTotals = db
      .prepare(
        `SELECT
          COALESCE(SUM(motorcycles_count), 0) AS totalVehiclesDetected,
          COALESCE(SUM(riders_count), 0) AS totalRidersAnalyzed,
          COALESCE(SUM(compliant_count), 0) AS totalCompliantRiders,
          COALESCE(SUM(triple_riding_count), 0) AS totalTripleRiding,
          COALESCE(SUM(uncertain_count), 0) AS totalUncertainDetections,
          COALESCE(SUM(plate_detections_count), 0) AS numberPlateDetections
         FROM detections`
      )
      .get() as Record<string, number>;

    const vioTotals = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN is_violation = 1 AND review_status != 'Rejected' AND (violation_type LIKE '%No Helmet%') THEN 1 ELSE 0 END), 0) AS totalHelmetViolations,
          COALESCE(SUM(CASE WHEN is_violation = 1 AND review_status != 'Rejected' AND date(created_at) = date('now') THEN 1 ELSE 0 END), 0) AS todayViolations,
          COALESCE(SUM(CASE WHEN is_violation = 1 AND review_status != 'Rejected' THEN 1 ELSE 0 END), 0) AS activeViolations,
          COUNT(*) AS totalRecords
         FROM violations`
      )
      .get() as Record<string, number>;

    const categoryRows = db
      .prepare(
        `SELECT violation_type AS category, COUNT(*) AS count
         FROM violations
         WHERE review_status != 'Rejected'
         GROUP BY violation_type
         ORDER BY count DESC`
      )
      .all() as Array<{ category: string; count: number }>;

    const dailyRows = db
      .prepare(
        `SELECT
          date(created_at) AS date,
          COALESCE(SUM(violation_count), 0) AS violations,
          COALESCE(SUM(compliant_count), 0) AS compliant,
          COALESCE(SUM(motorcycles_count), 0) AS vehicles
         FROM detections
         GROUP BY date(created_at)
         ORDER BY date(created_at) ASC
         LIMIT 30`
      )
      .all() as Array<{ date: string; violations: number; compliant: number; vehicles: number }>;

    const weeklyRows = db
      .prepare(
        `SELECT
          strftime('%Y-W%W', created_at) AS week,
          COALESCE(SUM(violation_count), 0) AS violations,
          COALESCE(SUM(compliant_count), 0) AS compliant
         FROM detections
         GROUP BY strftime('%Y-W%W', created_at)
         ORDER BY week ASC
         LIMIT 12`
      )
      .all() as Array<{ week: string; violations: number; compliant: number }>;

    const monthlyRows = db
      .prepare(
        `SELECT
          strftime('%Y-%m', created_at) AS month,
          COALESCE(SUM(violation_count), 0) AS violations,
          COALESCE(SUM(compliant_count), 0) AS compliant
         FROM detections
         GROUP BY strftime('%Y-%m', created_at)
         ORDER BY month ASC
         LIMIT 12`
      )
      .all() as Array<{ month: string; violations: number; compliant: number }>;

    const sourceRows = db
      .prepare(
        `SELECT source_type AS source, COUNT(*) AS count
         FROM detections
         GROUP BY source_type`
      )
      .all() as Array<{ source: string; count: number }>;

    const recentDetections = (
      db
        .prepare('SELECT * FROM detections ORDER BY created_at DESC LIMIT 8')
        .all() as Array<Record<string, unknown>>
    ).map(mapDetectionRow);

    const recentViolations = (
      db
        .prepare('SELECT * FROM violations ORDER BY created_at DESC LIMIT 8')
        .all() as Array<Record<string, unknown>>
    ).map(mapViolationRow);

    const totalVehicles = Number(detTotals.totalVehiclesDetected || 0);
    const totalRiders = Number(detTotals.totalRidersAnalyzed || 0);
    const totalCompliant = Number(detTotals.totalCompliantRiders || 0);
    const activeViolations = Number(vioTotals.activeViolations || 0);
    const denomRiders = totalCompliant + Number(vioTotals.totalHelmetViolations || 0);
    const compliancePercentage =
      denomRiders > 0 ? Math.round((totalCompliant / denomRiders) * 1000) / 10 : 0;
    const violationPercentage =
      totalVehicles > 0 ? Math.min(100, Math.round((activeViolations / totalVehicles) * 1000) / 10) : 0;

    res.json({
      totalVehiclesDetected: totalVehicles,
      totalRidersAnalyzed: totalRiders,
      totalHelmetViolations: Number(vioTotals.totalHelmetViolations || 0),
      totalCompliantRiders: totalCompliant,
      totalTripleRiding: Number(detTotals.totalTripleRiding || 0),
      totalUncertainDetections: Number(detTotals.totalUncertainDetections || 0),
      numberPlateDetections: Number(detTotals.numberPlateDetections || 0),
      todayViolations: Number(vioTotals.todayViolations || 0),
      violationPercentage,
      compliancePercentage,
      categoryBreakdown: categoryRows,
      dailyTrend: dailyRows,
      weeklyTrend: weeklyRows,
      monthlyTrend: monthlyRows,
      sourceBreakdown: sourceRows,
      recentDetections,
      recentViolations,
    });
  });

  // ==================== GEMINI AI EXPLANATIONS & REPORTS ====================

  app.post('/api/gemini/explain-detection', requireAuth, async (req, res) => {
    try {
      const explanation = await generateDetectionExplanation(req.body);
      res.json({ explanation });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate AI explanation.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/gemini/analyze-offense', requireAuth, async (req, res) => {
    const body = req.body ?? {};
    if (
      typeof body.imageDataUrl !== 'string' ||
      body.imageDataUrl.length > 15_000_000 ||
      !Array.isArray(body.motorcycles)
    ) {
      res.status(400).json({ error: 'Valid imageDataUrl and motorcycles array are required.' });
      return;
    }

    try {
      const result = await assessImageOffensesWithGemini({
        imageDataUrl: body.imageDataUrl,
        imageWidth: Number(body.imageWidth || 0),
        imageHeight: Number(body.imageHeight || 0),
        sourceName: String(body.sourceName || 'Uploaded Image').slice(0, 180),
        qualityLabel: String(body.qualityLabel || 'Clear').slice(0, 64),
        tripleRidingEnabled: Boolean(body.tripleRidingEnabled),
        safetyEquipmentCheckEnabled: Boolean(body.safetyEquipmentCheckEnabled),
        motorcycles: body.motorcycles,
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to verify offenses with Gemini.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/gemini/chat', requireAuth, async (req: AuthedRequest, res) => {
    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const messages = rawMessages
      .filter(
        (m: unknown): m is { role: 'user' | 'model'; text: string } =>
          Boolean(m) &&
          typeof m === 'object' &&
          ((m as { role?: unknown }).role === 'user' || (m as { role?: unknown }).role === 'model') &&
          typeof (m as { text?: unknown }).text === 'string'
      )
      .map((m: { role: 'user' | 'model'; text: string }) => ({
        role: m.role,
        text: m.text.slice(0, 4000),
      }));

    if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
      res.status(400).json({ error: 'Provide at least one user message.' });
      return;
    }

    const detTotals = db
      .prepare(
        `SELECT
          COALESCE(SUM(motorcycles_count), 0) AS totalVehiclesDetected,
          COALESCE(SUM(riders_count), 0) AS totalRidersAnalyzed,
          COALESCE(SUM(compliant_count), 0) AS totalCompliantRiders,
          COALESCE(SUM(triple_riding_count), 0) AS totalTripleRiding,
          COALESCE(SUM(plate_detections_count), 0) AS numberPlateDetections
         FROM detections`
      )
      .get() as Record<string, number>;

    const vioTotals = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN is_violation = 1 AND review_status != 'Rejected' AND (violation_type LIKE '%No Helmet%') THEN 1 ELSE 0 END), 0) AS totalHelmetViolations,
          COALESCE(SUM(CASE WHEN review_status = 'Pending' THEN 1 ELSE 0 END), 0) AS pendingReviews
         FROM violations`
      )
      .get() as Record<string, number>;

    const categoryBreakdown = db
      .prepare(
        `SELECT violation_type AS category, COUNT(*) AS count
         FROM violations
         WHERE review_status != 'Rejected'
         GROUP BY violation_type
         ORDER BY count DESC`
      )
      .all() as Array<{ category: string; count: number }>;

    const recentViolations = db
      .prepare(
        `SELECT id, vehicle_plate, violation_type, confidence, review_status, source_type, created_at
         FROM violations
         ORDER BY created_at DESC
         LIMIT 10`
      )
      .all() as Array<Record<string, unknown>>;

    const currentSettings = getSettingsObject();

    const contextSnapshot = {
      userName: req.user?.name || 'Officer',
      userRole: req.user?.role || 'officer',
      totalVehiclesDetected: Number(detTotals.totalVehiclesDetected || 0),
      totalRidersAnalyzed: Number(detTotals.totalRidersAnalyzed || 0),
      totalHelmetViolations: Number(vioTotals.totalHelmetViolations || 0),
      totalCompliantRiders: Number(detTotals.totalCompliantRiders || 0),
      totalTripleRiding: Number(detTotals.totalTripleRiding || 0),
      pendingReviews: Number(vioTotals.pendingReviews || 0),
      numberPlateDetections: Number(detTotals.numberPlateDetections || 0),
      helmetConfidenceThreshold: currentSettings.helmetConfidenceThreshold,
      ocrConfidenceThreshold: currentSettings.ocrConfidenceThreshold,
      categoryBreakdown,
      recentViolations: recentViolations.map((v) => ({
        id: String(v.id),
        vehiclePlate: String(v.vehicle_plate),
        violationType: String(v.violation_type),
        confidence: Number(v.confidence),
        reviewStatus: String(v.review_status),
        sourceType: String(v.source_type),
        createdAt: String(v.created_at),
      })),
    };

    try {
      const reply = await chatWithSafetyAssistant(messages, contextSnapshot);
      res.json({
        reply,
        contextSummary: {
          totalVehiclesDetected: contextSnapshot.totalVehiclesDetected,
          totalHelmetViolations: contextSnapshot.totalHelmetViolations,
          pendingReviews: contextSnapshot.pendingReviews,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to reach AI Safety Assistant.';
      res.status(502).json({ error: msg });
    }
  });

  app.get('/api/reports', requireAuth, (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM reports ORDER BY created_at DESC LIMIT 50')
      .all() as Array<Record<string, unknown>>;

    const reports = rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      reportType: String(r.report_type),
      startDate: String(r.start_date),
      endDate: String(r.end_date),
      metrics: JSON.parse(String(r.metrics_json)),
      aiSummary: String(r.ai_summary),
      recommendations: JSON.parse(String(r.recommendations_json)),
      evidenceSamples: JSON.parse(String(r.evidence_samples_json)),
      generatedBy: String(r.generated_by),
      createdAt: String(r.created_at),
    }));

    res.json({ reports });
  });

  app.post('/api/reports/generate', requireAuth, requireOperator, async (req: AuthedRequest, res) => {
    const reportType =
      req.body?.reportType === 'weekly' ||
      req.body?.reportType === 'monthly' ||
      req.body?.reportType === 'custom'
        ? req.body.reportType
        : 'daily';

    const today = new Date();
    const endDate =
      typeof req.body?.endDate === 'string' && req.body.endDate
        ? req.body.endDate
        : today.toISOString().slice(0, 10);

    let startDate = endDate;
    if (reportType === 'weekly') {
      const d = new Date(endDate);
      d.setDate(d.getDate() - 6);
      startDate = d.toISOString().slice(0, 10);
    } else if (reportType === 'monthly') {
      const d = new Date(endDate);
      d.setDate(d.getDate() - 29);
      startDate = d.toISOString().slice(0, 10);
    } else if (
      reportType === 'custom' &&
      typeof req.body?.startDate === 'string' &&
      req.body.startDate
    ) {
      startDate = req.body.startDate;
    }

    const detRow = db
      .prepare(
        `SELECT
          COALESCE(SUM(motorcycles_count), 0) AS totalVehiclesDetected,
          COALESCE(SUM(riders_count), 0) AS totalRiders,
          COALESCE(SUM(compliant_count), 0) AS compliantRiders,
          COALESCE(SUM(triple_riding_count), 0) AS tripleRidingCount,
          COALESCE(SUM(plate_detections_count), 0) AS plateDetectionsCount
         FROM detections
         WHERE date(created_at) BETWEEN date(?) AND date(?)`
      )
      .get(startDate, endDate) as Record<string, number>;

    const vioCountRow = db
      .prepare(
        `SELECT COUNT(*) AS totalViolations
         FROM violations
         WHERE is_violation = 1 AND review_status != 'Rejected'
           AND date(created_at) BETWEEN date(?) AND date(?)`
      )
      .get(startDate, endDate) as { totalViolations: number };

    const categoryRows = db
      .prepare(
        `SELECT violation_type AS category, COUNT(*) AS count
         FROM violations
         WHERE review_status != 'Rejected'
           AND date(created_at) BETWEEN date(?) AND date(?)
         GROUP BY violation_type
         ORDER BY count DESC`
      )
      .all(startDate, endDate) as Array<{ category: string; count: number }>;

    const evidenceRows = db
      .prepare(
        `SELECT id, violation_type, vehicle_plate, confidence, evidence_image_url, created_at
         FROM violations
         WHERE is_violation = 1 AND review_status != 'Rejected'
           AND date(created_at) BETWEEN date(?) AND date(?)
         ORDER BY created_at DESC
         LIMIT 6`
      )
      .all(startDate, endDate) as Array<Record<string, unknown>>;

    const totalRiders = Number(detRow.totalRiders || 0);
    const compliantRiders = Number(detRow.compliantRiders || 0);
    const helmetCompliancePct =
      totalRiders > 0 ? Math.round((compliantRiders / totalRiders) * 1000) / 10 : 0;

    const metrics = {
      totalVehiclesDetected: Number(detRow.totalVehiclesDetected || 0),
      totalRiders,
      totalViolations: Number(vioCountRow.totalViolations || 0),
      compliantRiders,
      helmetCompliancePct,
      tripleRidingCount: Number(detRow.tripleRidingCount || 0),
      plateDetectionsCount: Number(detRow.plateDetectionsCount || 0),
      categoryBreakdown: categoryRows,
    };

    try {
      const insights = await generateSafetyReportInsights({
        reportType,
        startDate,
        endDate,
        ...metrics,
      });

      const reportId = nextPrefixedId('RPT', 'reports');
      const titleMap: Record<string, string> = {
        daily: `Daily Road Safety Enforcement Report (${endDate})`,
        weekly: `Weekly Traffic Safety Report (${startDate} to ${endDate})`,
        monthly: `Monthly Compliance & Violation Report (${startDate} to ${endDate})`,
        custom: `Custom Period Safety Report (${startDate} to ${endDate})`,
      };

      const evidenceSamples = evidenceRows.map((e) => ({
        id: String(e.id),
        violationType: String(e.violation_type),
        vehiclePlate: String(e.vehicle_plate),
        confidence: Number(e.confidence),
        evidenceImageUrl: e.evidence_image_url ? String(e.evidence_image_url) : null,
        createdAt: String(e.created_at),
      }));

      db.prepare(
        `INSERT INTO reports (
          id, title, report_type, start_date, end_date,
          metrics_json, ai_summary, recommendations_json, evidence_samples_json, generated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        reportId,
        titleMap[reportType],
        reportType,
        startDate,
        endDate,
        JSON.stringify(metrics),
        insights.summary,
        JSON.stringify(insights.recommendations),
        JSON.stringify(evidenceSamples),
        req.user?.name || 'Officer'
      );

      res.status(201).json({
        report: {
          id: reportId,
          title: titleMap[reportType],
          reportType,
          startDate,
          endDate,
          metrics,
          aiSummary: insights.summary,
          recommendations: insights.recommendations,
          evidenceSamples,
          generatedBy: req.user?.name || 'Officer',
          createdAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate AI safety report.';
      res.status(502).json({ error: msg });
    }
  });

  // ==================== VITE / STATIC SERVING ====================

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Traffic Safety Monitoring Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
