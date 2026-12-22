'use client';

import { useEffect } from 'react';
import { captureInstallPrompt } from '@/lib/pwa-install';

/**
 * Registers public/sw.js so phones can install BidForge AI and see an offline page when the
 * server can't be reached. Browsers allow a service worker only over HTTPS (or on localhost), so
 * on a plain-http address this quietly does nothing. Development builds skip it so a cached
 * script never hides a code change.
 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    const stopCapture = captureInstallPrompt();
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // Not installable on this address (for example a certificate the device doesn't trust).
      });
    }
    return stopCapture;
  }, []);
  return null;
}
