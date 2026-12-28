import { StyleSheet, Text, View } from 'react-native';

import { Theme } from '@/constants/theme';

export default function AiScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.text}>AI</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Theme.light.colors.background,
  },
  text: {
    color: Theme.light.colors.textPrimary,
  },
});
