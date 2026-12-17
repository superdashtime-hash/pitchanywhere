import { useEffect, useRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, type StyleProp, type ViewStyle } from 'react-native';

/** Native driver on Android/iOS; the JS driver on web (the native one is unsupported there). */
export const NATIVE = Platform.OS !== 'web';

/** Set on the device, or in the app's own settings. */
let device = false;
let wanted = true;
let reduceMotion = false;
/** The player's own choice, from Settings. */
export function setMotion(on: boolean) {
  wanted = on;
  reduceMotion = device || !wanted;
}
void AccessibilityInfo.isReduceMotionEnabled?.()
  .then((v) => {
    device = v;
    setMotion(wanted);
  })
  .catch(() => {});
export const prefersReducedMotion = () => reduceMotion;

/** Fades + slides children in on mount. `delay` staggers lists. */
export function FadeIn({ children, delay = 0, distance = 12, style }: { children: ReactNode; delay?: number; distance?: number; style?: StyleProp<ViewStyle> }) {
  const v = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  useEffect(() => {
    if (reduceMotion) return;
    Animated.timing(v, { toValue: 1, duration: 320, delay, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start();
  }, [v, delay]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** Press-in shrink for tappable things. Spread `handlers` onto a Pressable inside. */
export function usePressScale(to = 0.96) {
  const scale = useRef(new Animated.Value(1)).current;
  const animate = (v: number) => !reduceMotion && Animated.spring(scale, { toValue: v, useNativeDriver: NATIVE, speed: 40, bounciness: 6 }).start();
  return {
    style: { transform: [{ scale }] },
    handlers: { onPressIn: () => void animate(to), onPressOut: () => void animate(1) },
  };
}

/** Bounces once whenever `trigger` changes (rep counter, XP, badges). */
export function Pop({ trigger, children, amount = 1.12, style }: { trigger: unknown; children: ReactNode; amount?: number; style?: StyleProp<ViewStyle> }) {
  const scale = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (reduceMotion) return;
    scale.setValue(amount);
    Animated.spring(scale, { toValue: 1, useNativeDriver: NATIVE, speed: 18, bounciness: 14 }).start();
  }, [trigger, scale, amount]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

/** Gentle looping pulse while `active` (e.g. the last 3 seconds of a phase). */
export function Pulse({ active, children, style }: { active: boolean; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!active || reduceMotion) {
      v.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1.06, duration: 250, useNativeDriver: NATIVE }),
        Animated.timing(v, { toValue: 1, duration: 250, useNativeDriver: NATIVE }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, v]);
  return <Animated.View style={[style, { transform: [{ scale: v }] }]}>{children}</Animated.View>;
}
