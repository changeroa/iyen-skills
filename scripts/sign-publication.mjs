import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { publicationEvidence } from './public-approval.mjs';
import { digest } from './release-files.mjs';

export async function signPublication(repo, commit, output, key, api) {
  assert.match(key ?? '', /^[a-f0-9]{64}$/, 'Missing or invalid SKILLAR_APPROVAL_KEY');
  const path = join(output, 'inventory.json');
  const inventory = JSON.parse(await readFile(path));
  const record = JSON.parse(await readFile(join(output, 'release.json')));
  assert.equal(inventory.commit, commit);
  assert.equal(record.commit, commit);
  const approvals = await publicationEvidence(repo, commit, record.skills, api);
  for (const skill of inventory.skills) {
    const resources = skill.resources.map(({ uri, digest, size }) => ({ uri, digest, size })).sort((a, b) => a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0);
    const approval = approvals.get(skill.uri);
    assert.equal(approval?.digest, digest(JSON.stringify(resources)), `Missing exact approval for ${skill.uri}`);
    skill.approval = approval;
  }
  // Sign the entire inventory, not just the display fields, using the same JSON representation as the Worker.
  delete inventory.approval_signature;
  inventory.approval_signature = createHmac('sha256', Buffer.from(key, 'hex')).update(JSON.stringify(inventory)).digest('hex');
  await writeFile(path, JSON.stringify(inventory, null, 2) + '\n');
}
