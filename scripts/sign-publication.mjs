import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { git } from './publication-gate.mjs';
import { publicationEvidence } from './public-approval.mjs';
import { digest } from './release-files.mjs';

// Path-relative digest of a skill's files, so an owner-approved version keeps its approval when its URIs are renamed.
export function contentDigest(skill) {
  const root = skill.uri.slice(0, -'SKILL.md'.length);
  const files = skill.resources.map(({ uri, digest, size }) => {
    assert.ok(uri.startsWith(root), `Resource outside ${skill.uri}`);
    return { path: uri.slice(root.length), digest, size };
  }).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return digest(JSON.stringify(files));
}

// Owner approvals of exact versions recorded in reviewed approvals/*.json files at the published commit.
export function baselineApprovals(repo, commit) {
  const approvals = new Map();
  const paths = git(repo, ['ls-tree', '--name-only', commit, 'approvals/']).split('\n').filter(path => path.endsWith('.json'));
  for (const path of paths) {
    const record = JSON.parse(git(repo, ['show', `${commit}:${path}`]));
    assert.match(record.reviewer, /^[a-z\d][a-z\d-]{0,38}$/i);
    assert.match(record.evidence, /^https:\/\/[a-z0-9-]+\.slack\.com\/archives\/[A-Z0-9]+\/p\d+$/);
    assert.ok(typeof record.method === 'string' && record.method && !Number.isNaN(Date.parse(record.decided_at)) && typeof record.release === 'string');
    for (const skill of record.skills) {
      assert.match(skill.content_digest, /^sha256:[a-f0-9]{64}$/);
      approvals.set(`${skill.name}\0${skill.content_digest}`, { kind: 'owner-baseline', content_digest: skill.content_digest, reviewer: record.reviewer, decided_at: record.decided_at, evidence: record.evidence, method: record.method, baseline_release: record.release });
    }
  }
  return approvals;
}

export async function signPublication(repo, commit, output, key, api) {
  assert.match(key ?? '', /^[a-f0-9]{64}$/, 'Missing or invalid SKILLAR_APPROVAL_KEY');
  const path = join(output, 'inventory.json');
  const inventory = JSON.parse(await readFile(path));
  const record = JSON.parse(await readFile(join(output, 'release.json')));
  assert.equal(inventory.commit, commit);
  assert.equal(record.commit, commit);
  const baseline = baselineApprovals(repo, commit);
  const owner = new Map(inventory.skills.flatMap(skill => {
    const match = baseline.get(`${skill.frontmatter.name}\0${contentDigest(skill)}`);
    return match ? [[skill.uri, match]] : [];
  }));
  const approvals = await publicationEvidence(repo, commit, record.skills.filter(skill => !owner.has(skill.uri)), api);
  for (const skill of inventory.skills) {
    const resources = skill.resources.map(({ uri, digest, size }) => ({ uri, digest, size })).sort((a, b) => a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0);
    if (owner.has(skill.uri)) approvals.set(skill.uri, { status: 'verified', digest: digest(JSON.stringify(resources)), ...owner.get(skill.uri) });
    const approval = approvals.get(skill.uri);
    assert.equal(approval?.digest, digest(JSON.stringify(resources)), `Missing exact approval for ${skill.uri}`);
    skill.approval = approval;
  }
  // Sign the entire inventory, not just the display fields, using the same JSON representation as the Worker.
  delete inventory.approval_signature;
  inventory.approval_signature = createHmac('sha256', Buffer.from(key, 'hex')).update(JSON.stringify(inventory)).digest('hex');
  await writeFile(path, JSON.stringify(inventory, null, 2) + '\n');
}
