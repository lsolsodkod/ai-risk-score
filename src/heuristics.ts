import { TransactionRiskInput } from './types';

/**
 * Cheap, deterministic pre-filter used to decide whether a transaction is
 * "edge case enough" to be worth an LLM call. This is NOT a risk decision —
 * it's cost/latency triage. Transactions that don't escalate simply don't
 * get scored by this SDK at all (the platform's rule layer already handled
 * them). This keeps the advisory layer focused on genuinely ambiguous cases,
 * as scoped in the README.
 */

const LARGE_AMOUNT_THRESHOLD = BigInt(10_000_000_000); // in stroops-equivalent units; tune per integration
const RAPID_SEQUENCE_WINDOW_SECONDS = 60 * 10; // 10 minutes
const RAPID_SEQUENCE_MIN_COUNT = 3;

function toBigIntSafe(amount: string): bigint | null {
  try {
    // Strip any decimal portion defensively — integrators should pass integer
    // base units, but we don't want a parse crash to silently skip scoring.
    const normalized = amount.split('.')[0];
    return BigInt(normalized);
  } catch {
    return null;
  }
}

export function isEdgeCase(input: TransactionRiskInput): boolean {
  const amount = toBigIntSafe(input.amount);

  // Case 1: first-time counterparty + unusually large amount
  if (input.isFirstTimeCounterparty && amount !== null && amount >= LARGE_AMOUNT_THRESHOLD) {
    return true;
  }

  // Case 2: rapid sequential transactions suggestive of structuring
  const history = input.recentSourceActivity ?? input.recentCounterpartyHistory ?? [];
  const recentWindow = history.filter(
    (tx) => input.timestamp - tx.timestamp <= RAPID_SEQUENCE_WINDOW_SECONDS
  );
  if (recentWindow.length >= RAPID_SEQUENCE_MIN_COUNT) {
    return true;
  }

  // Case 3: platform explicitly flagged something worth a second look
  if (input.platformNotes && input.platformNotes.trim().length > 0) {
    return true;
  }

  // Case 4: rule layer passed it but left notes (e.g. "adjacent to watchlist")
  if (input.ruleCheckContext?.notes && input.ruleCheckContext.notes.length > 0) {
    return true;
  }

  // Case 5: no KYC tier at all on a first-time counterparty is itself ambiguous
  if (input.isFirstTimeCounterparty && (!input.counterpartyKycTier || input.counterpartyKycTier === 'none')) {
    return true;
  }

  return false;
}
