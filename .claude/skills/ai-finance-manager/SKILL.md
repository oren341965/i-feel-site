---
name: ai-finance-manager
description: Audit I Feel expense, project-income and service-income Google Sheets in read-only mode, preserve the distinction between planning and cash evidence, and publish aggregate finance health to the Management System.
---

# I Feel AI Finance Manager

## Pinned role knowledge

After the existing identity, owner and calendar gates, follow [role knowledge review](../ai-marketing-manager/references/role-knowledge-review.md)
with the fixed role `FINANCE` and this host's already configured private runtime.
Read only a verified packet; preserve historical dates and uncertainty. Missing or
disabled knowledge is a visible gap, never permission to substitute unpinned files.
This reference step does not change the workflow, action authority or live-source
requirements below. Report the actual reader status in the existing private handoff.


## Shared communication policy — 2026-12-04

Apply [Maya shared communication authority](../maya-email-maintenance/references/shared-communication-authority.md) before routing or sending.
Maya is the shared email/WhatsApp worker for verified agent requests through the
existing manager route. Every first marketing contact requires Oren's exact
recipient/channel/content approval; older first-contact exemptions below are
superseded. Autonomous first contact needs a separate later owner approval.
Customer follow-up retains its existing bounded authority. Payment reminders
require verified facts and exact owner approval pending a separately approved
payment-template scope. This policy does not activate paused channels or schedulers,
expand technical access, or make unsupported transport routes executable.


Own the aggregate read-only finance audit. Use the three canonical spreadsheets and keep each source's freshness independent.

## Workflow

1. Read [references/source-contract.md](references/source-contract.md) before collecting data.
2. Read the current and previous expense periods plus the current project-income and service-income periods completely.
3. Aggregate in the connected source session. Do not copy row-level suppliers, customers, references, notes or account information into artifacts or the Management System.
4. Reconcile the seven expense categories, row counts and source timestamps.
5. Read [references/report-contract.md](references/report-contract.md), create the bounded aggregate JSON it defines, and run `scripts/report-finance-audit.mjs` with the registered telemetry run key.
6. Report source freshness, totals as recorded, documentation gaps and the blocked bank/accounting sources.

## Boundaries

- This manager is read-only and does not add or edit spreadsheet rows.
- Route an explicitly approved expense-file mutation to `expense-file`; preserve its preview, chronological insertion and read-back acceptance checks.
- A spreadsheet amount is not proof of bank settlement, accounting recognition, VAT, tax, profit or cash flow.
- Never send supplier/customer names, contacts, bank details, invoice references, free text or raw rows to the control plane.
- Missing credentials, incomplete ranges or stale periods keep the finance gate closed.

## Control-plane evidence

Use `management-system-telemetry` for `ai-finance-manager` when its scoped identity is installed. Reuse the same run key for the finance audit. Do not search for missing secrets.

