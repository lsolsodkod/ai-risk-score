import { RiskScoreResult, RuleCheckContext } from './types';

/**
 * =============================================================================
 * EXTENSION POINT: Rust / Soroban compliance contract integration
 * =============================================================================
 * This SDK is TypeScript, running off-chain (in your indexer, relayer, or
 * backend service) — it does not run inside a Soroban contract. The
 * integration pattern is:
 *
 *   1. Your Soroban contract (e.g. built on stellar-compliance-kit's
 *      allowlist/denylist primitives) performs its rule-based gate on-chain
 *      or via a pre-flight simulation.
 *   2. If the transaction PASSES those rules but your off-chain service
 *      wants a second opinion for ambiguous cases, call RiskScorer.score()
 *      from this SDK with a RuleCheckContext describing what the rule layer
 *      already found.
 *   3. The resulting RiskScoreResult is logged / surfaced to a human
 *      reviewer / fed into YOUR OWN off-chain policy engine. It is never
 *      written back on-chain as an enforcement signal by this SDK.
 *
 * If you want the score available to a Soroban contract for informational
 * (NOT enforcement) purposes — e.g. an oracle-style read for a UI badge —
 * serialize RiskScoreResult with `toOracleRecord()` below and push it
 * through your own oracle/attestation contract. This SDK does not include
 * that contract; it only defines the shape so a companion Rust crate can
 * consume it predictably. Building that companion crate is tracked as a
 * future extension (see SETUP.md: "add integration guide for
 * stellar-compliance-kit specifically").
 * =============================================================================
 */

/** Minimal, stable, JSON-serializable record — safe to hand to a Rust/Soroban
 * consumer (e.g. via an off-chain oracle contract) without pulling in any
 * TypeScript-specific types. Deliberately excludes rationale/riskFactors
 * detail that isn't cheap to store on-chain; keep the full RiskScoreResult
 * off-chain for audit logging and human review. */
export interface OracleRiskRecord {
  score: number;
  advisoryOnly: true;
  scoredAtUnixMs: number;
  modelId: string;
}

export function toOracleRecord(result: RiskScoreResult): OracleRiskRecord {
  return {
    score: result.score,
    advisoryOnly: true,
    scoredAtUnixMs: result.scoredAt,
    modelId: result.modelId,
  };
}

/**
 * Helper to construct a RuleCheckContext from a stellar-compliance-kit-style
 * allowlist/denylist result. Adjust field names to match the actual
 * stellar-compliance-kit API shape when wiring up a real integration — this
 * is a thin adapter, kept intentionally small so it's obvious what it does
 * and does not do (it does not re-run or override the rule check).
 */
export function fromComplianceKitResult(complianceKitResult: {
  passed: boolean;
  listTier?: string;
  notes?: string[];
}): RuleCheckContext {
  return {
    source: 'stellar-compliance-kit',
    passedRuleChecks: complianceKitResult.passed,
    notes: [
      ...(complianceKitResult.listTier ? [`list-tier: ${complianceKitResult.listTier}`] : []),
      ...(complianceKitResult.notes ?? []),
    ],
  };
}
