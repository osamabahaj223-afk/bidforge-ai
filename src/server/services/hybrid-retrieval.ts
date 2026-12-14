export interface HybridAssetInput {
  id: string;
  versionId: string;
  title: string;
  category: string;
  tags: string;
  content: string;
  sourceProvenance: string;
}

export interface HybridRankedAsset extends HybridAssetInput {
  hybridScore: number;
  matchedTokens: string[];
}

export interface ClaimGroundingCheck {
  supported: boolean;
  supportScore: number;
  matchedTerms: string[];
  warning?: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'will', 'shall', 'must',
  'are', 'was', 'were', 'have', 'has', 'had', 'not', 'but', 'all', 'any', 'can', 'per',
  'في', 'من', 'على', 'إلى', 'عن', 'مع', 'هذا', 'هذه', 'التي', 'الذي', 'أن', 'أو',
]);

export function tokenizeBilingual(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06ff]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
}

export function rankKnowledgeHybrid(query: string, assets: HybridAssetInput[]): HybridRankedAsset[] {
  const queryTokens = Array.from(new Set(tokenizeBilingual(query)));
  if (queryTokens.length === 0) {
    return assets.map((a) => ({ ...a, hybridScore: 0.1, matchedTokens: [] }));
  }

  const N = Math.max(1, assets.length);
  const docFreq = new Map<string, number>();
  const assetTokenLists = assets.map((a) => {
    const tokens = tokenizeBilingual(`${a.title} ${a.category} ${a.tags} ${a.content}`);
    const unique = new Set(tokens);
    for (const t of unique) {
      docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
    }
    return tokens;
  });

  const ranked: HybridRankedAsset[] = assets.map((asset, idx) => {
    const docTokens = assetTokenLists[idx] ?? [];
    const tf = new Map<string, number>();
    for (const t of docTokens) tf.set(t, (tf.get(t) ?? 0) + 1);

    let bm25Like = 0;
    const matchedTokens: string[] = [];
    const titleLower = `${asset.title} ${asset.tags}`.toLowerCase();

    for (const qt of queryTokens) {
      const freq = tf.get(qt) ?? 0;
      if (freq > 0) {
        matchedTokens.push(qt);
        const df = docFreq.get(qt) ?? 1;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        const tfNorm = (freq * 1.5) / (freq + 0.5 + 0.5 * (docTokens.length / 80));
        const titleBoost = titleLower.includes(qt) ? 1.4 : 1.0;
        bm25Like += idf * tfNorm * titleBoost;
      }
    }

    const coverage = matchedTokens.length / queryTokens.length;
    const hybridScore = Number((bm25Like * 0.7 + coverage * 3.0).toFixed(4));

    return {
      ...asset,
      hybridScore,
      matchedTokens,
    };
  });

  return ranked.sort((a, b) => b.hybridScore - a.hybridScore);
}

export function verifyClaimGrounding(claimText: string, citedContent: string): ClaimGroundingCheck {
  const claimTokens = Array.from(new Set(tokenizeBilingual(claimText)));
  if (claimTokens.length === 0) {
    return { supported: true, supportScore: 1, matchedTerms: [] };
  }

  const citeSet = new Set(tokenizeBilingual(citedContent));
  const matchedTerms = claimTokens.filter((t) => citeSet.has(t));
  const supportScore = Number((matchedTerms.length / claimTokens.length).toFixed(3));
  const supported = supportScore >= 0.15;

  return {
    supported,
    supportScore,
    matchedTerms,
    warning: supported
      ? undefined
      : `Low semantic overlap (${supportScore}) between claim and cited source excerpt. Human reviewer should verify support.`,
  };
}
