'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, type AlertTone } from './ui/Alert';
import { formatDate, readJson } from './ui/cx';
import { useI18n } from '@/lib/i18n';
import { LIMIT_LABELS, type LimitKey } from '@/lib/subscriptions/plans';
import type { EffectiveStatus, MeterLevel } from '@/lib/subscriptions/state';

interface Notice {
  configured: boolean;
  status: EffectiveStatus;
  daysLeft: number | null;
  keyDate: string | null;
  canCreateWork: boolean;
  limits: Array<{ key: LimitKey; level: MeterLevel; used: number; limit: number | null }>;
  isAdmin: boolean;
}

/**
 * One line at the top of each page when the company's plan needs attention: a trial ending, a
 * renewal due, new work paused, or a limit nearly used. The Subscription page shows the detail.
 */
export function SubscriptionBanner({ pathname }: { pathname: string }) {
  const { tr, lang, num } = useI18n();
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/subscription/notice')
      .then(async (res) => (res.ok ? ((await readJson(res)) as unknown as Notice) : null))
      .then((n) => {
        if (!cancelled) setNotice(n);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  if (!notice || !notice.configured || pathname === '/subscription') return null;
  const date = formatDate(notice.keyDate, lang === 'ar' ? 'ar' : 'en');
  const lines: Array<{ tone: AlertTone; text: string }> = [];

  if (notice.status === 'trialing' && notice.daysLeft !== null && notice.daysLeft <= 7) {
    lines.push({ tone: 'warning', text: tr('The free trial ends in {0} days, on {1}.', notice.daysLeft, date) });
  } else if (notice.status === 'trial_ended') {
    lines.push({ tone: 'danger', text: tr('The free trial has ended. Bids stay readable; new work is paused until a plan is chosen.') });
  } else if (notice.status === 'renewal_due') {
    lines.push({ tone: 'warning', text: tr('The renewal date has passed. Work goes on until {0} while the renewal is paid.', date) });
  } else if (notice.status === 'past_due') {
    lines.push({ tone: 'warning', text: tr('A subscription invoice is overdue. Work goes on until {0}.', date) });
  } else if (notice.status === 'ending' && notice.daysLeft !== null && notice.daysLeft <= 14) {
    lines.push({ tone: 'info', text: tr('The subscription ends on {0} and will not renew.', date) });
  } else if (notice.status === 'cancelled' || notice.status === 'expired') {
    lines.push({ tone: 'danger', text: tr('The subscription has ended. Bids stay readable; new work is paused until it is renewed.') });
  }
  for (const l of notice.limits) {
    const label = tr(LIMIT_LABELS[l.key]);
    if (l.level === 'warning') lines.push({ tone: 'info', text: tr('{0}: nearly at the plan’s limit.', label) });
    else lines.push({ tone: 'warning', text: tr('{0}: the plan’s limit is reached ({1} of {2}).', label, num(Math.round(l.used)), num(l.limit ?? 0)) });
  }
  if (!lines.length) return null;
  const tone: AlertTone = lines.some((l) => l.tone === 'danger') ? 'danger' : lines.some((l) => l.tone === 'warning') ? 'warning' : 'info';

  return (
    <Alert
      tone={tone}
      className="mb-6"
      action={
        notice.isAdmin ? (
          <Link href="/subscription" className="text-[13px] font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">
            {tr('View plan')}
          </Link>
        ) : undefined
      }
    >
      {lines.length === 1 ? (
        lines[0]!.text
      ) : (
        <ul className="list-disc ps-4 space-y-0.5">
          {lines.map((l) => (
            <li key={l.text}>{l.text}</li>
          ))}
        </ul>
      )}
      {!notice.isAdmin && !notice.canCreateWork && <p className="mt-1">{tr('Ask your workspace admin about the plan.')}</p>}
    </Alert>
  );
}
