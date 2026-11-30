import assert from 'node:assert/strict';
import test from 'node:test';
import { classification, qualifyingReview } from '../scripts/public-approval.mjs';
import { contentDigest } from '../scripts/sign-publication.mjs';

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

test('owner-baseline content digests survive URI renames but not content changes', () => {
  const skill = root => ({ uri: `${root}SKILL.md`, resources: [{ uri: `${root}SKILL.md`, digest: `sha256:${'1'.repeat(64)}`, size: 10 }, { uri: `${root}references/a.md`, digest: `sha256:${'2'.repeat(64)}`, size: 3 }] });
  const legacy = skill('skill://gisul/gisul/demo/'), current = skill('skill://skillar/iyen/demo/');
  assert.equal(contentDigest(legacy), contentDigest(current));
  current.resources[1].digest = `sha256:${'3'.repeat(64)}`;
  assert.notEqual(contentDigest(legacy), contentDigest(current));
});
