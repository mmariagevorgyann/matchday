// Mirrors the Matchday API (api/app/schemas.py).

export type Sport = 'football' | 'basketball' | 'tennis';
export type Pick = 'home' | 'draw' | 'away';
export type EventStatus = 'scheduled' | 'live' | 'finished' | 'cancelled';
export type When = 'upcoming' | 'live' | 'results';

export interface User {
  id: number;
  email: string;
  name: string;
  role: 'player' | 'admin';
  balance_cents: number;
}

export interface Session {
  token: string;
  user: User;
}

export interface MatchEvent {
  id: number;
  sport: Sport;
  league: string;
  home: string;
  away: string;
  starts_at: string;
  status: EventStatus;
  bettable: boolean;
  odds: { home: number; draw: number | null; away: number };
  result: Pick | null;
  score: { home: number; away: number } | null;
}

export interface SportCount {
  sport: Sport;
  upcoming: number;
}

export interface SelectionInput {
  event_id: number;
  pick: Pick;
  odds: number;
}

export interface Selection {
  event_id: number;
  pick: Pick;
  odds: number;
  status: 'open' | 'won' | 'lost' | 'void';
  event: MatchEvent;
}

export interface Bet {
  id: number;
  type: 'single' | 'accumulator';
  stake_cents: number;
  total_odds: number;
  potential_return_cents: number;
  status: 'open' | 'won' | 'lost' | 'void';
  payout_cents: number;
  placed_at: string;
  settled_at: string | null;
  selections: Selection[];
}

export interface Transaction {
  id: number;
  kind: 'welcome' | 'stake' | 'payout' | 'refund' | 'top_up';
  amount_cents: number;
  balance_after_cents: number;
  bet_id: number | null;
  created_at: string;
}

export interface Page<T> {
  items: T[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface LeaderboardRow {
  rank: number;
  name: string;
  settled_bets: number;
  won_bets: number;
  profit_cents: number;
}

export interface OddsChange {
  event_id: number;
  pick: Pick;
  odds: number;
}

/** Everything the app needs from a backend. The HTTP client and the offline demo both implement it. */
export interface Api {
  readonly mode: 'live' | 'demo';
  login(email: string, password: string): Promise<Session>;
  register(email: string, name: string, password: string): Promise<Session>;
  me(): Promise<User>;
  sports(): Promise<SportCount[]>;
  events(query: { when: When; sport?: Sport }): Promise<MatchEvent[]>;
  placeBet(stakeCents: number, selections: SelectionInput[]): Promise<Bet>;
  bets(query: { status: 'all' | 'open' | 'settled'; page: number }): Promise<Page<Bet>>;
  transactions(page: number): Promise<Page<Transaction>>;
  topUp(): Promise<User>;
  leaderboard(): Promise<LeaderboardRow[]>;
}

/** The API's error body: { error, code, details }. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
