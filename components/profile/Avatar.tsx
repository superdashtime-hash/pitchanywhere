import { Text, View } from 'react-native';

import type { PlayerCard } from '@/lib/profiles';

export function Avatar({ me, size = 36 }: { me: PlayerCard; size?: number }) {
  return (
    <View aria-hidden className="items-center justify-center rounded-full" style={{ width: size, height: size, backgroundColor: `${me.color}33`, borderColor: me.color, borderWidth: size > 50 ? 3 : 2 }}>
      <Text style={{ fontSize: size * 0.48, lineHeight: size * 0.62 }}>{me.avatar}</Text>
    </View>
  );
}
