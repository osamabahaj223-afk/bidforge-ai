'use client';

import React, { useState } from 'react';
import { Bot, Send } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { controlClass } from '../ui/FormField';

export function TenderAssistantPanel({ bidId }: { bidId: string }) {
  const { lang } = useI18n();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [mode, setMode] = useState<string | null>(null);
  const [citations, setCitations] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/bids/${bidId}/assistant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: question.trim() }),
      });
      if (res.ok) {
        const json = await res.json();
        setAnswer(json.answer);
        setMode(json.mode);
        setCitations(json.citations ?? []);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<Bot className="w-4 h-4" aria-hidden="true" />}
        title={lang === 'ar' ? 'مساعد المناقصات السياقي (أسئلة وأجوبة موثقة)' : 'Contextual Tender Assistant (Read-Only Grounded Q&A)'}
        description={
          lang === 'ar'
            ? 'اطرح أسئلة حول مستندات المناقصة وجدول الكميات والمعرفة المعتمدة مع إظهار الاستشهادات دائماً.'
            : 'Ask questions about uploaded tender documents, BOQ items, and approved company knowledge. Citations are always shown.'
        }
        actions={mode ? <Badge tone="neutral">{mode}</Badge> : undefined}
      />

      <form onSubmit={ask} className="flex items-center gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={
            lang === 'ar'
              ? 'اسأل عن الجدول الزمني، الضمانات، بنود الكميات، أو المتطلبات الفنية…'
              : 'Ask about delivery timeline, bonds, BOQ items, security controls, or scope…'
          }
          className={`${controlClass} h-9 flex-1 text-xs`}
        />
        <Button type="submit" size="sm" loading={busy} disabled={!question.trim()}>
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{lang === 'ar' ? 'اسأل' : 'Ask'}</span>
        </Button>
      </form>

      {answer && (
        <div className="rounded-lg border border-line bg-slate-50 p-3 text-xs space-y-2 whitespace-pre-wrap">
          <p className="text-slate-800">{answer}</p>
          {citations.length > 0 && (
            <div className="pt-2 border-t border-line flex flex-wrap gap-1.5">
              {citations.map((c, idx) => (
                <Badge key={idx} tone="neutral">{c}</Badge>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
