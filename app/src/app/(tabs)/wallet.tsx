import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { StyleSheet, Text, View } from 'react-native';
import type { Transaction } from '../../api/types';
import { Button, Card, ErrorBox, Loading, Screen, Title } from '../../components/ui';
import { credits, dayLabel, time } from '../../lib/format';
import { useSession } from '../../state/session';
import { colors, space } from '../../theme';

const KIND: Record<Transaction['kind'], string> = {
  welcome: 'Welcome credits',
  stake: 'Stake',
  payout: 'Winnings',
  refund: 'Refund (void)',
  top_up: 'Daily top-up',
};

export default function WalletScreen() {
  const { api, session, setUser, signOut, resetDemo } = useSession();
  const queryClient = useQueryClient();
  const txs = useInfiniteQuery({
    queryKey: ['transactions'],
    queryFn: ({ pageParam }) => api.transactions(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.total_pages ? last.page + 1 : undefined),
  });
  const topUp = useMutation({
    mutationFn: () => api.topUp(),
    onSuccess: (user) => {
      setUser(user);
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
  });
  const balance = session?.user.balance_cents ?? 0;
  const items = txs.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Screen>
      <Title>Wallet</Title>
      <Card>
        <Text style={s.muted}>{session?.user.name} · {session?.user.email}</Text>
        <Text style={s.balance}>{credits(balance)}</Text>
        <Text style={s.muted}>play credits</Text>
        {balance < 1000 ? (
          <Button label="Get 100 free credits" onPress={() => topUp.mutate()} loading={topUp.isPending} />
        ) : (
          <Text style={s.hint}>When your balance drops under 10.00 you can top up 100 credits once a day.</Text>
        )}
        {topUp.isError ? <ErrorBox message={topUp.error.message} /> : null}
      </Card>

      <Text style={s.section}>History</Text>
      {txs.isPending ? (
        <Loading />
      ) : txs.isError ? (
        <ErrorBox message={txs.error.message} onRetry={() => txs.refetch()} />
      ) : (
        <Card style={{ padding: 0, gap: 0 }}>
          {items.map((t, i) => (
            <View key={t.id} style={[s.row, i > 0 && s.divider]}>
              <View style={{ flex: 1 }}>
                <Text style={s.kind}>{KIND[t.kind]}{t.bet_id ? ` · bet #${t.bet_id}` : ''}</Text>
                <Text style={s.when}>{dayLabel(t.created_at)} {time(t.created_at)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[s.amount, { color: t.amount_cents >= 0 ? colors.accent : colors.text }]}>
                  {t.amount_cents >= 0 ? '+' : ''}{credits(t.amount_cents)}
                </Text>
                <Text style={s.when}>{credits(t.balance_after_cents)}</Text>
              </View>
            </View>
          ))}
        </Card>
      )}
      {txs.hasNextPage ? <Button label="Load more" variant="secondary" onPress={() => txs.fetchNextPage()} loading={txs.isFetchingNextPage} /> : null}

      <Button label="Sign out" variant="secondary" onPress={signOut} />
      {api.mode === 'demo' ? <Button label="Reset demo data" variant="danger" onPress={resetDemo} /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  muted: { color: colors.muted, fontSize: 13 },
  balance: { color: colors.text, fontSize: 40, fontWeight: '900', fontVariant: ['tabular-nums'] },
  hint: { color: colors.muted, fontSize: 12 },
  section: { color: colors.muted, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: space(2) },
  row: { flexDirection: 'row', alignItems: 'center', padding: space(4), gap: space(3) },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  kind: { color: colors.text, fontWeight: '600' },
  when: { color: colors.muted, fontSize: 12 },
  amount: { fontWeight: '800', fontVariant: ['tabular-nums'] },
});
