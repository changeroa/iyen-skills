import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { github, requirePrApproval } from './public-approval.mjs';
import { git } from './publication-gate.mjs';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
const number = event.pull_request.number;
assert.ok(Number.isSafeInteger(number) && number > 0);
const pr = await github(`pulls/${number}`);
assert.equal(pr.head.sha, event.pull_request.head.sha, 'Stale PR event');
git('.', ['fetch', '--no-tags', 'origin', 'refs/heads/main', `refs/pull/${number}/head`]);
await requirePrApproval('.', pr, await github(`pulls/${number}/reviews`, true));
const latest = await github(`pulls/${number}`);
assert.equal(latest.head.sha, pr.head.sha);
assert.equal(latest.base.sha, pr.base.sha);
