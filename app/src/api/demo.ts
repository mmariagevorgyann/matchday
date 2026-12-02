// Offline version of the Matchday API that runs inside the app (used for the GitHub Pages demo).
// It follows the same rules as the Python server: odds checks, kick-off cut-off, balance checks,
// accumulator settlement and the wallet ledger. Matches finish on their own 2 hours after kick-off.

import { combineOdds, MAX_TOTAL_ODDS, potentialReturn, settlePayout, type LegStatus } from '../lib/odds';
import {
  ApiError,
  type Api,
  type Bet,
  type LeaderboardRow,
  type MatchEvent,
  type Page,
  type Pick,
  type SelectionInput,
  type Session,
  type Sport,
  type Transaction,
  type User,
} from './types';

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

interface UserRow extends User {
  password: string;
  last_top_up_at: number | null;
}
interface EventRow {
  id: number;
  sport: Sport;
  league: string;
  home: string;
  away: string;
  starts_at: number;
  status: 'scheduled' | 'finished' | 'cancelled';
  odds: { home: number; draw: number | null; away: number };
  result: Pick | null;
  score: { home: number; away: number } | null;
}
interface BetRow {
  id: number;
  user_id: number;
  stake_cents: number;
  total_odds: number;
  potential_return_cents: number;
  status: LegStatus;
  payout_cents: number;
  placed_at: number;
  settled_at: number | null;
  selections: { event_id: number; pick: Pick; odds: number; status: LegStatus }[];
}
interface TxRow extends Omit<Transaction, 'created_at'> {
  user_id: number;
  created_at: number;
}
interface State {
  version: 1;
  next: { user: number; event: number; bet: number; tx: number };
  users: UserRow[];
  events: EventRow[];
  bets: BetRow[];
  txs: TxRow[];
}

export const STORAGE_KEY = 'matchday-demo-v1';
export const DEMO_LOGIN = { email: 'fan@matchday.dev', password: 'demo1234' };
const WELCOME = 100_000;
const TOP_UP = 10_000;
const TOP_UP_BELOW = 1_000;
const HOUR = 3_600_000;
const MATCH_LENGTH = 2 * HOUR;
const PAGE_SIZE = 20;

const LEAGUES: { sport: Sport; league: string; teams: string[] }[] = [
  { sport: 'football', league: 'Premier Division', teams: ['Riverside FC', 'Northgate United', 'Harbour Town', 'Ashford Rovers', 'Kingsbridge City', 'Eastvale Athletic'] },
  { sport: 'football', league: 'Continental Cup', teams: ['Porto Azul', 'Real Montaña', 'Sporting Lusa', 'AC Vittoria', 'Dynamo Kurov', 'FC Nordheim'] },
  { sport: 'basketball', league: 'City Hoops League', teams: ['Bay Hawks', 'Metro Kings', 'Desert Suns', 'Lake Wolves', 'Summit Bears', 'Coast Pilots'] },
  { sport: 'tennis', league: 'Indoor Open', teams: ['L. Moreau', 'A. Petrov', 'S. Okafor', 'J. Lindqvist', 'M. Castillo', 'K. Tanaka'] },
];

/** Small seeded random generator so the demo looks the same on every first visit. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
    shuffle: <T>(items: readonly T[]): T[] => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j] as T, out[i] as T];
      }
      return out;
    },
  };
}

const toOdds = (p: number) => Math.max(101, Math.round(100 / (p * 1.06)));

function makeOdds(r: ReturnType<typeof rng>, sport: Sport): EventRow['odds'] {
  if (sport === 'football') {
    const ph = 0.25 + r.next() * 0.3;
    const pd = 0.22 + r.next() * 0.08;
    return { home: toOdds(ph), draw: toOdds(pd), away: toOdds(1 - ph - pd) };
  }
  const ph = 0.3 + r.next() * 0.4;
  return { home: toOdds(ph), draw: null, away: toOdds(1 - ph) };
}

/** The final score of a match comes from its id, so it is the same whenever it is worked out. */
function finalScore(e: EventRow): { home: number; away: number } {
  const r = rng(e.id * 7919);
  if (e.sport === 'football') return { home: r.int(0, 3), away: r.int(0, 3) };
  if (e.sport === 'basketball') {
    const home = r.int(88, 121);
    const away = r.int(88, 121);
    return home === away ? { home: home + 3, away } : { home, away };
  }
  return r.next() < 0.5 ? { home: 2, away: r.int(0, 1) } : { home: r.int(0, 1), away: 2 };
}

