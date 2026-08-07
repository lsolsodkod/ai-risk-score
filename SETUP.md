# SETUP.md

## Project setup

```bash
git clone <this-repo>
cd stellar-ai-risk-score
npm install
npm run build
npm test            # runs offline against MockLLMClient — no API key needed
```

To use the production Anthropic-backed scorer:

```bash
export ANTHROPIC_API_KEY=sk-ant-...
npx ts-node examples/basic-integration.ts
```

## Repo layout

```
src/
  types.ts          — TransactionRiskInput, RiskScoreResult, ILLMClient (advisory-only contract lives here)
  heuristics.ts      — deterministic pre-filter deciding what's "edge case enough" to score
  llmClients.ts      — AnthropicLLMClient (production) + MockLLMClient (tests/CI)
  scorer.ts          — RiskScorer, the main entry point
  ruleContext.ts      — extension points for stellar-compliance-kit / Soroban oracle integration
  index.ts           — public API surface
fixtures/
  transactions.json  — clean + flagged sample transactions used by tests and CI
test/
  scorer.test.ts     — Jest suite, including explicit checks that no enforcement-shaped field exists
  run-fixtures.ts    — standalone fixture runner, human-readable pass/fail report
examples/
  basic-integration.ts
  stellar-compliance-kit-integration.ts
```

## Submission context

Built for the [Drips Wave Stellar Program](https://drips.network/wave/stellar).
Positioned as a complement to `stellar-compliance-kit`'s rule-based
allowlist/denylist primitives — see README.md for the architecture diagram
and advisory-only framing. This SDK deliberately has **no** enforcement
code path, by design and permanently (see CI's `Verify advisory-only
invariant` step, which fails the build if an enforcement-shaped function
name appears in `src/`).

## Open issues (scoped for contribution)

### 1. Add explainability breakdown per risk factor
Currently `RiskFactor` is `{ label, description }` with no weighting.
Add an optional per-factor contribution score (e.g. "velocity-pattern:
+30, first-time-large-amount: +45") so reviewers can see which signal
drove the overall score, not just the final number. Should extend
`RiskScoreResult.riskFactors` without breaking existing consumers —
consider a new optional field like `weight` or `contribution`.
**Acceptance criteria:** `RiskFactor` gets an optional weight field;
`AnthropicLLMClient`'s prompt is updated to request per-factor weights;
`MockLLMClient` and fixtures updated to cover it; existing tests still pass.

### 2. Add integration guide for stellar-compliance-kit specifically
`examples/stellar-compliance-kit-integration.ts` currently stubs the
compliance-kit API shape. Once a version of `stellar-compliance-kit` is
pinned, replace the stub with a real dependency, a working end-to-end
example, and a short integration doc section covering exactly which
compliance-kit result fields map to `RuleCheckContext`.
**Acceptance criteria:** real `stellar-compliance-kit` import (no stub),
end-to-end test showing a rule-pass followed by an advisory score, doc
section added to README.

### 3. Add configurable scoring sensitivity
`isEdgeCase()` hardcodes thresholds (large-amount cutoff, rapid-sequence
window/count). Different platforms will want different sensitivity —
e.g. a high-volume remittance platform's "large amount" is different from
a peer-to-peer tipping app's. Add a `SensitivityConfig` that platforms can
pass into `ScorerConfig` to tune these thresholds without needing to
override the whole `shouldEscalateToModel` function.
**Acceptance criteria:** new optional `SensitivityConfig` type; `isEdgeCase`
accepts it as a second parameter with backward-compatible defaults; tests
covering at least two different sensitivity profiles against the existing
fixture set.

### 4. Add audit logging for all scores issued
There's currently no built-in logging/persistence layer — integrators are
expected to log `RiskScoreResult` themselves. Add an optional
`onScoreIssued` callback on `ScorerConfig` (fired for every score, whether
returned via `score()` or `scoreForce()`) so platforms can wire up
structured audit logging (e.g. to a compliance data store) without
patching the SDK. Must remain read-only/side-effect-free from the SDK's
perspective — the callback observes, it doesn't influence the score.
**Acceptance criteria:** `onScoreIssued?: (input, result) => void` added to
`ScorerConfig`; called after every successful score; documented in README
under a new "Audit logging" section; test verifying it fires with correct
arguments and that a throwing callback doesn't crash the scorer.

### 5. Add a false-positive feedback loop for score tuning
No mechanism currently exists for a platform to tell the SDK "this score
was wrong" (e.g. a human reviewer clears a flagged transaction). Design
and implement a `recordFeedback(scoredAt, correctedAssessment)` method
that persists feedback locally (e.g. append to a JSONL file or an
injectable store interface) for later offline analysis/prompt tuning.
This must NOT automatically adjust future scores in real time (that would
risk silent drift in a compliance-adjacent tool without human review of
the tuning) — it's for building a labeled dataset a maintainer can use to
manually improve prompts/heuristics later.
**Acceptance criteria:** `FeedbackStore` interface with a simple default
file-based implementation; `RiskScorer.recordFeedback()` method; explicit
doc note that this is offline-only and does not affect live scoring;
tests covering the default store implementation.

### 6. (stretch) Companion Rust crate for Soroban oracle consumption
Design (doesn't need to be a full implementation) a minimal Rust crate
that can deserialize `OracleRiskRecord` (see `src/ruleContext.ts`) for use
by a Soroban contract that wants to surface risk scores read-only (e.g. a
UI badge), with zero enforcement logic on the contract side either.
**Acceptance criteria:** a `RUST_EXTENSION.md` design doc covering the
serde-compatible struct definition and an example read-only Soroban
contract method signature; explicit note that this stays advisory/
read-only, same as the TS side.
