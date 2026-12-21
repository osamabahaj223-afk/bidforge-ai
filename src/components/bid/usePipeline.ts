'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ModelOption, PipelineAgentKey, PipelineAgentOutput, PipelineRunView } from '@/lib/bid-agent/pipeline';
import type { AgentModelInfo } from '@/lib/ai/providers';
import { useI18n } from '@/lib/i18n';

export interface PipelineState {
  run: PipelineRunView | null;
  models: ModelOption[];
  modelNote: string | null;
  /** The key and model each agent uses when a run uses the AI keys. */
  agentModels: AgentModelInfo[];
  loaded: boolean;
  error: string | null;
  reload: () => Promise<void>;
  setRun: (run: PipelineRunView | null) => void;
  setError: (error: string | null) => void;
  /** What one agent proposed or had accepted in the latest run. */
  outputOf: (agent: PipelineAgentKey) => PipelineAgentOutput | null;
}

/** Loads the latest three-agent pipeline run of a bid. */
export function usePipeline(bidId: string): PipelineState {
  const { tr } = useI18n();
  const [run, setRun] = useState<PipelineRunView | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [modelNote, setModelNote] = useState<string | null>(null);
  const [agentModels, setAgentModels] = useState<AgentModelInfo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`/api/bids/${bidId}/pipeline`);
      if (!res.ok) {
        setError(tr('The agent pipeline could not be loaded.'));
        return;
      }
      const json = (await res.json()) as { run: PipelineRunView | null; models: ModelOption[]; modelNote: string | null; agentModels?: AgentModelInfo[] };
      setRun(json.run);
      setModels(json.models ?? []);
      setModelNote(json.modelNote ?? null);
      setAgentModels(json.agentModels ?? []);
      setError(null);
    } catch {
      setError(tr('The agent pipeline could not be loaded. Check your connection and try again.'));
    } finally {
      setLoaded(true);
    }
  }, [bidId, tr]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const outputOf = useCallback(
    (agent: PipelineAgentKey) => {
      const a = run?.agents.find((x) => x.key === agent);
      return a && (a.status === 'proposed' || a.status === 'accepted') ? a.output : null;
    },
    [run]
  );

  return { run, models, modelNote, agentModels, loaded, error, reload, setRun, setError, outputOf };
}
