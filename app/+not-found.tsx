import { Link, Stack } from 'expo-router';
import { Text, View } from 'react-native';

export default function NotFound() {
  return (
    <>
      <Stack.Screen options={{ title: 'Offside!' }} />
      <View className="flex-1 items-center justify-center gap-3 bg-ink p-6">
        <Text className="text-5xl">🚩</Text>
        <Text className="text-xl font-bold text-white">Offside! That page doesn’t exist.</Text>
        <Link href="/" className="text-base font-semibold text-pitch">
          Back to Quick Setup
        </Link>
      </View>
    </>
  );
}
