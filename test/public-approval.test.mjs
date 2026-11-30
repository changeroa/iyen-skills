import assert from 'node:assert/strict';
import test from 'node:test';
import { classification, qualifyingReview } from '../scripts/public-approval.mjs';

const head = 'a'.repeat(40);
const pr = { user: { login: 'creator' }, head: { sha: head } };
const review = (login, fields = {}) => ({ id: 1, user: { login }, state: 'APPROVED', commit_id: head, submitted_at: '2026-11-30T00:00:00Z', ...fields });

test('missing classification is core; malformed values do not become domain', () => {
  assert.equal(classification({}), 'core');
  for (const classificationValue of [null, 'DOMAIN', 'other', ['core']]) assert.throws(() => classification({ classification: classificationValue }));
});

test('only eligible independent approvals count, including the prior classification on a downgrade', () => {
  assert.ok(qualifyingReview(pr, [review('IYENTeam')], undefined, 'domain'));
  assert.equal(qualifyingReview(pr, [review('IYENTeam')], 'core', 'domain'), undefined);
  assert.equal(qualifyingReview(pr, [review('IYENTeam')], 'always', 'core'), undefined);
  assert.ok(qualifyingReview(pr, [review('changeroa')], 'core', 'domain'));
  assert.equal(qualifyingReview({ ...pr, user: { login: 'iyenteam' } }, [review('IYENTeam')], undefined, 'domain'), undefined);
});

test('stale, dismissed or post-merge approvals cannot verify a version', () => {
  assert.equal(qualifyingReview(pr, [review('changeroa', { commit_id: 'b'.repeat(40) })], 'core', 'core'), undefined);
  assert.equal(qualifyingReview(pr, [review('changeroa'), review('changeroa', { state: 'DISMISSED', id: 2 })], 'core', 'core'), undefined);
  assert.equal(qualifyingReview(pr, [review('changeroa')], 'core', 'core', Date.parse('2026-11-29')), undefined);
});
