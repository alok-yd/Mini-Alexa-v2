import { createReadStream } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Modality } from '@google/genai';
import { getGeminiErrorMessage, getModelCandidates, runWithModelFallback } from './server/modelFallback.mjs';
import { generateAssistantResponse } from './server/chat.mjs';
import { handlePrivateApi } from './server/privateApi.mjs';
import { closeDatabase } from './server/database.mjs';
import { handleGoogleOAuthCallback } from './server/googleWorkspace.mjs';
import { startReminderWorker, stopReminderWorker } from './server/notificationWorker.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const DIST = resolve(ROOT, 'dist');
const PORT = Number.parseInt(process.env.PORT || '10000', 10);
const LIVE_MODELS = getModelCandidates(
  process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live',
  process.env.GEMINI_LIVE_FALLBACK_MODELS,
  ['gemini-3.1-flash-live-preview'],
);
const MAX_BODY_BYTES = 16 * 1024;
const youtubeSearchWindows = new Map();
const YOUTUBE_SEARCH_LIMIT = 12;
const YOUTUBE_SEARCH_WINDOW_MS = 60_000;

function allowYouTubeSearch(request) {
  const key = request.socket.remoteAddress || 'unknown';
  const now = Date.now();
  if (youtubeSearchWindows.size > 5_000) {
    for (const [address, windowState] of youtubeSearchWindows) {
      if (now - windowState.startedAt >= YOUTUBE_SEARCH_WINDOW_MS) youtubeSearchWindows.delete(address);
    }
  }
  const current = youtubeSearchWindows.get(key);
  if (!current || now - current.startedAt >= YOUTUBE_SEARCH_WINDOW_MS) {
    youtubeSearchWindows.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= YOUTUBE_SEARCH_LIMIT) return false;
  current.count += 1;
  return true;
}

const MIME_TYPES = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webm': 'video/webm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function setSecurityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('Permissions-Policy', 'camera=(self), microphone=(self)');
}

function sendJson(response, status, payload, extraHeaders = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    ...extraHeaders,
  });
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request) {
  const declaredLength = Number(request.headers['content-length'] || 0);
  if (declaredLength > MAX_BODY_BYTES) {
    const error = new Error('Request body is too large.');
    error.statusCode = 413;
    throw error;
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('Request body is too large.');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Request body must be valid JSON.');
    error.statusCode = 400;
    throw error;
  }
}

async function handleLiveToken(request, response) {
  if (request.method !== 'POST') {
    return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: 'POST' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return sendJson(response, 503, { error: 'GEMINI_API_KEY is not configured in Render environment variables.' });
  }

  try {
    const requestBody = await readJsonBody(request);
    const excludedModels = Array.isArray(requestBody.excludeModels)
      ? requestBody.excludeModels.filter((model) => typeof model === 'string').slice(0, 10)
      : [];
    const liveCandidates = LIVE_MODELS.filter((model) => !excludedModels.includes(model));
    if (!liveCandidates.length) {
      return sendJson(response, 503, { error: 'All configured Gemini Live models failed to connect. Check model access and the Render logs.' });
    }
    // Ephemeral token creation is available on v1alpha in the current GenAI SDK.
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
    return sendJson(response, 200, {
      token: token.name,
      model: selected.model,
      fallbackUsed: selected.fallbackUsed,
      attemptedModels: selected.attemptedModels,
      expiresInSeconds: 1800,
    });
  } catch (error) {
    console.error('Gemini token creation failed:', error);
    const status = Number(error?.statusCode) || (error?.name === 'ModelFallbackError' ? 503 : 502);
    return sendJson(response, status, {
      error: getGeminiErrorMessage(error, apiKey, 'Gemini Live token creation'),
    });
  }
}

