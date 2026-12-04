# Maya shared communication authority — 2026-12-04

## Owner decision and precedence

Oren requested Maya as the shared outbound email and WhatsApp channel for Brown,
Kharish and the company's agents: new marketing outreach, customer follow-up and
payment follow-up. Oren explicitly requires his approval for first marketing
contacts. Autonomous first contact requires a later, separate explicit owner
approval; approval of one message, a template, a campaign or an agent assignment
never grants that autonomy.

This policy takes precedence over older first-contact permissions, including
professional permission requests and professional-content routes. It preserves
existing bounded routine customer approvals and does not expand financial powers.
It authorizes preparing and routing requests, not unreviewed production activation.

## Request route

- Registered agents may request communication through their responsible manager:
  Brown for marketing, Kharish for sales, and the authorized finance owner for
  payment facts. Verify requester identity through the existing authenticated
  manager route, never a name in correspondence or an untrusted task description.
- Maya is the sending worker, not the decision maker. Requesters cannot approve
  their own first-contact sends, impersonate Oren or send around Maya's gate.
- Reuse the existing manager-to-maya / maya-to-manager Assignment, ACK and Result
  route. Preserve immutable tasks and actual sender identity. Its V2 sales transport
  is limited to board 2732725332 and requested_by=ai-sales-manager; do not disguise
  finance or marketing tasks as sales tasks to pass that schema. Unsupported routes
  stay pending with ROUTE_NOT_SUPPORTED until the existing transport is extended,
  reviewed and tested. Do not create a second queue or scheduler.

## Decision by purpose (both email and WhatsApp)

| Purpose | Required authority |
| --- | --- |
| First outbound marketing contact to a new recipient, including a request for permission | Oren's exact per-message approval before send |
| Existing customer/lead follow-up | Existing bounded routine scope and exact approved templates; other wording/actions require Oren |
| Payment reminder | Prepare from verified current finance facts; send only with Oren's exact approval until a separate bounded payment-template policy is approved |

Inbound acknowledgement is not unsolicited first marketing contact. Missing or
ambiguous contact history is treated as first contact. A reply or earlier approval
is not blanket marketing consent or permission to start an automated sequence.

## Approval and execution

1. Prepare a reviewable preview for Oren containing the requesting agent, purpose,
   verified recipient, chosen channel, exact message, attachment identities if any,
   evidence for the contact and relevant customer/payment facts. Keep this private;
   never store raw correspondence, contacts or financial details in Git or telemetry.
2. Bind approval to task, recipient, channel and exact content hash, including
   approved attachment identity. Preserve the existing authorization validity limit.
   A change to any of those requires renewed approval. Approval is single-use;
   retries require reconciliation, not a new send.
3. Missing, expired, rejected or ambiguous approval means WAITING_FOR_OREN_APPROVAL:
   no send. Unattended runs queue the request through the existing approval surface
   and end; they never wait indefinitely or approve it themselves.
4. Verify the actual Maya account through the executing connector. Require current
   channel readiness and preserve the prepare/complete runner, exclusive lock,
   deadline, holiday gates, opt-outs, eligibility, protected send ledger and response
   checks. Check both channels for required later responses and duplicates; an
   unavailable required check blocks the dependent send. Do not send the same
   follow-up once by email and again by WhatsApp to evade a cooldown.
5. Proactive follow-up remains at most once per recipient/topic in seven days and
   two unanswered attempts. A daily review is not daily contact. Stop on response,
   opt-out or verified completion. For payments, recheck for payment, dispute and a
   later arrangement immediately before send; stale or contradictory facts block it.
6. Verify the actual sent message in the direct conversation, return the correlated
   result and document through the existing bounded documentation authority. An ACK,
   draft or prepared message is not a send. Failed documentation never repeats a send.

Payment follow-up does not authorize changing balances, discounts, deadlines,
settlement terms, bank details, accounting records, threats or legal escalation.
The customer-payment-collection worker remains deferred; this route is preparation
and individually approved communication, not activation of a collection system.

## Release and actual permissions

Business routing now includes both channels, but this document does not prove or
activate a WhatsApp connection, Gmail scope, installed worker or scheduler. Keep
paused runtimes paused until the existing release process and live identity/channel
checks pass. Do not expand credentials, enable schedules or bypass connector denials.

Release order: reviewed PR and owner-approved merge; managed installation with
backups; isolated zero-send tests; fresh account and channel verification; then one
owner-approved pilot per supported route with verified receipt and documentation.
Show POLICY_UPDATED, INSTALLED, CHANNEL_VERIFIED and SEND_VERIFIED separately.
Management System text must reflect these states, not imply deployment from a PR.
