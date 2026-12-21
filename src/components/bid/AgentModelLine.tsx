'use client';

import React from 'react';
import { Cpu } from 'lucide-react';
import type { AgentModelInfo } from '@/lib/ai/providers';
import type { PipelineAgentView } from '@/lib/bid-agent/pipeline';
import type { TrFunction } from '@/lib/i18n/translate';
import { cx } from '../ui/cx';

/** What an agent's model reads as on a screen: model, provider and key name, or the built-in rules. */
export interface AgentModelText {
  model: string | null;
  provider: string | null;
  keyName: string | null;
}

export function modelTextFromInfo(info: AgentModelInfo | undefined | null): AgentModelText {
  if (!info || info.source === 'rules') return { model: null, provider: null, keyName: null };
  return { model: info.model, provider: info.providerLabel, keyName: info.keyName };
}

export function modelTextFromRun(agent: PipelineAgentView | undefined | null): AgentModelText | null {
  if (!agent || agent.status === 'idle') return null;
  if (agent.model === 'rules') return { model: null, provider: null, keyName: null };
  return { model: agent.modelLabel, provider: agent.providerLabel, keyName: agent.keyName };
}

export function agentModelString(m: AgentModelText, tr: TrFunction): string {
  if (!m.model) return tr('Built-in rules (no model)');
  return [m.model, m.provider ? tr(m.provider) : null, m.keyName ? tr('key “{0}”', m.keyName) : null].filter(Boolean).join(' · ');
}

/**
 * One line naming the model an agent uses: "gpt-4.1-mini · OpenAI · key “Writer key”".
 * Model and key names are shown left to right inside Arabic text.
 */
export function AgentModelLine({ m, tr, className }: { m: AgentModelText; tr: TrFunction; className?: string }) {
  return (
    <p className={cx('flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-600', className)}>
      <Cpu className="w-3.5 h-3.5 shrink-0 text-brand-700" aria-hidden="true" />
      {m.model ? (
        <>
          <span dir="ltr" className="font-mono text-[12px] font-medium text-slate-900">
            {m.model}
          </span>
          {m.provider && (
            <>
              <span aria-hidden="true">·</span>
              <span>{tr(m.provider)}</span>
            </>
          )}
          {m.keyName && (
            <>
              <span aria-hidden="true">·</span>
              <span>{tr('key “{0}”', m.keyName)}</span>
            </>
          )}
        </>
      ) : (
        <span>{tr('Built-in rules (no model)')}</span>
      )}
    </p>
  );
}
