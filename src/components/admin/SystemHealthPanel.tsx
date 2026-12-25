'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Server } from 'lucide-react';
import { Badge, type Tone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { formatDateTime, readJson } from '../ui/cx';
import { useI18n } from '@/lib/i18n';
import type { HealthCheck, HealthStatus, SystemHealth } from '@/server/services/system-health';

const LABEL: Record<HealthCheck['key'], string> = {
  database: 'Database',
  migrations: 'Database schema',
  database_role: 'Database role and tenant isolation',
  storage: 'File storage',
  audit_chain: 'Audit log',
  malware_scanning: 'File scanning',
  ai_provider: 'AI provider',
  demo_mode: 'Demo mode',
};

const TONE: Record<HealthStatus, { tone: Tone; label: string }> = {
  ok: { tone: 'success', label: 'OK' },
  warning: { tone: 'warning', label: 'Check' },
  error: { tone: 'danger', label: 'Problem' },
};

/** System health for administrators. The details are written by the server in English. */
export function SystemHealthPanel() {
  const { tr, lang } = useI18n();
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/system-health');
      if (!res.ok) {
        setFailed(true);
        return;
      }
      setHealth((await readJson(res)) as unknown as SystemHealth);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<Server className="w-4 h-4" aria-hidden="true" />}
        title={tr('System health')}
        description={tr('What the server checks before you rely on it: the database and its role, storage, the audit log, file scanning and AI.')}
        actions={
          <Button size="sm" variant="secondary" onClick={() => void load()} loading={loading} icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}>
            {tr('Check again')}
          </Button>
        }
      />
      {failed && !health && <p className="text-sm text-red-700">{tr('We couldn’t load the system health.')}</p>}
      {health && (
        <>
          <ul className="divide-y divide-line">
            {health.checks.map((c) => (
              <li key={c.key} className="py-2.5 flex items-start gap-3">
                <Badge tone={TONE[c.status].tone}>{tr(TONE[c.status].label)}</Badge>
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-slate-800">{tr(LABEL[c.key])}</p>
                  <p className="text-xs text-slate-600" dir="ltr">
                    {c.detail}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-slate-500">{tr('Checked {0}', formatDateTime(health.checkedAt, lang === 'ar' ? 'ar' : 'en'))}</p>
        </>
      )}
    </Card>
  );
}
