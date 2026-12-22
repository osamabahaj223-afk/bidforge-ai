/**
 * Home screen install for BidForge AI (browser only).
 *
 * Chrome, Edge and Samsung Internet on Android (and desktop Chrome and Edge) fire
 * `beforeinstallprompt` when the app can be installed; we keep that event so a menu item can open
 * the browser's own install prompt later. iPhone and iPad have no such event: Safari installs from
 * Share > Add to Home Screen, so the menu shows that hint instead.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredPrompt: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

/** Start listening. Called once from the root layout so an early event isn't missed. */
export function captureInstallPrompt(): () => void {
  const onPrompt = (event: Event) => {
    event.preventDefault();
    deferredPrompt = event as InstallPromptEvent;
    notify();
  };
  const onInstalled = () => {
    deferredPrompt = null;
    installed = true;
    notify();
  };
  window.addEventListener('beforeinstallprompt', onPrompt);
  window.addEventListener('appinstalled', onInstalled);
  return () => {
    window.removeEventListener('beforeinstallprompt', onPrompt);
    window.removeEventListener('appinstalled', onInstalled);
  };
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Running from the home screen already (Android, desktop, or iOS standalone). */
export function isRunningInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return installed || iosStandalone || window.matchMedia('(display-mode: standalone)').matches;
}

/** iPhone, iPad or iPod touch, including iPads that report a Mac user agent. */
export function isAppleMobile(userAgent: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

export type InstallMode = 'prompt' | 'ios-hint' | 'none';

/** What the install menu item should offer on this device right now. */
export function installMode(): InstallMode {
  if (typeof window === 'undefined' || isRunningInstalled()) return 'none';
  if (deferredPrompt) return 'prompt';
  if (isAppleMobile(navigator.userAgent, navigator.maxTouchPoints)) return 'ios-hint';
  return 'none';
}

/** Opens the browser's install prompt. Resolves true when the person accepted. */
export async function promptInstall(): Promise<boolean> {
  const event = deferredPrompt;
  if (!event) return false;
  deferredPrompt = null;
  notify();
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome === 'accepted';
}
