# Sales deterministic entrypoints

Paths below are relative to the ai-sales-manager skill. Preserve all current authority and live-source gates.

## Deterministic entrypoints

- Pipeline analysis: `scripts/analyze-sales.mjs`
- Audit ingestion: `scripts/report-sales-audit.mjs`; only after complete `live_read_only` analysis, using the same telemetry run key and no lead details.
- Marketing ingestion: `scripts/report-marketing-audit.mjs`; requires separately verified sources, PII-free counters and the same run key.
- Full-system dry run: `scripts/orchestrate-sales-system.mjs`
- Bounded daily Google Ads decision: `../google-ads-manager/scripts/google-ads-decision-loop.mjs`
- Morning dry run: `scripts/morning-run.mjs`; apply the [paid-media cap](paid-media-budget-policy.md).
- Capacity evidence preparation: `scripts/prepare-capacity-evidence.mjs` (pure;
  requires dated assessments, never infers capacity from owner availability alone).
  Read [capacity evidence preparation](capacity-evidence-preparation.md)
  before supplying its assessments. Missing actual observations remain UNKNOWN.
- No-write source preflight: `scripts/preflight-readonly.mjs`
- Vault boundaries: `scripts/vault-runtime.mjs`, `scripts/maya-vault-bridge.mjs`, `scripts/maya-task-production-runner.mjs`, and `scripts/claude-vault-bridge.mjs`

