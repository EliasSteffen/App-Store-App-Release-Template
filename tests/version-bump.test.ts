// Automatische Versionsnummer (scripts/version-bump.ts, .github/workflows/version.yml).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kindOf, nativeChanged, nextVersion, targetVersion, withVersion } from '../scripts/version-bump.ts';

const read = (p: string): string => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('kindOf: develop → Minor, hotfix/* → Patch, sonst nichts', () => {
  assert.equal(kindOf('develop'), 'develop');
  assert.equal(kindOf('hotfix/login'), 'hotfix');
  assert.equal(kindOf('release'), null);
  assert.equal(kindOf('feat/store-screenshots'), null);
});

test('targetVersion: gemessen an der Version auf release', () => {
  assert.equal(targetVersion('2.5.0', 'develop'), '2.6.0');
  assert.equal(targetVersion('2.4.1', 'develop'), '2.5.0');
  assert.equal(targetVersion('2.9.0', 'develop'), '2.10.0');
  assert.equal(targetVersion('2.6.0', 'hotfix'), '2.6.1');
  assert.equal(targetVersion('0.0.0', 'develop'), '1.0.0', 'noch nie veröffentlicht');
  assert.throws(() => targetVersion('2.6', 'develop'), /x\.y\.z/);
});

test('nextVersion: einmal je Release, nie nach unten', () => {
  // erster Push nach dem Release
  assert.equal(nextVersion('2.5.0', '2.5.0', 'develop'), '2.6.0');
  // weitere Merges vor dem Release: bleibt
  assert.equal(nextVersion('2.6.0', '2.5.0', 'develop'), null);
  // von Hand gesetzte Major-Version bleibt
  assert.equal(nextVersion('3.0.0', '2.5.0', 'develop'), null);
  // Hotfix
  assert.equal(nextVersion('2.6.0', '2.6.0', 'hotfix'), '2.6.1');
  assert.equal(nextVersion('2.6.1', '2.6.0', 'hotfix'), null);
  // develop nach dem Zurückmergen eines Hotfixes
  assert.equal(nextVersion('2.6.1', '2.6.1', 'develop'), '2.7.0');
});

test('withVersion: package-lock.json und version.json bleiben bis auf die Version gleich', () => {
  for (const file of ['package-lock.json', 'starter/version.json']) {
    const text = read(file);
    const json = JSON.parse(text) as { version: string };
    assert.equal(withVersion(text, json.version), text, `${file}: Format wie npm`);
    const changed = JSON.parse(withVersion(text, '9.9.9')) as { version: string; packages?: Record<string, { version?: string }> };
    assert.equal(changed.version, '9.9.9');
    if (changed.packages) assert.equal(changed.packages['']?.version, '9.9.9');
  }
});

test('nativeChanged: minNative nur nachziehen, wenn sich die nativen Teile seit dem Release geändert haben', () => {
  const a = { minNative: '2.5.0', fingerprint: 'aaa' };
  assert.equal(nativeChanged(a, { minNative: '2.5.0', fingerprint: 'aaa' }), false);
  assert.equal(nativeChanged(a, { minNative: '2.4.0', fingerprint: 'bbb' }), true);
  assert.equal(nativeChanged(a, null), true);
});
