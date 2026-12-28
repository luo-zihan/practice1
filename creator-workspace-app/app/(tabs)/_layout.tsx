import { Tabs } from 'expo-router/js-tabs';
import { BottomTabBar } from '@/navigation/BottomTabBar';

export default function TabsLayout() {
  return (
    <Tabs
      initialRouteName="today"
      backBehavior="none"
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <BottomTabBar {...props} />}
    />
  );
}
