import { RiskScoreResult, ScorerConfig, TransactionRiskInput, RiskFactor } from './types';
import { isEdgeCase } from './heuristics';

/**
 * =============================================================================
 * ADVISORY ONLY — THIS SDK DOES NOT AND WILL NOT BLOCK TRANSACTIONS.
 * =============================================================================
 * RiskScorer.score() returns a RiskScoreResult: a number and some text.
 * It does not call any wallet, contract, or platform API to halt, freeze,
 * reverse, or deny anything. The integrating platform is 100% responsible
 * for deciding what — if anything — to do with the score. Rule-based
 * primitives (allowlist/denylist gating, e.g. stellar-compliance-kit) are
 * what should make binding decisions; this SDK exists for the ambiguous
 * cases that pass those rules but still warrant a human look.
 *
 * If you are extending this file, do not add any method that takes an
 * enforcement action. That is out of scope for this SDK, permanently.
 * =============================================================================
 */
export class RiskScorer {
  private llmClient: ScorerConfig['llmClient'];
  private shouldEscalate: (input: TransactionRiskInput) => boolean;

  constructor(config: ScorerConfig) {
    this.llmClient = config.llmClient;
    this.shouldEscalate = config.shouldEscalateToModel ?? isEdgeCase;
  }

  /**
   * Score a transaction. Returns null if the transaction does not meet the
   * escalation heuristic — i.e. it's not ambiguous enough to warrant an LLM
   * call. Callers should treat "null" as "this SDK has nothing to add,"
   * NOT as "this transaction is safe." Rule-based checks already covered it.
   */
  async score(input: TransactionRiskInput): Promise<RiskScoreResult | null> {
    if (!this.shouldEscalate(input)) {
      return null;
    }

    const prompt = this.buildPrompt(input);
    const raw = await this.llmClient.complete(prompt);
    return this.parseResponse(raw, input);
  }

  /** Force a score regardless of the escalation heuristic — useful for
   * testing, manual review requests, or platforms that want to score
   * everything and apply their own filtering downstream. */
  async scoreForce(input: TransactionRiskInput): Promise<RiskScoreResult> {
    const prompt = this.buildPrompt(input);
    const raw = await this.llmClient.complete(prompt);
    return this.parseResponse(raw, input);
  }

  private buildPrompt(input: TransactionRiskInput): string {
    const amount = safeBigInt(input.amount);
    const largeAmountFlag = input.isFirstTimeCounterparty && amount !== null && amount >= BigInt(10_000_000_000);
    const historySource = input.recentSourceActivity ?? input.recentCounterpartyHistory ?? [];
    const rapidSequenceFlag =
      historySource.filter((tx) => input.timestamp - tx.timestamp <= 600).length >= 3;
    // A conservative, explicit list rather than a fuzzy classifier — kept in
    // sync with README "known scam typologies" section.
    const scamTypologyFlag =
      (input.platformNotes ?? '').toLowerCase().includes('drain') ||
      (input.platformNotes ?? '').toLowerCase().includes('approval') ||
      (input.platformNotes ?? '').toLowerCase().includes('romance');

    return `You are an ADVISORY risk assessment component embedded in a Stellar/Soroban
transaction compliance pipeline. Your output is a SIGNAL for human/platform
review — it is never used to autonomously block, freeze, or reverse anything.
Do not phrase your rationale as a directive ("block this", "deny this"). Phrase
it as an observation for a human reviewer ("this pattern is consistent with...").

Assess the following transaction and respond ONLY with JSON, no other text,
in exactly this shape:
{"score": <integer 0-100>, "rationale": "<2-4 sentence plain-English explanation>", "riskFactors": ["<short factor label: description>", ...]}

Transaction:
- sourceAddress: ${input.sourceAddress}
- counterpartyAddress: ${input.counterpartyAddress}
- amount: ${input.amount}
- asset: ${input.asset}
- isFirstTimeCounterparty: ${Boolean(input.isFirstTimeCounterparty)}
- counterpartyKycTier: ${input.counterpartyKycTier ?? 'none'}
- sourceKycTier: ${input.sourceKycTier ?? 'none'}
- recentCounterpartyHistoryCount: ${(input.recentCounterpartyHistory ?? []).length}
- recentSourceActivityCount: ${(input.recentSourceActivity ?? []).length}
- platformNotes: ${input.platformNotes ?? '(none)'}
- ruleCheckContext: ${input.ruleCheckContext ? JSON.stringify(input.ruleCheckContext) : '(none provided — assume it already passed rule-based allowlist/denylist checks upstream)'}

Internal triage flags (already computed, for your reference only):
- LARGE_AMOUNT_FLAG: ${largeAmountFlag}
- RAPID_SEQUENCE_FLAG: ${rapidSequenceFlag}
- SCAM_TYPOLOGY_FLAG: ${scamTypologyFlag}

Known scam typologies to consider: drainer-contract approval requests, romance-scam
slow-build funnels, fake support impersonation, rug-pull liquidity patterns,
and pig-butchering style escalating "test withdrawal" sequences.`;
  }

  private parseResponse(raw: string, input: TransactionRiskInput): RiskScoreResult {
    let parsed: { score?: number; rationale?: string; riskFactors?: string[] };
    try {
      // Models occasionally wrap JSON in markdown fences despite instructions.
      const cleaned = raw.replace(/```json|```/g, '').trim();
      parsed = JSON.parse(cleaned);
    } catch (err) {
      throw new Error(
        `[stellar-ai-risk-score] Failed to parse model response as JSON. Raw response: ${raw.slice(0, 300)}`
      );
    }

    const score = clampScore(parsed.score);
    const rationale =
      typeof parsed.rationale === 'string' && parsed.rationale.trim().length > 0
        ? parsed.rationale.trim()
        : 'Model did not return a rationale. Treat this score with reduced confidence and prefer manual review.';

    const riskFactors: RiskFactor[] = Array.isArray(parsed.riskFactors)
      ? parsed.riskFactors.map((f) => splitFactor(String(f)))
      : [];

    const degradedInput =
      (!input.counterpartyKycTier || input.counterpartyKycTier === 'none') &&
      !input.recentCounterpartyHistory?.length &&
      !input.recentSourceActivity?.length;

    return {
      score,
      rationale,
      riskFactors,
      advisoryOnly: true,
      scoredAt: Date.now(),
      modelId: this.llmClient.modelId,
      degradedInput,
    };
  }
}

function safeBigInt(amount: string): bigint | null {
  try {
    return BigInt(amount.split('.')[0]);
  } catch {
    return null;
  }
}

function clampScore(score: unknown): number {
  const n = typeof score === 'number' ? score : Number(score);
  if (Number.isNaN(n)) return 50; // unknown -> mid-range, never silently 0
  return Math.max(0, Math.min(100, Math.round(n)));
}

function splitFactor(raw: string): RiskFactor {
  const idx = raw.indexOf(':');
  if (idx === -1) return { label: raw.trim(), description: '' };
  return {
    label: raw.slice(0, idx).trim(),
    description: raw.slice(idx + 1).trim(),
  };
}
