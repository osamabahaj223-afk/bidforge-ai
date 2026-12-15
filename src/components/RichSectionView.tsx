'use client';

import React from 'react';
import { useI18n } from '@/lib/i18n';
import {
  normalizeCitationsToEndnotes,
  parseRichBlocks,
  type InlineRun,
} from '@/lib/rich-document';

function renderRuns(runs: InlineRun[]) {
  return runs.map((r, idx) => {
    switch (r.type) {
      case 'bold':
        return <strong key={idx} className="font-semibold text-slate-900">{r.text}</strong>;
      case 'italic':
        return <em key={idx} className="italic text-slate-700">{r.text}</em>;
      case 'code':
        return (
          <code key={idx} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 text-xs font-mono">
            {r.text}
          </code>
        );
      case 'citation':
        return (
          <sup
            key={idx}
            title="Source reference (listed under this section)"
            className="mx-0.5 inline-block rounded bg-brand-50 px-1 py-px text-[11px] font-semibold leading-none text-brand-800 ring-1 ring-inset ring-brand-200 nums"
          >
            {r.label}
          </sup>
        );
      case 'needsConfirmation':
        return (
          <mark
            key={idx}
            title="No approved source supports this statement yet. Confirm or replace it before approval."
            className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-dashed border-amber-500 bg-amber-100 px-1.5 py-px align-baseline text-xs font-semibold text-amber-950"
          >
            <span aria-hidden="true">⚠</span>
            Needs confirmation
          </mark>
        );
      default:
        return <React.Fragment key={idx}>{r.text}</React.Fragment>;
    }
  });
}

export function RichSectionView({
  content,
  sourceLookup = new Map(),
  accentColor = '#263e68',
  emptyTitle = 'This section has no content yet',
  emptyHint = 'Generate a draft from approved sources, or switch to Edit and write it yourself.',
  framed = true,
}: {
  content: string;
  sourceLookup?: Map<string, string>;
  accentColor?: string;
  emptyTitle?: string;
  emptyHint?: string;
  /** Draw the page-like frame around the content. */
  framed?: boolean;
}) {
  const { tr } = useI18n();
  if (!content.trim()) {
    return (
      <div className="px-6 py-10 rounded-lg border border-dashed border-line-strong bg-slate-50/60 text-center">
        <p className="text-sm font-semibold text-slate-900">{emptyTitle}</p>
        <p className="mt-1 text-[13px] text-slate-600">{emptyHint}</p>
      </div>
    );
  }

  const { cleanText, citations } = normalizeCitationsToEndnotes(content, sourceLookup, 1);
  const blocks = parseRichBlocks(cleanText);

  return (
    <div
      className={
        framed
          ? 'theme-paper bg-surface border border-line rounded-lg px-5 py-6 sm:px-8 space-y-3.5 text-[15px] text-slate-800 min-w-0 break-words shadow-raised'
          : 'space-y-3.5 text-[15px] text-slate-800 min-w-0 break-words'
      }
    >
      {blocks.map((block, bIdx) => {
        if (block.type === 'pageBreak') {
          return (
            <div key={bIdx} className="border-t border-dashed border-slate-300 my-4 pt-1 text-center text-[10px] text-slate-400">
              {tr('Page Break')}
            </div>
          );
        }
        if (block.type === 'heading') {
          const cls =
            block.level === 1
              ? 'text-xl font-semibold tracking-tight mt-4 mb-1.5 leading-snug'
              : block.level === 2
                ? 'text-lg font-semibold tracking-tight mt-3 mb-1.5 leading-snug'
                : 'text-base font-semibold mt-2 mb-1 leading-snug';
          return (
            <h3 key={bIdx} dir="auto" className={cls} style={{ color: accentColor }}>
              {renderRuns(block.runs)}
            </h3>
          );
        }
        if (block.type === 'paragraph') {
          return (
            <p key={bIdx} dir="auto" className="leading-relaxed text-slate-800 break-words max-w-[75ch]">
              {renderRuns(block.runs)}
            </p>
          );
        }
        if (block.type === 'callout') {
          return (
            <blockquote
              key={bIdx}
              dir="auto"
              className="p-3.5 rounded-e-lg bg-slate-50 border-s-4 text-sm text-slate-700 leading-relaxed break-words"
              style={{ borderColor: accentColor }}
            >
              {renderRuns(block.runs)}
            </blockquote>
          );
        }
        if (block.type === 'list') {
          const Tag = block.ordered ? 'ol' : 'ul';
          const listCls = block.ordered ? 'list-decimal' : 'list-disc';
          return (
            <Tag key={bIdx} className={`${listCls} ps-5 space-y-2 text-slate-800`}>
              {block.items.map((item, iIdx) => (
                <li key={iIdx} dir="auto" className={`${item.level > 0 ? 'ms-4' : ''} leading-relaxed break-words`}>
                  {renderRuns(item.runs)}
                </li>
              ))}
            </Tag>
          );
        }
        if (block.type === 'table') {
          return (
            <div key={bIdx} className="overflow-x-auto my-3">
              <table className="w-full text-[13px] border-collapse border border-line-strong table-fixed">
                <thead>
                  <tr style={{ backgroundColor: accentColor }} className="text-white">
                    {block.headers.map((hRuns, hIdx) => (
                      <th key={hIdx} className="p-2 text-start font-semibold border border-slate-300 break-words">
                        {renderRuns(hRuns)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((rowCells, rIdx) => (
                    <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                      {rowCells.map((cRuns, cIdx) => (
                        <td key={cIdx} dir="auto" className="p-2 border border-slate-200 align-top break-words leading-relaxed">
                          {renderRuns(cRuns)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return null;
      })}

      {citations.length > 0 && (
        <div dir="ltr" className="border-t border-line pt-4 mt-6">
          <div className="text-xs font-semibold text-slate-700 mb-2">{tr('Sources cited in this section')}</div>
          <ol className="space-y-1.5 text-[13px] text-slate-600">
            {citations.map((c) => (
              <li key={c.number} className="flex gap-2 break-words">
                <span className="shrink-0 inline-block h-fit rounded bg-brand-50 px-1 py-px text-[11px] font-semibold text-brand-800 ring-1 ring-inset ring-brand-200 nums">
                  {c.number}
                </span>
                <span dir="auto" className="min-w-0">
                  {c.detail}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
