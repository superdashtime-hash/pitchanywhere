import Constants from 'expo-constants';

/** Where the web app lives; the TV opens it there, also when the phone runs the Android app. */
export const WEB_APP_URL: string =
  (Constants.expoConfig?.extra as { webAppUrl?: string } | undefined)?.webAppUrl ?? 'https://superdashtime-hash.github.io/pitchanywhere';

/** What people type on the TV. */
export const TV_ADDRESS = `${WEB_APP_URL.replace(/^https?:\/\//, '')}/tv`;
