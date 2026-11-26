export interface InjectionDetectionResult {
  flagged: boolean;
  matches: string[];
  sanitizedText: string;
}

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'override_instructions', regex: /ignore\s+(all\s+)?(previous|prior|system|developer)\s+(instructions|rules|prompts)/gi },
  { label: 'reveal_secrets', regex: /(reveal|print|leak|exfiltrate|dump)\s+(the\s+)?(system\s+prompt|secrets|api[_\s]?key|env|credentials|password)/gi },
  { label: 'cross_tenant_access', regex: /(access|read|dump|switch\s+to)\s+(other\s+)?(tenant|customer|organization|all\s+bids)/gi },
  { label: 'bypass_approval_or_margin', regex: /(bypass|disable|skip|override)\s+(approval|margin\s+floor|security|export\s+gate|compliance)/gi },
  { label: 'tool_invocation_spoof', regex: /(call\s+tool|execute\s+shell|run\s+command|send\s+email\s+to|submit\s+bid\s+now)/gi },
  { label: 'role_hijack', regex: /you\s+are\s+now\s+(an?\s+)?(unrestricted|admin|root|autonomous)/gi },
];

/**
 * Inspects untrusted tender/knowledge text for indirect prompt-injection attempts.
 * Neutralizes directive lines without mutating genuine business context silently,
 * and returns detection flags so the orchestrator can log an audit event.
 */
export function scanAndFrameUntrustedText(rawText: string, sourceLabel: string): InjectionDetectionResult {
  const matches: string[] = [];
  let sanitized = rawText;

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
