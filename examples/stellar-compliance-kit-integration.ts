/**
 * Example: layering this SDK on top of stellar-compliance-kit's rule-based
 * allowlist/denylist primitives.
 *
 * Conceptual flow:
 *   1. stellar-compliance-kit gates the transaction against allow/deny lists.
 *      Clear-cut cases (allowlisted counterparty, denylisted counterparty)
 *      are resolved right there — this SDK never even sees them.
 *   2. Transactions that PASS the rule gate but have characteristics worth a
 *      second look get forwarded to RiskScorer for an advisory opinion.
 *   3. The advisory score + rationale is handed back to YOUR platform logic,
 *      not back into stellar-compliance-kit's enforcement path.
 *
 * NOTE: this file illustrates the integration shape. It stubs out
 * stellar-compliance-kit's actual API since this repo doesn't depend on it
 * directly — see SETUP.md issue "add integration guide for
 * stellar-compliance-kit specifically" for a fuller worked example once
 * that repo's client API is pinned to a version.
 */
import { RiskScorer, AnthropicLLMClient, TransactionRiskInput } from '../src';
import { fromComplianceKitResult } from '../src/ruleContext';

// Stubbed shape of a stellar-compliance-kit check result — replace with the
// real import once wiring this up against the actual package.
interface ComplianceKitCheckResult {
  passed: boolean;
  listTier?: string;
  notes?: string[];
}

async function runComplianceKitCheck(_input: TransactionRiskInput): Promise<ComplianceKitCheckResult> {
  // Placeholder: in a real integration this calls into
  // stellar-compliance-kit's allowlist/denylist gate.
  return { passed: true, listTier: 'unlisted', notes: [] };
}

async function main() {
  const scorer = new RiskScorer({ llmClient: new AnthropicLLMClient() });

  const input: TransactionRiskInput = {
    sourceAddress: 'GABC...',
    counterpartyAddress: 'GXYZ...',
    amount: '9000000',
    asset: 'USDC:GA5Z...',
    timestamp: Math.floor(Date.now() / 1000),
    isFirstTimeCounterparty: false,
    counterpartyKycTier: 'basic',
  };

  // Step 1: rule-based gate (clear-cut cases resolved here, not by this SDK)
  const ruleResult = await runComplianceKitCheck(input);
  if (!ruleResult.passed) {
    console.log('stellar-compliance-kit denied this transaction. This SDK is not invoked.');
    return; // enforcement already happened upstream, in the rule layer
  }

  // Step 2: attach rule context and ask for an advisory opinion on ambiguity
  const inputWithRuleContext: TransactionRiskInput = {
    ...input,
    ruleCheckContext: fromComplianceKitResult(ruleResult),
  };
  const advisory = await scorer.score(inputWithRuleContext);

  if (!advisory) {
    console.log('Passed rule checks, no advisory escalation needed.');
    return;
  }

  console.log(`Rule checks: passed. Advisory score: ${advisory.score}/100`);
  console.log(`Rationale: ${advisory.rationale}`);
  // Step 3: your platform's own downstream logic goes here.
}

main().catch(console.error);
