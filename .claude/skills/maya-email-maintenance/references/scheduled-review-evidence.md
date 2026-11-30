# Existing Maya heartbeat: native read-only review evidence

Run only on DESKTOP-3LU7BMR within the existing owner thread
01a075bf-6ea8-71b3-b8e0-c0f5e18d76af and its existing scheduled heartbeat.
This is instrumentation of the installed task runner, not another scheduler or task queue.

1. Apply the current owner prompt, calendar and customer-specific timing first.
   Preserve the existing Gmail writer session and its worker.lock. Never create,
   replace, release or adopt a lock for this helper. No second writer session.
2. Read the existing immutable manager assignment. Respect date-specific holds
   (including an owner instruction to perform no Bus action). Do not create a
   substitute task, reopen a completed action, or reuse a customer approval.
3. With the actual active turn ID and its native rollout path, pipe bounded JSON
   to the existing runner's begin-review command. The helper accepts only a fresh
   automation_heartbeat_scheduled task_started event from the owner rollout and
   a live existing session lock. Manual turns and completed/old events fail.
4. Begin must return READ_ONLY_ACKNOWLEDGED before task-specific reads. It creates
   a durable claim, authenticates the existing Maya service, writes the native
   READ_ONLY_REVIEW ACK and independently reads back its digest from the server.
   Do not supply an identity assertion yourself or treat assignment-side
   service_identity_verified=false as the current host's identity.
5. Read the exact assigned Monday item and the task's required live sources using
   the already authenticated connectors. Return only actual bounded findings.
   Do not send, create/recreate a Gmail draft, change Monday, or mark the customer
   task complete. A required unavailable source means a blocked review.
6. In the same turn/session and within the original 10-minute deadline, pipe
   the same turnId/rolloutPath plus fresh Monday evidence and review findings to
   finish-review. Reserve at least two minutes for the authenticated receipts.
   scopeComplete=true is permitted only after the actual required reads.
7. The helper writes the matching Result, verifies server evidence, and publishes
   an aggregate hash-bound proof under AI-Sales/_bus/evidence/brown-h03. It never
   rewrites the assignment or produces a new customer task. Report its actual
   status in the existing private owner digest.

Commands (JSON on stdin; no credentials or customer content on the command line):

~~~powershell
Get-Content -LiteralPath <private-input.json> -Raw -Encoding UTF8 |
  node C:\ifeel-maya\jobs\maya-task-production-runner.mjs begin-review --config C:\ifeel-maya\config\config.json --task-id <existing-task-id>
Get-Content -LiteralPath <private-result.json> -Raw -Encoding UTF8 |
  node C:\ifeel-maya\jobs\maya-task-production-runner.mjs finish-review --config C:\ifeel-maya\config\config.json --task-id <same-existing-task-id>
~~~

Input fields: turnId (actual UUID), rolloutPath (actual owner rollout), and
safety={externalSends:0,gmailMutations:0,mondayWrites:0}.
Finish additionally requires:
monday={verified:true,sourceMode:"LIVE_READ_ONLY",boardId,itemId,verifiedAt},
review={scopeComplete,result,nextAction,evidenceRef}.
All timestamps and findings must come from this run. No email addresses, phone
numbers, message contents or private contact metadata belong in result/nextAction.
The exact task ID is supplied by the CLI and bound to the immutable assignment.
A native ACK must precede the live source review and Result.

An uncertain call, expired turn, changed lock, missing service auth or prior
unresolved claim is a blocker. Retain its state; do not delete a claim, change the
attempt ID, restart the action or assert success. Investigate the exact attempt.
A correctly reported BLOCKED result is not business success. No available eligible
assignment is NO_ELIGIBLE_TASK, not permission to invent one.

The older review-read-only command remains for explicitly requested manual
inspection. It does not produce scheduled worker proof. Publishing a local proof
without fresh server journal verification is also insufficient. The manager must
read back the proof, ACK and Result independently on its own host.
