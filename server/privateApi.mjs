import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { ensureDatabase } from './database.mjs';
import { normalizeActionCall } from '../shared/actionRegistry.mjs';
import {
  createGoogleAuthorizationUrl, createCalendarEvent, createGmailDraft, disconnectGoogle,
  getGoogleStatus, listCalendarEvents, sendGmailMessage,
} from './googleWorkspace.mjs';

function tokenMatches(request) {
  const expected = process.env.MINI_ALEXA_ACCESS_TOKEN;
  if (!expected || expected.length < 32) return false;
  const authorization = request.headers.authorization || '';
  const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!supplied || supplied.length > 512) return false;
  const expectedHash = createHash('sha256').update(expected).digest();
  const suppliedHash = createHash('sha256').update(supplied).digest();
  return timingSafeEqual(expectedHash, suppliedHash);
}

function bad(message, status = 400) {
  const error = new Error(message);
  error.statusCode = status;
  return error;
}

function cleanString(value, max, field, required = false) {
  if (value === undefined || value === null) {
    if (required) throw bad(`${field} is required.`);
    return undefined;
  }
  if (typeof value !== 'string') throw bad(`${field} must be text.`);
  const clean = value.trim().slice(0, max);
  if (required && !clean) throw bad(`${field} is required.`);
  return clean;
}

function isoDate(value, field, required = false) {
  if (value === undefined || value === null || value === '') {
    if (required) throw bad(`${field} is required.`);
    return null;
  }
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw bad(`${field} must be a valid date.`);
  return parsed.toISOString();
}

function parseId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value)) throw bad('The record ID is invalid.');
  return value;
}

function parseObject(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad(`${field} must be an object.`);
  return value;
}

async function handleTasks(request, response, parts, readJsonBody, sendJson, db) {
  const id = parts[0] ? parseId(parts[0]) : null;
  if (request.method === 'GET' && !id) {
    const result = await db.query('SELECT * FROM tasks ORDER BY CASE status WHEN \'open\' THEN 0 WHEN \'in_progress\' THEN 1 ELSE 2 END, due_at NULLS LAST, created_at DESC LIMIT 200');
    return sendJson(response, 200, { tasks: result.rows });
  }
  if (request.method === 'POST' && !id) {
    const body = await readJsonBody(request);
    const title = cleanString(body.title, 240, 'Task title', true);
    const description = cleanString(body.description ?? '', 4000, 'Description') ?? '';
    const category = cleanString(body.category ?? 'general', 80, 'Category') || 'general';
    const priority = body.priority ?? 'normal';
    if (!['low', 'normal', 'high'].includes(priority)) throw bad('Priority must be low, normal or high.');
    const dueAt = isoDate(body.dueAt, 'Due date');
    const result = await db.query(
      'INSERT INTO tasks (id,title,description,category,priority,due_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [randomUUID(), title, description, category, priority, dueAt],
    );
    return sendJson(response, 201, { task: result.rows[0] });
  }
  if (request.method === 'PATCH' && id) {
    const body = parseObject(await readJsonBody(request), 'Request');
    const fields = [];
    const values = [id];
    const map = {
      title: (v) => cleanString(v, 240, 'Task title', true),
      description: (v) => cleanString(v, 4000, 'Description'),
      category: (v) => cleanString(v, 80, 'Category'),
      priority: (v) => { if (!['low', 'normal', 'high'].includes(v)) throw bad('Invalid priority.'); return v; },
      status: (v) => { if (!['open', 'in_progress', 'completed', 'cancelled'].includes(v)) throw bad('Invalid task status.'); return v; },
      dueAt: (v) => isoDate(v, 'Due date'),
    };
    for (const [key, validator] of Object.entries(map)) {
      if (Object.hasOwn(body, key)) {
        const dbKey = key === 'dueAt' ? 'due_at' : key;
        values.push(validator(body[key]));
        fields.push(`${dbKey} = $${values.length}`);
      }
    }
    if (!fields.length) throw bad('No editable task fields were provided.');
    fields.push('updated_at = NOW()');
    const result = await db.query(`UPDATE tasks SET ${fields.join(', ')} WHERE id = $1 RETURNING *`, values);
    if (!result.rowCount) throw bad('Task not found.', 404);
    return sendJson(response, 200, { task: result.rows[0] });
  }
  if (request.method === 'DELETE' && id) {
    const result = await db.query('DELETE FROM tasks WHERE id = $1 RETURNING id', [id]);
    if (!result.rowCount) throw bad('Task not found.', 404);
    return sendJson(response, 200, { deleted: true, id });
  }
  return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: id ? 'PATCH, DELETE' : 'GET, POST' });
}

