import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { MatchEvent, OddsChange, Pick } from '../api/types';
import { combineOdds } from '../lib/odds';

export interface SlipLeg {
  event: MatchEvent;
  pick: Pick;
  odds: number;
  /** Set when the server reported new odds; the player has to confirm before placing again. */
  previousOdds?: number;
}

interface SlipContext {
  legs: SlipLeg[];
  totalOdds: number;
  has(eventId: number, pick: Pick): boolean;
  toggle(event: MatchEvent, pick: Pick): void;
  remove(eventId: number): void;
  clear(): void;
  applyOddsChanges(changes: OddsChange[]): void;
  acceptChanges(): void;
}

export const MAX_LEGS = 10;
const Ctx = createContext<SlipContext | null>(null);

export function BetSlipProvider({ children }: { children: ReactNode }) {
  const [legs, setLegs] = useState<SlipLeg[]>([]);

  const value = useMemo<SlipContext>(() => {
    const totalOdds = legs.length ? combineOdds(legs.map((l) => l.odds)) : 0;
    return {
      legs,
      totalOdds,
      has: (eventId, pick) => legs.some((l) => l.event.id === eventId && l.pick === pick),
      toggle: (event, pick) =>
        setLegs((current) => {
          const same = current.find((l) => l.event.id === event.id);
          if (same?.pick === pick) return current.filter((l) => l.event.id !== event.id);
          const odds = event.odds[pick];
          if (odds === null) return current;
          const leg = { event, pick, odds };
          // One pick per match: choosing another outcome replaces the old one.
          if (same) return current.map((l) => (l.event.id === event.id ? leg : l));
          return current.length >= MAX_LEGS ? current : [...current, leg];
        }),
      remove: (eventId) => setLegs((current) => current.filter((l) => l.event.id !== eventId)),
      clear: () => setLegs([]),
      applyOddsChanges: (changes) =>
        setLegs((current) =>
          current.map((l) => {
            const change = changes.find((c) => c.event_id === l.event.id && c.pick === l.pick);
            return change ? { ...l, previousOdds: l.odds, odds: change.odds } : l;
          }),
        ),
      acceptChanges: () => setLegs((current) => current.map(({ previousOdds: _p, ...l }) => l)),
    };
  }, [legs]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSlip(): SlipContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSlip must be used inside BetSlipProvider');
  return ctx;
}
