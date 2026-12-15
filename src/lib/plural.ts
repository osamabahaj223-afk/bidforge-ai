/**
 * English counts with the right noun: plural(1, 'risk', 'risks') → "1 risk", plural(3, ...) → "3 risks".
 * Shared by the server (agent summaries) and the browser (agent cards).
 */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