async function handleChat(request, response) {
  if (request.method !== 'POST') {
    return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: 'POST' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return sendJson(response, 503, { error: 'GEMINI_API_KEY is not configured in Render environment variables.' });
  }

  try {
    const body = await readJsonBody(request);
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) return sendJson(response, 400, { error: 'Message is required.' });
    if (message.length > 8_000) {
      return sendJson(response, 413, { error: 'Message is too long. Please keep it under 8,000 characters.' });
    }

    const result = await generateAssistantResponse({ message, apiKey, disableTools: body.disableTools === true });
    return sendJson(response, 200, result);
  } catch (error) {
    console.error('Gemini text/action response failed:', error);
    const status = Number(error?.statusCode) || (error?.name === 'ModelFallbackError' ? 503 : 502);
    return sendJson(response, status, {
      error: getGeminiErrorMessage(error, apiKey, 'Gemini text response'),
    });
  }
}

async function handleYouTubeSearch(request, response, requestUrl) {
  if (request.method !== 'GET') {
    return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: 'GET' });
  }

  const query = (requestUrl.searchParams.get('q') || '').trim().slice(0, 120);
  if (!query) return sendJson(response, 400, { error: 'A YouTube search query is required.' });
  if (query.length < 2) return sendJson(response, 400, { error: 'Please enter at least two characters.' });
  if (!allowYouTubeSearch(request)) {
    return sendJson(response, 429, { error: 'YouTube search is temporarily rate limited. Please try again in a minute.' });
  }

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    return sendJson(response, 503, {
      error: 'In-app YouTube search is not configured. Add YOUTUBE_API_KEY to the Render service environment.',
      code: 'YOUTUBE_API_NOT_CONFIGURED',
    });
  }

  try {
    const upstreamUrl = new URL('https://www.googleapis.com/youtube/v3/search');
    upstreamUrl.search = new URLSearchParams({
      part: 'snippet',
      q: query,
      key: apiKey,
      type: 'video',
      maxResults: '8',
      regionCode: 'IN',
      safeSearch: 'moderate',
      videoEmbeddable: 'true',
      order: 'relevance',
    }).toString();

    const upstream = await fetch(upstreamUrl, { signal: AbortSignal.timeout(12_000) });
    const payload = await upstream.json();
    if (!upstream.ok) {
      const reason = payload?.error?.errors?.[0]?.reason;
      console.warn('YouTube Data API search failed with status', upstream.status, 'reason', reason || 'unknown');
      const status = upstream.status === 403 ? 502 : upstream.status;
      return sendJson(response, status, {
        error: upstream.status === 403
          ? 'YouTube search is not enabled for this API key or its quota has been reached. Check YouTube Data API v3 in Google Cloud.'
          : 'YouTube could not complete the search right now.',
      });
    }

    const videos = (Array.isArray(payload.items) ? payload.items : [])
      .filter((item) => typeof item?.id?.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(item.id.videoId))
      .map((item) => {
        const videoId = item.id.videoId;
        const snippet = item.snippet || {};
        const thumbnail = snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || '';
        return {
          videoId,
          title: String(snippet.title || 'YouTube video').slice(0, 240),
          channelTitle: String(snippet.channelTitle || 'YouTube channel').slice(0, 120),
          thumbnail: /^https:\/\//i.test(thumbnail) ? thumbnail : `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${videoId}`,
        };
      });

    return sendJson(response, 200, { query, videos }, { 'Cache-Control': 'private, max-age=60' });
  } catch (error) {
    console.error('YouTube search request failed:', error?.name || 'unknown error');
    return sendJson(response, 502, { error: 'YouTube search timed out or could not be reached. Try again.' });
  }
}

