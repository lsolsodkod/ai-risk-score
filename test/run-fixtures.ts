/**
 * Standalone fixture runner. Runs the scorer against every fixture in
 * fixtures/transactions.json and checks each fixture's expectations
 * (expectEscalation, expectScoreAtLeast). Exits non-zero on any failure so
 * CI fails loudly. This is separate from the Jest suite so CI can run a
 * human-readable report even in environments without Jest configured.
 */
import { RiskScorer } from '../src/scorer';
import { MockLLMClient } from '../src/llmClients';
import { TransactionRiskInput } from '../src/types';
import fixturesJson from '../fixtures/transactions.json';

interface Fixture {
  description: string;
  expectEscalation: boolean;
  expectScoreAtLeast?: number;
  input: TransactionRiskInput;
}

async function main() {
  const scorer = new RiskScorer({ llmClient: new MockLLMClient() });
  const fixtures = fixturesJson as unknown as Record<string, Fixture>;

  let failures = 0;
  console.log('=== stellar-ai-risk-score fixture report (advisory-only) ===\n');

  for (const [name, fixture] of Object.entries(fixtures)) {
    const result = await scorer.score(fixture.input);
    const escalated = result !== null;

    let ok = escalated === fixture.expectEscalation;
    if (ok && fixture.expectScoreAtLeast !== undefined) {
      ok = result !== null && result.score >= fixture.expectScoreAtLeast;
    }

    console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}`);
    console.log(`  ${fixture.description}`);
    console.log(`  escalated: ${escalated} (expected ${fixture.expectEscalation})`);
    if (result) {
      console.log(`  score: ${result.score} | rationale: ${result.rationale}`);
      console.log(`  advisoryOnly: ${result.advisoryOnly} (must always be true)`);
    }
    console.log('');

    if (!ok) failures++;
  }

  if (failures > 0) {
    console.error(`${failures} fixture(s) failed.`);
    process.exit(1);
  }
  console.log('All fixtures passed.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
