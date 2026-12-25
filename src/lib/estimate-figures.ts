/**
 * Removes estimate totals and margins from system-written notes. Versions before 2026-12-24 wrote them
 * into version notes ("Commercial estimate updated (Total SAR X, Margin Y%)"), which were then copied
 * into approval reasons and audit events, and printed in the client's Word file.
 */
export function stripEstimateFigures(text: string): string {
  return text
    .replace(/Commercial estimate updated \(Total [^)]*\)/g, 'Commercial estimate updated')
    .replace(/Gross margin \([^)]*%\) is below configured floor \([^)]*%\)/g, 'Gross margin is below the configured floor')
    .replace(/(confidential internal cost\/margin data|Two-Envelope Price Leakage scan) \([^)]*\)/g, '$1');
}
