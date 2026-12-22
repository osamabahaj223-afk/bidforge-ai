import type { MetadataRoute } from 'next';

/**
 * Web app manifest: lets a phone or computer install BidForge AI to its home screen or app list
 * and open it full screen, without an app store. Served at /manifest.webmanifest.
 *
 * Holds no tenant or user data, so it is the same for everyone and needs no sign-in.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'BidForge AI',
    short_name: 'BidForge',
    description: 'Governed proposal and tender workspace',
    // "/" sends a signed-in person to the dashboard and everyone else to the sign-in page.
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    // The night theme is the default look, so the splash screen and title bar match it.
    background_color: '#0a111e',
    theme_color: '#0a111e',
    categories: ['business', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      // Full-bleed artwork with the letter inside the safe zone, for launchers that crop icons.
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
