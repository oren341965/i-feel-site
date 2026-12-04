import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBusinessWorkPlan, assignmentBusinessContract } from '../.claude/skills/ai-marketing-manager/scripts/business-work-plan.mjs';
import { WORKER_ROLES } from '../.claude/skills/ai-marketing-manager/scripts/worker-roster.mjs';
import { validateWorkerAssignment } from '../.claude/skills/ai-marketing-manager/scripts/codex-worker.mjs';

const assignedAt = new Date('2026-12-02T03:00:00.000Z');
const dueAt = new Date('2026-12-02T15:00:00.000Z');

test('every office route receives a bounded actionable work package that fits the actual assignment validator', () => {
  for (const role of WORKER_ROLES) {
    const plan = buildBusinessWorkPlan({ route: role.route, assignedAt, dueAt });
    const assignment = {
      id: 'brown-' + role.route.toLowerCase() + '-daily-20261202-v1',
      intentId: 'brown-' + role.route.toLowerCase() + '-daily-review-20261202',
      route: role.route, executorId: plan.executorId, ownerAgent: 'ai-marketing-manager', mode: 'report_only',
      assignedAt: plan.assignedAt, dueAt: plan.dueAt,
      objective: role.objective + ' ' + assignmentBusinessContract(plan),
      sourceRef: 'Existing office route plan; internal preparation only',
      evidence: [{ id: 'business-work-plan', kind: 'canonical_policy', observedAt: plan.assignedAt, text: JSON.stringify(plan) }],
    };
    assert.equal(validateWorkerAssignment(assignment, assignedAt.getTime()), assignment);
    assert.equal(plan.status, 'PLANNED_UNACKNOWLEDGED');
    assert.equal(plan.externalSends, 0);
    assert.equal(plan.externalWrites, 0);
    assert.ok(plan.firstAction.length > 50);
    assert.ok(plan.deliverable.length > 50);
    assert.ok(plan.buyerQuestions.length >= 2);
    assert.match(plan.evidencePolicy, /RESEARCH_CANDIDATE/);
    assert.match(plan.acceptance.join(' '), /NO_VERIFIED_CANDIDATE/);
    assert.match(plan.qualifiedLeadCertification, /existing lead-attribution-feedback/);
  }
});

test('Maya cannot acquire an office work plan and invalid or expired plan windows fail closed', () => {
  assert.throws(() => buildBusinessWorkPlan({ route: 'H03', assignedAt, dueAt }), /BROWN_OFFICE_ROUTE_NOT_AUTHORIZED/);
  assert.throws(() => buildBusinessWorkPlan({ route: 'V01', assignedAt: 'invalid', dueAt }), /BROWN_WORK_PLAN_TIME_INVALID/);
  assert.throws(() => buildBusinessWorkPlan({ route: 'V01', assignedAt, dueAt: assignedAt }), /BROWN_WORK_PLAN_TIME_INVALID/);
});

test('fresh generated plans do not mutate canonical profile questions or borrow an earlier deadline', () => {
  const first = buildBusinessWorkPlan({ route: 'V01', assignedAt, dueAt });
  first.buyerQuestions.push('mutated');
  const tomorrow = buildBusinessWorkPlan({ route: 'V01', assignedAt: '2026-12-03T03:00:00Z', dueAt: '2026-12-03T15:00:00Z' });
  assert.equal(tomorrow.buyerQuestions.includes('mutated'), false);
  assert.equal(tomorrow.dueAt, '2026-12-03T15:00:00.000Z');
  assert.match(assignmentBusinessContract(tomorrow), /2026-12-03T15:00:00.000Z/);
  assert.doesNotMatch(assignmentBusinessContract(tomorrow), /2026-12-02/);
});

test('V03 carries resident offers into assignments without leaking prices across tasks', () => {
  const plan = buildBusinessWorkPlan({ route: 'V03', assignedAt, dueAt });
  assert.equal(plan.residentOffers.packages.length, 11);
  assert.equal(plan.residentOffers.operationalOwner, 'Arik, Service Manager');
  assert.equal(plan.residentOffers.pricingOwner, 'Kharish');
  assert.match(plan.firstAction, /Exclude all KNX products/);
  assert.equal(plan.residentOffers.infrastructurePolicy.newInfrastructureAllowed, false);
  assert.equal(plan.residentOffers.assignmentPolicy.requiredForEveryCustomerQuote, true);
  assert.match(plan.firstAction, /Oren confirmed GP9/);
  const tv = plan.residentOffers.packages.find(p => p.id === 'smart-tv');
  assert.ok(tv.lines.length >= 5);
  assert.ok(tv.lines.every(l => l.saleUnitPrice === null));
  tv.lines[0].saleUnitPrice = 1234;
  assert.equal(buildBusinessWorkPlan({ route: 'V03', assignedAt, dueAt }).residentOffers.packages.find(p => p.id === 'smart-tv').lines[0].saleUnitPrice, null);
  assert.equal(buildBusinessWorkPlan({ route: 'V01', assignedAt, dueAt }).residentOffers, undefined);
});
