import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { google } from 'googleapis';
import { ensureDatabase } from './database.mjs';

const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.send',
];

function configuration() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, OAUTH_TOKEN_ENCRYPTION_KEY } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REDIRECT_URI) {
    const error = new Error('Google Workspace is not configured. Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI.');
    error.statusCode = 503;
    throw error;
  }
  const key = Buffer.from(OAUTH_TOKEN_ENCRYPTION_KEY || '', 'base64');
  if (key.length !== 32) {
    const error = new Error('OAUTH_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
    error.statusCode = 503;
    throw error;
  }
  return { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET, redirectUri: GOOGLE_REDIRECT_URI, key };
}

function oauthClient() {
  const config = configuration();
  return new google.auth.OAuth2(config.clientId, config.clientSecret, config.redirectUri);
}

function encryptTokens(tokens) {
  const { key } = configuration();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString('base64url')).join('.');
}

function decryptTokens(value) {
  const { key } = configuration();
  const [ivText, tagText, encryptedText] = String(value || '').split('.');
  if (!ivText || !tagText || !encryptedText) throw new Error('Stored Google credentials are corrupted.');
  const iv = Buffer.from(ivText, 'base64url');
  const tag = Buffer.from(tagText, 'base64url');
  const ciphertext = Buffer.from(encryptedText, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
}

function bad(message, status = 400) {
  const error = new Error(message);
  error.statusCode = status;
  return error;
}

function cleanText(value, max, field, required = true) {
  if (typeof value !== 'string') throw bad(`${field} must be text.`);
  const result = value.trim().slice(0, max);
  if (required && !result) throw bad(`${field} is required.`);
  return result;
}

function validDate(value, field) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw bad(`${field} must be a valid date/time.`);
  return date.toISOString();
}

async function getGoogleClient(db) {
  const result = await db.query(
    "SELECT email, encrypted_tokens FROM google_integrations WHERE provider = 'google' LIMIT 1",
  );
  if (!result.rowCount) throw bad('Connect your Google account in the Productivity Hub first.', 409);
  const oauth = oauthClient();
  oauth.setCredentials(decryptTokens(result.rows[0].encrypted_tokens));
  oauth.on('tokens', (tokens) => {
    const current = oauth.credentials || {};
    const merged = { ...current, ...tokens };
    void db.query(
      "UPDATE google_integrations SET encrypted_tokens = $1, updated_at = NOW() WHERE provider = 'google'",
      [encryptTokens(merged)],
    ).catch((error) => console.error('Could not persist refreshed Google token:', error));
  });
  return { oauth, email: result.rows[0].email };
}

export async function createGoogleAuthorizationUrl(db) {
  const oauth = oauthClient();
  const state = randomBytes(32).toString('base64url');
  const stateHash = createHash('sha256').update(state).digest('hex');
  await db.query('DELETE FROM google_oauth_states WHERE expires_at < NOW() OR used_at IS NOT NULL');
  await db.query(
    'INSERT INTO google_oauth_states (state_hash, expires_at) VALUES ($1, NOW() + INTERVAL \'10 minutes\')',
    [stateHash],
  );
  return oauth.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope: GOOGLE_SCOPES,
    state,
  });
}

export async function handleGoogleOAuthCallback(request, response) {
  const url = new URL(request.url || '/', 'http://localhost');
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (url.searchParams.has('error') || !code || !state || state.length > 256) {
    response.writeHead(302, { Location: '/?google=cancelled', 'Cache-Control': 'no-store' });
    return response.end();
  }

  try {
    const db = await ensureDatabase();
    const stateHash = createHash('sha256').update(state).digest('hex');
    const reserved = await db.query(
      'UPDATE google_oauth_states SET used_at = NOW() WHERE state_hash = $1 AND used_at IS NULL AND expires_at > NOW() RETURNING state_hash',
      [stateHash],
    );
    if (!reserved.rowCount) throw bad('Google authorization state is invalid or expired.', 403);

    const oauth = oauthClient();
    const tokenResponse = await oauth.getToken(code);
    const previous = await db.query(
      "SELECT encrypted_tokens FROM google_integrations WHERE provider = 'google' LIMIT 1",
    );
    const previousTokens = previous.rowCount ? decryptTokens(previous.rows[0].encrypted_tokens) : {};
    const tokens = { ...previousTokens, ...tokenResponse.tokens };
    if (!tokens.refresh_token) throw bad('Google did not return a refresh token. Disconnect and reconnect with consent to grant offline access.', 400);
    oauth.setCredentials(tokens);
    const profile = await google.oauth2({ version: 'v2', auth: oauth }).userinfo.get();
    const email = String(profile.data.email || '').slice(0, 320);
    if (!email) throw bad('Google did not return an account email address.', 400);

    await db.query(
      `INSERT INTO google_integrations (id, provider, email, encrypted_tokens, scopes)
       VALUES ($1, 'google', $2, $3, $4)
       ON CONFLICT (provider) DO UPDATE SET email = EXCLUDED.email, encrypted_tokens = EXCLUDED.encrypted_tokens,
       scopes = EXCLUDED.scopes, updated_at = NOW()`,
      [randomUUID(), email, encryptTokens(tokens), String(tokens.scope || '').split(' ').filter(Boolean)],
    );
    response.writeHead(302, { Location: '/?google=connected', 'Cache-Control': 'no-store' });
    return response.end();
  } catch (error) {
    console.error('Google OAuth callback failed:', error);
    response.writeHead(302, { Location: '/?google=error', 'Cache-Control': 'no-store' });
    return response.end();
  }
}