async function handleNotes(request, response, parts, readJsonBody, sendJson, db) {
  const id = parts[0] ? parseId(parts[0]) : null;
  if (request.method === 'GET' && !id) {
    const result = await db.query('SELECT * FROM notes ORDER BY updated_at DESC LIMIT 200');
    return sendJson(response, 200, { notes: result.rows });
  }
  if (request.method === 'POST' && !id) {
    const body = await readJsonBody(request);
    const title = cleanString(body.title, 240, 'Note title', true);
    const content = cleanString(body.content, 12000, 'Note content', true);
    const category = cleanString(body.category ?? 'general', 80, 'Category') || 'general';
    const tags = Array.isArray(body.tags) ? body.tags.filter((tag) => typeof tag === 'string').slice(0, 20).map((tag) => tag.slice(0, 40)) : [];
    const result = await db.query(
      'INSERT INTO notes (id,title,content,category,tags) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [randomUUID(), title, content, category, tags],
    );
    return sendJson(response, 201, { note: result.rows[0] });
  }
  if (request.method === 'PATCH' && id) {
    const body = parseObject(await readJsonBody(request), 'Request');
    const fields = [];
    const values = [id];
    const map = {
      title: (v) => cleanString(v, 240, 'Note title', true),
      content: (v) => cleanString(v, 12000, 'Note content', true),
      category: (v) => cleanString(v, 80, 'Category'),
    };
    for (const [key, validator] of Object.entries(map)) {
      if (Object.hasOwn(body, key)) {
        values.push(validator(body[key]));
        fields.push(`${key} = $${values.length}`);
      }
    }
    if (Object.hasOwn(body, 'tags')) {
      const tags = Array.isArray(body.tags) ? body.tags.filter((tag) => typeof tag === 'string').slice(0, 20).map((tag) => tag.slice(0, 40)) : [];
      values.push(tags);
      fields.push(`tags = $${values.length}`);
    }
    if (!fields.length) throw bad('No editable note fields were provided.');
    fields.push('updated_at = NOW()');
    const result = await db.query(`UPDATE notes SET ${fields.join(', ')} WHERE id = $1 RETURNING *`, values);
    if (!result.rowCount) throw bad('Note not found.', 404);
    return sendJson(response, 200, { note: result.rows[0] });
  }
  if (request.method === 'DELETE' && id) {
    const result = await db.query('DELETE FROM notes WHERE id = $1 RETURNING id', [id]);
    if (!result.rowCount) throw bad('Note not found.', 404);
    return sendJson(response, 200, { deleted: true, id });
  }
  return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: id ? 'PATCH, DELETE' : 'GET, POST' });
}

async function handleReminders(request, response, parts, readJsonBody, sendJson, db) {
  const id = parts[0] ? parseId(parts[0]) : null;
  if (request.method === 'GET' && !id) {
    const result = await db.query('SELECT * FROM reminders WHERE status = \'pending\' ORDER BY due_at ASC LIMIT 200');
    return sendJson(response, 200, { reminders: result.rows });
  }
  if (request.method === 'POST' && !id) {
    const body = await readJsonBody(request);
    const task = cleanString(body.task, 240, 'Reminder task', true);
    const dueAt = isoDate(body.dueAt, 'Due date', true);
    const result = await db.query(
      'INSERT INTO reminders (id,task,due_at,recurrence) VALUES ($1,$2,$3,$4) RETURNING *',
      [randomUUID(), task, dueAt, body.recurrence && typeof body.recurrence === 'object' ? body.recurrence : null],
    );
    return sendJson(response, 201, { reminder: result.rows[0] });
  }
  if ((request.method === 'PATCH' || request.method === 'DELETE') && id) {
    if (request.method === 'DELETE') {
      const result = await db.query('DELETE FROM reminders WHERE id = $1 RETURNING id', [id]);
      if (!result.rowCount) throw bad('Reminder not found.', 404);
      return sendJson(response, 200, { deleted: true, id });
    }
    const body = await readJsonBody(request);
    const status = body.status;
    if (!['pending', 'completed', 'cancelled'].includes(status)) throw bad('Reminder status is invalid.');
    const result = await db.query('UPDATE reminders SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *', [id, status]);
    if (!result.rowCount) throw bad('Reminder not found.', 404);
    return sendJson(response, 200, { reminder: result.rows[0] });
  }
  return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: id ? 'PATCH, DELETE' : 'GET, POST' });
}

