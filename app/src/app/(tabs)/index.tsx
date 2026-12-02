import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { MatchEvent, Sport, When } from '../../api/types';
import { EventCard } from '../../components/EventCard';
import { Chip, Empty, ErrorBox, Loading, Screen, Title } from '../../components/ui';
import { credits, dayLabel, odds } from '../../lib/format';
import { useSession } from '../../state/session';
import { useSlip } from '../../state/slip';
import { colors, radius, space } from '../../theme';

const SPORTS: { key?: Sport; label: string }[] = [
  { label: 'All' },
  { key: 'football', label: 'Football' },
  { key: 'basketball', label: 'Basketball' },
  { key: 'tennis', label: 'Tennis' },
];
const WHEN: { key: When; label: string }[] = [
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'live', label: 'Live' },
  { key: 'results', label: 'Results' },
];

function groupByDay(events: MatchEvent[]): [string, MatchEvent[]][] {
  const groups = new Map<string, MatchEvent[]>();
  for (const e of events) {
    const key = dayLabel(e.starts_at);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.entries()];
}

export default function MatchesScreen() {
  const { api, session } = useSession();
  const slip = useSlip();
  const [sport, setSport] = useState<Sport | undefined>();
  const [when, setWhen] = useState<When>('upcoming');

  const events = useQuery({
    queryKey: ['events', when, sport],
    queryFn: () => api.events({ when, sport }),
    refetchInterval: when === 'live' ? 30_000 : false,
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Screen>
        <Title right={<Text style={s.balance}>{credits(session?.user.balance_cents ?? 0)} cr</Text>}>Matchday</Title>
        {api.mode === 'demo' ? (
          <Text style={s.demo}>Demo mode: play credits only, no real money. Data is stored in this browser.</Text>
        ) : null}
        <View style={s.row}>
          {WHEN.map((w) => (
            <Chip key={w.key} label={w.label} active={when === w.key} onPress={() => setWhen(w.key)} />
          ))}
        </View>
        <View style={s.row}>
          {SPORTS.map((x) => (
            <Chip key={x.label} label={x.label} active={sport === x.key} onPress={() => setSport(x.key)} />
          ))}
        </View>

        {events.isPending ? (
          <Loading />
        ) : events.isError ? (
          <ErrorBox message={events.error.message} onRetry={() => events.refetch()} />
        ) : events.data.length === 0 ? (
          <Empty
            title={when === 'live' ? 'Nothing in play right now' : 'No matches here'}
            text={when === 'live' ? 'Check Upcoming for the next kick-offs.' : 'Try another sport.'}
          />
        ) : (
          groupByDay(events.data).map(([day, list]) => (
            <View key={day} style={{ gap: space(3) }}>
              <Text style={s.day}>{day}</Text>
              {list.map((e) => (
                <EventCard key={e.id} event={e} />
              ))}
            </View>
          ))
        )}
        {slip.legs.length ? <View style={{ height: 72 }} /> : null}
      </Screen>

      {slip.legs.length ? (
        <Pressable style={s.slipBar} onPress={() => router.push('/slip')} accessibilityRole="button" accessibilityLabel="Open bet slip">
          <View style={s.count}>
            <Text style={s.countText}>{slip.legs.length}</Text>
          </View>
          <Text style={s.slipText}>{slip.legs.length === 1 ? 'Single' : `${slip.legs.length}-fold`} @ {odds(slip.totalOdds)}</Text>
          <Text style={s.slipCta}>Open slip ›</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  balance: { color: colors.accent, fontWeight: '800', fontSize: 15, fontVariant: ['tabular-nums'] },
  demo: { color: colors.muted, fontSize: 12, backgroundColor: colors.card, borderRadius: radius.sm, padding: space(2), borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) },
  day: { color: colors.muted, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: space(2) },
  slipBar: { position: 'absolute', left: space(4), right: space(4), bottom: space(4), maxWidth: 688, alignSelf: 'center', width: '92%', flexDirection: 'row', alignItems: 'center', gap: space(3), backgroundColor: colors.accent, borderRadius: radius.lg, paddingHorizontal: space(4), paddingVertical: space(3.5), shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 12, elevation: 8 },
  count: { backgroundColor: colors.accentText, borderRadius: 999, minWidth: 26, height: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  countText: { color: colors.accent, fontWeight: '900' },
  slipText: { flex: 1, color: colors.accentText, fontWeight: '800', fontSize: 16 },
  slipCta: { color: colors.accentText, fontWeight: '800' },
});