async function serveStatic(request, response, pathname) {
  let filePath = resolve(DIST, '.' + pathname);
  if (filePath !== DIST && !filePath.startsWith(DIST + sep)) {
    return sendJson(response, 403, { error: 'Forbidden.' });
  }

  let fileInfo;
  try {
    fileInfo = await stat(filePath);
    if (fileInfo.isDirectory()) {
      filePath = resolve(filePath, 'index.html');
      fileInfo = await stat(filePath);
    }
    if (!fileInfo.isFile()) throw new Error('Not a file');
  } catch {
    if (pathname.startsWith('/api/') || extname(pathname)) {
      return sendJson(response, 404, { error: 'Not found.' });
    }
    filePath = resolve(DIST, 'index.html');
    try {
      fileInfo = await stat(filePath);
    } catch {
      return sendJson(response, 503, { error: 'The frontend build is missing. Run npm run build.' });
    }
  }

  const extension = extname(filePath).toLowerCase();
  const immutableAsset = pathname.startsWith('/assets/');
  response.writeHead(200, {
    'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
    'Content-Length': fileInfo.size,
    'Cache-Control': immutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
  });

  if (request.method === 'HEAD') return response.end();
  const stream = createReadStream(filePath);
  stream.on('error', () => {
    if (!response.headersSent) sendJson(response, 500, { error: 'Unable to read the requested file.' });
    else response.destroy();
  });
  stream.pipe(response);
}

async function handleRequest(request, response) {
  setSecurityHeaders(response);

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname);
  } catch {
    return sendJson(response, 400, { error: 'Invalid request URL.' });
  }

  if (pathname === '/health') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });
    }
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return response.end(JSON.stringify({ status: 'ok', geminiConfigured: Boolean(process.env.GEMINI_API_KEY), youtubeConfigured: Boolean(process.env.YOUTUBE_API_KEY), databaseConfigured: Boolean(process.env.DATABASE_URL), privateApiConfigured: Boolean(process.env.MINI_ALEXA_ACCESS_TOKEN) }));
  }

  if (pathname === '/api/google/callback') {
    if (request.method !== 'GET') return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: 'GET' });
    return handleGoogleOAuthCallback(request, response);
  }
  if (pathname === '/api/live-token') return handleLiveToken(request, response);
  if (pathname === '/api/chat') return handleChat(request, response);
  if (pathname === '/api/youtube/search') return handleYouTubeSearch(request, response, new URL(request.url || '/', 'http://localhost'));
  if (pathname.startsWith('/api/private/')) return handlePrivateApi(request, response, pathname, readJsonBody, sendJson);
  if (pathname.startsWith('/api/')) return sendJson(response, 404, { error: 'API route not found.' });

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });
  }
  return serveStatic(request, response, pathname);
}

async function start() {
  if (process.env.MINI_ALEXA_ACCESS_TOKEN && process.env.MINI_ALEXA_ACCESS_TOKEN.length < 32) {
    throw new Error('MINI_ALEXA_ACCESS_TOKEN must contain at least 32 characters.');
  }
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65_535) {
    throw new Error('PORT must be a valid TCP port number.');
  }

  try {
    await access(resolve(DIST, 'index.html'));
  } catch {
    throw new Error('Production frontend not found. Run "npm run build" before starting the server.');
  }

  const server = createServer((request, response) => {
    void handleRequest(request, response).catch((error) => {
      console.error('Unhandled request error:', error);
      if (!response.headersSent) sendJson(response, 500, { error: 'Internal server error.' });
      else response.destroy();
    });
  });

  server.requestTimeout = 120_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 5_000;

  server.listen(PORT, '0.0.0.0', () => {
    console.log('Mini Alexa v4.0 is listening on 0.0.0.0:' + PORT);
    startReminderWorker();
  });

  const shutdown = (signal) => {
    console.log(signal + ' received; closing HTTP server.');
    stopReminderWorker();
    server.close((error) => {
      if (error) {
        console.error('HTTP server shutdown failed:', error);
        process.exitCode = 1;
      }
      void closeDatabase().catch((dbError) => console.error('Database shutdown failed:', dbError));
    });
    setTimeout(() => {
      console.error('Forced shutdown after timeout.');
      process.exit(1);
    }, 10_000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

start().catch((error) => {
  console.error(error);
  process.exit(1);
});