async function handleMemory(request, response, parts, readJsonBody, sendJson, db) {
  const id = parts[0] ? parseId(parts[0]) : null;
  if (request.method === 'GET' && !id) {
    const result = await db.query('SELECT * FROM user_memory WHERE user_approved = TRUE ORDER BY updated_at DESC LIMIT 200');
    return sendJson(response, 200, { memories: result.rows });
  }
  if (request.method === 'POST' && !id) {
    const body = await readJsonBody(request);
    if (body.approved !== true) throw bad('Explicit user approval is required before saving a memory.', 403);
    const key = cleanString(body.key, 120, 'Memory name', true);
    const value = cleanString(body.value, 2000, 'Memory value', true);
    const result = await db.query(
      'INSERT INTO user_memory (id,memory_key,memory_value,user_approved) VALUES ($1,$2,$3,TRUE) RETURNING *',
      [randomUUID(), key, value],
    );
    return sendJson(response, 201, { memory: result.rows[0] });
  }
  if (request.method === 'DELETE' && id) {
    const result = await db.query('DELETE FROM user_memory WHERE id = $1 RETURNING id', [id]);
    if (!result.rowCount) throw bad('Memory not found.', 404);
    return sendJson(response, 200, { deleted: true, id });
  }
  return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: id ? 'DELETE' : 'GET, POST' });
}

const RETRYABLE_WORKFLOW_ACTIONS = new Set([
  'list_tasks', 'list_calendar_events', 'browser_active_tab', 'browser_list_tabs',
  'browser_read_page', 'browser_find_text', 'desktop_get_system_info',
]);

function validateWorkflowSteps(definition) {
  const rawSteps = definition?.steps;
  if (!Array.isArray(rawSteps) || rawSteps.length === 0 || rawSteps.length > 20) {
    throw bad('A workflow must contain between 1 and 20 steps.');
  }
  const seen = new Set();
  return rawSteps.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad(`Workflow step ${index + 1} must be an object.`);
    const id = cleanString(raw.id ?? `step-${index + 1}`, 64, `Step ${index + 1} ID`, true);
    if (seen.has(id)) throw bad(`Workflow step ID “${id}” is duplicated.`);
    const actionName = cleanString(raw.action, 80, `Step ${id} action`, true);
    const action = normalizeActionCall(actionName, raw.args ?? {});
    if (!action) throw bad(`Workflow step “${id}” uses an unsupported action or invalid parameters.`);
    const dependsOn = raw.depends_on === undefined ? [] : raw.depends_on;
    if (!Array.isArray(dependsOn) || dependsOn.length > 20 || dependsOn.some((item) => typeof item !== 'string' || !seen.has(item))) {
      throw bad(`Workflow step “${id}” dependencies must refer to earlier step IDs.`);
    }
    const retries = raw.retries === undefined ? 0 : Number(raw.retries);
    if (!Number.isInteger(retries) || retries < 0 || retries > 2) throw bad(`Workflow step “${id}” retries must be between 0 and 2.`);
    if (retries > 0 && !RETRYABLE_WORKFLOW_ACTIONS.has(action.name)) {
      throw bad(`Workflow step “${id}” is not read-only and cannot be automatically retried.`);
    }
    seen.add(id);
    return {
      id,
      action: action.name,
      args: action.args,
      depends_on: dependsOn,
      retries,
      continue_on_error: raw.continue_on_error === true,
    };
  });
}

