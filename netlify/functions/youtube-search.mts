export default async (request: Request): Promise<Response> => {
  if (request.method !== 'GET') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers: { Allow: 'GET' } });
  }

  const query = (new URL(request.url).searchParams.get('q') || '').trim().slice(0, 120);
  if (query.length < 2) return Response.json({ error: 'Enter a YouTube search query with at least two characters.' }, { status: 400 });

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    return Response.json({
      error: 'In-app YouTube search is not configured. Add YOUTUBE_API_KEY to Netlify environment variables.',
      code: 'YOUTUBE_API_NOT_CONFIGURED',
    }, { status: 503 });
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
      return Response.json({
        error: upstream.status === 403
          ? 'YouTube Data API v3 is not enabled for this key or its quota has been reached.'
          : 'YouTube could not complete the search right now.',
      }, { status: 502 });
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

    return Response.json({ query, videos }, { headers: { 'Cache-Control': 'private, max-age=60' } });
  } catch (error) {
    console.error('YouTube search request failed:', error?.name || 'unknown error');
    return Response.json({ error: 'YouTube search timed out or could not be reached. Try again.' }, { status: 502 });
  }
};
