import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { MatchEvent, Pick } from '../api/types';
import { odds as fmtOdds, time } from '../lib/format';
import { useSlip } from '../state/slip';
import { colors, radius, space } from '../theme';
import { Badge, Card } from './ui';

const SPORT_ICON: Record<MatchEvent['sport'], string> = { football: '⚽', basketball: '🏀', tennis: '🎾' };

export function EventCard({ event }: { event: MatchEvent }) {
  const slip = useSlip();
  const picks: Pick[] = event.odds.draw === null ? ['home', 'away'] : ['home', 'draw', 'away'];
  const labels: Record<Pick, string> = { home: '1', draw: 'X', away: '2' };

  return (
    <Card>
      <View style={s.header}>
        <Text style={s.league} numberOfLines={1}>
          {SPORT_ICON[event.sport]} {event.league}
        </Text>
        {event.status === 'live' ? (
          <Badge label="Live" color={colors.live} />
        ) : event.status === 'cancelled' ? (
          <Badge label="Cancelled" color={colors.muted} />
        ) : event.status === 'finished' ? (
          <Text style={s.time}>FT</Text>
        ) : (
          <Text style={s.time}>{time(event.starts_at)}</Text>
        )}
      </View>

      <View style={s.teams}>
        <Team name={event.home} score={event.score?.home} winner={event.result === 'home'} />
        <Team name={event.away} score={event.score?.away} winner={event.result === 'away'} />
      </View>

      {event.status === 'finished' || event.status === 'cancelled' ? null : (
        <View style={s.oddsRow}>
          {picks.map((pick) => {
            const value = event.odds[pick] as number;
            const selected = slip.has(event.id, pick);
            return (
              <Pressable
                key={pick}
                disabled={!event.bettable}
                onPress={() => slip.toggle(event, pick)}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: !event.bettable }}
                accessibilityLabel={`${pick === 'draw' ? 'Draw' : pick === 'home' ? event.home : event.away} at ${fmtOdds(value)}`}
                style={({ pressed }) => [s.odds, selected && s.oddsSelected, !event.bettable && s.oddsOff, pressed && { opacity: 0.8 }]}
              >
                <Text style={[s.oddsLabel, selected && s.oddsTextSelected]}>{labels[pick]}</Text>
                <Text style={[s.oddsValue, selected && s.oddsTextSelected]}>{fmtOdds(value)}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {event.status === 'live' ? <Text style={s.note}>In play. Betting closed at kick-off.</Text> : null}
    </Card>
  );
}

function Team({ name, score, winner }: { name: string; score?: number; winner: boolean }) {
  return (
    <View style={s.team}>
      <Text style={[s.teamName, winner && s.winner]} numberOfLines={1}>
        {name}
      </Text>
      {score !== undefined ? <Text style={[s.score, winner && s.winner]}>{score}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space(2) },
  league: { color: colors.muted, fontSize: 12, fontWeight: '600', flexShrink: 1 },
  time: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  teams: { gap: space(1) },
  team: { flexDirection: 'row', justifyContent: 'space-between' },
  teamName: { color: colors.text, fontSize: 16, fontWeight: '600', flexShrink: 1 },
  score: { color: colors.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  winner: { color: colors.accent },
  oddsRow: { flexDirection: 'row', gap: space(2), marginTop: space(1) },
  odds: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.cardRaised, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space(3), paddingVertical: space(2.5), minHeight: 44 },
  oddsSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
  oddsOff: { opacity: 0.4 },
  oddsLabel: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  oddsValue: { color: colors.text, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  oddsTextSelected: { color: colors.accentText },
  note: { color: colors.live, fontSize: 12 },
});
