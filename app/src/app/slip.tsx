import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ApiError, type OddsChange } from '../api/types';
import { Button, Card, Empty, ErrorBox, Screen } from '../components/ui';
import { credits, odds, parseCredits, pickLabel } from '../lib/format';
import { potentialReturn } from '../lib/odds';
import { useSession } from '../state/session';
import { useSlip } from '../state/slip';
import { colors, radius, space } from '../theme';

const QUICK = [500, 1000, 2500, 5000];

export default function SlipScreen() {
  const { api, session, setUser } = useSession();
  const slip = useSlip();
  const queryClient = useQueryClient();
  const [stakeText, setStakeText] = useState('10');
  const [placedId, setPlacedId] = useState<number | null>(null);

  const stake = parseCredits(stakeText);
  const balance = session?.user.balance_cents ?? 0;
  const oddsChanged = slip.legs.some((l) => l.previousOdds !== undefined);
  const stakeError =
    stake === null ? 'Enter an amount like 10 or 2.50'
    : stake < 100 ? 'Minimum stake is 1.00'
    : stake > 50_000 ? 'Maximum stake is 500.00'
    : stake > balance ? 'Not enough credits'
    : null;

  const place = useMutation({
    mutationFn: () => api.placeBet(stake as number, slip.legs.map((l) => ({ event_id: l.event.id, pick: l.pick, odds: l.odds }))),
    onSuccess: async (bet) => {
      setPlacedId(bet.id);
      slip.clear();
      setUser(await api.me());
      await queryClient.invalidateQueries({ queryKey: ['bets'] });
      await queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'odds_changed') slip.applyOddsChanges(err.details as OddsChange[]);
      if (err instanceof ApiError && err.code === 'event_closed') {
        const id = (err.details as { event_id: number } | undefined)?.event_id;
        if (id) slip.remove(id);
        void queryClient.invalidateQueries({ queryKey: ['events'] });
      }
    },
  });

  if (placedId !== null) {
    return (
      <Screen>
        <Empty title="Bet placed ✓" text={`Bet #${placedId} is in My bets.`} />
        <Button label="View my bets" onPress={() => { router.dismiss(); router.navigate('/bets'); }} />
        <Button label="Back to matches" variant="secondary" onPress={() => router.dismiss()} />
      </Screen>
    );
  }

  if (!slip.legs.length) {
    return (
      <Screen>
        <Empty title="Your slip is empty" text="Tap the odds on a match to add a pick." />
        <Button label="Back to matches" variant="secondary" onPress={() => router.dismiss()} />
      </Screen>
    );
  }

  return (
    <Screen>
      {slip.legs.map((leg) => (
        <Card key={leg.event.id} style={leg.previousOdds !== undefined ? { borderColor: colors.live } : undefined}>
          <View style={s.legRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.pick}>{pickLabel(leg.pick, leg.event.home, leg.event.away)}</Text>
              <Text style={s.match} numberOfLines={1}>{leg.event.home} v {leg.event.away}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              {leg.previousOdds !== undefined ? <Text style={s.oldOdds}>{odds(leg.previousOdds)}</Text> : null}
              <Text style={s.legOdds}>{odds(leg.odds)}</Text>
            </View>
            <Pressable onPress={() => slip.remove(leg.event.id)} accessibilityRole="button" accessibilityLabel={`Remove ${leg.event.home} v ${leg.event.away}`} hitSlop={10}>
              <Text style={s.remove}>✕</Text>
            </Pressable>
          </View>
        </Card>
      ))}

      <Card>
        <Text style={s.label}>Stake (credits)</Text>
        <TextInput
          value={stakeText}
          onChangeText={setStakeText}
          keyboardType="decimal-pad"
          inputMode="decimal"
          style={[s.input, stakeError && { borderColor: colors.danger }]}
          accessibilityLabel="Stake"
          placeholder="10.00"
          placeholderTextColor={colors.muted}
        />
        <View style={s.quick}>
          {QUICK.map((q) => (
            <Pressable key={q} onPress={() => setStakeText(String(q / 100))} style={s.quickBtn} accessibilityRole="button">
              <Text style={s.quickText}>{q / 100}</Text>
            </Pressable>
          ))}
        </View>
        {stakeError ? <Text style={s.fieldError}>{stakeError}</Text> : null}
        <View style={s.summary}>
          <Text style={s.muted}>{slip.legs.length === 1 ? 'Single' : `${slip.legs.length}-fold accumulator`}</Text>
          <Text style={s.muted}>Total odds {odds(slip.totalOdds)}</Text>
        </View>
        <View style={s.summary}>
          <Text style={s.strong}>Potential return</Text>
          <Text style={[s.strong, { color: colors.accent }]}>{stake && !stakeError ? credits(potentialReturn(stake, slip.totalOdds)) : '—'}</Text>
        </View>
        <Text style={s.muted}>Balance {credits(balance)}</Text>
      </Card>

      {place.isError && !(place.error instanceof ApiError && place.error.code === 'odds_changed') ? (
        <ErrorBox message={place.error.message} />
      ) : null}

      {oddsChanged ? (
        <>
          <ErrorBox message="Odds have changed on your slip. Check the new odds before placing." />
          <Button label="Accept new odds" onPress={() => { slip.acceptChanges(); place.reset(); }} />
        </>
      ) : (
        <Button label={`Place bet${stake && !stakeError ? ` · ${credits(stake)}` : ''}`} onPress={() => place.mutate()} disabled={!!stakeError} loading={place.isPending} />
      )}
      <Button label="Clear slip" variant="secondary" onPress={() => slip.clear()} />
      <Text style={s.small}>Play credits only. This is a portfolio demo, not a gambling service.</Text>
    </Screen>
  );
}

const s = StyleSheet.create({
  legRow: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  pick: { color: colors.text, fontWeight: '700', fontSize: 16 },
  match: { color: colors.muted, fontSize: 12 },
  legOdds: { color: colors.text, fontWeight: '800', fontSize: 16, fontVariant: ['tabular-nums'] },
  oldOdds: { color: colors.muted, fontSize: 12, textDecorationLine: 'line-through' },
  remove: { color: colors.muted, fontSize: 16, paddingHorizontal: space(1) },
  label: { color: colors.muted, fontWeight: '600' },
  input: { backgroundColor: colors.bg, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: space(3), paddingVertical: space(3), fontSize: 18, fontWeight: '700' },
  quick: { flexDirection: 'row', gap: space(2) },
  quickBtn: { flex: 1, backgroundColor: colors.cardRaised, borderRadius: radius.sm, paddingVertical: space(2), alignItems: 'center', borderWidth: 1, borderColor: colors.border },
  quickText: { color: colors.text, fontWeight: '700' },
  fieldError: { color: colors.danger, fontSize: 13 },
  summary: { flexDirection: 'row', justifyContent: 'space-between' },
  muted: { color: colors.muted, fontSize: 13 },
  strong: { color: colors.text, fontWeight: '800', fontSize: 16 },
  small: { color: colors.muted, fontSize: 11, textAlign: 'center' },
});
