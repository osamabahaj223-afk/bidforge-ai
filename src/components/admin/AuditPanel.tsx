'use client';

import React, { useMemo, useState } from 'react';
import { RefreshCw, ScrollText, Search } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { EmptyState } from '../ui/EmptyState';
import { controlClass } from '../ui/FormField';
import { cx, formatDateTime } from '../ui/cx';
import type { AuditIntegrity, AuditRow } from './types';

export function AuditPanel({
  events,
  integrity,
  onRefresh,
}: {
  events: AuditRow[];
  integrity: AuditIntegrity;
  onRefresh: () => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return events;
    return events.filter((ev) =>
      [ev.event_type, ev.actor_email, ev.actor_id, ev.resource_type, ev.resource_id].some((v) =>
        String(v ?? '').toLowerCase().includes(q)
      )
    );
  }, [events, query]);

  return (
    <Card className="space-y-5">
      <CardHeader
        icon={<ScrollText className="w-4 h-4" aria-hidden="true" />}
        title="Audit trail"
        description="Append-only record of sign-ins, edits, approvals, exports and settings changes. Each entry is chained to the one before it with a SHA-256 hash, so later alteration is detectable."
        actions={
          <Button
            size="sm"
            loading={refreshing}
            onClick={async () => {
              setRefreshing(true);
              try {
                await onRefresh();
              } finally {
                setRefreshing(false);
              }
            }}
            icon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
          >
            Refresh and verify
          </Button>
        }
      />

      {integrity.valid ? (
        <Alert tone="success" title="Hash chain verified">
          All {integrity.totalEvents.toLocaleString('en-US')} entries link correctly to the entry before them.
        </Alert>
      ) : (
        <Alert tone="danger" title="The hash chain does not verify">
          {integrity.reason ?? 'An entry does not match its recorded hash.'} Treat the trail as unreliable until this
          is investigated, and follow your incident process.
        </Alert>
      )}

      <div className="relative w-full sm:w-80">
        <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by event, person or resource"
          aria-label="Filter audit entries"
          className={cx(controlClass, 'h-9 ps-9')}
        />
      </div>

      {events.length === 0 ? (
        <EmptyState
          compact
          icon={<ScrollText className="w-5 h-5" aria-hidden="true" />}
          title="No audit entries yet"
          description="Activity in this workspace is recorded here as it happens."
        />
      ) : visible.length === 0 ? (
        <EmptyState
          compact
          icon={<Search className="w-5 h-5" aria-hidden="true" />}
          title="No entries match"
          description="Try a different filter."
          action={
            <Button size="sm" onClick={() => setQuery('')}>
              Clear filter
            </Button>
          }
        />
      ) : (
        <>
          <div
            className="overflow-auto max-h-[32rem] rounded-lg border border-line focus-visible:outline-offset-0"
            tabIndex={0}
            role="region"
            aria-label="Audit entries, scrollable"
          >
            <table className="w-full text-[13px] text-start">
              <caption className="sr-only">Most recent audit entries, newest first</caption>
              <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500 shadow-[0_1px_0_var(--color-line)]">
                <tr>
                  <th scope="col" className="py-2.5 px-3.5 text-start font-medium whitespace-nowrap">
                    Time (Riyadh)
                  </th>
                  <th scope="col" className="py-2.5 px-3.5 text-start font-medium">
                    Event
                  </th>
                  <th scope="col" className="py-2.5 px-3.5 text-start font-medium">
                    By
                  </th>
                  <th scope="col" className="py-2.5 px-3.5 text-start font-medium">
                    Resource
                  </th>
                  <th scope="col" className="py-2.5 px-3.5 text-start font-medium">
                    Entry hash
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visible.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3.5 text-slate-600 whitespace-nowrap nums">{formatDateTime(ev.created_at)}</td>
                    <td className="py-2.5 px-3.5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {ev.event_type}
                    </td>
                    <td className="py-2.5 px-3.5 text-slate-700 break-all">{ev.actor_email ?? ev.actor_id ?? 'System'}</td>
                    <td className="py-2.5 px-3.5 text-slate-600">
                      <span className="text-slate-800">{ev.resource_type}</span>
                      <span className="block font-mono text-[11px] text-slate-400 break-all">{ev.resource_id}</span>
                    </td>
                    <td className="py-2.5 px-3.5 font-mono text-[11px] text-slate-500" title={ev.event_hash}>
                      {String(ev.event_hash).slice(0, 12)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500 nums">
            Showing {visible.length} of the {events.length} most recent entries.
          </p>
        </>
      )}
    </Card>
  );
}
