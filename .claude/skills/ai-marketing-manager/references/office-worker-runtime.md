# Brown office worker runtime

This runtime gives 14 office routes separate Node/Codex worker processes, fresh bounded source collection, an authenticated parent-capability ACK, an internal deliverable, and a terminal receipt. H03 remains owned by the existing Maya workstation and native V2 bridge; its new read-only evidence reader consumes authenticated native scheduled receipts. A functioning office cycle is not evidence that all 15 agents are autonomous, that a customer was contacted, or that a qualified lead was acquired.

## Entry points and source of tasks

- Existing scheduled task -> installed sales run-morning-managed.mjs -> morning-run.mjs -> opt-in worker-cycle.mjs.
- The task, Windows trigger, existing hosted Brown automation, and hourly KNX monitoring are not replaced.
- worker-roster.mjs defines the 14 authorized internal review profiles. Existing company-plan update 5760457045, V04 brief 5760649883, V07-V10 package 5760458328 and GP9 issue #699 remain the sources of business work.
- Daily internal review keys are stable per route and Israel date. These are internal reviews, not duplicate assignments to customers. The existing developer handoff, intercom pilot and incoming leads stay in their existing queues.
- H03 cannot be dispatched or credited through an office profile. Its own host, identity and native Assignment/ACK/Result must be separately reconciled.

## Runtime configuration

Disabled by default. After approved merge, managed installation, engine-path validation and host review, add to the existing local config:

~~~json
{
  "brownWorkers": {
    "enabled": true,
    "mode": "report_only",
    "executable": "<verified absolute path to installed codex.exe>",
    "telemetryCommandPath": "<existing office invoke-shark-telemetry.ps1>",
    "mayaServiceIdentityId": "<current verified Maya service identity ID>"
  }
}
~~~

The installed Codex CLI must support the exact flags in workerArguments and already be authenticated. No new API key or standalone Ads service identity is created. No model override is applied. Changes to the engine or its supported flags require repeating the execution proof.

The existing morning task is the only schedule for this addition. The Brown hosted daily brief remains responsible for reviewing these results and advancing authorized business work. This change does not silently reconfigure that hosted automation.

For a manual acceptance cycle, use an isolated local configuration copy and runBrownWorkerCycle with trigger manual_acceptance. The live config and schedule remain unchanged until activation. The trigger is supplied by the trusted caller; assignment text cannot select it.

## Guardrails and evidence

