const TOKEN_KEY = 'mini-alexa.private-token';

export function getPrivateApiToken(): string {
  try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

export function savePrivateApiToken(token: string): void {
  if (!token) throw new Error('Enter the private API token.');
  try { sessionStorage.setItem(TOKEN_KEY, token); }
  catch { throw new Error('This browser cannot store the private token for this session.'); }
}

export function clearPrivateApiToken(): void {
  try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage may be unavailable */ }
}

export async function privateApiRequest<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  const token = getPrivateApiToken();
  if (!token) throw new Error('Connect your private productivity storage first.');
  const response = await fetch(`/api/private/${path.replace(/^\/+/, '')}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || `Private API request failed (${response.status}).`);
  return payload;
}
