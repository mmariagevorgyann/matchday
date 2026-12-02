import { ApiError, type Api } from './types';

type Query = Record<string, string | number | undefined>;

function qs(query: Query): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') params.set(k, String(v));
  const s = params.toString();
  return s ? `?${s}` : '';
}

/** Client for a real Matchday server. `getToken` is read on every call so a new sign-in applies at once. */
export function createHttpApi(
  baseUrl: string,
  opts: { getToken: () => string | null; onUnauthorized?: () => void; fetchImpl?: typeof fetch },
): Api {
  const fetchImpl = opts.fetchImpl ?? fetch;

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const token = opts.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.', 'network_error');
    }
    const data = (await res.json().catch(() => undefined)) as
      | { error?: string; code?: string; details?: unknown }
      | undefined;
    if (!res.ok) {
      if (res.status === 401 && !path.startsWith('/auth/')) opts.onUnauthorized?.();
      throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.code ?? 'http_error', data?.details);
    }
    return data as T;
  }

  return {
    mode: 'live',
    login: (email, password) => request('POST', '/auth/login', { email, password }),
    register: (email, name, password) => request('POST', '/auth/register', { email, name, password }),
    me: () => request('GET', '/me'),
    sports: () => request('GET', '/sports'),
    events: (q) => request('GET', `/events${qs(q)}`),
    placeBet: (stake_cents, selections) => request('POST', '/bets', { stake_cents, selections }),
    bets: (q) => request('GET', `/bets${qs(q)}`),
    transactions: (page) => request('GET', `/wallet/transactions${qs({ page })}`),
    topUp: () => request('POST', '/wallet/top-up'),
    leaderboard: () => request('GET', '/leaderboard'),
  };
}
