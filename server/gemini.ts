import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add a valid key in Settings > Secrets to enable AI summaries and reports.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface DetectionExplainPayload {
  sourceName: string;
  sourceType: string;
  qualityLabel: string;
  motorcyclesCount: number;
  ridersCount: number;
  compliantCount: number;
  helmetViolationsCount: number;
  tripleRidingCount: number;
  uncertainCount: number;
  plates: Array<{ plate: string; confidence: number }>;
  findings: Array<{
    violationCategory: string;
    confidence: number;
    riderCount: number;
    uncertaintyNotes: string[];
  }>;
}

export async function generateDetectionExplanation(payload: DetectionExplainPayload): Promise<string> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Analyze these structured computer-vision traffic enforcement findings and produce a clear, objective, 3-to-5 sentence traffic officer briefing. Do not invent any statistics, plate numbers, or detections beyond what is provided below.\n\nData:\n${JSON.stringify(payload, null, 2)}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'You are a traffic safety enforcement analyst assisting road safety officers. Summarize computer-vision helmet and riding detection records accurately. Explicitly mention uncertain detections or unrecognized plates when present, and avoid fabricating any numbers.',
    },
  });
  const text = response.text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty explanation.');
  }
  return text;
}

export interface ReportSummaryPayload {
  reportType: string;
  startDate: string;
  endDate: string;
  totalVehiclesDetected: number;
  totalRiders: number;
  totalViolations: number;
  compliantRiders: number;
  helmetCompliancePct: number;
  tripleRidingCount: number;
  plateDetectionsCount: number;
  categoryBreakdown: Array<{ category: string; count: number }>;
}

export async function generateSafetyReportInsights(
  payload: ReportSummaryPayload
): Promise<{ summary: string; recommendations: string[] }> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Generate an official executive road-safety assessment and actionable traffic enforcement recommendations based strictly on the following verified database statistics:\n\n${JSON.stringify(payload, null, 2)}`,
    config: {
      systemInstruction:
        'You are a senior road safety intelligence analyst preparing a report for a traffic police command center. Ground every statement strictly in the supplied metrics. Never fabricate extra metrics.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: {
            type: Type.STRING,
            description: 'A 2-paragraph formal executive summary of the monitoring period findings.',
          },
          recommendations: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '4 to 5 concrete, actionable road safety and enforcement recommendations.',
          },
        },
        required: ['summary', 'recommendations'],
      },
    },
  });

  const raw = (response.text ?? '').trim();
  if (!raw) {
    throw new Error('Gemini returned an empty report payload.');
  }
  const parsed = JSON.parse(raw) as { summary?: string; recommendations?: string[] };
  return {
    summary: parsed.summary || 'Summary unavailable.',
    recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
  };
}

export interface ChatTurnInput {
  role: 'user' | 'model';
  text: string;
}

export interface SafetyChatContext {
  userName: string;
  userRole: string;
  totalVehiclesDetected: number;
  totalRidersAnalyzed: number;
  totalHelmetViolations: number;
  totalCompliantRiders: number;
  totalTripleRiding: number;
  pendingReviews: number;
  numberPlateDetections: number;
  helmetConfidenceThreshold: number;
  ocrConfidenceThreshold: number;
  categoryBreakdown: Array<{ category: string; count: number }>;
  recentViolations: Array<{
    id: string;
    vehiclePlate: string;
    violationType: string;
    confidence: number;
    reviewStatus: string;
    sourceType: string;
    createdAt: string;
  }>;
}

export async function chatWithSafetyAssistant(
  messages: ChatTurnInput[],
  context: SafetyChatContext
): Promise<string> {
  const ai = getGeminiClient();
  const sanitized = messages
    .filter((m) => (m.role === 'user' || m.role === 'model') && typeof m.text === 'string' && m.text.trim())
    .slice(-20);

  if (sanitized.length === 0 || sanitized[sanitized.length - 1].role !== 'user') {
    throw new Error('A user message is required.');
  }

  const latest = sanitized[sanitized.length - 1];
  const history = sanitized.slice(0, -1).map((m) => ({
    role: m.role,
    parts: [{ text: m.text }],
  }));

  const systemInstruction = `You are the Traffic Safety Enforcement Assistant for the "AI-Based Helmet and Safety Violation Detection System".
You are assisting ${context.userName} (role: ${context.userRole}).

Rules:
- Answer concisely, accurately, and professionally for road safety officers and analysts.
- Whenever asked about counts, violations, license plates, or compliance statistics, rely STRICTLY on the verified live database snapshot below.
- Never fabricate license plates, violation IDs, or statistics not present in the snapshot. If the database currently has 0 detections, state that clearly and guide the user to analyze an image, video, or live camera feed.
- Explain clearly how the system handles uncertain detections (blurry/low-light frames are marked Uncertain instead of falsely accusing riders) and ANPR ("Number Plate Not Recognized" when OCR confidence is below threshold).

