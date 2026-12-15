export type UserRole = 'admin' | 'officer' | 'analyst';
export type UserStatus = 'active' | 'disabled';
export type SourceType = 'image' | 'video' | 'webcam';
export type ReviewStatus = 'Pending' | 'Verified' | 'Rejected';

export type ViolationCategory =
  | 'No Helmet'
  | 'Triple Riding'
  | 'No Helmet & Triple Riding'
  | 'Uncertain Helmet Status'
  | 'Safety Equipment Missing'
  | 'Compliant Check';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  badgeId: string;
  department: string;
  status: UserStatus;
  createdAt: string;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RiderDetection {
  id: string;
  trackId?: string;
  bbox: BoundingBox;
  headBbox: BoundingBox;
  personConfidence: number;
  helmetStatus: 'helmet' | 'no_helmet' | 'uncertain';
  helmetConfidence: number;
  uncertaintyReason?: string;
  safetyGearStatus: 'adequate' | 'minimal' | 'uncertain';
  motorcycleIndex: number;
}

export interface MotorcycleDetection {
  id: string;
  trackId?: string;
  bbox: BoundingBox;
  confidence: number;
  riderCount: number;
  riders: RiderDetection[];
  isTripleRiding: boolean;
  isMultipleRiders: boolean;
  plateNumber: string;
  plateConfidence: number;
  plateBbox?: BoundingBox;
  plateCropDataUrl?: string;
  violationCategory: ViolationCategory;
  isViolation: boolean;
  isUncertain: boolean;
  overallConfidence: number;
  uncertaintyNotes: string[];
}

export interface PedestrianDetection {
  id: string;
  bbox: BoundingBox;
  confidence: number;
}

export interface FrameQualityMetrics {
  meanLuminance: number;
  sharpnessVariance: number;
  isLowLight: boolean;
  isBlurry: boolean;
  qualityLabel: 'Clear' | 'Low Light' | 'Blurry' | 'Low Light & Blurry';
}

export interface AnalysisResult {
  sourceType: SourceType;
  sourceName: string;
  width: number;
  height: number;
  processingMs: number;
  modelEngine: string;
  quality: FrameQualityMetrics;
  motorcycles: MotorcycleDetection[];
  pedestrians: PedestrianDetection[];
  otherVehiclesCount: number;
  summary: {
    motorcyclesCount: number;
    ridersCount: number;
    compliantCount: number;
    helmetViolationsCount: number;
    tripleRidingCount: number;
    uncertainCount: number;
    plateDetectionsCount: number;
  };
  annotatedImageDataUrl: string;
}

export interface ViolationRecord {
  id: string;
  detectionId: string;
  vehiclePlate: string;
  plateConfidence: number;
  plateCorrected: boolean;
  violationType: ViolationCategory;
  isViolation: boolean;
  confidence: number;
  uncertaintyReason: string | null;
  sourceType: SourceType;
  timestampInVideo: string | null;
  evidenceImageUrl: string | null;
  plateCropUrl: string | null;
  bboxJson: string | null;
  reviewStatus: ReviewStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface DetectionRecord {
  id: string;
  sourceType: SourceType;
  sourceName: string;
  mediaWidth: number;
  mediaHeight: number;
  motorcyclesCount: number;
  ridersCount: number;
  compliantCount: number;
  violationCount: number;
  uncertainCount: number;
  tripleRidingCount: number;
  plateDetectionsCount: number;
  processingMs: number;
  imageQualityNote: string;
  evidenceImageUrl: string | null;
  createdBy: string;
  createdAt: string;
}

export interface SystemSettings {
  helmetConfidenceThreshold: number;
  motorcycleConfidenceThreshold: number;
  ocrConfidenceThreshold: number;
  tripleRidingEnabled: boolean;
  safetyEquipmentCheckEnabled: boolean;
  inferenceEngine: 'tfjs_coco_cv' | 'onnx_custom' | 'python_fastapi';
  pythonApiUrl: string;
  customOnnxModelName: string;
  databaseMode: 'sqlite' | 'postgresql';
}

export interface DashboardMetrics {
  totalVehiclesDetected: number;
  totalRidersAnalyzed: number;
  totalHelmetViolations: number;
  totalCompliantRiders: number;
  totalTripleRiding: number;
  totalUncertainDetections: number;
  numberPlateDetections: number;
  todayViolations: number;
  violationPercentage: number;
  compliancePercentage: number;
  categoryBreakdown: Array<{ category: string; count: number }>;
  dailyTrend: Array<{ date: string; violations: number; compliant: number; vehicles: number }>;
  weeklyTrend: Array<{ week: string; violations: number; compliant: number }>;
  monthlyTrend: Array<{ month: string; violations: number; compliant: number }>;
  sourceBreakdown: Array<{ source: string; count: number }>;
  recentDetections: DetectionRecord[];
  recentViolations: ViolationRecord[];
}

export interface SafetyReport {
  id: string;
  title: string;
  reportType: 'daily' | 'weekly' | 'monthly' | 'custom';
  startDate: string;
  endDate: string;
  metrics: {
    totalVehiclesDetected: number;
    totalRiders: number;
    totalViolations: number;
    compliantRiders: number;
    helmetCompliancePct: number;
    tripleRidingCount: number;
    plateDetectionsCount: number;
    categoryBreakdown: Array<{ category: string; count: number }>;
  };
  aiSummary: string;
  recommendations: string[];
  evidenceSamples: Array<{
    id: string;
    violationType: string;
    vehiclePlate: string;
    confidence: number;
    evidenceImageUrl: string | null;
    createdAt: string;
  }>;
  generatedBy: string;
  createdAt: string;
}

export type OffenseSeverity =
  | 'Critical'
  | 'High'
  | 'Moderate'
  | 'Review Required'
  | 'Compliant';

export interface OffenseItem {
  offenseType: string;
  severity: OffenseSeverity;
  vehicleRef: string;
  plateNumber: string;
  description: string;
  suggestions: string[];
}

export interface OffenseAssessment {
  overallStatus: 'Violation Detected' | 'Review Required' | 'Compliant' | 'No Motorcycle Detected';
  primaryOffense: string;
  severity: OffenseSeverity;
  sceneSummary: string;
  offenses: OffenseItem[];
  generalSuggestions: string[];
  verificationSource: 'CV + Gemini Vision' | 'Local Computer Vision';
}

