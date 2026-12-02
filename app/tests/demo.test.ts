import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoApi, DEMO_LOGIN, STORAGE_KEY, type KeyValueStore } from '../src/api/demo';
import { ApiError, type MatchEvent } from '../src/api/types';

const HOUR = 3_600_000;

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v), remove: (k) => void data.delete(k) };
}

async function rejects(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error('expected the call to fail');
}

describe('demo api', () => {
  let store: ReturnType<typeof memoryStore>;
  let clock: number;
  let token: string | null;
  let api: ReturnType<typeof createDemoApi>;

  beforeEach(async () => {
    store = memoryStore();
    clock = Date.UTC(2026, 11, 2, 12, 0);
    token = null;
    api = createDemoApi({ store, now: () => clock, latencyMs: 0, getToken: () => token });
    token = (await api.login(DEMO_LOGIN.email, DEMO_LOGIN.password)).token;
  });

  const firstUpcoming = async (sport?: MatchEvent['sport']) => {
    const [e] = await api.events({ when: 'upcoming', sport });
    if (!e) throw new Error('no upcoming match');
    return e;
  };

  it('seeds a believable account whose balance matches its ledger', async () => {
    const me = await api.me();
    const ledger = await api.transactions(1);
    const all = [...ledger.items];
    for (let p = 2; p <= ledger.total_pages; p++) all.push(...(await api.transactions(p)).items);
    expect(all.reduce((sum, t) => sum + t.amount_cents, 0)).toBe(me.balance_cents);
    expect(all[0]?.balance_after_cents).toBe(me.balance_cents);
    expect((await api.events({ when: 'live' })).length).toBe(2);
    expect((await api.bets({ status: 'open', page: 1 })).total).toBe(3);
    expect((await api.bets({ status: 'settled', page: 1 })).total).toBeGreaterThan(5);
    expect((await api.leaderboard()).length).toBeGreaterThan(1);
  });

  it('rejects a wrong password and requests without a session', async () => {
    expect((await rejects(api.login(DEMO_LOGIN.email, 'nope'))).code).toBe('invalid_credentials');
    token = null;
    expect((await rejects(api.me())).status).toBe(401);
  });

  it('places a bet, takes the stake and records it', async () => {
    const before = (await api.me()).balance_cents;
    const e = await firstUpcoming();
    const bet = await api.placeBet(1000, [{ event_id: e.id, pick: 'home', odds: e.odds.home }]);
    expect(bet.type).toBe('single');
    expect(bet.potential_return_cents).toBe(Math.floor((1000 * e.odds.home) / 100));
    expect((await api.me()).balance_cents).toBe(before - 1000);
    const [last] = (await api.transactions(1)).items;
    expect(last).toMatchObject({ kind: 'stake', amount_cents: -1000, bet_id: bet.id });
  });

  it('refuses changed odds, closed matches, duplicate legs and draws in tennis', async () => {
    const e = await firstUpcoming('football');
    const changed = await rejects(api.placeBet(1000, [{ event_id: e.id, pick: 'home', odds: e.odds.home + 5 }]));
    expect(changed.code).toBe('odds_changed');
    expect(changed.details).toEqual([{ event_id: e.id, pick: 'home', odds: e.odds.home }]);

    const [live] = await api.events({ when: 'live' });
    expect((await rejects(api.placeBet(1000, [{ event_id: live!.id, pick: 'home', odds: live!.odds.home }]))).code).toBe('event_closed');

    const leg = { event_id: e.id, pick: 'home' as const, odds: e.odds.home };
    expect((await rejects(api.placeBet(1000, [leg, leg]))).code).toBe('duplicate_event');

    const t = await firstUpcoming('tennis');
    expect((await rejects(api.placeBet(1000, [{ event_id: t.id, pick: 'draw', odds: 300 }]))).code).toBe('invalid_pick');
    expect((await rejects(api.placeBet(50, [leg]))).status).toBe(422);
  });

  it('settles bets once the match has finished', async () => {
    const e = await firstUpcoming('basketball');
    const bet = await api.placeBet(2000, [{ event_id: e.id, pick: 'home', odds: e.odds.home }]);
    clock = Date.parse(e.starts_at) + 2 * HOUR + 1;
    const settled = (await api.bets({ status: 'settled', page: 1 })).items.find((b) => b.id === bet.id)!;
    const won = settled.selections[0]!.event.result === 'home';
    expect(settled.status).toBe(won ? 'won' : 'lost');
    expect(settled.payout_cents).toBe(won ? bet.potential_return_cents : 0);
  });

  it('keeps state between reloads and can be reset', async () => {
    const e = await firstUpcoming();
    await api.placeBet(1000, [{ event_id: e.id, pick: 'away', odds: e.odds.away }]);
    const again = createDemoApi({ store, now: () => clock, latencyMs: 0, getToken: () => token });
    expect((await again.bets({ status: 'open', page: 1 })).total).toBe(4);
    again.reset();
    expect(store.data.has(STORAGE_KEY)).toBe(false);
  });

  it('tops up only when the balance is low', async () => {
    expect((await rejects(api.topUp())).code).toBe('top_up_not_needed');
    const reg = await api.register('new@example.com', 'New Player', 'password123');
    token = reg.token;
    const e = await firstUpcoming();
    await api.placeBet(50_000, [{ event_id: e.id, pick: 'home', odds: e.odds.home }]);
    await api.placeBet(49_500, [{ event_id: e.id, pick: 'away', odds: e.odds.away }]);
    expect((await api.topUp()).balance_cents).toBe(10_500);
    await api.placeBet(10_000, [{ event_id: e.id, pick: 'away', odds: e.odds.away }]);
    expect((await rejects(api.topUp())).code).toBe('top_up_cooldown');
  });
});