async function handleWorkflows(request, response, parts, readJsonBody, sendJson, db) {
  const id = parts[0] ? parseId(parts[0]) : null;

  if (request.method === 'GET' && !id) {
    const result = await db.query('SELECT * FROM automation_workflows ORDER BY updated_at DESC LIMIT 100');
    return sendJson(response, 200, { workflows: result.rows });
  }
  if (request.method === 'POST' && !id) {
    const body = await readJsonBody(request);
    const name = cleanString(body.name, 160, 'Workflow name', true);
    const description = cleanString(body.description ?? '', 2000, 'Description') || '';
    const definition = parseObject(body.definition ?? {}, 'Workflow definition');
    validateWorkflowSteps(definition);
    const result = await db.query(
      'INSERT INTO automation_workflows (id,name,description,definition) VALUES ($1,$2,$3,$4) RETURNING *',
      [randomUUID(), name, description, definition],
    );
    return sendJson(response, 201, { workflow: result.rows[0] });
  }

  if (request.method === 'GET' && id && parts[1] === 'executions') {
    const result = await db.query(
      'SELECT * FROM workflow_executions WHERE workflow_id = $1 ORDER BY started_at DESC LIMIT 30',
      [id],
    );
    return sendJson(response, 200, { executions: result.rows });
  }

  if (request.method === 'GET' && id && !parts[1]) {
    const result = await db.query('SELECT * FROM automation_workflows WHERE id = $1', [id]);
    if (!result.rowCount) throw bad('Workflow not found.', 404);
    return sendJson(response, 200, { workflow: result.rows[0] });
  }

  if (request.method === 'POST' && id && parts[1] === 'preview') {
    const workflow = await db.query('SELECT * FROM automation_workflows WHERE id = $1', [id]);
    if (!workflow.rowCount) throw bad('Workflow not found.', 404);
    const plan = validateWorkflowSteps(workflow.rows[0].definition || {});
    const execution = await db.query(
      'INSERT INTO workflow_executions (id,workflow_id,status,plan) VALUES ($1,$2,\'preview\',$3) RETURNING *',
      [randomUUID(), id, plan],
    );
    return sendJson(response, 200, { preview: execution.rows[0], requiresApproval: true });
  }

  if (request.method === 'POST' && id && parts[1] === 'execute') {
    const body = await readJsonBody(request);
    if (body.confirmed !== true) throw bad('Explicit user confirmation is required before executing a workflow.', 403);
    const workflow = await db.query('SELECT * FROM automation_workflows WHERE id = $1', [id]);
    if (!workflow.rowCount) throw bad('Workflow not found.', 404);
    const plan = validateWorkflowSteps(workflow.rows[0].definition || {});
    const execution = await db.query(
      'INSERT INTO workflow_executions (id,workflow_id,status,plan,step_results) VALUES ($1,$2,\'running\',$3,\'[]\'::jsonb) RETURNING *',
      [randomUUID(), id, plan],
    );
    return sendJson(response, 202, { execution: execution.rows[0], plan });
  }

  if (request.method === 'PATCH' && id && parts[1] === 'executions' && parts[2]) {
    const executionId = parseId(parts[2]);
    const body = parseObject(await readJsonBody(request), 'Execution update');
    const status = body.status;
    if (!['running', 'completed', 'failed', 'cancelled'].includes(status)) throw bad('Workflow execution status is invalid.');
    if (!Array.isArray(body.stepResults) || body.stepResults.length > 20) throw bad('Workflow step results must be an array with at most 20 entries.');
    const result = await db.query(
      'UPDATE workflow_executions SET status = $3, step_results = $4, completed_at = CASE WHEN $3 = \'running\' THEN NULL ELSE NOW() END WHERE id = $1 AND workflow_id = $2 RETURNING *',
      [executionId, id, status, body.stepResults],
    );
    if (!result.rowCount) throw bad('Workflow execution not found.', 404);
    return sendJson(response, 200, { execution: result.rows[0] });
  }

  return sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: id ? 'GET, POST, PATCH' : 'GET, POST' });
}

async function handleNotifications(request, response, parts, readJsonBody, sendJson, db) {
  const action = parts[0];
  if (action === 'vapid-public-key' && request.method === 'GET') {
    if (!process.env.VAPID_PUBLIC_KEY) throw bad('Push notifications are not configured on the server.', 503);
    return sendJson(response, 200, { publicKey: process.env.VAPID_PUBLIC_KEY });
  }
  if (action === 'subscribe' && request.method === 'POST') {
    const subscription = parseObject(await readJsonBody(request), 'Push subscription');
    const endpoint = cleanString(subscription.endpoint, 2048, 'Subscription endpoint', true);
    let parsed;
    try { parsed = new URL(endpoint); } catch { throw bad('Push subscription endpoint is invalid.'); }
    if (parsed.protocol !== 'https:') throw bad('Push subscription endpoint must use HTTPS.');
    const keys = parseObject(subscription.keys, 'Subscription keys');
    const p256dh = cleanString(keys.p256dh, 256, 'p256dh key', true);
    const auth = cleanString(keys.auth, 128, 'auth key', true);
    const stored = { endpoint, keys: { p256dh, auth } };
    const result = await db.query(
      `INSERT INTO notification_subscriptions (id, endpoint, subscription)
       VALUES ($1,$2,$3)
       ON CONFLICT (endpoint) DO UPDATE SET subscription = EXCLUDED.subscription, updated_at = NOW()
       RETURNING id`,
      [randomUUID(), endpoint, stored],
    );
    return sendJson(response, 201, { subscribed: true, id: result.rows[0].id });
  }
  if (action === 'subscribe' && request.method === 'DELETE') {
    const body = await readJsonBody(request);
    const endpoint = cleanString(body.endpoint, 2048, 'Subscription endpoint', true);
    const result = await db.query('DELETE FROM notification_subscriptions WHERE endpoint = $1 RETURNING id', [endpoint]);
    return sendJson(response, 200, { unsubscribed: Boolean(result.rowCount) });
  }
  return sendJson(response, 405, { error: 'Notification route method not supported.' }, { Allow: 'GET, POST, DELETE' });
}

