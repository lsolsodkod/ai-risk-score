/**
 * Basic integration example — how a platform might call this SDK after its
 * own rule-based checks (allowlist/denylist) have already passed a
 * transaction. This SDK is invoked ONLY for the follow-up advisory opinion;
 * nothing here blocks anything.
 */
import { RiskScorer, AnthropicLLMClient, TransactionRiskInput } from '../src';

async function main() {
  // In production, use AnthropicLLMClient (reads ANTHROPIC_API_KEY from env).
  const scorer = new RiskScorer({
    llmClient: new AnthropicLLMClient(),
  });

  const incomingTransaction: TransactionRiskInput = {
    sourceAddress: 'GABC...',
    counterpartyAddress: 'GXYZ...',
    amount: '75000000000', // large, in stroops
    asset: 'XLM',
    timestamp: Math.floor(Date.now() / 1000),
    isFirstTimeCounterparty: true,
    counterpartyKycTier: 'none',
  };

  // 1. Your platform's own rule-based compliance layer (e.g.
  //    stellar-compliance-kit) has ALREADY run and passed this transaction.
  //    We assume that happened before this code executes.

  // 2. Ask this SDK for an advisory opinion on the ambiguous cases.
  const result = await scorer.score(incomingTransaction);

  if (result === null) {
    console.log('No advisory score generated — transaction did not meet the escalation heuristic.');
    return;
  }

  console.log(`Advisory risk score: ${result.score}/100`);
  console.log(`Rationale: ${result.rationale}`);
  console.log(`Risk factors: ${result.riskFactors.map((f) => f.label).join(', ')}`);
  console.log(`advisoryOnly: ${result.advisoryOnly}`);

  // 3. THIS IS WHERE YOUR PLATFORM DECIDES WHAT TO DO. Examples of
  //    reasonable next steps (all implemented by YOU, not this SDK):
  //      - log the score for compliance audit trail
  //      - route to a human reviewer's queue if score > your threshold
  //      - attach the rationale to a case management ticket
  //      - do nothing, if your policy is scores are informational only
  //
  //    This SDK will never do any of the above on your behalf.
  if (result.score > 70) {
    console.log('>> Your platform might route this to manual review. This SDK did NOT block it.');
  }
}

main().catch(console.error);
