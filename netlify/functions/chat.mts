import { GoogleGenAI } from '@google/genai';

const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || 'gemini-3.8-flash';

export default async (request: Request): Promise<Response> => {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: { Allow: 'POST' } });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json({ error: 'GEMINI_API_KEY is not configured in Netlify environment variables.' }, { status: 503 });
  }

  try {
    const body = await request.json() as { message?: unknown };
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) return Response.json({ error: 'Message is required.' }, { status: 400 });
    if (message.length > 8_000) return Response.json({ error: 'Message is too long. Please keep it under 8,000 characters.' }, { status: 413 });

    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: CHAT_MODEL,
      contents: message,
      config: {
        systemInstruction: 'You are Mini Alexa, a friendly and capable personal AI assistant. Be natural, helpful, accurate, and concise. Do not claim to have executed actions outside the browser.',
        temperature: 0.7,
        maxOutputTokens: 900,
      },
    });
    const text = response.text?.trim();
    if (!text) throw new Error('Gemini returned an empty response.');
    return Response.json({ text, model: CHAT_MODEL }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Gemini text response failed:', error);
    return Response.json({ error: 'The AI request failed. Check your Gemini API key, model access, and quota.' }, { status: 502 });
  }
};
