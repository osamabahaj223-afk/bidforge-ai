'use client';

import React, { useState, useSyncExternalStore } from 'react';
import { Smartphone } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { installMode, promptInstall, subscribeInstall, type InstallMode } from '@/lib/pwa-install';

const serverMode = (): InstallMode => 'none';

/**
 * "Install app" in the account menu. On Android and desktop Chrome it opens the browser's own
 * install prompt; on iPhone and iPad it explains Share > Add to Home Screen. Hidden when the app
 * is already installed or the browser can't install it.
 */
export function InstallAppMenuItem({ onDone }: { onDone: () => void }) {
  const { tr } = useI18n();
  const mode = useSyncExternalStore(subscribeInstall, installMode, serverMode);
  const [showHint, setShowHint] = useState(false);

  if (mode === 'none') return null;

  async function handleClick() {
    if (mode === 'prompt') {
      onDone();
      await promptInstall();
      return;
    }
    setShowHint((open) => !open);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-expanded={mode === 'ios-hint' ? showHint : undefined}
        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-start hover:bg-slate-100"
      >
        <Smartphone className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
        <span>{tr('Install app')}</span>
      </button>
      {mode === 'ios-hint' && showHint && (
        <p role="note" className="px-3 pb-2 text-[11px] leading-relaxed text-slate-600">
          {tr('In Safari, tap Share, then Add to Home Screen.')}
        </p>
      )}
    </>
  );
}
