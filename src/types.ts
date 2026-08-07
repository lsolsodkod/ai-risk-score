/**
 * =============================================================================
 * ADVISORY-ONLY BOUNDARY — READ BEFORE MODIFYING THIS FILE
 * =============================================================================
 * This SDK produces a risk SCORE and a RATIONALE. It never returns, computes,
 * or exposes any field that means "block", "deny", "reject", "freeze", or any
 * synonym of an enforcement decision. There is no boolean anywhere in this
 * type graph that an integrator could mistake for an authorization to act
 * autonomously. If you're adding a field, ask: "could a downstream caller
 * treat this as a decision instead of an input to their own decision?" If
 * yes, don't add it here — that logic belongs in the integrating platform's
 * own compliance layer (e.g. stellar-compliance-kit's rule primitives).
 * =============================================================================
 */

/** Off-chain KYC tier info, if the integrating platform has it. Optional by design —
 * many Stellar/Soroban use cases are permissionless and won't have this. */
export type KycTier = 'none' | 'basic' | 'verified' | 'institutional';

/** A single prior transaction between the same two parties, used to build pattern context. */
export interface PriorTransaction {
  /** Unix timestamp (seconds) */
  timestamp: number;
  amount: string;
  asset: string;
}

/**
 * Everything the integrating platform knows about a transaction and its
 * counterparty at the moment it wants an advisory opinion. All fields beyond
 * the address/amount are optional — the scorer degrades gracefully with
 * partial data, it just says so in the rationale.
 */
export interface TransactionRiskInput {
  /** Source account (G... or M... Stellar address, or a Soroban contract address) */
  sourceAddress: string;
  /** Destination / counterparty address */
  counterpartyAddress: string;
  /** Amount as a string to preserve precision (stroops or asset-native units — be consistent) */
  amount: string;
  /** Asset code, e.g. "XLM", "USDC:GA5Z...", or a Soroban token contract id */
  asset: string;
  /** Unix timestamp (seconds) of this transaction */
  timestamp: number;

  /** Has this SDK / the caller seen this counterparty before? */
  isFirstTimeCounterparty?: boolean;
  /** Off-chain KYC tier for the counterparty, if the platform maintains one */
  counterpartyKycTier?: KycTier;
  /** Off-chain KYC tier for the source account, if known */
  sourceKycTier?: KycTier;
  /** Recent prior transactions between these two parties (for structuring / velocity detection) */
  recentCounterpartyHistory?: PriorTransaction[];
  /** Recent transactions FROM the source account to ANY counterparty, for velocity patterns */
  recentSourceActivity?: PriorTransaction[];
  /** Free-text notes the platform wants surfaced to the model (e.g. "flagged by user report") */
  platformNotes?: string;

  /**
   * Output of the platform's OWN rule-based checks (allowlist/denylist gating),
   * already performed BEFORE this SDK is invoked. This SDK only runs on
   * transactions that already PASSED those checks — see ruleContext.ts.
   * This is context for the model, never re-evaluated or overridden here.
   */
  ruleCheckContext?: RuleCheckContext;
}

/** What the rule-based layer (e.g. stellar-compliance-kit) already decided, for context only. */
export interface RuleCheckContext {
  /** e.g. "stellar-compliance-kit" */
  source: string;
  /** Did the transaction pass the allowlist/denylist gate? This SDK assumes true —
   * if false, the platform's rule engine should have already stopped the transaction
   * and this SDK should not be the thing invoked. */
  passedRuleChecks: boolean;
  /** Any rule-engine metadata worth surfacing (e.g. "counterparty on watchlist tier 2") */
  notes?: string[];
}

/** A single contributing factor identified by the model, for basic explainability.
 * Full per-factor weighted breakdowns are tracked as a future extension — see
 * SETUP.md issue "add explainability breakdown per risk factor". */
export interface RiskFactor {
  label: string;
  description: string;
}

/**
 * The ONLY output this SDK produces. Notice what's absent: no `block`, no
 * `allow`, no `action`, no `severity` that maps to an enforcement tier. Just
 * a score and words. What the integrating platform DOES with this is
 * entirely up to their own compliance logic.
 */
export interface RiskScoreResult {
  /** 0 (no concern) to 100 (high concern). This is a SIGNAL, not a VERDICT. */
  score: number;
  /** Plain-English explanation a human compliance reviewer can read and act on. */
  rationale: string;
  /** Named factors that contributed to the score, most significant first. */
  riskFactors: RiskFactor[];
  /** Always true. Present as a literal, load-bearing field — see README. */
  advisoryOnly: true;
  /** Unix timestamp (ms) the score was generated, for audit logging. */
  scoredAt: number;
  /** Which model/provider produced this score, for audit logging. */
  modelId: string;
  /** True if the input was missing data the model would have liked (e.g. no history). */
  degradedInput: boolean;
}

/**
 * Pluggable LLM client interface. Bring your own provider — the SDK ships
 * with an Anthropic-backed implementation and a deterministic mock for
 * tests/CI, but any provider can be adapted to this interface.
 */
export interface ILLMClient {
  /** Given a fully-formed prompt, return raw model text. The scorer is
   * responsible for parsing it — this interface stays provider-agnostic. */
  complete(prompt: string): Promise<string>;
  /** Identifier surfaced in RiskScoreResult.modelId for audit trails. */
  readonly modelId: string;
}

export interface ScorerConfig {
  llmClient: ILLMClient;
  /**
   * Extension point: only run the LLM assessment when true. Defaults to a
   * heuristic that flags "edge cases" (first-time + large amount, velocity
   * patterns, etc.) so obviously-clean transactions don't burn an LLM call.
   * Platforms can override with their own gating function.
   */
  shouldEscalateToModel?: (input: TransactionRiskInput) => boolean;
}
