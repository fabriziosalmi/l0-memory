import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const FILES = ['extension/package.json', 'CHANGELOG.md', 'CITATION.cff', 'scripts/sync-citation.mjs'];
const SECTION = '## [9.8.7] - 2031-02-03\n\n';

const run = (root, ...args) =>
  spawnSync(process.execPath, [join(root, 'scripts/sync-citation.mjs'), ...args], { encoding: 'utf8' });

/** A copy of the files the script reads, changed by `edits`, removed afterwards. */
function inCopy(edits, body) {
  const root = mkdtempSync(join(tmpdir(), 'citation-'));
  try {
    for (const name of FILES) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      cpSync(name, join(root, name));
    }
    for (const [name, edit] of Object.entries(edits)) {
      const before = readFileSync(name, 'utf8');
      const after = edit(before);
      assert.notEqual(after, before, `the edit of ${name} changes nothing`);
      writeFileSync(join(root, name), after);
    }
    body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const release = (text) => text.replace(/"version": ".*"/, '"version": "9.8.7"');
const cited = (root) => readFileSync(join(root, 'CITATION.cff'), 'utf8').split(/\r?\n/);

test('the citation names the current release', () => {
  const result = run('.', '--check');
  assert.equal(result.status, 0, result.stderr);
});

test('a release moves the version and the day, and no other line', () => {
  inCopy({ 'extension/package.json': release, 'CHANGELOG.md': (text) => SECTION + text }, (root) => {
    assert.equal(run(root, '--check').status, 1);
    assert.equal(run(root).status, 0);
    const expected = cited('.').map((line) =>
      line.startsWith('version:') ? 'version: "9.8.7"'
      : line.startsWith('date-released:') ? 'date-released: "2031-02-03"'
      : line);
    assert.deepEqual(cited(root), expected);
    assert.equal(run(root, '--check').status, 0);
  });
});

test('the check fails on another day than the one of the CHANGELOG section', () => {
  inCopy({
    'extension/package.json': release,
    'CHANGELOG.md': (text) => SECTION + text,
    'CITATION.cff': (text) => text.replace(/^version: .*/m, 'version: "9.8.7"'),
  }, (root) => {
    const result = run(root, '--check');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /date-released is .*, expected 2031-02-03/);
  });
});

test('a missing line is an error, not a silent pass', () => {
  for (const field of ['version', 'date-released']) {
    inCopy({ 'CITATION.cff': (text) => text.replace(new RegExp(`^${field}: .*\\r?\\n`, 'm'), '') }, (root) => {
      assert.equal(run(root, '--check').status, 1);
      assert.equal(run(root).status, 1);
    });
  }
});
