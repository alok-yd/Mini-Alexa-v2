import { generateAssistantResponse, getGeminiErrorMessage } from '../../server/chat.mjs';

export default async (request: Request): Promise<Response> => {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: { Allow: 'POST' } });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json({ error: 'GEMINI_API_KEY is not configured in Netlify environment variables.' }, { status: 503 });
  }

  try {
    const body = await request.json() as { message?: unknown; disableTools?: unknown };
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) return Response.json({ error: 'Message is required.' }, { status: 400 });
    if (message.length > 8_000) return Response.json({ error: 'Message is too long. Please keep it under 8,000 characters.' }, { status: 413 });

    const result = await generateAssistantResponse({ message, apiKey, disableTools: body.disableTools === true });
    return Response.json(result, {
      headers: { 'Cache-Control': 'no-store', 'Pragma': 'no-cache' },
    });
  } catch (error) {
    console.error('Gemini text/action response failed:', error);
    const status = Number((error as { statusCode?: number })?.statusCode) || ((error as Error)?.name === 'ModelFallbackError' ? 503 : 502);
    return Response.json({
      error: getGeminiErrorMessage(error, apiKey, 'Gemini text response'),
    }, { status });
  }
};
