'use client';

import React, { useState } from 'react';
import { Bot, Send } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { controlClass } from '../ui/FormField';

export function TenderAssistantPanel({ bidId }: { bidId: string }) {
  const { tr } = useI18n();
  const { lang } = useI18n();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [mode, setMode] = useState<string | null>(null);
  const [citations, setCitations] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    setError(null);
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
      } else {
        const json = await res.json().catch(() => null);
        setError(
          (json && typeof json.error === 'string' && json.error) ||
            (lang === 'ar' ? 'تعذر الحصول على إجابة. حاول مرة أخرى.' : tr('The assistant could not answer. Please try again.'))
        );
      }
    } catch {
      setError(lang === 'ar' ? 'تعذر الاتصال بالخادم. حاول مرة أخرى.' : tr('Could not reach the server. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4">
      <CardHeader
        icon={<Bot className="w-4 h-4" aria-hidden="true" />}
        title={lang === 'ar' ? 'مساعد المناقصات السياقي (أسئلة وأجوبة موثقة)' : tr('Contextual Tender Assistant (Read-Only Grounded Q&A)')}
        description={
          lang === 'ar'
            ? 'اطرح أسئلة حول مستندات المناقصة وجدول الكميات والمعرفة المعتمدة مع إظهار الاستشهادات دائماً.'
            : tr('Ask questions about uploaded tender documents, BOQ items, and approved company knowledge. Citations are always shown.')
        }
        actions={mode ? <Badge tone="neutral">{modeLabel(mode, lang)}</Badge> : undefined}
      />

      <form onSubmit={ask} className="flex items-center gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={
            lang === 'ar'
              ? 'اسأل عن الجدول الزمني، الضمانات، بنود الكميات، أو المتطلبات الفنية…'
              : tr('Ask about delivery timeline, bonds, BOQ items, security controls, or scope…')
          }
          className={`${controlClass} h-9 flex-1 text-xs`}
        />
        <Button type="submit" size="sm" loading={busy} disabled={!question.trim()}>
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{lang === 'ar' ? 'اسأل' : tr('Ask')}</span>
        </Button>
      </form>

      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}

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

function modeLabel(mode: string, lang: string): string {
  if (mode === 'llm') return lang === 'ar' ? 'صاغها نموذج الذكاء الاصطناعي' : 'Worded by the AI model';
  if (mode === 'deterministic_grounded') return lang === 'ar' ? 'مطابقة مباشرة للأدلة' : 'Direct evidence match';
  return mode;
}
