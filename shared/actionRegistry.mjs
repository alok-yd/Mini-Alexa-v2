/**
 * Shared action contract consumed by the Render/Netlify backend and browser client.
 * Keep this module free of browser and Node-only APIs.
 */
export const ACTION_TOOL_DECLARATIONS = Object.freeze([
  {
    name: 'open_url',
    description: 'Prepare an ordinary public website URL for the user to open. Never open private URLs, credentials, javascript:, data: or file: URLs.',
    parametersJsonSchema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'A public HTTP or HTTPS URL.' } },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_youtube',
    description: 'Search YouTube for a song, artist, playlist, learning topic or video and ask the browser client to show matching embeddable results.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Concise YouTube search query.' },
        autoplay: { type: 'boolean', description: 'Whether to request playback after the user selects a result. Browser autoplay may still require a click.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'control_media',
    description: 'Control the currently loaded Mini Alexa YouTube player.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['play', 'pause', 'resume', 'stop', 'next', 'volume_up', 'volume_down', 'mute', 'unmute'] },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_reminder',
    description: 'Create a local browser reminder. Duration is expressed in minutes from now. Tell the user that this reminder currently depends on the browser being active.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'A concise reminder description.' },
        delay_minutes: { type: 'number', description: 'Minutes from now; between 1 and 43200.' },
      },
      required: ['task', 'delay_minutes'],
      additionalProperties: false,
    },
  },
]);

const MEDIA_ACTIONS = new Set(['play', 'pause', 'resume', 'stop', 'next', 'volume_up', 'volume_down', 'mute', 'unmute']);

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validPublicUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    if (url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname === '0.0.0.0') return null;
    if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(url.hostname)) return null;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Validate an untrusted model-generated tool call into a typed, normalized intent.
 * Returns null on unknown or invalid calls. No action is executed here.
 */
export function normalizeActionCall(name, input) {
  if (typeof name !== 'string' || !isRecord(input)) return null;

  if (name === 'open_url') {
    const url = validPublicUrl(input.url);
    if (!url) return null;
    return { name, args: { url }, requiresClient: true };
  }

  if (name === 'search_youtube') {
    const query = typeof input.query === 'string' ? input.query.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
    if (query.length < 2) return null;
    return { name, args: { query, autoplay: input.autoplay !== false }, requiresClient: true };
  }

  if (name === 'control_media') {
    const action = typeof input.action === 'string' ? input.action : '';
    if (!MEDIA_ACTIONS.has(action)) return null;
    return { name, args: { action }, requiresClient: true };
  }

  if (name === 'set_reminder') {
    const task = typeof input.task === 'string' ? input.task.trim().replace(/\s+/g, ' ').slice(0, 240) : '';
    const delay = Number(input.delay_minutes);
    if (!task || !Number.isFinite(delay) || delay < 1 || delay > 30 * 24 * 60) return null;
    return { name, args: { task, delay_minutes: Math.round(delay) }, requiresClient: true };
  }

  return null;
}
