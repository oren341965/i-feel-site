# Brown: assignment, receipt and result (report-only)

Use this decision/dispatch helper in the existing Brown runner, never as an extra
scheduler or a new business queue. The safe default is reconciliation only.
The existing caller must inject three authorized adapters:

- `resolveBinding(route, ownerAgent)`: read the registered executor and actual
  host, report-only grant, class (manual or unattended), and proven durable
  idempotency. A roster entry or a written prompt is not a binding.
- `readReceipts(assignmentId, binding)`: obtain normalized ACK and result from
  the authenticated owning journal/worker transport, after checking their
  authenticated sender. Do not pass Monday comments, local claims or arbitrary
  input through as receipts. Only a successful full lookup that proves absence
  may produce `verifiedEmpty: true`. Verify the receipt is on this assignment,
  not a similar task or an aggregate report.
- `dispatchExisting`: invoke the intended registered route on the existing
  approved runtime, only with the supplied durable idempotency key. Enable
  dispatch explicitly for an approved read-only test. No fallback to another queue
  or other identity. On ambiguous response reconcile before any retry.

Input assignments are preselected open tasks from the existing verified source:
one per route, with unique assignment ID/intent, owner, assigned timestamp and
deadline. Do not translate one shared update into 15 assignments. Keep customer
data and credentials out of this helper and its output.

## Known routes and release gate

- H01: preserve the existing manual office pilot. Do not relabel it autonomous.
- H02: use Google Ads read-only through the registered parent/host policy.
  A successful connector read is not a route receipt. Keep a missing or unverified
  reporting identity blocked; do not create a standalone credential as a workaround.
- H03: use the existing Maya V2 bridge via the central sales manager. Only Maya's
  verified workstation may emit its read-only ACK and Result. The existing Weizmann
  review is historical evidence, not a new Brown run and not send authorization.
- H04: resolve existing issue #699 before creating any task. Brown owns production;
  Muhammad and Ovaide verify GP9 technically, Oren approves preview/publication.
  A product-accuracy blocker is a valid result only if the intended executor
  actually acknowledges and returns it. No upload, customer send or publication.
- H05 and V01–V10: require a binding and independent evidence for each; otherwise
  return the blocker and continue existing authorized research under Brown's name.

The helper does not provision bindings and is not installed or wired by this PR.
Acceptance still requires real H04 and non-Brown executor receipts and all 15
route reconciliations in the approved environment, no new queue/schedule, no
duplicate or made-up lead, and no budget, email, WhatsApp, CRM or production write.
See issue #700 and the existing Brown morning review for operational owners.
