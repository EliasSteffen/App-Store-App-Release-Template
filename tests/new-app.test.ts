import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../scripts/new-app.ts';
import { parseConfig } from '../scripts/lib/config.ts';

test('createApp: Name und Bundle-ID überall eingesetzt, nichts vom Starter übrig', () => {
  const dir = mkdtempSync(join(tmpdir(), 'new-app-'));
  try {
    mkdirSync(join(dir, '.git'));
    createApp(dir, { name: 'Äpfel zählen', bundleId: 'de.example.apfel' });
    const read = (p: string): string => readFileSync(join(dir, p), 'utf8');
    assert.equal(parseConfig(JSON.parse(read('app-release.json'))).bundleId, 'de.example.apfel');
    assert.equal(read('fastlane/metadata/de-DE/name.txt').trim(), 'Äpfel zählen');
    assert.match(read('App.xcodeproj/project.pbxproj'), /PRODUCT_BUNDLE_IDENTIFIER = de\.example\.apfel;/);
    assert.match(read('App.xcodeproj/project.pbxproj'), /CFBundleDisplayName = "Äpfel zählen";/);
    assert.throws(() => execFileSync('grep', ['-rIE', 'Starter App|com\\.example\\.starter', dir]), 'grep findet nichts');
    assert.throws(() => createApp(dir, { name: 'X', bundleId: 'a.b' }), /nicht leer/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createApp: ungültige Namen und Bundle-IDs', () => {
  assert.throws(() => createApp('/nirgends', { name: 'a"b', bundleId: 'a.b' }), /Name/);
  assert.throws(() => createApp('/nirgends', { name: 'x'.repeat(31), bundleId: 'a.b' }), /Name/);
  assert.throws(() => createApp('/nirgends', { name: 'X', bundleId: 'ohnepunkt' }), /Bundle-ID/);
});

/** App aus dem Starter in einem echten Git-Repo mit origin: Versionsnummer, Release Notes und Upload-Plan wie in CI */
test('Ablauf: 0.0.0 auf release → 1.0.0 auf develop → Upload → Store-Texte', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'flow-'));
  const app = join(tmp, 'app');
  const git = (...a: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: app, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const script = (name: string, env: Record<string, string> = {}, args: string[] = []): string => {
    const { GITHUB_OUTPUT: _o, GITHUB_WORKSPACE: _w, APP_ROOT: _a, ...clean } = process.env;
    const out = join(tmp, 'out');
    writeFileSync(out, '');
    execFileSync('node', [new URL(`../scripts/${name}`, import.meta.url).pathname, ...args], { cwd: app, env: { ...clean, GITHUB_OUTPUT: out, ...env }, stdio: 'pipe' });
    return readFileSync(out, 'utf8');
  };
  try {
    execFileSync('git', ['init', '-q', '--bare', join(tmp, 'origin.git')]);
    createApp(app, { name: 'Flow', bundleId: 'de.example.flow' });
    git('init', '-q', '-b', 'develop');
    git('add', '-A');
    git('commit', '-qm', 'Start');
    git('remote', 'add', 'origin', join(tmp, 'origin.git'));
    git('push', '-q', 'origin', 'develop', 'develop:release');
    git('fetch', '-q', 'origin');

    const push = { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/develop', HAS_KEY: 'true' };
    assert.match(script('ios-plan.ts', push), /upload=false/, '0.0.0 geht nicht hoch');
    assert.match(script('version-bump.ts', { BRANCH: 'develop' }), /changed=true\nversion=1\.0\.0/);
    assert.match(script('version-bump.ts', { BRANCH: 'develop' }), /changed=false/);
    assert.match(script('ios-plan.ts', push), /version=1\.0\.0\nupload=true\nscheme=App\nproject=App\.xcodeproj\nproject_flag=-project/);
    assert.match(script('ios-plan.ts', { ...push, HAS_KEY: 'false' }), /upload=false/);
    script('store-metadata.ts');
    assert.equal(readFileSync(join(app, 'fastlane/metadata/de-DE/release_notes.txt'), 'utf8'), 'Die erste Version\n\n• Flow ist da.');
    assert.equal(git('status', '--porcelain').trim(), 'M version.json', 'nur die Version ist geändert');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
