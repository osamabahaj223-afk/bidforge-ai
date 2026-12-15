'use client';

import React from 'react';
import { Dialog } from '../ui/Dialog';
import { Segmented } from '../ui/Tabs';
import type { DocType } from './types';
import { DOC_LABEL } from './types';
import type { BidWorkspace } from './useBidWorkspace';
import { useI18n } from '@/lib/i18n';

/** Full formatted preview of one proposal document, as it will be laid out on export. */
export function PreviewDialog({ ws }: { ws: BidWorkspace }) {
  const { tr } = useI18n();
  const preview = ws.preview;
  return (
    <Dialog
      open={preview !== null}
      onClose={ws.closePreview}
      size="xl"
      title={preview ? tr('{0} preview', tr(DOC_LABEL[preview.docType])) : tr('Preview')}
      description={tr('How the document is laid out on export. Draft exports carry a watermark.')}
      bodyClassName="bg-slate-100"
      headerExtra={
        preview && (
          <Segmented<DocType>
            label={tr('Document to preview')}
            size="sm"
            value={preview.docType}
            onChange={(dt) => ws.loadPreview(dt)}
            options={[
              { key: 'technical', label: tr('Technical') },
              { key: 'commercial', label: tr('Commercial') },
            ]}
          />
        )
      }
    >
      {preview && (
        <div
          aria-busy={ws.busy || undefined}
          className={`proposal-preview theme-paper transition-opacity ${ws.busy ? 'opacity-50' : ''}`}
          // The HTML is escaped and assembled on the server (see /api/bids/[id]/preview).
          dangerouslySetInnerHTML={{ __html: preview.html }}
        />
      )}
    </Dialog>
  );
}
