'use client';

import React from 'react';
import { Badge, type Tone } from '../ui/Badge';
import { formatAmount, formatDate } from '../ui/cx';
import { useI18n } from '@/lib/i18n';
import type { InvoiceRow } from '@/server/services/subscriptions';

const STATUS: Record<InvoiceRow['status'], { label: string; tone: Tone }> = {
  issued: { label: 'Open', tone: 'warning' },
  paid: { label: 'Paid', tone: 'success' },
  void: { label: 'Void', tone: 'neutral' },
};

const KIND: Record<InvoiceRow['kind'], string> = {
  subscription: 'Subscription',
  upgrade: 'Plan change',
  renewal: 'Renewal',
};

/** Billing history. `actions` adds owner controls (mark paid, void) to open invoices. */
export function InvoiceTable({ invoices, actions }: { invoices: InvoiceRow[]; actions?: (inv: InvoiceRow) => React.ReactNode }) {
  const { tr, lang } = useI18n();
  const l = lang === 'ar' ? 'ar' : 'en';
  if (!invoices.length) return <p className="text-sm text-slate-600">{tr('No invoices yet.')}</p>;
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-start text-xs text-slate-500 border-b border-line">
            <th className="px-1 py-2 text-start font-medium">{tr('Invoice')}</th>
            <th className="px-1 py-2 text-start font-medium">{tr('Issued')}</th>
            <th className="px-1 py-2 text-start font-medium">{tr('For')}</th>
            <th className="px-1 py-2 text-end font-medium">{tr('Total incl. VAT')}</th>
            <th className="px-1 py-2 text-start font-medium">{tr('Status')}</th>
            {actions && <th className="px-1 py-2" aria-hidden="true" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {invoices.map((inv) => (
            <tr key={inv.id} className="align-top">
              <td className="px-1 py-2.5 font-medium text-slate-900 nums" dir="ltr">
                {inv.invoice_number}
              </td>
              <td className="px-1 py-2.5 text-slate-700 whitespace-nowrap">{formatDate(inv.issued_at, l)}</td>
              <td className="px-1 py-2.5 text-slate-700">
                <span className="block">{tr(KIND[inv.kind])}</span>
                <span className="block text-xs text-slate-500" dir="ltr">
                  {formatDate(inv.period_start, l)} – {formatDate(inv.period_end, l)}
                </span>
              </td>
              <td className="px-1 py-2.5 text-end nums whitespace-nowrap" dir="ltr">
                SAR {formatAmount(inv.total_sar)}
                {Number(inv.discount_sar) > 0 && <span className="block text-xs text-slate-500">−{formatAmount(inv.discount_sar)}</span>}
              </td>
              <td className="px-1 py-2.5">
                <Badge tone={STATUS[inv.status].tone}>{tr(STATUS[inv.status].label)}</Badge>
                {inv.status === 'issued' && <span className="block mt-1 text-xs text-slate-500">{tr('Due {0}', formatDate(inv.due_at, l))}</span>}
                {inv.status === 'paid' && inv.paid_at && <span className="block mt-1 text-xs text-slate-500">{tr('Paid {0}', formatDate(inv.paid_at, l))}</span>}
              </td>
              {actions && <td className="px-1 py-2.5 text-end">{inv.status === 'issued' ? actions(inv) : null}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
