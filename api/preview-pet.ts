import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { parseRequestBody } from './_lib/defaults.js';
import {
  callGeminiWithRetryAndFallback,
  formatPipelineErrorResponse,
} from './_lib/geminiRetry.js';
import {
  buildSinglePetPreviewPrompt,
  extractClientIp,
  fetchSafePreviewPhotoFromUrl,
  PreviewRateLimiter,
  processSinglePreviewSprite,
  validateAndNormalizePreviewPayload,
} from './_lib/previewPet.js';
import type { ApiRequest, ApiResponse } from './_lib/types.js';

export const maxDuration = 60;

const DEFAULT_IMAGE_MODEL_CHAIN = ['gemini-2.5-flash-image'] as const;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const PREVIEW_TOTAL_BUDGET_MS = 45_000;
const PREVIEW_ATTEMPT_TIMEOUT_MS = 45_000;
const PREVIEW_MAX_ELAPSED_FOR_RETRY_MS = 20_000;
const PREVIEW_MIN_REMAINING_FOR_RETRY_MS = 22_000;

const globalRateLimiter = new PreviewRateLimiter({
  ipWindowMs: 15 * 60 * 1000,
  maxPerIp: 10,
  sessionWindowMs: 24 * 60 * 60 * 1000,
  maxPerSession: 4,
});

function getPreviewImageModelChain(): string[] {
  const custom = (process.env.GEMINI_IMAGE_MODEL || '').trim();
  const ordered = custom
    ? [custom, ...DEFAULT_IMAGE_MODEL_CHAIN]
    : [...DEFAULT_IMAGE_MODEL_CHAIN];
  return Array.from(new Set(ordered));
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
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

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const invocationStartedAt = Date.now();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Método não permitido. Use POST.' });
    return;
  }

  const stageLabel = 'Prévia ao Vivo — Sprite Pixel Art 16-bit (idle1)';
  const modelChain = getPreviewImageModelChain();

  try {
    const parsedBody = parseRequestBody(req.body);
    const validation = validateAndNormalizePreviewPayload(parsedBody);
    if (!validation.ok) {
      res.status(validation.statusCode).json({
        error: validation.error,
        code: validation.code,
        stage: stageLabel,
        retryable: false,
      });
      return;
    }

    const normalized = validation.data;
    const headers = (req.headers ?? {}) as Record<string, string | string[] | undefined>;
    const clientIp = extractClientIp(headers);
    const headerSession =
      typeof headers['x-preview-session'] === 'string' ? headers['x-preview-session'].trim() : '';
    const effectiveSessionId = normalized.sessionId || headerSession;

    const rateDecision = globalRateLimiter.checkAndConsume(clientIp, effectiveSessionId);
    if (!rateDecision.allowed) {
      res.setHeader('Retry-After', String(rateDecision.retryAfterSec));
      res.status(429).json({
        error:
          rateDecision.reason === 'session'
            ? 'Você já usou o limite de prévias gratuitas desta sessão. Finalize seu pedido para gerar o pacote completo em alta definição!'
            : 'Muitas prévias solicitadas em sequência. Aguarde alguns minutos e tente novamente.',
        code: 'PREVIEW_RATE_LIMITED',
        retryAfterSec: rateDecision.retryAfterSec,
        retryable: false,
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        error:
          'Chave GEMINI_API_KEY não configurada no servidor. Configure GEMINI_API_KEY nas variáveis de ambiente.',
        code: 'MISSING_GEMINI_API_KEY',
        stage: stageLabel,
        model: modelChain[0],
        retryable: false,
      });
      return;
    }

    const effectivePhotos = [...normalized.photos];
    for (const safeUrl of normalized.photoUrls) {
      try {
        const fetched = await fetchSafePreviewPhotoFromUrl(safeUrl);
        effectivePhotos.push(fetched);
      } catch (fetchErr) {
        res.status(400).json({
          error:
            fetchErr instanceof Error
              ? fetchErr.message
              : 'Não foi possível validar a foto enviada pela URL.',
          code: 'PREVIEW_PHOTO_URL_FETCH_FAILED',
          retryable: false,
        });
        return;
      }
    }

    const promptText = buildSinglePetPreviewPrompt(normalized);
    const parts: Array<
      { inlineData: { mimeType: string; data: string } } | { text: string }
    > = effectivePhotos.map((photo) => ({
      inlineData: {
        mimeType: photo.mimeType,
        data: photo.base64,
      },
    }));
    parts.push({ text: promptText });

    const candidates = modelChain.map((modelName) => ({
      model: modelName,
      execute: (model: string, signal?: AbortSignal) =>
        ai.models.generateContent({
          model,
          contents: { parts },
          config: {
            abortSignal: signal,
            responseModalities: ['TEXT', 'IMAGE'],
            imageConfig: {
              aspectRatio: '1:1',
            },
          },
        }),
    }));

    const { result: response, modelUsed, usedFallback } =
      await callGeminiWithRetryAndFallback(candidates, {
        stage: stageLabel,
        maxAttemptsPerModel: 2,
        backoffMs: [1200],
        startedAtMs: invocationStartedAt,
        totalBudgetMs: PREVIEW_TOTAL_BUDGET_MS,
        attemptTimeoutMs: PREVIEW_ATTEMPT_TIMEOUT_MS,
        maxElapsedForRetryMs: PREVIEW_MAX_ELAPSED_FOR_RETRY_MS,
        minRemainingForRetryMs: PREVIEW_MIN_REMAINING_FOR_RETRY_MS,
        timeoutErrorMessage:
          'A IA demorou mais que o esperado na prévia. Tente novamente em instantes.',
      });

    let generatedImageBase64: string | null = null;
    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.inlineData?.data) {
        const mime = part.inlineData.mimeType || 'image/png';
        if (ALLOWED_IMAGE_MIMES.has(mime)) {
          generatedImageBase64 = part.inlineData.data;
          break;
        }
      }
    }

    if (!generatedImageBase64) {
      res.status(500).json({
        error: 'A IA não retornou a imagem da prévia. Tente novamente com outra foto bem iluminada.',
        code: 'PREVIEW_EMPTY_IMAGE',
        stage: stageLabel,
        model: modelUsed,
        retryable: true,
      });
      return;
    }

    const imageBuffer = Buffer.from(generatedImageBase64, 'base64');
    const processed = await processSinglePreviewSprite(
      imageBuffer,
      normalized.speciesProfile.locomotionType,
      {
        speciesLabel: normalized.speciesProfile.speciesLabel,
        speciesDescription: normalized.speciesDescription,
        visualDetails: normalized.visualDetails,
      }
    );

    const previewId = `prev_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

    res.status(200).json({
      previewId,
      spriteDataUrl: processed.spriteDataUrl,
      anchorBase64: processed.anchorBase64,
      anchorMimeType: processed.anchorMimeType,
      width: processed.width,
      height: processed.height,
      model: modelUsed,
      usedFallback,
      metrics: processed.metrics,
      remainingSessionPreviews: rateDecision.remainingSession,
    });
  } catch (error) {
    console.error('Live pet preview error:', error);
    const formatted = formatPipelineErrorResponse(error, stageLabel, modelChain[0]);
    res.status(formatted.statusCode).json(formatted.payload);
  }
}
