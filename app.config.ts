import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json is the source of truth. This file only layers in the GitHub Pages
 * sub-path at build time, e.g. EXPO_BASE_URL=/pitchanywhere for
 * https://<user>.github.io/pitchanywhere/. Local dev and Android builds leave it unset.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const baseUrl = process.env.EXPO_BASE_URL;
  return {
    ...(config as ExpoConfig),
    experiments: {
      ...config.experiments,
      ...(baseUrl ? { baseUrl } : {}),
    },
  };
};
