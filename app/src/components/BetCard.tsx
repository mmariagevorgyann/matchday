import { StyleSheet, Text, View } from 'react-native';
import type { Bet } from '../api/types';
import { credits, dayLabel, odds, pickLabel, time } from '../lib/format';
import { colors, space } from '../theme';
import { Badge, Card } from './ui';

const STATUS_COLOR: Record<Bet['status'], string> = { open: colors.info, won: colors.accent, lost: colors.danger, void: colors.muted };
const LEG_MARK = { open: '•', won: '✓', lost: '✕', void: '–' } as const;

export function BetCard({ bet }: { bet: Bet }) {
  return (
    <Card>
      <View style={s.header}>
        <Text style={s.type}>
          {bet.type === 'single' ? 'Single' : `${bet.selections.length}-fold accumulator`} @ {odds(bet.total_odds)}
        </Text>
        <Badge label={bet.status} color={STATUS_COLOR[bet.status]} />
      </View>
      {bet.selections.map((leg) => (
        <View key={leg.event_id} style={s.leg}>
          <Text style={[s.mark, { color: STATUS_COLOR[leg.status] }]}>{LEG_MARK[leg.status]}</Text>
          <View style={{ flex: 1 }}>
            <Text style={s.pick}>
              {pickLabel(leg.pick, leg.event.home, leg.event.away)} <Text style={s.legOdds}>{odds(leg.odds)}</Text>
            </Text>
            <Text style={s.match} numberOfLines={1}>
              {leg.event.home} v {leg.event.away}
              {leg.event.score ? `  ${leg.event.score.home}-${leg.event.score.away}` : ''}
              {leg.event.status === 'live' ? '  · Live' : ''}
            </Text>
          </View>
        </View>
      ))}
      <View style={s.footer}>
        <Text style={s.money}>Stake {credits(bet.stake_cents)}</Text>
        <Text style={[s.money, s.strong, bet.status === 'won' && { color: colors.accent }]}>
          {bet.status === 'open'
            ? `To return ${credits(bet.potential_return_cents)}`
            : bet.status === 'void'
              ? `Refunded ${credits(bet.payout_cents)}`
              : `Returned ${credits(bet.payout_cents)}`}
        </Text>
      </View>
      <Text style={s.placed}>
        Placed {dayLabel(bet.placed_at)} {time(bet.placed_at)}
      </Text>
    </Card>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space(2) },
  type: { color: colors.text, fontWeight: '700', fontSize: 15, flexShrink: 1 },
  leg: { flexDirection: 'row', gap: space(2), alignItems: 'flex-start' },
  mark: { width: 14, fontWeight: '900', fontSize: 14, marginTop: 1 },
  pick: { color: colors.text, fontWeight: '600' },
  legOdds: { color: colors.muted, fontWeight: '700' },
  match: { color: colors.muted, fontSize: 12 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space(2), marginTop: space(1) },
  money: { color: colors.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  strong: { color: colors.text, fontWeight: '700' },
  placed: { color: colors.muted, fontSize: 11 },
});
