import { RiskScorer } from '../src/scorer';
import { MockLLMClient } from '../src/llmClients';
import { TransactionRiskInput } from '../src/types';
import fixtures from '../fixtures/transactions.json';

describe('RiskScorer — advisory-only contract', () => {
  const scorer = new RiskScorer({ llmClient: new MockLLMClient() });

  it('never returns a field named block/deny/allow/action on the result', async () => {
    const input = fixtures.flagged_first_time_large_amount.input as TransactionRiskInput;
    const result = await scorer.score(input);
    expect(result).not.toBeNull();
    const keys = Object.keys(result!);
    for (const forbidden of ['block', 'deny', 'allow', 'action', 'shouldBlock', 'reject']) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it('always sets advisoryOnly to true (literal, non-configurable)', async () => {
    const input = fixtures.flagged_scam_typology.input as TransactionRiskInput;
    const result = await scorer.score(input);
    expect(result!.advisoryOnly).toBe(true);
  });

  it('returns null (does not score) for clean, unremarkable transactions', async () => {
    const input = fixtures.clean_recurring_payment.input as TransactionRiskInput;
    const result = await scorer.score(input);
    expect(result).toBeNull();
  });

  it('escalates first-time counterparty + large amount to a real score', async () => {
    const input = fixtures.flagged_first_time_large_amount.input as TransactionRiskInput;
    const result = await scorer.score(input);
    expect(result).not.toBeNull();
    expect(result!.score).toBeGreaterThanOrEqual(40);
    expect(result!.rationale.length).toBeGreaterThan(0);
    expect(result!.riskFactors.length).toBeGreaterThan(0);
  });

  it('flags rapid sequential transactions as a velocity pattern', async () => {
    const input = fixtures.flagged_rapid_structuring.input as TransactionRiskInput;
    const result = await scorer.score(input);
    expect(result).not.toBeNull();
    expect(result!.score).toBeGreaterThanOrEqual(30);
  });

  it('scoreForce always returns a result regardless of heuristic', async () => {
    const input = fixtures.clean_recurring_payment.input as TransactionRiskInput;
    const result = await scorer.scoreForce(input);
    expect(result).not.toBeNull();
    expect(typeof result.score).toBe('number');
  });

  it('clamps out-of-range scores into 0-100', async () => {
    class WeirdMock {
      readonly modelId = 'weird-mock';
      async complete(): Promise<string> {
        return JSON.stringify({ score: 250, rationale: 'test', riskFactors: [] });
      }
    }
    const weirdScorer = new RiskScorer({ llmClient: new WeirdMock() as any });
    const input = fixtures.flagged_scam_typology.input as TransactionRiskInput;
    const result = await weirdScorer.scoreForce(input);
    expect(result.score).toBeLessThanOrEqual(100);
  });

  it('marks degradedInput true when no KYC/history context is available', async () => {
    const input = fixtures.flagged_first_time_large_amount.input as TransactionRiskInput;
    const result = await scorer.score(input);
    expect(result!.degradedInput).toBe(true);
  });
});
