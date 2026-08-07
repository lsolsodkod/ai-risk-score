# stellar-ai-risk-score

**An ADVISORY-ONLY AI risk-scoring layer for Stellar/Soroban transactions.**

> ⚠️ **This SDK never blocks, freezes, denies, or reverses a transaction.
> It returns a number (0–100) and a plain-English explanation. What your
> platform does with that information is entirely up to your own
> compliance logic. There is no configuration flag, no "strict mode," and
> no future version of this SDK that will change that. If you need
> enforcement, that belongs in your rule-based layer — see below.**

## What this is (and isn't)

Rule-based compliance primitives — allowlists, denylists, token-gating —
are good at clear-cut cases: *this address is sanctioned, block it. This
address is pre-approved, let it through.* [stellar-compliance-kit](https://github.com/search?q=stellar-compliance-kit)-style
rule engines already handle that job well, deterministically, and
on-chain-verifiably. This SDK does **not** replace that.

What rules are bad at is the ambiguous middle: a first-time counterparty
moving an unusually large amount, a burst of rapid sequential transfers
that *might* be structuring, a pattern that resembles a known scam
typology but isn't on any list because it's new. Today, a human reviewer
has to manually look at each of those. This SDK triages that pile: it
takes transaction + counterparty metadata (addresses, amounts, patterns,
optional off-chain KYC tier), sends the ambiguous ones to an LLM, and
comes back with a **score and a rationale** — a second opinion for a human
or a downstream policy engine, not a verdict.

```
                 ┌─────────────────────────┐
 transaction --> │ rule-based compliance    │ --[fails]--> BLOCKED (by your rules,
                 │ (e.g. stellar-           │              not by this SDK)
                 │  compliance-kit)         │
                 └───────────┬─────────────┘
                              │ passes
                              ▼
                 ┌─────────────────────────┐
                 │ stellar-ai-risk-score    │ --> { score, rationale,
                 │ (THIS SDK — ADVISORY)   │      riskFactors, advisoryOnly: true }
                 └───────────┬─────────────┘
                              │
                              ▼
                 your platform's own logic:
                 log it / queue for review / ignore it —
                 YOUR decision, not this SDK's
```

## Install

```bash
npm install stellar-ai-risk-score
```

## Quick start

```typescript
import { RiskScorer, AnthropicLLMClient } from 'stellar-ai-risk-score';

const scorer = new RiskScorer({
  llmClient: new AnthropicLLMClient(), // reads ANTHROPIC_API_KEY from env
});

// Assumes your platform's rule-based allowlist/denylist check already
// PASSED this transaction. This SDK is the follow-up opinion, not the gate.
const result = await scorer.score({
  sourceAddress: 'GABC...',
  counterpartyAddress: 'GXYZ...',
  amount: '75000000000',
  asset: 'XLM',
  timestamp: Math.floor(Date.now() / 1000),
  isFirstTimeCounterparty: true,
  counterpartyKycTier: 'none',
});

if (result === null) {
  console.log('Not ambiguous enough to escalate — rules already covered this case.');
} else {
  console.log(result.score);       // 0-100
  console.log(result.rationale);   // plain-English explanation
  console.log(result.riskFactors); // named contributing factors
  console.log(result.advisoryOnly); // always true — nothing else this SDK returns matters more
}
```

`score()` returns `null` when the transaction doesn't meet the escalation
heuristic (see `src/heuristics.ts`) — i.e. it's not ambiguous enough to be
worth an LLM call. **`null` means "this SDK has nothing to add," never
"this transaction is safe."** Your rule layer already made that call.

## What triggers an advisory score

The default heuristic (`isEdgeCase`, fully overridable via
`shouldEscalateToModel`) escalates when it sees:

- a **first-time counterparty** paired with an **unusually large amount**
- **rapid sequential transactions** in a short window (a structuring signal)
- **platform notes** flagging something worth a second look
- rule-layer output that **passed** but left contextual notes (e.g.
  "adjacent to a watchlisted address")
- a first-time counterparty with **no KYC tier at all** (ambiguous by
  default, not assumed safe)

Known scam typologies the model is prompted to consider: drainer-contract
approval requests, romance-scam slow-build funnels, fake-support
impersonation, rug-pull liquidity patterns, and pig-butchering-style
escalating "test withdrawal" sequences.

## Extension points for Rust / Soroban integration

This SDK is TypeScript and runs **off-chain** — in your indexer, relayer,
or backend service, not inside a Soroban contract. See
[`src/ruleContext.ts`](src/ruleContext.ts) for the two extension points:

1. **`RuleCheckContext`** — pass in what your rule layer (e.g.
   stellar-compliance-kit) already found, so the model has context. This
   SDK never re-evaluates or overrides that check.
2. **`toOracleRecord()`** — if you want the score visible to a Soroban
   contract for *informational* purposes (e.g. a UI risk badge via an
   oracle/attestation contract), this produces a minimal JSON-serializable
   record a companion Rust crate could consume. That companion crate isn't
   built yet — see `SETUP.md` for the tracked issue — but the shape is
   stable today so integrators can start designing against it.

A worked example against stellar-compliance-kit's actual API is in
[`examples/stellar-compliance-kit-integration.ts`](examples/stellar-compliance-kit-integration.ts)
(currently stubbed pending a pinned dependency version — tracked in
`SETUP.md`).

## Bring your own LLM

`ILLMClient` is a two-method interface (`complete(prompt)`, `modelId`).
The SDK ships:

- `AnthropicLLMClient` — production default, calls the Anthropic Messages API
- `MockLLMClient` — deterministic, no network calls, used by the test suite
  and CI so `npm test` runs without an API key

Implement `ILLMClient` yourself to plug in any other provider.

## Audit trail

Every `RiskScoreResult` includes `scoredAt`, `modelId`, and `degradedInput`
(true when the model didn't have KYC tier or transaction history context)
so you can log a defensible record of what was scored, by what, and with
how much information. Structured audit logging middleware is tracked as a
future extension — see `SETUP.md`.

## Testing

```bash
npm install
npm test              # fixture report + Jest suite, all offline (MockLLMClient)
npm run test:fixtures # just the fixture scoring report
```

Fixtures live in [`fixtures/transactions.json`](fixtures/transactions.json)
and cover both clean transactions (should NOT escalate) and flagged ones
(first-time+large-amount, rapid structuring, scam typology match, rule-layer
notes) so CI has concrete pass/fail signal on the scoring logic itself, not
just "did it compile."

## Contributing

This project is being developed in the open as part of the
[Drips Wave Stellar Program](https://drips.network/wave/stellar). See
[`SETUP.md`](SETUP.md) for scoped, open issues if you'd like to contribute.

## License

MIT — see [`LICENSE`](LICENSE).

---

**One more time, because it matters:** this SDK is a signal generator, not
a gatekeeper. It has no method, no flag, and no code path that stops a
transaction. Enforcement is your rule layer's job. This is the advisory
layer on top of it.
