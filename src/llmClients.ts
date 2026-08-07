import { ILLMClient } from './types';

/**
 * Default provider: Anthropic's Messages API. Requires ANTHROPIC_API_KEY in
 * the environment. Swap in any other provider by implementing ILLMClient —
 * the scorer doesn't care which model produced the text.
 */
export class AnthropicLLMClient implements ILLMClient {
  readonly modelId: string;
  private apiKey: string;

  constructor(options?: { apiKey?: string; model?: string }) {
    const apiKey = options?.apiKey ?? process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error(
        '[stellar-ai-risk-score] AnthropicLLMClient requires an API key. ' +
          'Pass { apiKey } or set ANTHROPIC_API_KEY. For tests/CI use MockLLMClient instead.'
      );
    }
    this.apiKey = apiKey;
    this.modelId = options?.model ?? 'claude-sonnet-4-6';
  }

  async complete(prompt: string): Promise<string> {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.modelId,
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`[stellar-ai-risk-score] Anthropic API error ${response.status}: ${body}`);
    }

    const data = (await response.json()) as {
      content: Array<{ type: string; text?: string }>;
    };
    const textBlock = data.content.find((b) => b.type === 'text');
    if (!textBlock?.text) {
      throw new Error('[stellar-ai-risk-score] Anthropic API returned no text content');
    }
    return textBlock.text;
  }
}

/**
 * Deterministic mock client for tests and CI — no network calls, no API
 * key required. Produces a score from simple, transparent rules that mimic
 * (but do not attempt to fully replicate) what an LLM assessment would
 * surface, so the fixture test suite can run in CI without network access.
 *
 * This is NOT meant to be a production scoring engine — it's a stand-in so
 * `npm test` works offline. Real usage should use AnthropicLLMClient or
 * another ILLMClient implementation.
 */
export class MockLLMClient implements ILLMClient {
  readonly modelId = 'mock-deterministic-v1';

  async complete(prompt: string): Promise<string> {
    // The scorer embeds structured markers in the prompt so this mock can
    // reason about them without re-implementing a full parser. Real LLM
    // clients don't need this — they just read the natural-language prompt.
    const firstTime = /isFirstTimeCounterparty:\s*true/i.test(prompt);
    const largeAmount = /LARGE_AMOUNT_FLAG:\s*true/i.test(prompt);
    const rapidSequence = /RAPID_SEQUENCE_FLAG:\s*true/i.test(prompt);
    const scamMatch = /SCAM_TYPOLOGY_FLAG:\s*true/i.test(prompt);
    const noKyc = /counterpartyKycTier:\s*none/i.test(prompt);

    let score = 10;
    const factors: string[] = [];

    if (firstTime && largeAmount) {
      score += 45;
      factors.push('first-time-large-amount: New counterparty receiving an unusually large amount for a first interaction.');
    }
    if (rapidSequence) {
      score += 30;
      factors.push('velocity-pattern: Multiple transactions in a short window, a pattern consistent with structuring.');
    }
    if (scamMatch) {
      score += 40;
      factors.push('typology-match: Transaction pattern resembles a known scam typology (e.g. drainer approval, romance-scam funnel).');
    }
    if (noKyc && firstTime) {
      score += 10;
      factors.push('no-kyc-context: No KYC tier available for a first-time counterparty, limiting confidence.');
    }

    score = Math.min(score, 97);

    const rationale = factors.length
      ? `Advisory assessment (mock): elevated concern due to ${factors.length} factor(s). ` +
        `This is a signal for review, not a decision — no action has been taken automatically.`
      : `Advisory assessment (mock): no strong risk indicators found in the provided data. ` +
        `This is a signal for review, not a decision — no action has been taken automatically.`;

    return JSON.stringify({ score, rationale, riskFactors: factors });
  }
}
