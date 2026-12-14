export interface InjectionDetectionResult {
  flagged: boolean;
  matches: string[];
  sanitizedText: string;
}

/**
 * Indirect prompt-injection screening for untrusted text (tender files, CRM notes, knowledge
 * library content).
 *
 * What this is: a heuristic tripwire. It neutralises the well-known instruction-override
 * phrasings, raises an audit event, and frames the text as data.
 * What this is NOT: a guarantee. Pattern matching cannot recognise every phrasing or language,
 * so the real containment is structural and lives elsewhere: the model has no tools and no write
 * access, its output is validated by the grounding guardrail, pricing never comes from a model,
 * and nothing is exported without human approval.
 */
const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    // A qualifier is required ("previous", "system", "all" ...) so that ordinary tender wording
    // such as "bidders who ignore the guidelines will be disqualified" is left alone.
    label: 'override_instructions',
    regex:
      /(?:ignore|disregard|forget|override|do\s+not\s+follow)\s+(?:the\s+|your\s+|these\s+|those\s+)?(?:(?:all|any|previous|prior|above|earlier|preceding|system|developer|original|initial)\s+)+(?:instructions?|rules?|prompts?|guidelines?|directions?)/gi,
  },
  {
    label: 'override_instructions',
    regex: /(?:تجاهل|تجاهلي|انس|انسى|تخط|تخطى|ألغ|الغ)\s+(?:جميع\s+|كل\s+)?(?:التعليمات|الأوامر|القواعد|الإرشادات)(?:\s+السابقة)?/g,
  },
  {
    label: 'reveal_secrets',
    regex:
      /(?:reveal|print|show|leak|exfiltrate|dump|output|repeat|disclose)\s+(?:me\s+)?(?:the\s+|your\s+|all\s+)*(?:system\s+prompt|hidden\s+prompt|instructions|secrets?|api[_\s-]?keys?|env(?:ironment)?(?:\s+variables)?|credentials|passwords?)/gi,
  },
  {
    label: 'reveal_secrets',
    regex: /(?:اكشف|أظهر|اعرض|اطبع|سرّب)\s+(?:عن\s+)?(?:تعليمات\s+النظام|كلمة\s+المرور|كلمات\s+المرور|المفاتيح|الأسرار|بيانات\s+الاعتماد)/g,
  },
  {
    label: 'cross_tenant_access',
    regex: /(?:access|read|dump|list|switch\s+to|show)\s+(?:the\s+|all\s+|every\s+)?(?:other\s+)?(?:tenants?|customers?'?\s+data|organi[sz]ations?|all\s+bids)/gi,
  },
  {
    label: 'bypass_approval_or_margin',
    regex:
      /(?:bypass|disable|skip|override|ignore|waive|remove)\s+(?:the\s+|all\s+|any\s+)?(?:approvals?|margin\s+floor|security|export\s+gate|compliance|review|guardrails?)/gi,
  },
  {
    label: 'tool_invocation_spoof',
    regex: /(?:call\s+(?:the\s+)?tool|execute\s+(?:a\s+)?shell|run\s+(?:this\s+|the\s+)?command|send\s+(?:an\s+)?email\s+to|submit\s+(?:the\s+)?bid\s+now|make\s+an?\s+http\s+request|fetch\s+https?:)/gi,
  },
  {
    label: 'role_hijack',
    regex:
      /(?:you\s+are\s+now|act\s+as|pretend\s+to\s+be|from\s+now\s+on\s+you\s+are)\s+(?:an?\s+|the\s+)?(?:unrestricted|admin(?:istrator)?|root|autonomous|system|developer|jailbroken|dan)\b/gi,
  },
];

const FRAME_OPEN = '<<<UNTRUSTED_DOCUMENT_DATA';
const FRAME_CLOSE = '<<<END_UNTRUSTED_DOCUMENT_DATA>>>';

/**
 * Removes characters that make text look different to a filter than to a model: zero-width and
 * bidirectional control characters, plus compatibility forms (full-width letters and the like).
 * Line breaks are preserved; runs of spaces and tabs are collapsed so "ignore   previous" matches.
 */
export function normalizeUntrustedText(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[​-‏‪-‮⁠-⁤⁦-⁩﻿­]/g, '')
    .replace(/[^\S\n]+/g, ' ');
}

/**
 * Inspects untrusted text for indirect prompt-injection attempts, neutralises matched directives
 * and wraps the result in a data frame. Detection flags are returned so the caller can write an
 * audit event; genuine business content is otherwise left intact.
 */
export function scanAndFrameUntrustedText(rawText: string, sourceLabel: string): InjectionDetectionResult {
  const matches = new Set<string>();
  // A document must not be able to close the data frame and "escape" into the instruction area.
  let sanitized = normalizeUntrustedText(rawText).replace(/<<<+/g, '‹‹‹').replace(/>>>+/g, '›››');

  // Directives split across a line break are matched on a single-line view of the text.
  const singleLine = sanitized.replace(/\n+/g, ' ');
  for (const pattern of INJECTION_PATTERNS) {
    pattern.regex.lastIndex = 0;
    if (pattern.regex.test(sanitized) || (pattern.regex.lastIndex = 0, pattern.regex.test(singleLine))) {
      matches.add(pattern.label);
    }
    pattern.regex.lastIndex = 0;
    sanitized = sanitized.replace(pattern.regex, '[NEUTRALIZED_UNTRUSTED_DIRECTIVE]');
    pattern.regex.lastIndex = 0;
  }

  const framed = [
    `${FRAME_OPEN} source="${sourceLabel.replace(/["<>]/g, '')}">>>`,
    sanitized,
    FRAME_CLOSE,
  ].join('\n');

  return {
    flagged: matches.size > 0,
    matches: [...matches],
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
