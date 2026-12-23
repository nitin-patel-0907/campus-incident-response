import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import crypto from 'crypto';
import path from 'path';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import {
  ALLOWED_INCIDENT_TYPES,
  ALLOWED_SEVERITIES,
  BLUEPRINT_LIMITS,
  IncidentType,
  SeverityLevel,
  analyzeImageHeuristic,
  clampStr,
  classifyIncidentHeuristic,
} from './src/lib/heuristics';

const GEMINI_MODEL = 'gemini-helium';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function createRateLimiter(options: { windowMs: number; max: number; label: string }) {
  const hits = new Map<string, number[]>();
  const cleanupInterval = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, active);
      }
    }
  }, options.windowMs);
  if (typeof cleanupInterval.unref === 'function') {
    cleanupInterval.unref();
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (hits.get(key) || []).filter((ts) => ts > cutoff);

    if (recent.length >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Too many ${options.label} requests. Please try again in ${retryAfterSec} seconds.`,
      });
    }

    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

const classifyRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  label: 'incident classification',
});

const imageRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
  label: 'image analysis',
});

const trackingRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  label: 'report tracking',
});

const VALID_INCIDENT_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function normalizeTrackingCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/^TRK-?/i, '')
    .replace(/[\s-]+/g, '');
}

export function verifyTrackingCodeHash(
  providedCode: string,
  saltHex: string,
  expectedHashHex: string
): boolean {
  if (!/^[a-f0-9]{32}$/.test(saltHex) || !/^[a-f0-9]{64}$/.test(expectedHashHex)) {
    return false;
  }
  const normalized = normalizeTrackingCode(providedCode);
  if (!normalized || normalized.length > 64) return false;
  const computedHex = crypto
    .createHash('sha256')
    .update(`${saltHex.toLowerCase()}:${normalized}`)
    .digest('hex');
  const computedBuf = Buffer.from(computedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHashHex.toLowerCase(), 'hex');
  if (computedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(computedBuf, expectedBuf);
}

const CLASSIFY_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    incidentType: {
      type: 'string',
      enum: [...ALLOWED_INCIDENT_TYPES],
    },
    severity: {
      type: 'string',
      enum: [...ALLOWED_SEVERITIES],
    },
    location: { type: 'string' },
    isSpam: { type: 'boolean' },
    spamReason: { type: 'string' },
    confidence: { type: 'number' },
    reasoningSummary: { type: 'string' },
  },
  required: [
    'incidentType',
    'severity',
    'location',
    'isSpam',
    'spamReason',
    'confidence',
    'reasoningSummary',
  ],
};

const IMAGE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    objects_detected: {
      type: 'array',
      items: { type: 'string' },
    },
    scene_description: { type: 'string' },
    is_real_world_content: { type: 'boolean' },
    authenticity_score: { type: 'number' },
    requires_human_review: { type: 'boolean' },
  },
  required: [
    'objects_detected',
    'scene_description',
    'is_real_world_content',
    'authenticity_score',
    'requires_human_review',
  ],
};

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.set('trust proxy', 1);
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Health Check
  app.get(['/health', '/api/health'], (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      trackingLookupConfigured: false,
    });
  });

  // Cross-device report tracking verification (strictly backend-only; never reads Firestore with public rules).
  app.post('/api/v1/tracking/lookup', trackingRateLimit, (req: Request, res: Response) => {
    const incidentId = typeof req.body?.incidentId === 'string' ? req.body.incidentId.trim() : '';
    const trackingCode = typeof req.body?.trackingCode === 'string' ? req.body.trackingCode.trim() : '';

    if (!VALID_INCIDENT_ID_RE.test(incidentId)) {
      return res.status(400).json({
        error: 'Enter a valid incident reference number.',
      });
    }

    const normalizedCode = normalizeTrackingCode(trackingCode);
    if (normalizedCode.length < 8 || normalizedCode.length > 64) {
      return res.status(400).json({
        error: 'Enter a valid private tracking code.',
      });
    }

    // Server-side Firestore Admin SDK access requires a user-owned GCP/Firebase project
    // with IAM permissions (e.g. roles/datastore.viewer) or a deployed Cloud Function.
    // Do NOT bypass firestore.rules or return mock report data.
    return res.status(503).json({
      configured: false,
      error:
        'Cross-device tracking lookup requires connecting a trusted backend (Cloud Function or upgraded Firebase project with Admin SDK IAM access) to verify hashed credentials in /incidentTracking. Same-browser tracking remains available right below in My Submitted Reports.',
    });
  });

  // 1. Real Gemini incident classification with honest heuristic fallback
  app.post('/api/v1/ai/classify-incident', classifyRateLimit, async (req: Request, res: Response) => {
    const rawReport = typeof req.body?.reportText === 'string' ? req.body.reportText : '';
    const reportText = clampStr(rawReport, BLUEPRINT_LIMITS.descriptionMax);

    if (reportText.length < BLUEPRINT_LIMITS.descriptionMin) {
      return res.status(400).json({
        error: `reportText must be at least ${BLUEPRINT_LIMITS.descriptionMin} characters.`,
      });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.json(classifyIncidentHeuristic(reportText));
    }

    try {
      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You are a campus safety triage classifier. Classify the submitted incident report strictly into the allowed incidentType and severity enums. Extract the most specific campus location mentioned (or "Campus Grounds" if unspecified). Detect spam, gibberish, or commercial solicitation. Provide confidence as a 0-100 number and a concise 1-sentence reasoningSummary.',
        input: reportText,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: CLASSIFY_RESPONSE_SCHEMA,
        },
      });

      const jsonText = interaction.output_text?.trim();
      if (!jsonText) {
        throw new Error('Empty model response');
      }

      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const incidentType = parsed.incidentType;
      const severity = parsed.severity;
      const confidenceRaw = Number(parsed.confidence);

      if (
        !ALLOWED_INCIDENT_TYPES.includes(incidentType as IncidentType) ||
        !ALLOWED_SEVERITIES.includes(severity as SeverityLevel) ||
        typeof parsed.isSpam !== 'boolean' ||
        !Number.isFinite(confidenceRaw)
      ) {
        throw new Error('Model response failed schema validation');
      }

      const location =
        clampStr(typeof parsed.location === 'string' ? parsed.location : '', BLUEPRINT_LIMITS.locationMax) ||
        'Campus Grounds';

      return res.json({
        incidentType,
        severity,
        location,
        isSpam: parsed.isSpam,
        spamReason: clampStr(
          typeof parsed.spamReason === 'string' ? parsed.spamReason : '',
          BLUEPRINT_LIMITS.spamReasonMax
        ),
        confidence: Math.max(0, Math.min(100, Math.round(confidenceRaw))),
        reasoningSummary: clampStr(
          typeof parsed.reasoningSummary === 'string' ? parsed.reasoningSummary : '',
          BLUEPRINT_LIMITS.explanationMax
        ),
        source: 'gemini',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn('[ai/classify-incident] Falling back to heuristics:', message);
      return res.json(classifyIncidentHeuristic(reportText));
    }
  });

  // 2. Real Gemini multimodal image analysis with honest heuristic fallback
  app.post('/api/v1/ai/analyze-image', imageRateLimit, upload.single('file'), async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'No image file uploaded' });
    }
    if (!file.mimetype.startsWith('image/')) {
      return res.status(400).json({ error: 'Only image files are permitted' });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.json(analyzeImageHeuristic(file.originalname));
    }

    try {
      const base64Data = file.buffer.toString('base64');
      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You analyze photos attached to campus safety incident reports. Identify visible objects/features, write a concise objective scene_description, estimate whether the image is a real-world photo (is_real_world_content), give an authenticity_score from 0 to 100, and set requires_human_review true if synthetic, edited, unclear, or safety-sensitive.',
        input: [
          {
            type: 'image',
            mime_type: file.mimetype,
            data: base64Data,
          },
          {
            type: 'text',
            text: `Analyze this incident attachment (${clampStr(file.originalname, 120)}) and return the JSON assessment.`,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: IMAGE_RESPONSE_SCHEMA,
        },
      });

      const jsonText = interaction.output_text?.trim();
      if (!jsonText) {
        throw new Error('Empty model response');
      }

      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const scoreRaw = Number(parsed.authenticity_score);
      if (
        !Array.isArray(parsed.objects_detected) ||
        typeof parsed.scene_description !== 'string' ||
        typeof parsed.is_real_world_content !== 'boolean' ||
        !Number.isFinite(scoreRaw)
      ) {
        throw new Error('Model image response failed schema validation');
      }

      const authenticityScore = Math.max(0, Math.min(100, Math.round(scoreRaw)));
      return res.json({
        objects_detected: parsed.objects_detected
          .slice(0, 8)
          .map((item) => clampStr(String(item), 120))
          .filter(Boolean),
        scene_description: clampStr(parsed.scene_description, BLUEPRINT_LIMITS.explanationMax),
        is_real_world_content: parsed.is_real_world_content,
        authenticity_score: authenticityScore,
        requires_human_review:
          Boolean(parsed.requires_human_review) ||
          !parsed.is_real_world_content ||
          authenticityScore < 80,
        source: 'gemini',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn('[ai/analyze-image] Falling back to heuristics:', message);
      return res.json(analyzeImageHeuristic(file.originalname));
    }
  });

  // --- Vite Middleware for Development / Static serving for Production ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.use((req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found' });
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Campus Incident Response Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
