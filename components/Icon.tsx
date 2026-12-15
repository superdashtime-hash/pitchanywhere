import { Ionicons as VectorIonicons } from '@expo/vector-icons';
import { useEffect, useState, type ComponentProps } from 'react';
import { Platform, View } from 'react-native';

type Props = ComponentProps<typeof VectorIonicons>;

// Static web export renders HTML at build time, where the icon font isn't loaded and
// glyphs come out empty. Rendering the glyph only after hydration avoids a React
// hydration mismatch (#418). Native renders immediately.
let hydrated = Platform.OS !== 'web';

function useHydrated() {
  const [h, setH] = useState(hydrated);
  useEffect(() => {
    hydrated = true;
    setH(true);
  }, []);
  return h;
}

export function Ionicons(props: Props) {
  const ready = useHydrated();
  if (!ready) {
    const size = props.size ?? 12;
    return <View style={{ width: size, height: size }} />;
  }
  return <VectorIonicons {...props} />;
}
