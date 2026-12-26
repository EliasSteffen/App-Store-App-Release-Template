import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseConfig } from '../scripts/lib/config.ts';
import { parseReleases } from '../scripts/lib/releases.ts';
import { missingEntitlements } from '../scripts/check-entitlements.ts';
import { shouldUpload } from '../scripts/ios-plan.ts';
import { BASE_CHECKS, rulesets } from '../scripts/setup-repo.ts';

const minimal = { bundleId: 'de.example.app', ios: { project: 'App.xcodeproj' } };

test('parseConfig: Standardwerte', () => {
  const c = parseConfig(minimal);
  assert.equal(c.versionFile, 'package.json');
  assert.equal(c.releaseNotes, 'release-notes.json');
  assert.equal(c.ios.scheme, 'App');
  assert.equal(c.deployWorkflow, 'release.yml');
  assert.equal(c.liveUpdate, null);
  assert.deepEqual(c.commands, { install: '', check: '', prepare: '' });
});

test('parseConfig: Fehler nennen das Feld, Tippfehler fallen auf', () => {
  assert.throws(() => parseConfig({}), /bundleId: Text fehlt; ios\.project: Text fehlt/);
  assert.throws(() => parseConfig(null), /erwartet ein Objekt/);
  assert.throws(() => parseConfig({ ...minimal, bundelId: 'x' }), /unbekanntes Feld bundelId/);
  assert.throws(() => parseConfig({ ...minimal, ios: { project: 'App', schema: 'x' } }), /unbekanntes Feld ios\.schema.*\.xcodeproj/);
  assert.throws(() => parseConfig({ ...minimal, bundleId: 'kein punkt' }), /bundleId ungültig/);
  assert.throws(() => parseConfig({ ...minimal, liveUpdate: {} }), /liveUpdate\.nativeVersionFile/);
  assert.throws(() => parseConfig({ ...minimal, requiredChecks: 'test' }), /requiredChecks: erwartet eine Liste/);
});

test('Starter: Konfiguration und Release Notes sind gültig', () => {
  const read = (p: string): unknown => JSON.parse(readFileSync(new URL(`../starter/${p}`, import.meta.url), 'utf8'));
  parseConfig(read('app-release.json'));
  assert.equal(parseReleases(read('release-notes.json'), 'x')[0]?.version, '1.0.0', 'erste Version nach 0.0.0');
  assert.equal((read('version.json') as { version: string }).version, '0.0.0');
});

test('parseReleases: klare Fehler', () => {
  assert.throws(() => parseReleases({}, 'notes.json'), /notes\.json: erwartet eine Liste/);
  assert.throws(() => parseReleases([{ version: '1.0' }], 'notes.json'), /Eintrag 1: version x\.y\.z fehlt/);
  assert.throws(() => parseReleases([{ version: '1.0.0', title: 'Neu', highlights: [] }], 'n'), /title braucht/);
  assert.throws(() => parseReleases([{ version: '1.0.0', title: { de: 'Neu' }, highlights: ['x'] }], 'n'), /highlights/);
});

test('shouldUpload: Release-Kandidaten von develop und hotfix/*, sonst nur auf Wunsch', () => {
  const push = { event: 'push', ref: 'refs/heads/develop', requested: false, version: '1.1.0', released: '1.0.0' };
  assert.equal(shouldUpload(push), true);
  assert.equal(shouldUpload({ ...push, ref: 'refs/heads/hotfix/x' }), true);
  assert.equal(shouldUpload({ ...push, version: '1.0.0' }), false, 'schon veröffentlicht');
  assert.equal(shouldUpload({ ...push, released: null }), true, 'noch kein release-Branch');
  assert.equal(shouldUpload({ ...push, ref: 'refs/heads/main' }), false);
  assert.equal(shouldUpload({ ...push, event: 'pull_request', requested: true }), false);
  assert.equal(shouldUpload({ ...push, event: 'workflow_dispatch', version: '1.0.0' }), false);
  assert.equal(shouldUpload({ ...push, event: 'workflow_dispatch', version: '1.0.0', requested: true }), true);
});

test('missingEntitlements', () => {
  assert.deepEqual(missingEntitlements('"applinks:example.com"', ['applinks:', 'webcredentials:']), ['webcredentials:']);
  assert.deepEqual(missingEntitlements('', []), []);
});

test('rulesets: release verlangt Gate, iOS, eigene Checks und Apples Freigabe', () => {
  const release = rulesets({ requiredChecks: ['test'] })[1]!;
  const checks = release.rules.find((r) => r.type === 'required_status_checks')!.parameters!['required_status_checks'] as Array<{ context: string }>;
  assert.deepEqual(checks.map((c) => c.context), [...BASE_CHECKS, 'test', 'Apple-Prüfung']);
  assert.ok(!('integration_id' in checks.at(-1)!));
});
