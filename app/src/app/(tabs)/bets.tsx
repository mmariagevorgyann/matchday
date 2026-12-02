import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { BetCard } from '../../components/BetCard';
import { Button, Chip, Empty, ErrorBox, Loading, Screen, Title } from '../../components/ui';
import { useSession } from '../../state/session';
import { space } from '../../theme';

type Filter = 'open' | 'settled';

export default function BetsScreen() {
  const { api } = useSession();
  const [filter, setFilter] = useState<Filter>('open');
  const bets = useInfiniteQuery({
    queryKey: ['bets', filter],
    queryFn: ({ pageParam }) => api.bets({ status: filter, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.total_pages ? last.page + 1 : undefined),
  });
  const items = bets.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Screen>
      <Title>My bets</Title>
      <View style={{ flexDirection: 'row', gap: space(2) }}>
        <Chip label="Open" active={filter === 'open'} onPress={() => setFilter('open')} />
        <Chip label="Settled" active={filter === 'settled'} onPress={() => setFilter('settled')} />
      </View>
      {bets.isPending ? (
        <Loading />
      ) : bets.isError ? (
        <ErrorBox message={bets.error.message} onRetry={() => bets.refetch()} />
      ) : items.length === 0 ? (
        <Empty
          title={filter === 'open' ? 'No open bets' : 'No settled bets yet'}
          text={filter === 'open' ? 'Pick some odds on the Matches tab.' : 'Bets settle when their matches finish.'}
        />
      ) : (
        <>
          {items.map((b) => (
            <BetCard key={b.id} bet={b} />
          ))}
          {bets.hasNextPage ? (
            <Button label="Load more" variant="secondary" onPress={() => bets.fetchNextPage()} loading={bets.isFetchingNextPage} />
          ) : null}
        </>
      )}
    </Screen>
  );
}