const iso = (ms: number) => new Date(ms).toISOString();

export function createDemoApi(opts: {
  store: KeyValueStore;
  now?: () => number;
  latencyMs?: number;
  getToken: () => string | null;
}): Api & { reset(): void } {
  const now = opts.now ?? (() => Date.now());
  const latency = opts.latencyMs ?? 250;

  // ---------- state ----------

  function load(): State {
    const raw = opts.store.get(STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as State;
        if (parsed.version === 1) return parsed;
      } catch {
        // fall through and start fresh
      }
    }
    const fresh = seed(now());
    save(fresh);
    return fresh;
  }

  function save(s: State) {
    opts.store.set(STORAGE_KEY, JSON.stringify(s));
  }

  function record(s: State, user: UserRow, kind: Transaction['kind'], amount: number, at: number, betId: number | null = null) {
    s.txs.push({ id: s.next.tx++, user_id: user.id, kind, amount_cents: amount, balance_after_cents: user.balance_cents, bet_id: betId, created_at: at });
  }

  function credit(s: State, user: UserRow, amount: number, kind: Transaction['kind'], at: number, betId: number | null = null) {
    user.balance_cents += amount;
    record(s, user, kind, amount, at, betId);
  }

  function addUser(s: State, email: string, name: string, password: string, at: number): UserRow {
    const user: UserRow = { id: s.next.user++, email: email.toLowerCase(), name, password, role: 'player', balance_cents: 0, last_top_up_at: null };
    s.users.push(user);
    credit(s, user, WELCOME, 'welcome', at);
    return user;
  }

  function statusOf(e: EventRow, at: number): MatchEvent['status'] {
    return e.status === 'scheduled' && e.starts_at <= at ? 'live' : e.status;
  }

  function settleEvent(s: State, e: EventRow, at: number) {
    const score = finalScore(e);
    e.status = 'finished';
    e.score = score;
    e.result = score.home > score.away ? 'home' : score.away > score.home ? 'away' : 'draw';
    for (const bet of s.bets) {
      if (bet.status !== 'open') continue;
      let touched = false;
      for (const leg of bet.selections) {
        if (leg.event_id === e.id && leg.status === 'open') {
          leg.status = leg.pick === e.result ? 'won' : 'lost';
          touched = true;
        }
      }
      if (!touched) continue;
      const [status, payout] = settlePayout(bet.stake_cents, bet.selections.map((l) => [l.status, l.odds]));
      if (status === 'open') continue;
      bet.status = status;
      bet.payout_cents = payout;
      bet.settled_at = at;
      const user = s.users.find((u) => u.id === bet.user_id);
      if (user && payout) credit(s, user, payout, status === 'void' ? 'refund' : 'payout', at, bet.id);
    }
  }

  /** Finish every match that kicked off more than 2 hours ago. */
  function tick(s: State, at: number): boolean {
    const due = s.events.filter((e) => e.status === 'scheduled' && e.starts_at + MATCH_LENGTH <= at).sort((a, b) => a.starts_at - b.starts_at);
    for (const e of due) settleEvent(s, e, e.starts_at + MATCH_LENGTH);
    return due.length > 0;
  }

  function placeBetIn(s: State, user: UserRow, stake: number, selections: SelectionInput[], at: number): BetRow {
    if (!Number.isInteger(stake) || stake < 100 || stake > 50_000) {
      throw new ApiError(422, 'Stake must be between 1.00 and 500.00', 'validation_error');
    }
    if (selections.length < 1 || selections.length > 10) {
      throw new ApiError(422, 'A bet needs 1 to 10 selections', 'validation_error');
    }
    const ids = selections.map((x) => x.event_id);
    if (new Set(ids).size !== ids.length) throw new ApiError(400, 'Each match can only be in a bet once', 'duplicate_event');
    const changed: { event_id: number; pick: Pick; odds: number }[] = [];
    for (const sel of selections) {
      const e = s.events.find((x) => x.id === sel.event_id);
      if (!e) throw new ApiError(404, `Match ${sel.event_id} not found`, 'event_not_found', { event_id: sel.event_id });
      if (statusOf(e, at) !== 'scheduled') {
        throw new ApiError(409, `Betting is closed for ${e.home} v ${e.away}`, 'event_closed', { event_id: e.id });
      }
      const current = e.odds[sel.pick];
      if (current === null) throw new ApiError(400, `${e.sport[0]?.toUpperCase()}${e.sport.slice(1)} matches cannot end in a draw`, 'invalid_pick');
      if (current !== sel.odds) changed.push({ event_id: e.id, pick: sel.pick, odds: current });
    }
    if (changed.length) throw new ApiError(409, 'Odds have changed. Check the new odds and try again.', 'odds_changed', changed);
    const total = combineOdds(selections.map((x) => x.odds));
    if (total > MAX_TOTAL_ODDS) throw new ApiError(400, 'Total odds cannot be more than 1000.00', 'odds_too_high');
    if (user.balance_cents < stake) throw new ApiError(400, 'Not enough credits for this stake', 'insufficient_balance');

    user.balance_cents -= stake;
    const bet: BetRow = {
      id: s.next.bet++,
      user_id: user.id,
      stake_cents: stake,
      total_odds: total,
      potential_return_cents: potentialReturn(stake, total),
      status: 'open',
      payout_cents: 0,
      placed_at: at,
      settled_at: null,
      selections: selections.map((x) => ({ event_id: x.event_id, pick: x.pick, odds: x.odds, status: 'open' })),
    };
    s.bets.push(bet);
    record(s, user, 'stake', -stake, at, bet.id);
    return bet;
  }

  // ---------- seed ----------

  function seed(at: number): State {
    const r = rng(42);
    const s: State = { version: 1, next: { user: 1, event: 1, bet: 1, tx: 1 }, users: [], events: [], bets: [], txs: [] };
    const fan = addUser(s, DEMO_LOGIN.email, 'Demo Fan', DEMO_LOGIN.password, at - 10 * 24 * HOUR);
    const rivals = ['Ani', 'Lucas', 'Priya', 'Tomasz'].map((n) => addUser(s, `${n.toLowerCase()}@matchday.dev`, n, DEMO_LOGIN.password, at - 10 * 24 * HOUR));
    const hourStart = at - (at % HOUR);

    const fixtures = (startFor: (i: number) => number, skipTennis = false) =>
      LEAGUES.filter((l) => !(skipTennis && l.sport === 'tennis')).flatMap((l, li) => {
        const t = r.shuffle(l.teams);
        return [0, 2, 4].map((i, k): EventRow => ({
          id: s.next.event++,
          sport: l.sport,
          league: l.league,
          home: t[i] as string,
          away: t[i + 1] as string,
          starts_at: startFor(li * 3 + k),
          status: 'scheduled',
          odds: makeOdds(r, l.sport),
          result: null,
          score: null,
        }));
      });

    const past: EventRow[] = [];
    for (const day of [3, 2, 1]) past.push(...fixtures(() => hourStart - day * 24 * HOUR + r.pick([0, 2, 4]) * HOUR));
    const live: EventRow[] = [
      { id: s.next.event++, sport: 'football', league: 'Premier Division', home: 'Westbrook Albion', away: 'Millford Town', starts_at: at - 35 * 60_000, status: 'scheduled', odds: makeOdds(r, 'football'), result: null, score: null },
      { id: s.next.event++, sport: 'basketball', league: 'City Hoops League', home: 'Harbor Comets', away: 'River Storm', starts_at: at - 20 * 60_000, status: 'scheduled', odds: makeOdds(r, 'basketball'), result: null, score: null },
    ];
    const upcoming: EventRow[] = [];
    for (let day = 0; day < 6; day++) {
      upcoming.push(...fixtures(() => hourStart + (3 + day * 24 + r.pick([0, 2, 5, 7])) * HOUR + r.pick([0, 30]) * 60_000, day % 2 === 1));
    }
    s.events.push(...past, ...live, ...upcoming);

    const pickFor = (e: EventRow): Pick => r.pick(e.odds.draw ? (['home', 'draw', 'away'] as const) : (['home', 'away'] as const));
    const bet = (u: UserRow, evs: EventRow[], stake: number, when: number) =>
      placeBetIn(s, u, stake, evs.map((e) => { const p = pickFor(e); return { event_id: e.id, pick: p, odds: e.odds[p] as number }; }), when);

    const players = [fan, ...rivals];
    for (const e of past) {
      for (const u of r.shuffle(players).slice(0, 2)) bet(u, [e], r.pick([500, 1000, 2000, 2500, 5000]), e.starts_at - 2 * HOUR);
    }
    for (let i = 0; i + 3 <= past.length; i += 6) {
      const group = past.slice(i, i + 3);
      bet(fan, group, 1000, Math.min(...group.map((e) => e.starts_at)) - 3 * HOUR);
    }
    tick(s, at);
    const [l0] = live;
    const [u0, u1, , u3] = upcoming;
    if (l0) placeBetIn(s, fan, 1500, [{ event_id: l0.id, pick: 'home', odds: l0.odds.home }], at - HOUR);
    if (u0 && u1) bet(fan, [u0, u1], 2000, at - 10 * 60_000);
    if (u3) bet(fan, [u3], 1000, at - 5 * 60_000);
    return s;
  }

  // ---------- views ----------

  const eventOut = (e: EventRow, at: number): MatchEvent => {
    const status = statusOf(e, at);
    return { id: e.id, sport: e.sport, league: e.league, home: e.home, away: e.away, starts_at: iso(e.starts_at), status, bettable: status === 'scheduled', odds: { ...e.odds }, result: e.result, score: e.score };
  };

  const betOut = (s: State, b: BetRow, at: number): Bet => ({
    id: b.id,
    type: b.selections.length === 1 ? 'single' : 'accumulator',
    stake_cents: b.stake_cents,
    total_odds: b.total_odds,
    potential_return_cents: b.potential_return_cents,
    status: b.status,
    payout_cents: b.payout_cents,
    placed_at: iso(b.placed_at),
    settled_at: b.settled_at === null ? null : iso(b.settled_at),
    selections: b.selections.map((l) => ({ ...l, event: eventOut(s.events.find((e) => e.id === l.event_id) as EventRow, at) })),
  });

  const userOut = (u: UserRow): User => ({ id: u.id, email: u.email, name: u.name, role: u.role, balance_cents: u.balance_cents });

  function paginate<T>(items: T[], page: number): Page<T> {
    const total = items.length;
    return { items: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), page, page_size: PAGE_SIZE, total, total_pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
  }

  // ---------- request wrapper ----------

  /** Run one "request": load state, settle finished matches, do the work, save if anything changed. */
  async function run<T>(fn: (s: State, at: number) => T, opts2: { write?: boolean } = {}): Promise<T> {
    if (latency) await new Promise((res) => setTimeout(res, latency));
    const s = load();
    const at = now();
    const ticked = tick(s, at);
    const out = fn(s, at);
    if (ticked || opts2.write) save(s);
    return structuredClone(out);
  }

  function currentUser(s: State): UserRow {
    const token = opts.getToken();
    const id = token?.startsWith('demo:') ? Number(token.slice(5)) : NaN;
    const user = s.users.find((u) => u.id === id);
    if (!user) throw new ApiError(401, 'Sign in to continue', 'unauthorized');
    return user;
  }

  const session = (u: UserRow): Session => ({ token: `demo:${u.id}`, user: userOut(u) });

  return {
    mode: 'demo',
    reset: () => opts.store.remove(STORAGE_KEY),

    login: (email, password) =>
      run((s) => {
        const u = s.users.find((x) => x.email === email.trim().toLowerCase());
        if (!u || u.password !== password) throw new ApiError(401, 'Wrong email or password', 'invalid_credentials');
        return session(u);
      }),

    register: (email, name, password) =>
      run((s, at) => {
        const clean = email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new ApiError(422, 'Enter a valid email address', 'validation_error', [{ field: 'email', message: 'Enter a valid email address' }]);
        if (name.trim().length < 2) throw new ApiError(422, 'Name must be at least 2 characters', 'validation_error', [{ field: 'name', message: 'Name must be at least 2 characters' }]);
        if (password.length < 8) throw new ApiError(422, 'Password must be at least 8 characters', 'validation_error', [{ field: 'password', message: 'Password must be at least 8 characters' }]);
        if (s.users.some((u) => u.email === clean)) throw new ApiError(409, 'An account with this email already exists', 'email_taken');
        return session(addUser(s, clean, name.trim(), password, at));
      }, { write: true }),

    me: () => run((s) => userOut(currentUser(s))),

    sports: () =>
      run((s, at) => {
        const counts = new Map<Sport, number>();
        for (const e of s.events) if (statusOf(e, at) === 'scheduled') counts.set(e.sport, (counts.get(e.sport) ?? 0) + 1);
        return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([sport, upcoming]) => ({ sport, upcoming }));
      }),

    events: ({ when, sport }) =>
      run((s, at) => {
        const wanted = when === 'upcoming' ? ['scheduled'] : when === 'live' ? ['live'] : ['finished', 'cancelled'];
        const list = s.events.filter((e) => (!sport || e.sport === sport) && wanted.includes(statusOf(e, at)));
        list.sort((a, b) => (when === 'results' ? b.starts_at - a.starts_at : a.starts_at - b.starts_at) || a.id - b.id);
        return list.slice(0, 50).map((e) => eventOut(e, at));
      }),

    placeBet: (stake, selections) =>
      run((s, at) => betOut(s, placeBetIn(s, currentUser(s), stake, selections, at), at), { write: true }),

    bets: ({ status, page }) =>
      run((s, at) => {
        const user = currentUser(s);
        const mine = s.bets
          .filter((b) => b.user_id === user.id && (status === 'all' || (status === 'open') === (b.status === 'open')))
          .sort((a, b) => b.placed_at - a.placed_at || b.id - a.id);
        const p = paginate(mine, page);
        return { ...p, items: p.items.map((b) => betOut(s, b, at)) };
      }),

    transactions: (page) =>
      run((s) => {
        const user = currentUser(s);
        const mine = s.txs.filter((t) => t.user_id === user.id).sort((a, b) => b.created_at - a.created_at || b.id - a.id);
        const p = paginate(mine, page);
        return { ...p, items: p.items.map(({ user_id: _u, ...t }) => ({ ...t, created_at: iso(t.created_at) })) };
      }),

    topUp: () =>
      run((s, at) => {
        const user = currentUser(s);
        if (user.balance_cents >= TOP_UP_BELOW) throw new ApiError(409, 'Top-ups are only available when your balance is under 10.00', 'top_up_not_needed');
        if (user.last_top_up_at !== null && at - user.last_top_up_at < 24 * HOUR) {
          throw new ApiError(429, 'You can top up once every 24 hours', 'top_up_cooldown', { retry_at: iso(user.last_top_up_at + 24 * HOUR) });
        }
        user.last_top_up_at = at;
        credit(s, user, TOP_UP, 'top_up', at);
        return userOut(user);
      }, { write: true }),

    leaderboard: () =>
      run((s) => {
        const rows = s.users
          .map((u) => {
            const settled = s.bets.filter((b) => b.user_id === u.id && b.status !== 'open');
            return {
              id: u.id,
              name: u.name,
              settled_bets: settled.length,
              won_bets: settled.filter((b) => b.status === 'won').length,
              profit_cents: settled.reduce((sum, b) => sum + b.payout_cents - b.stake_cents, 0),
            };
          })
          .filter((r) => r.settled_bets > 0)
          .sort((a, b) => b.profit_cents - a.profit_cents || a.id - b.id)
          .slice(0, 10);
        return rows.map(({ id: _id, ...r }, i): LeaderboardRow => ({ rank: i + 1, ...r }));
      }),
  };
}
