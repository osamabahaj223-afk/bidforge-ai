'use client';

import React from 'react';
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
          <sup key={idx} className="text-sky-700 font-bold mx-0.5">
            {r.label}
          </sup>
        );
      case 'needsConfirmation':
        return (
          <span
            key={idx}
            className="inline-block px-1.5 py-0.5 mx-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-semibold"
          >
            [Requires Confirmation]
          </span>
        );
      default:
        return <React.Fragment key={idx}>{r.text}</React.Fragment>;
    }
  });
}

export function RichSectionView({
  content,
  sourceLookup = new Map(),
  accentColor = '#0f4c81',
}: {
  content: string;
  sourceLookup?: Map<string, string>;
  accentColor?: string;
}) {
  if (!content.trim()) {
    return (
      <div className="p-6 rounded-lg border border-dashed border-slate-300 text-center text-xs text-slate-500">
        No content drafted for this section yet. Click <strong>Draft All</strong> or <strong>Regenerate Section</strong>, or switch to Edit Mode.
      </div>
    );
  }

  const { cleanText, citations } = normalizeCitationsToEndnotes(content, sourceLookup, 1);
  const blocks = parseRichBlocks(cleanText);

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-sm text-slate-800 shadow-xs min-w-0 break-words">
      {blocks.map((block, bIdx) => {
        if (block.type === 'pageBreak') {
          return (
            <div key={bIdx} className="border-t border-dashed border-slate-300 my-4 pt-1 text-center text-[10px] text-slate-400">
              Page Break
            </div>
          );
        }
        if (block.type === 'heading') {
          const cls =
            block.level === 1
              ? 'text-lg font-bold mt-4 mb-1.5 leading-snug'
              : block.level === 2
                ? 'text-base font-bold mt-3 mb-1.5 leading-snug'
                : 'text-sm font-bold mt-2 mb-1 leading-snug';
          return (
            <h3 key={bIdx} dir="auto" className={cls} style={{ color: accentColor }}>
              {renderRuns(block.runs)}
            </h3>
          );
        }
        if (block.type === 'paragraph') {
          return (
            <p key={bIdx} dir="auto" className="leading-relaxed text-slate-800 break-words">
              {renderRuns(block.runs)}
            </p>
          );
        }
        if (block.type === 'callout') {
          return (
            <blockquote
              key={bIdx}
              dir="auto"
              className="p-3 rounded-e-lg bg-slate-50 border-s-4 text-xs text-slate-700 leading-relaxed break-words"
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
              <table className="w-full text-xs border-collapse border border-slate-300 table-fixed">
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
        <div dir="ltr" className="border-t border-slate-200 pt-3 mt-4">
          <div className="text-xs font-bold text-slate-700 mb-1.5">Section Source References</div>
          <ol className="space-y-1 text-xs text-slate-600">
            {citations.map((c) => (
              <li key={c.number} className="break-words">
                <strong className="text-sky-800">[{c.number}]</strong> {c.detail}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