Live Database Snapshot:
${JSON.stringify(context, null, 2)}`;

  const chat = ai.chats.create({
    model: 'gemini-4-hydrogen',
    history,
    config: {
      systemInstruction,
    },
  });

  const response = await chat.sendMessage({
    message: latest.text,
  });

  const reply = response.text?.trim();
  if (!reply) {
    throw new Error('Gemini returned an empty reply.');
  }
  return reply;
}

export interface AnalyzeOffenseInput {
  imageDataUrl: string;
  imageWidth: number;
  imageHeight: number;
  sourceName: string;
  qualityLabel: string;
  tripleRidingEnabled: boolean;
  safetyEquipmentCheckEnabled: boolean;
  motorcycles: Array<{
    id: string;
    bbox: { x: number; y: number; width: number; height: number };
    riderCount: number;
    plateNumber: string;
    plateConfidence: number;
    riders: Array<{
      id: string;
      bbox: { x: number; y: number; width: number; height: number };
      headBbox: { x: number; y: number; width: number; height: number };
      helmetStatus: string;
      helmetConfidence: number;
      safetyGearStatus: string;
    }>;
  }>;
}

export interface GeminiOffenseVerificationOutput {
  motorcyclePatches: Array<{
    id: string;
    verifiedRiderCount: number;
    plateNumber: string;
    plateConfidence: number;
    riders: Array<{
      id: string;
      helmetStatus: 'helmet' | 'no_helmet' | 'uncertain';
      helmetConfidence: number;
      safetyGearStatus: 'adequate' | 'minimal' | 'uncertain';
      note?: string;
    }>;
  }>;
  assessment: {
    overallStatus: 'Violation Detected' | 'Review Required' | 'Compliant' | 'No Motorcycle Detected';
    primaryOffense: string;
    severity: 'Critical' | 'High' | 'Moderate' | 'Review Required' | 'Compliant';
    sceneSummary: string;
    offenses: Array<{
      offenseType: string;
      severity: 'Critical' | 'High' | 'Moderate' | 'Review Required' | 'Compliant';
      vehicleRef: string;
      plateNumber: string;
      description: string;
      suggestions: string[];
    }>;
    generalSuggestions: string[];
  };
}

export async function assessImageOffensesWithGemini(
  input: AnalyzeOffenseInput
): Promise<GeminiOffenseVerificationOutput> {
  const ai = getGeminiClient();

  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
    input.imageDataUrl
  );
  if (!match) {
    throw new Error('Invalid image payload for multimodal verification.');
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64Data = match[2];

  const promptText = `Verify these CV detections (${input.imageWidth}x${input.imageHeight}px, quality: ${input.qualityLabel}, tripleRidingCheck: ${input.tripleRidingEnabled}, gearCheck: ${input.safetyEquipmentCheckEnabled}):
${JSON.stringify(input.motorcycles)}

Inspect the image and return JSON:
- For each existing motorcycle/rider ID (never invent IDs): verify helmetStatus ("helmet"|"no_helmet"|"uncertain" — distinguish bare dark hair/exposed neck from glossy helmet shell), helmetConfidence (40-98), verifiedRiderCount, and legible plateNumber (or "Number Plate Not Recognized").
- Classify each offense type (e.g. "Riding Without Protective Helmet", "Triple Riding (Overloading Two-Wheeler)", "Combined Offense: Riding Without Helmet & Triple Riding", "Riding Without Proper Safety Equipment", "Uncertain Helmet Visibility — Manual Review Required", or "Compliant — No Traffic Offense Detected") with 3 concise, actionable suggestions per offense.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        {
          text: promptText,
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction:
        'Fast, objective traffic safety vision verifier. Distinguish bare hair from dark helmets accurately, never fabricate unreadable plates, and provide concise offense-specific suggestions.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          motorcyclePatches: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                verifiedRiderCount: { type: Type.INTEGER },
                plateNumber: { type: Type.STRING },
                plateConfidence: { type: Type.INTEGER },
                riders: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      helmetStatus: {
                        type: Type.STRING,
                        description: 'Must be one of: helmet, no_helmet, uncertain',
                      },
                      helmetConfidence: { type: Type.INTEGER },
                      safetyGearStatus: {
                        type: Type.STRING,
                        description: 'Must be one of: adequate, minimal, uncertain',
                      },
                      note: { type: Type.STRING },
                    },
                    required: ['id', 'helmetStatus', 'helmetConfidence', 'safetyGearStatus'],
                  },
                },
              },
              required: ['id', 'verifiedRiderCount', 'plateNumber', 'plateConfidence', 'riders'],
            },
          },
          assessment: {
            type: Type.OBJECT,
            properties: {
              overallStatus: {
                type: Type.STRING,
                description:
                  'One of: Violation Detected, Review Required, Compliant, No Motorcycle Detected',
              },
              primaryOffense: { type: Type.STRING },
              severity: {
                type: Type.STRING,
                description: 'One of: Critical, High, Moderate, Review Required, Compliant',
              },
              sceneSummary: { type: Type.STRING },
              offenses: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    offenseType: { type: Type.STRING },
                    severity: { type: Type.STRING },
                    vehicleRef: { type: Type.STRING },
                    plateNumber: { type: Type.STRING },
                    description: { type: Type.STRING },
                    suggestions: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: [
                    'offenseType',
                    'severity',
                    'vehicleRef',
                    'plateNumber',
                    'description',
                    'suggestions',
                  ],
                },
              },
              generalSuggestions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'overallStatus',
              'primaryOffense',
              'severity',
              'sceneSummary',
              'offenses',
              'generalSuggestions',
            ],
          },
        },
        required: ['motorcyclePatches', 'assessment'],
      },
    },
  });

  const raw = (response.text ?? '').trim();
  if (!raw) {
    throw new Error('Gemini returned an empty verification payload.');
  }
  return JSON.parse(raw) as GeminiOffenseVerificationOutput;
}


