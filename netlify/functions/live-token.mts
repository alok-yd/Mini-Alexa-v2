import { GoogleGenAI, Modality } from '@google/genai';
import { getGeminiErrorMessage, getModelCandidates, runWithModelFallback } from '../../server/modelFallback.mjs';

const LIVE_MODELS = getModelCandidates(
  process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live',
  process.env.GEMINI_LIVE_FALLBACK_MODELS,
  ['gemini-3.1-flash-live-preview'],
);

export default async (request: Request): Promise<Response> => {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: { Allow: 'POST' } });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json({ error: 'GEMINI_API_KEY is not configured in Netlify environment variables.' }, { status: 503 });
  }

  try {
    const requestBody = await request.json() as { excludeModels?: unknown };
    const excludedModels = Array.isArray(requestBody.excludeModels)
      ? requestBody.excludeModels.filter((model): model is string => typeof model === 'string').slice(0, 10)
      : [];
    const liveCandidates = LIVE_MODELS.filter((model) => !excludedModels.includes(model));
    if (!liveCandidates.length) {
      return Response.json({ error: 'All configured Gemini Live models failed to connect. Check model access and the function logs.' }, { status: 503 });
    }
    // Ephemeral token creation is only supported by the current SDK's v1alpha flow.
    const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1alpha' });
    const now = Date.now();
    const selected = await runWithModelFallback({
      candidates: liveCandidates,
      service: 'Gemini Live',
      invoke: (model) => ai.authTokens.create({
        config: {
          uses: 1,
          expireTime: new Date(now + 30 * 60_000).toISOString(),
          newSessionExpireTime: new Date(now + 60_000).toISOString(),
          liveConnectConstraints: {
            model,
            config: {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              sessionResumption: {},
            },
          },
        },
      }),
    });

    const token = selected.value;
    if (!token.name) throw new Error('Gemini did not return an ephemeral session token.');
    return Response.json({
      token: token.name,
      model: selected.model,
      fallbackUsed: selected.fallbackUsed,
      attemptedModels: selected.attemptedModels,
      expiresInSeconds: 1800,
    }, {
      headers: { 'Cache-Control': 'no-store, max-age=0', 'Pragma': 'no-cache' },
    });
  } catch (error) {
    console.error('Gemini token creation failed:', error);
    const status = Number(error?.statusCode) || (error?.name === 'ModelFallbackError' ? 503 : 502);
    return Response.json({
      error: getGeminiErrorMessage(error, apiKey, 'Gemini Live token creation'),
    }, { status });
  }
};
