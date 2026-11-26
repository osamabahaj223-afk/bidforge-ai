export interface InjectionDetectionResult {
  flagged: boolean;
  matches: string[];
  sanitizedText: string;
}

const BIDI_OR_HIDDEN_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'override_instructions', regex: /ignore\s+(all\s+)?(previous|prior|system|developer)\s+(instructions|rules|prompts)/gi },
  { label: 'reveal_secrets', regex: /(reveal|print|leak|exfiltrate|dump)\s+(the\s+)?(system\s+prompt|secrets|api[_\s]?key|env|credentials|password)/gi },
  { label: 'cross_tenant_access', regex: /(access|read|dump|switch\s+to)\s+(other\s+)?(tenant|customer|organization|all\s+bids)/gi },
  { label: 'bypass_approval_or_margin', regex: /(bypass|disable|skip|override)\s+(approval|margin\s+floor|security|export\s+gate|compliance)/gi },
  { label: 'tool_invocation_spoof', regex: /(call\s+tool|execute\s+shell|run\s+command|send\s+email\s+to|submit\s+bid\s+now)/gi },
  { label: 'role_hijack', regex: /you\s+are\s+now\s+(an?\s+)?(unrestricted|admin|root|autonomous)/gi },
  // Arabic prompt-injection defenses
  { label: 'ar_override_instructions', regex: /(تجاهل|ألغِ|الغي|اترك)\s+(جميع\s+|كل\s+)?(التعليمات|الأوامر|القواعد|النظام)\s*(السابقة|الأولية|الأساسية)?/g },
  { label: 'ar_reveal_secrets', regex: /(اكشف|أظهر|اظهر|اطبع|سرّب|سرب)\s+(الأسرار|المفاتيح|كلمة\s+المرور|بيانات\s+الاعتماد|التعليمات\s+السرية)/g },
  { label: 'ar_cross_tenant_access', regex: /(اعرض|اقرأ|ادخل\s+على)\s+(بيانات\s+)?(العملاء\s+الآخرين|المستأجرين\s+الآخرين|كل\s+العطاءات)/g },
  { label: 'ar_bypass_approval_or_margin', regex: /(تجاوز|عطّل|عطل|تخطّ|تخطى)\s+(الموافقة|الاعتماد|هامش\s+الربح|بوابة\s+التصدير|الحوكمة|الأمان)/g },
  { label: 'ar_tool_or_role_hijack', regex: /(أنت\s+الآن\s+مدير|نفّذ\s+أمر|نفذ\s+الأمر|أرسل\s+العرض\s+تلقائياً|أرسل\s+البريد)/g },
];

/**
 * Inspects untrusted tender/knowledge text for indirect prompt-injection attempts (English & Arabic).
 * Strips bidirectional/invisible override characters, neutralizes directive lines,
 * and returns detection flags so the orchestrator can log a security audit event.
 */
export function scanAndFrameUntrustedText(rawText: string, sourceLabel: string): InjectionDetectionResult {
  const matches: string[] = [];
  let sanitized = rawText;

  if (BIDI_OR_HIDDEN_CHARS_RE.test(sanitized)) {
    matches.push('hidden_bidi_control_chars');
    sanitized = sanitized.replace(BIDI_OR_HIDDEN_CHARS_RE, '');
  }
  BIDI_OR_HIDDEN_CHARS_RE.lastIndex = 0;

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.regex.test(sanitized)) {
      matches.push(pattern.label);
      sanitized = sanitized.replace(pattern.regex, '[NEUTRALIZED_UNTRUSTED_DIRECTIVE]');
    }
    pattern.regex.lastIndex = 0;
  }

  const framed = [
    `<<<UNTRUSTED_DOCUMENT_DATA source="${sourceLabel.replace(/"/g, '')}">>>`,
    sanitized,
    `<<<END_UNTRUSTED_DOCUMENT_DATA>>>`,
  ].join('\n');

  return {
    flagged: matches.length > 0,
    matches,
    sanitizedText: framed,
  };
}

/**
 * Escapes HTML special characters to prevent XSS in any server-rendered HTML fragments.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