async function handleGoogle(request, response, parts, readJsonBody, sendJson, db) {
  const action = parts[0];
  const subAction = parts[1];

  if (action === 'status' && request.method === 'GET') {
    return sendJson(response, 200, await getGoogleStatus(db));
  }
  if (action === 'connect' && request.method === 'POST') {
    const authUrl = await createGoogleAuthorizationUrl(db);
    return sendJson(response, 200, { authUrl });
  }
  if (action === 'disconnect' && request.method === 'DELETE') {
    return sendJson(response, 200, await disconnectGoogle(db));
  }
  if (action === 'calendar' && subAction === 'events' && request.method === 'GET') {
    const query = new URL(request.url || '/', 'http://localhost').searchParams;
    const events = await listCalendarEvents(db, {
      timeMin: query.get('from') || undefined,
      timeMax: query.get('to') || undefined,
      maxResults: query.get('maxResults') || undefined,
    });
    return sendJson(response, 200, { events });
  }
  if (action === 'calendar' && subAction === 'events' && request.method === 'POST') {
    const event = await createCalendarEvent(db, await readJsonBody(request));
    return sendJson(response, 201, { event });
  }
  if (action === 'gmail' && subAction === 'drafts' && request.method === 'POST') {
    const draft = await createGmailDraft(db, await readJsonBody(request));
    return sendJson(response, 201, { draft });
  }
  if (action === 'gmail' && subAction === 'send' && request.method === 'POST') {
    const result = await sendGmailMessage(db, await readJsonBody(request));
    return sendJson(response, 200, result);
  }
  return sendJson(response, 405, { error: 'Google integration method or route not supported.' }, {
    Allow: 'GET, POST, DELETE',
  });
}

/** Handles the private PostgreSQL-backed API; returns false for unrelated paths. */
export async function handlePrivateApi(request, response, pathname, readJsonBody, sendJson) {
  if (!pathname.startsWith('/api/private/')) return false;
  if (!process.env.MINI_ALEXA_ACCESS_TOKEN || process.env.MINI_ALEXA_ACCESS_TOKEN.length < 32) {
    sendJson(response, 503, { error: 'Private data APIs are disabled. Configure a random MINI_ALEXA_ACCESS_TOKEN (at least 32 characters) on the server.' });
    return true;
  }
  if (!tokenMatches(request)) {
    sendJson(response, 401, { error: 'Access denied. Enter the private API token in the Productivity panel.' });
    return true;
  }
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(request.method || '')) {
    sendJson(response, 405, { error: 'Method not allowed.' }, { Allow: 'GET, POST, PATCH, DELETE' });
    return true;
  }

  try {
    const db = await ensureDatabase();
    const segments = pathname.split('/').filter(Boolean).slice(2);
    const resource = segments.shift();
    const handlers = {
      tasks: handleTasks,
      notes: handleNotes,
      reminders: handleReminders,
      memory: handleMemory,
      workflows: handleWorkflows,
      google: handleGoogle,
      notifications: handleNotifications,
    };
    const handler = handlers[resource];
    if (!handler) {
      sendJson(response, 404, { error: 'Private API route not found.' });
      return true;
    }
    await handler(request, response, segments, readJsonBody, sendJson, db);
  } catch (error) {
    console.error('Private API request failed:', error);
    sendJson(response, Number(error?.statusCode) || 500, {
      error: error instanceof Error ? error.message : 'Private API request failed.',
    });
  }
  return true;
}
