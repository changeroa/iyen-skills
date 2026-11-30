import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { frontmatter } from './validate.mjs';
import { git } from './publication-gate.mjs';

const sha = /^[a-f0-9]{40}$/;
const rank = { domain: 0, core: 1, always: 2 };
export function classification(meta) {
  assert.ok(meta, 'Invalid skill frontmatter');
  const value = Object.hasOwn(meta, 'classification') ? meta.classification : 'core';
  assert.ok(Object.hasOwn(rank, value) && typeof value === 'string', 'Unknown classification');
  return value;
}

export function qualifyingReview(pr, reviews, before, after, cutoff = Infinity) {
  const required = Math.max(rank[before ?? 'domain'], rank[after ?? 'domain']);
  const candidates = new Map();
  for (const review of reviews.toSorted((a, b) => a.id - b.id)) {
    const login = review.user?.login?.toLowerCase();
    if (!login || !(Date.parse(review.submitted_at) <= cutoff)) continue;
    if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) candidates.set(login, review);
  }
  return [...candidates].find(([login, review]) => login !== pr.user.login.toLowerCase()
    && (login === 'changeroa' || (required === 0 && login === 'iyenteam'))
    && review.state === 'APPROVED' && review.commit_id === pr.head.sha)?.[1];
}

export function skillTrees(repo, commit) {
  assert.match(commit, sha);
  const paths = execFileSync('git', ['ls-tree', '-r', '-z', '--name-only', commit, '--', 'skills/'], { cwd: repo, encoding: 'utf8' });
  return new Map(paths.split('\0').filter(path => path.endsWith('/SKILL.md') && path.split('/').every(part => !part.startsWith('.') && part !== 'node_modules')).map(path => {
    const dir = path.slice(0, -'/SKILL.md'.length);
    return [dir, git(repo, ['rev-parse', `${commit}:${dir}`])];
  }));
}

function classifyTree(repo, tree) {
  return tree ? classification(frontmatter(git(repo, ['show', `${tree}:SKILL.md`]))) : undefined;
}

export async function github(path, paginate = false) {
  assert.ok(process.env.GITHUB_TOKEN, 'GITHUB_TOKEN required');
  const results = [];
  for (let page = 1; page <= 50; page++) {
    const response = await fetch(`https://api.github.com/repos/changeroa/iyen-skills/${path}${paginate ? `?per_page=100&page=${page}` : ''}`, {
      headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    assert.ok(response.ok, `GitHub evidence unavailable (${response.status})`);
    const body = await response.json();
    if (!paginate) return body;
    assert.ok(Array.isArray(body), 'GitHub evidence response was not a list');
    results.push(...body);
    if (body.length < 100) return results;
  }
  throw new Error('GitHub evidence pagination limit exceeded');
}

export async function requirePrApproval(repo, pr, reviews) {
  assert.equal(pr.base.ref, 'main');
  assert.match(pr.base.sha, sha);
  assert.match(pr.head.sha, sha);
  git(repo, ['merge-base', '--is-ancestor', pr.base.sha, pr.head.sha]);
  const protectedChanges = git(repo, ['diff', '--name-only', pr.base.sha, pr.head.sha, '--', '.github/', 'scripts/', 'approvals/', 'package.json', 'package-lock.json']);
  if (protectedChanges) assert.ok(qualifyingReview(pr, reviews, 'core', 'core'), 'Approval or publication code requires changeroa approval');
  const before = skillTrees(repo, pr.base.sha), after = skillTrees(repo, pr.head.sha);
  for (const dir of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(dir) === after.get(dir)) continue;
    assert.ok(qualifyingReview(pr, reviews, classifyTree(repo, before.get(dir)), classifyTree(repo, after.get(dir))), `Current head needs an eligible approval for ${dir}`);
  }
}

export async function publicationEvidence(repo, commit, manifest, api = github) {
  const targetTrees = skillTrees(repo, commit);
  const approved = new Map();
  const mergeRequests = new Map();
  const trees = new Map([[commit, targetTrees]]);
  function at(commit) {
    if (!trees.has(commit)) trees.set(commit, skillTrees(repo, commit));
    return trees.get(commit);
  }
  for (const skill of manifest) {
    assert.match(skill.uri, /^skill:\/\/skillar\/iyen\/.+\/SKILL\.md$/);
    const dir = `skills/${new URL(skill.uri).pathname.split('/').slice(2, -1).map(decodeURIComponent).join('/')}`;
    const target = targetTrees.get(dir);
    assert.ok(target, `No Git tree for ${skill.uri}`);
    const source = git(repo, ['log', '--first-parent', '--full-history', '-1', '--format=%H', commit, '--', dir]);
    assert.match(source, sha);
    const parents = git(repo, ['show', '-s', '--format=%P', source]).split(' ');
    assert.match(parents[0], sha, `No preceding main version for ${dir}`);
    if (!mergeRequests.has(source)) {
      const list = await api(`commits/${source}/pulls`, true);
      const candidates = list.filter(p => p.merge_commit_sha === source && p.merged_at && p.base.ref === 'main' && p.base.repo?.full_name === 'changeroa/iyen-skills');
      assert.equal(candidates.length, 1, `No unique merged PR for ${source}`);
      const pr = candidates[0];
      const reviews = await api(`pulls/${pr.number}/reviews`, true);
      mergeRequests.set(source, { pr, reviews });
    }
    const { pr, reviews } = mergeRequests.get(source);
    assert.match(pr.head.sha, sha);
    // GitHub's merge association alone does not prove that the approved head contained these bytes.
    // Fetch PR refs when the source checkout does not contain the reviewed head (e.g. squash merge).
    if (!trees.has(pr.head.sha) && parents[1] !== pr.head.sha && pr.head.sha !== source) git(repo, ['fetch', '--no-tags', 'origin', `refs/pull/${pr.number}/head`]);
    const reviewedTree = at(pr.head.sha).get(dir);
    const previousTree = at(parents[0]).get(dir);
    assert.equal(reviewedTree, target, `Reviewed tree does not match ${skill.uri}`);
    assert.notEqual(previousTree, target, `PR did not introduce ${skill.uri}`);
    const review = qualifyingReview(pr, reviews, classifyTree(repo, previousTree), classifyTree(repo, reviewedTree), Date.parse(pr.merged_at));
    assert.ok(review, `Exact published version lacks approval: ${skill.uri}`);
    approved.set(skill.uri, { status: 'verified', digest: skill.manifest_digest, owner: pr.user.login, pr: pr.html_url, commit: source, reviewed_commit: pr.head.sha, reviewer: review.user.login, review: review.html_url });
  }
  return approved;
}
