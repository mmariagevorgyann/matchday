import { describe, expect, it, vi } from 'vitest';
import { createHttpApi } from '../src/api/http';
import { ApiError } from '../src/api/types';

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
}

describe('http api', () => {
  it('sends the token and JSON body', async () => {
    const fetchImpl = fakeFetch(201, { id: 1 });
    const api = createHttpApi('http://api.test', { getToken: () => 'abc', fetchImpl });
    await api.placeBet(1000, [{ event_id: 3, pick: 'home', odds: 185 }]);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('http://api.test/bets');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer abc');
    expect(JSON.parse(String(init?.body))).toEqual({ stake_cents: 1000, selections: [{ event_id: 3, pick: 'home', odds: 185 }] });
  });

  it('builds query strings and skips empty values', async () => {
    const fetchImpl = fakeFetch(200, []);
    const api = createHttpApi('http://api.test', { getToken: () => null, fetchImpl });
    await api.events({ when: 'live', sport: undefined });
    expect(fetchImpl.mock.calls[0]![0]).toBe('http://api.test/events?when=live');
  });

  it('turns error bodies into ApiError and signs out on 401', async () => {
    const onUnauthorized = vi.fn();
    const api = createHttpApi('http://api.test', {
      getToken: () => 'old',
      onUnauthorized,
      fetchImpl: fakeFetch(409, { error: 'Odds have changed', code: 'odds_changed', details: [{ event_id: 1, pick: 'home', odds: 190 }] }),
    });
    const err = await api.placeBet(100, []).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'odds_changed', message: 'Odds have changed' });

    const expired = createHttpApi('http://api.test', { getToken: () => 'old', onUnauthorized, fetchImpl: fakeFetch(401, { error: 'expired', code: 'unauthorized' }) });
    await expired.me().catch(() => undefined);
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it('reports a network failure clearly', async () => {
    const api = createHttpApi('http://api.test', { getToken: () => null, fetchImpl: vi.fn(async () => { throw new TypeError('fetch failed'); }) });
    await expect(api.sports()).rejects.toMatchObject({ code: 'network_error', status: 0 });
  });
});
