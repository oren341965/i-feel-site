# Oren local runtime template

## Native morning launch evidence

The managed CLI reads the existing Task Scheduler COM instance and its live
process ancestry before business work. It certifies a wake only when a unique
running instance's engine PID is a dedicated task engine ancestor of this exact
Node/PowerShell launcher (or is the exact PowerShell action itself), the registered
action/config match, and timestamps are fresh in the regular 05:00 Jerusalem
window. Shared service ancestry, a manual call, stale metadata or missing access
remain unverified. No event logging, permission or schedule is changed.

A verified snapshot is saved once under local `state/scheduled-execution/` and
copied to Vault `AI-Sales/_logs/scheduled-execution/`. Its SHA-256 is bound to the
same running/terminal parent journal evidence reference. Historical files are
never replaced. A missing Vault copy is reported separately. Review the snapshot,
both journal bindings, the 14 child receipts/digests and Maya's original H03
proof independently before certifying the full chain. Capture alone never
changes `verifiedAutonomous` or the historical handoff's `scheduledWakeVerified`.
Task Scheduler COM does not expose the trigger reason. `triggerReasonVerified`
therefore remains false: a manual Task Scheduler Run exactly inside the regular
window cannot be excluded by this snapshot alone. Keep that limit explicit and
do not promote this evidence into full autonomous certification.

Native property contract: https://learn.microsoft.com/en-us/windows/win32/taskschd/runningtask

The intended runtime root is `C:\ifeel-sales`. Repository files are templates only; installation is a separate approved step. Do not register Task Scheduler jobs in phase A.

Meta is outside Shark's workflow scope per Oren's 2026-11-28 instruction. `morning-run.mjs` and `preflight-readonly.mjs` skip its collector even when old host configuration says connected/liveVerified. The report marks it `EXCLUDED_BY_OWNER_TEMPORARY`, with no synthetic spend or lead counts. Existing Google/Monday/attribution failures still block their dependent work. The total paid-media budget guard still treats missing Meta spend as incomplete evidence if the budget policy includes Meta; it does not abort the read-only sales run or authorize an increase. Deploy this canonical skill through the managed installer after merge; do not change secrets, connector flags or schedules to implement the exclusion.

```text
C:\ifeel-sales\
  data\
  state\
  cache\
  jobs\
  bus\
  logs\
  config\
```

