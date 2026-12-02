import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { useSession } from '../../state/session';
import { colors } from '../../theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

function icon(name: IconName) {
  // The tab bar's colour type is wider than the icon's; it always passes a string here.
  return ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} size={size} color={color as string} />;
}

export default function TabsLayout() {
  const { session } = useSession();
  if (!session) return <Redirect href="/sign-in" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Matches', tabBarIcon: icon('football-outline') }} />
      <Tabs.Screen name="bets" options={{ title: 'My bets', tabBarIcon: icon('receipt-outline') }} />
      <Tabs.Screen name="leaderboard" options={{ title: 'Leaders', tabBarIcon: icon('trophy-outline') }} />
      <Tabs.Screen name="wallet" options={{ title: 'Wallet', tabBarIcon: icon('wallet-outline') }} />
    </Tabs>
  );
}