export async function getGoogleStatus(db) {
  const result = await db.query(
    "SELECT email, scopes, connected_at FROM google_integrations WHERE provider = 'google' LIMIT 1",
  );
  if (!result.rowCount) return { connected: false, configured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI && process.env.OAUTH_TOKEN_ENCRYPTION_KEY) };
  return { connected: true, configured: true, email: result.rows[0].email, scopes: result.rows[0].scopes, connectedAt: result.rows[0].connected_at };
}

export async function listCalendarEvents(db, input = {}) {
  const { oauth } = await getGoogleClient(db);
  const timeMin = input.timeMin ? validDate(input.timeMin, 'Start date') : new Date().toISOString();
  const timeMax = input.timeMax ? validDate(input.timeMax, 'End date') : new Date(Date.now() + 30 * 86_400_000).toISOString();
  const maxResults = Math.max(1, Math.min(50, Number(input.maxResults) || 20));
  const calendar = google.calendar({ version: 'v3', auth: oauth });
  const result = await calendar.events.list({
    calendarId: 'primary',
    timeMin,
    timeMax,
    maxResults,
    singleEvents: true,
    orderBy: 'startTime',
  });
  return (result.data.items || []).map((event) => ({
    id: event.id,
    summary: event.summary || '(No title)',
    description: event.description || '',
    start: event.start?.dateTime || event.start?.date || null,
    end: event.end?.dateTime || event.end?.date || null,
    htmlLink: event.htmlLink || null,
  }));
}

export async function createCalendarEvent(db, input = {}) {
  const summary = cleanText(input.summary, 180, 'Event title');
  const description = cleanText(input.description || '', 3000, 'Description', false);
  const start = validDate(input.start, 'Start time');
  const end = validDate(input.end, 'End time');
  if (new Date(end) <= new Date(start)) throw bad('The event end must be after the start.');
  const { oauth } = await getGoogleClient(db);
  const calendar = google.calendar({ version: 'v3', auth: oauth });
  const result = await calendar.events.insert({
    calendarId: 'primary',
    requestBody: { summary, description, start: { dateTime: start }, end: { dateTime: end } },
  });
  return { id: result.data.id, summary: result.data.summary, start: result.data.start?.dateTime, end: result.data.end?.dateTime, htmlLink: result.data.htmlLink };
}

export async function createGmailDraft(db, input = {}) {
  const to = cleanText(input.to, 320, 'Recipient email');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw bad('Recipient email is invalid.');
  const subject = cleanText(input.subject, 240, 'Email subject');
  const body = cleanText(input.body, 10_000, 'Email body');
  const raw = [
    `To: ${to}`,
    `Subject: ${subject.replace(/[\r\n]/g, ' ')}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    body,
  ].join('\r\n');
  const { oauth } = await getGoogleClient(db);
  const gmail = google.gmail({ version: 'v1', auth: oauth });
  const result = await gmail.users.drafts.create({
    userId: 'me',
    requestBody: { message: { raw: Buffer.from(raw, 'utf8').toString('base64url') } },
  });
  return { id: result.data.id, messageId: result.data.message?.id, to, subject };
}

export async function sendGmailMessage(db, input = {}) {
  if (input.confirmed !== true) throw bad('Explicit confirmation is required before sending email.', 403);
  const draftId = cleanText(input.draftId, 256, 'Draft ID');
  const { oauth } = await getGoogleClient(db);
  const gmail = google.gmail({ version: 'v1', auth: oauth });
  const result = await gmail.users.drafts.send({ userId: 'me', requestBody: { id: draftId } });
  return { id: result.data.id, threadId: result.data.threadId, sent: true };
}

export async function disconnectGoogle(db) {
  const result = await db.query(
    "SELECT encrypted_tokens FROM google_integrations WHERE provider = 'google' LIMIT 1",
  );
  if (result.rowCount) {
    try {
      const tokens = decryptTokens(result.rows[0].encrypted_tokens);
      if (tokens.refresh_token) await oauthClient().revokeToken(tokens.refresh_token);
    } catch (error) {
      console.warn('Google token revocation failed; local credentials will still be deleted.', error);
    }
  }
  await db.query("DELETE FROM google_integrations WHERE provider = 'google'");
  return { disconnected: true };
}