- Keep the active SQLite database under `data\` and back it up locally according to an approved retention policy.
- Keep configuration without credentials in `config\`; credentials must use an approved secret store or environment variables.
- A sanitized deterministic Monday snapshot may be configured from `state\monday-sales-baseline-*.json`.
  The runtime validates freshness, schema, aggregate reconciliation and absence of operational rows
  before exposing `LOCAL_SNAPSHOT_READ_ONLY`. This is capacity/brief evidence only and never changes
  `connections.monday.connected` or `liveVerified`.
- When the verified read-only Monday bridge is configured, the morning runner first performs a complete
  paginated board read, atomically refreshes that sanitized aggregate snapshot, and writes a local
  `monday-repair-preview-current.json` containing item IDs and repair codes but no customer or employee
  names. It then refreshes the attribution snapshot from a separate complete read. Either reconciliation
  failure stops the morning run; neither refresh can write to Monday.
- A successful Monday refresh also atomically saves the complete PII-free
  `analysisEvidence` projection as `state\sales-analysis-current.json`. Configure
  decision `salesAnalysis` to that file and decision `attribution` to the existing
  refreshed attribution snapshot after read-back verification. The older aggregate
  snapshot lacks treatment and reconciliation fields and cannot replace this input.
  Failed refreshes preserve the prior evidence time; decision readiness still
  rejects evidence older than 24 hours or inconsistent source populations.
- The qualified-lead producer accepts only an approved private CRM export inside the runtime, derives
  opaque identity keys with a machine-local HMAC credential, and emits the strict PII-free snapshot under
  `data\` or `state\`. The installer never creates that credential or fabricates business classifications.
- Approved capacity policy: 4 business-hour response SLA, 7 business days from plans to proposal,
  at most 5 active unowned leads, follow-up backlog at most 20, and zero unattended critical service
  cases. A measured breach writes `state\urgent-alert-current.json` and appears at the top of the Daily
  Oren Brief. Capacity alerts name Oren; critical-service alerts name Oren and Arik. The artifact does
  not send externally until a delivery channel and exact recipient identities receive separate approval.
- Oren's 2026-10-24 decision sets the business reporting target to 9 qualified leads per week
  (4 villas, 2 electrical contractors, 3 new BMS companies) and the monthly paid-media ceiling
  to ILS 4,000. The template supplies these defaults to new/missing configuration; upgrades
  preserve an existing owner target as one atomic value and preserve an existing monthly cap.
  Updating an existing host to the newly approved values is a separate scoped config change.
  Invalid/null configured targets remain invalid for the readiness validator, not silently repaired.
  Report progress through `businessLeadGoal`; the legacy Ads write-policy hold at five remains
  separate. `POLICY_TARGET_MISMATCH` must not be bypassed. This decision neither changes live
  campaign budgets nor renews authorization, enables writes, or changes maturity/schedulers.
- Set `VAULT_ROOT` in each machine's local `config.json`; never commit the machine-specific path.
- Copy aggregate snapshots to the Vault only after a future maturity/approval change.
- `morning-run.mjs` may write `state/system-state.json`, one daily local log, one local Daily Oren Brief, one idempotent dry-run request under `${VAULT_ROOT}/AI-Sales/_bus/to-claude`, and one idempotent Maya `SYSTEM_TEST_RESPONSE`. It performs no external send or platform mutation.
- The installed `run-morning-dry-run.ps1` launcher records a bounded local failure artifact under `logs\morning-run-failure-YYYY-MM-DD.json` when the Node process exits non-zero. The artifact contains only a classified failure code, exit code, timestamp and zero-action safety counters; it must not copy raw command output, credentials or customer data.
- `maya-vault-bridge.mjs` may write an Oren-requested immutable Maya Assignment to `manager-to-maya`, read correlated ACK/Result messages from `maya-to-manager`, and persist the derived task state under `state/maya-tasks`. It never treats an isolated test as production completion and never performs the Monday mutation itself. Its production path is disabled by default and accepts an external action only through a commissioned, idempotent host adapter after live control, action-authorization, exact-content preview, customer identity, cross-channel and duplicate gates all pass.
- `maya-task-production-runner.mjs` is the installed production caller for that bridge. It accepts fresh bounded evidence only over stdin, prepares a five-minute PII-free action record, and completes only from a matching verified receipt. It never automates a browser, stores message content, writes Monday or changes credentials. An unresolved prepared record blocks another attempt so a crash cannot silently duplicate a send.
- `evening-close.mjs` remains proposal-only and does not archive or move messages at maturity 0.
- Install idempotently with `scripts/workstations/install-oren-sales-runtime.ps1 -VaultRoot <vault>`. The installer merges missing non-secret defaults into an existing config, preserves credential paths, records a 90-day baseline start, installs a local dry-run launcher and does not register Task Scheduler.
- The installed launcher uses `run-morning-managed.mjs` and the host-local I FEEL MANAGEMENT DPAPI wrapper. It reports one stable `morning-sales-YYYYMMDD` run as `running` and then exactly one terminal `succeeded` or `failed` state. Only aggregate counters and a sanitized evidence reference leave the host; customer data, prompts, tokens and absolute paths never enter telemetry.
- The telemetry subprocess has a hard 75-second timeout. A hung control-plane call is terminated and reported as a visible failure; it never leaves the local morning run stuck indefinitely.
- Telemetry is evidence, not authority. It does not enable Maya, external sends, Monday writes, advertising changes, publication or deployment. Missing host telemetry fails the launcher visibly and must not be bypassed by searching for or copying credentials.
- A failed managed run appends a fixed stage and failure code to its evidence reference, for example
  `sales-manager:morning-failed:20261011:monday-snapshot:MONDAY_SNAPSHOT_STALE`.
  These enums identify the recovery step without exporting raw error messages. Unknown errors remain
  `MORNING_RUN_FAILED`; inspect local evidence and run the no-write preflight on the failing host.
