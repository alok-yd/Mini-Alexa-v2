import { GoogleGenAI, Modality } from '@google/genai';

const LIVE_MODEL = process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live';

export default async (request: Request): Promise<Response> => {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: { Allow: 'POST' } });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json({ error: 'GEMINI_API_KEY is not configured in Netlify environment variables.' }, { status: 503 });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const now = Date.now();
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(now + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
        liveConnectConstraints: {
          model: LIVE_MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            sessionResumption: {},
          },
        },
      },
    });

    if (!token.name) throw new Error('Gemini did not return an ephemeral session token.');
    return Response.json({ token: token.name, model: LIVE_MODEL, expiresInSeconds: 1800 }, {
      headers: { 'Cache-Control': 'no-store, max-age=0', 'Pragma': 'no-cache' },
    });
  } catch (error) {
    console.error('Gemini token creation failed:', error);
    return Response.json({ error: 'Could not create a Gemini Live token. Check the key, API access, model availability, and billing/quota.' }, { status: 502 });
  }
};
