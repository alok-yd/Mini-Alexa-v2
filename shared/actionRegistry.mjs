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
  {
    name: 'browser_active_tab',
    description: 'Get the title and URL of the tab the user has authorized in the Mini Alexa browser extension.',
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'browser_list_tabs',
    description: 'List open browser tabs using title and URL only.',
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'browser_close_tab',
    description: 'Close the currently authorized browser tab after a confirmation prompt.',
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'browser_switch_tab',
    description: 'Switch to the next or previous browser tab.',
    parametersJsonSchema: {
      type: 'object',
      properties: { direction: { type: 'string', enum: ['next', 'previous'] } },
      required: ['direction'],
      additionalProperties: false,
    },
  },
  {
    name: 'browser_read_page',
    description: 'Read visible text and headings from the authorized webpage. Never read passwords or hidden fields.',
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'browser_scroll_page',
    description: 'Scroll the authorized page up or down one viewport.',
    parametersJsonSchema: {
      type: 'object',
      properties: { direction: { type: 'string', enum: ['up', 'down'] } },
      required: ['direction'],
      additionalProperties: false,
    },
  },
  {
    name: 'browser_find_text',
    description: 'Find text on the authorized webpage and scroll to the match.',
    parametersJsonSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'browser_click_text',
    description: 'Click a uniquely matching visible button or link by text, after a browser confirmation prompt.',
    parametersJsonSchema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'browser_fill_field',
    description: 'Fill a visible non-password text field. A browser confirmation is required and the form is never submitted.',
    parametersJsonSchema: {
      type: 'object',
      properties: { selector: { type: 'string' }, value: { type: 'string' } },
      required: ['selector', 'value'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_tasks',
    description: 'List the current user\'s saved tasks from their connected private Productivity Hub.',
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'create_task',
    description: 'Create a task in the user\'s connected private Productivity Hub.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        due_at: { type: 'string', description: 'Optional ISO 8601 date/time.' },
        priority: { type: 'string', enum: ['low', 'normal', 'high'] },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_note',
    description: 'Save a note in the user\'s connected private Productivity Hub.',
    parametersJsonSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, content: { type: 'string' } },
      required: ['title', 'content'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_calendar_events',
    description: 'List events from the connected Google Calendar for an optional ISO 8601 date range.',
    parametersJsonSchema: {
      type: 'object',
      properties: { from: { type: 'string' }, to: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'create_calendar_event',
    description: 'Create an event in the connected Google Calendar. The browser will ask the user to confirm before creating it.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        description: { type: 'string' },
        start: { type: 'string', description: 'ISO 8601 start date/time including timezone.' },
        end: { type: 'string', description: 'ISO 8601 end date/time including timezone.' },
      },
      required: ['summary', 'start', 'end'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_gmail_draft',
    description: 'Create a Gmail draft in the connected Google account. Never send it automatically.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        to: { type: 'string' },
        subject: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['to', 'subject', 'body'],
      additionalProperties: false,
    },
  },
  {
    name: 'send_gmail_draft',
    description: 'Send an existing Gmail draft. The browser will ask the user for explicit confirmation before sending.',
    parametersJsonSchema: {
      type: 'object',
      properties: { draft_id: { type: 'string' } },
      required: ['draft_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_approved_memories',
    description: 'Read the user-approved persistent memories in the connected private Productivity Hub. Use this when the user asks what Mini Alexa remembers or when an approved memory is clearly relevant to their request.',
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'save_approved_memory',
    description: 'Save a memory only after a browser confirmation explicitly approves saving it.',
    parametersJsonSchema: {
      type: 'object',
      properties: { key: { type: 'string' }, value: { type: 'string' } },
      required: ['key', 'value'],
      additionalProperties: false,
    },
  },
  {
    name: 'desktop_get_system_info',
    description: 'Get basic OS and architecture information from a paired Mini Alexa Windows desktop companion.',
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'desktop_open_app',
    description: 'Launch one allowlisted Windows application through the paired Mini Alexa desktop companion. The browser will ask the user to confirm.',
    parametersJsonSchema: {
      type: 'object',
      properties: { app: { type: 'string', enum: ['notepad', 'calculator', 'chrome', 'edge', 'vscode'] } },
      required: ['app'],
      additionalProperties: false,
    },
  },
  {
    name: 'desktop_open_workspace_path',
    description: 'Open an existing relative file or folder inside the approved Windows workspace. Parent directory traversal is forbidden and the browser will ask the user to confirm.',
    parametersJsonSchema: {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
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

  if (['browser_active_tab', 'browser_list_tabs', 'browser_close_tab', 'browser_read_page'].includes(name)) {
    if (Object.keys(input).length !== 0) return null;
    return { name, args: {}, requiresClient: true };
  }

  if (name === 'browser_switch_tab' || name === 'browser_scroll_page') {
    const allowed = name === 'browser_switch_tab' ? ['next', 'previous'] : ['up', 'down'];
    if (typeof input.direction !== 'string' || !allowed.includes(input.direction)) return null;
    return { name, args: { direction: input.direction }, requiresClient: true };
  }

  if (name === 'browser_find_text') {
    const query = typeof input.query === 'string' ? input.query.trim().slice(0, 200) : '';
    if (!query) return null;
    return { name, args: { query }, requiresClient: true };
  }

  if (name === 'browser_click_text') {
    const text = typeof input.text === 'string' ? input.text.trim().slice(0, 160) : '';
    if (!text) return null;
    return { name, args: { text }, requiresClient: true };
  }

  if (name === 'browser_fill_field') {
    const selector = typeof input.selector === 'string' ? input.selector.trim().slice(0, 240) : '';
    const value = typeof input.value === 'string' ? input.value.slice(0, 2000) : '';
    if (!selector || !value || /password|secret|token/i.test(selector)) return null;
    return { name, args: { selector, value }, requiresClient: true };
  }


  if (name === 'list_tasks') {
    if (Object.keys(input).length !== 0) return null;
    return { name, args: {}, requiresClient: true };
  }

  if (name === 'create_task') {
    const title = typeof input.title === 'string' ? input.title.trim().slice(0, 240) : '';
    const description = typeof input.description === 'string' ? input.description.trim().slice(0, 4000) : '';
    const priority = input.priority === undefined ? 'normal' : input.priority;
    if (!title || !['low', 'normal', 'high'].includes(priority)) return null;
    const dueAt = typeof input.due_at === 'string' ? input.due_at.trim().slice(0, 64) : '';
    if (dueAt && !Number.isFinite(new Date(dueAt).getTime())) return null;
    return { name, args: { title, description, priority, ...(dueAt ? { due_at: dueAt } : {}) }, requiresClient: true };
  }

  if (name === 'create_note') {
    const title = typeof input.title === 'string' ? input.title.trim().slice(0, 240) : '';
    const content = typeof input.content === 'string' ? input.content.trim().slice(0, 12000) : '';
    if (!title || !content) return null;
    return { name, args: { title, content }, requiresClient: true };
  }

  if (name === 'list_calendar_events') {
    const from = typeof input.from === 'string' ? input.from.trim().slice(0, 64) : '';
    const to = typeof input.to === 'string' ? input.to.trim().slice(0, 64) : '';
    if ((from && !Number.isFinite(new Date(from).getTime())) || (to && !Number.isFinite(new Date(to).getTime()))) return null;
    return { name, args: { ...(from ? { from } : {}), ...(to ? { to } : {}) }, requiresClient: true };
  }

  if (name === 'create_calendar_event') {
    const summary = typeof input.summary === 'string' ? input.summary.trim().slice(0, 180) : '';
    const description = typeof input.description === 'string' ? input.description.trim().slice(0, 3000) : '';
    const start = typeof input.start === 'string' ? input.start.trim().slice(0, 64) : '';
    const end = typeof input.end === 'string' ? input.end.trim().slice(0, 64) : '';
    if (!summary || !start || !end || !Number.isFinite(new Date(start).getTime()) || !Number.isFinite(new Date(end).getTime()) || new Date(end) <= new Date(start)) return null;
    return { name, args: { summary, description, start, end }, requiresClient: true };
  }

  if (name === 'create_gmail_draft') {
    const to = typeof input.to === 'string' ? input.to.trim().slice(0, 320) : '';
    const subject = typeof input.subject === 'string' ? input.subject.trim().slice(0, 240) : '';
    const body = typeof input.body === 'string' ? input.body.trim().slice(0, 10000) : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !subject || !body) return null;
    return { name, args: { to, subject, body }, requiresClient: true };
  }

  if (name === 'send_gmail_draft') {
    const draftId = typeof input.draft_id === 'string' ? input.draft_id.trim().slice(0, 256) : '';
    if (!draftId) return null;
    return { name, args: { draft_id: draftId }, requiresClient: true };
  }

  if (name === 'list_approved_memories') {
    if (Object.keys(input).length !== 0) return null;
    return { name, args: {}, requiresClient: true };
  }

  if (name === 'save_approved_memory') {
    const key = typeof input.key === 'string' ? input.key.trim().slice(0, 120) : '';
    const value = typeof input.value === 'string' ? input.value.trim().slice(0, 2000) : '';
    if (!key || !value) return null;
    return { name, args: { key, value }, requiresClient: true };
  }

  if (name === 'desktop_get_system_info') {
    if (Object.keys(input).length !== 0) return null;
    return { name, args: {}, requiresClient: true };
  }

  if (name === 'desktop_open_app') {
    const app = typeof input.app === 'string' ? input.app : '';
    if (!['notepad', 'calculator', 'chrome', 'edge', 'vscode'].includes(app)) return null;
    return { name, args: { app }, requiresClient: true };
  }

  if (name === 'desktop_open_workspace_path') {
    const path = typeof input.path === 'string' ? input.path.trim().slice(0, 512) : '';
    if (!path || path.startsWith('/') || path.includes('..') || /^[a-z]:/i.test(path)) return null;
    return { name, args: { path }, requiresClient: true };
  }


  return null;
}
