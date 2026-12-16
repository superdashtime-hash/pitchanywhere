import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

// GitHub Pages sub-path (e.g. /pitchanywhere); empty in local dev.
const BASE = process.env.EXPO_BASE_URL ?? '';

/** Web only: the HTML shell for every static page. The manifest makes the site installable. */
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <title>PitchAnywhere</title>
        <meta name="description" content="Learn and master soccer anywhere, with anything." />
        <meta name="theme-color" content="#0F172A" />
        <meta name="apple-mobile-web-app-title" content="PitchAnywhere" />
        <link rel="manifest" href={`${BASE}/manifest.json`} />
        <link rel="apple-touch-icon" href={`${BASE}/apple-touch-icon.png`} />
        <ScrollViewStyleReset />
      </head>
      <body>{children}</body>
    </html>
  );
}
