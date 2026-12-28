import { Redirect } from 'expo-router';

/**
 * BaselineScreen (src/features/baseline/) is no longer the production root — see
 * src/navigation/README.md "Route Structure". It's kept only as an engineering test fixture
 * (tests/native/index-screen.test.tsx still renders it directly), not reachable from any route.
 */
export default function Index() {
  return <Redirect href="/today" />;
}