- Only the registered office host and maturity 0 can run office workers. Each route has a separate executor ID, process, model session and run key, reported under the existing host-bound sales parent.
- Receipt claim uses exclusive creation before telemetry or collection. An existing claim is reconciled, never deleted or automatically retried under a new key.
- The inference process has user config, skills, apps, connectors, shell, browser, file mutation, other agents and network tools disabled. It sees only its bounded assignment and collected evidence.
- Trusted collectors make GET requests only to the fixed public I Feel URLs; redirects are rejected. H02 reuses the existing read-only Ads collector. CRM input is a bounded aggregate, not lead-level qualification evidence.
- Code and prompt text do not contain credentials. The existing DPAPI reporter owns authenticated telemetry; inference does not receive its tokens.
- Durable artifacts remain under the existing local runtime state/assignment-inputs, state/assignment-receipts and logs/brown-workers. Do not commit these business artifacts or move live state to Dropbox.
- Every result has a bounded source-linked analysis and actual draft. Unknown metrics stay unknown; qualifiedLeadCount is null. blocked business outcomes must remain visible even when the internal analysis succeeds.
- The cycle reports WORKER_RESULT_REPORTED only after validating local hashes and fresh authenticated /runs read-back. H03 requires a host-bound proof digest, the existing native task snapshot, both native ACK/Result digests and a real Codex automation_heartbeat_scheduled event within the same locked 10-minute session. The manager reads all three journal entries independently. Missing, stale, blocked or changed evidence fails closed. verifiedReadOnlyResults can include these 15 verified reviews; qualifiedLeadCount remains null.
- verifiedAutonomous remains zero until actual office scheduler wake and installed runtime are observed separately. The office trigger label by itself is insufficient; a manual acceptance cycle never proves automatic operation.
- No sends, CRM writes, publishing, campaign changes or budget changes are available. Zero Email, TEST_READ_ONLY, Meta exclusion, the ILS 4000 ceiling, capacity and attribution controls remain.
- The additional cycle uses the Israel calendar and fails closed if the source is unavailable or invalid. Saturday and Friday afternoon are held; Yom Tov and its afternoon eve are held. This is a conservative commissioning window, not a replacement for existing outreach-specific calendar gates. Calendar source: [Hebcal JSON API](https://www.hebcal.com/home/195/jewish-calendar-rest-api), [CC BY 4.0 attribution](https://www.hebcal.com/home/developer-apis).

## Checks and rollout boundary

Run tests/brown-codex-worker.test.mjs, tests/brown-worker-cycle.test.mjs, tests/brown-route-lifecycle.test.mjs, tests/brown-maya-receipt-port.test.mjs and the existing AI-manager suite. A morning-runtime integration test verifies opt-in and trusted origin. Preserve the manual H01/H02 historical pilots as historical evidence.

Merge requires Oren's explicit approval. Install from canonical main with the managed installer, backing up both engines' managed skills, and verify source hashes afterward. Activate only the reviewed local configuration; do not change secrets, permissions, customer queues or task definitions. Reconcile actual worker artifacts and authenticated journal rows. If any route has failed or ambiguous telemetry, retain the claim and investigate that exact attempt.

Remaining commissioning boundaries are explicit: deployed H03 scheduled execution, native office scheduler wake, hosted Brown brief consumption, approved installation/activation, and live acquisition/qualification work must be verified after deployment. These internal reviews do not certify new qualified leads.

The existing office task has a 30-minute limit and an Interactive logon. The cycle stops admitting new workers after 15 minutes, gives an active child at most 7.5 minutes, and retains ambiguous receipts. A prior unresolved attempt blocks a new daily key for that route. Automatic execution therefore still requires the office Windows session to remain signed in; this change does not alter task credentials or logon policy.
## Updating an already active Maya workstation

Export the approved canonical main bundle through export-maya-commissioning-bundle.ps1.
Use its INSTALL.ps1 with -UpdateReadOnlyReview -ExpectedCommit <exact-approved-commit>
-ConfirmMayaWorkstation and the actual VaultRoot/RuntimeRoot/UserRoot. This mode
backs up and replaces only seven review/telemetry files, verifies their manifest
hashes, and leaves config, DPAPI identity, live automation prompts and schedules
unchanged. Do not run the full commissioning reset against the active worker.
VerifyOnly reports actual installed hashes. An existing session lock postpones the
update without touching the lock. No execution or 15/15 claim follows from install.
The registered service identity must remain valid; an expiry/auth failure is a
blocker, not permission to provision or extract a new secret.
## Business work packages and the existing control handoff

The existing morning cycle assigns each office route an actual Hebrew work
package: exact copy/checklists, source-bound candidate assessment, and three
prioritized next steps with owner, deadline and approval gate. The
`business-work-plan` evidence row is an instruction specification, not an ACK
or proof that a prospect exists. Same-day assignment keys remain immutable.

Optional operator-prepared research lives privately in
`<runtimeRoot>/state/brown-segment-research-YYYY-MM-DD.json`, for the Israel work
date. Its schema is `schemaVersion: 1`, `workDate`, `generatedAt`, and `rows`.
Each row has `route`, `candidateName`, `sourceUrl`, `signal`, `observedAt`,
`evidenceDate` (or null), `unknowns`, `nextAction`, `draftInquiry`, and
`classification: research_candidate_unqualified`. Use at most three candidates
per route and thirty total. Source observations expire after 72 hours; missing,
invalid, stale or oversized packets remain explicit source gaps. Public project
listings do not establish buying interest, contact permission or CRM novelty.
Keep real candidate packets out of this repository.

After workers finish, the existing morning manager writes
`10 Management/Brown Morning Handoff Latest.json` and `.md` in the configured
Vault, with dated local and Vault archives. It revalidates original
assignment/input/receipt/result hashes and the cycle's authenticated journal
read-backs. The JSON binds the Markdown by artifact ID and SHA-256. Summaries,
next actions and blockers are included; the complete draft remains in the
verified local `result.json` referenced by the report.

The existing execution-control task consumes this handoff and reads the original
draft when needed. It must independently recheck current source/journal evidence
and the native scheduler before certifying execution. A local or synced report
is not proof that Oren received a notification. No new scheduler or external
delivery channel is installed. Missing or rejected evidence is reported openly.

The handoff can also include up to ten existing CRM treatment items from the
current verified read-only Monday refresh. A mismatched or stale preview is
blocked. Existing pipeline is never assigned to a vertical by inference and
never counted as new acquisition. Customer contact, publication, campaign/CRM
changes, H03 native proof and qualified-lead certification retain their existing
gates.
