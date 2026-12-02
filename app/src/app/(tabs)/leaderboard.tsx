import { useQuery } from '@tanstack/react-query';
import { StyleSheet, Text, View } from 'react-native';
import { Card, Empty, ErrorBox, Loading, Screen, Title } from '../../components/ui';
import { credits } from '../../lib/format';
import { useSession } from '../../state/session';
import { colors, space } from '../../theme';

export default function LeaderboardScreen() {
  const { api, session } = useSession();
  const board = useQuery({ queryKey: ['leaderboard'], queryFn: () => api.leaderboard() });

  return (
    <Screen>
      <Title>Leaderboard</Title>
      <Text style={s.sub}>Profit from settled bets (returns minus stakes).</Text>
      {board.isPending ? (
        <Loading />
      ) : board.isError ? (
        <ErrorBox message={board.error.message} onRetry={() => board.refetch()} />
      ) : board.data.length === 0 ? (
        <Empty title="No settled bets yet" />
      ) : (
        <Card style={{ padding: 0, gap: 0 }}>
          {board.data.map((row, i) => {
            const me = row.name === session?.user.name;
            return (
              <View key={row.rank} style={[s.row, i > 0 && s.divider, me && s.me]}>
                <Text style={[s.rank, row.rank <= 3 && { color: colors.live }]}>{row.rank}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{row.name}{me ? ' (you)' : ''}</Text>
                  <Text style={s.meta}>{row.won_bets} won of {row.settled_bets}</Text>
                </View>
                <Text style={[s.profit, { color: row.profit_cents >= 0 ? colors.accent : colors.danger }]}>
                  {row.profit_cents >= 0 ? '+' : ''}{credits(row.profit_cents)}
                </Text>
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  sub: { color: colors.muted, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(3), padding: space(4) },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  me: { backgroundColor: colors.cardRaised },
  rank: { color: colors.muted, fontWeight: '900', width: 22, fontSize: 16 },
  name: { color: colors.text, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 12 },
  profit: { fontWeight: '800', fontVariant: ['tabular-nums'] },
});
