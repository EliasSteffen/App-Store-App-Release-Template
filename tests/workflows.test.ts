// Workflows der Pipeline und des Starters passen zusammen: Eingaben, Secrets, Rechte, Namen, nach denen Skripte suchen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DELIVER_STEP, POLL_WORKFLOW, STORE_WORKFLOW } from '../scripts/app-review.ts';
import { IOS_WORKFLOW, UPLOAD_STEP } from '../scripts/release-gate.ts';

const read = (p: string): string => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const version = (JSON.parse(read('package.json')) as { version: string }).version;
const list = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url)).filter((f) => f.endsWith('.yml'));
const reusable = list('.github/workflows').filter((f) => f !== 'ci.yml');
/** Rechte aus dem ersten permissions-Block (oberste Ebene) */
const permissions = (yml: string): Map<string, string> => {
  const block = /^permissions:\n((?: {2}\S.*\n)+)/m.exec(yml)?.[1] ?? '';
  return new Map([...block.matchAll(/^ {2}([\w-]+): (\w+)$/gm)].map((m) => [m[1]!, m[2]!]));
};

test('jeder Job der Pipeline lädt die Skripte in der aufgerufenen Version, passend zu seiner Datei', () => {
  for (const f of reusable) {
    const yml = read(`.github/workflows/${f}`);
    const names = [...yml.matchAll(/WORKFLOW: (\S+)/g)].map((m) => m[1]);
    assert.ok(names.length > 0 && names.every((n) => n === f), `${f}: ${names.join()}`);
    assert.equal((yml.match(/path: \.pipeline$/gm) ?? []).length, names.length, f);
    assert.doesNotMatch(yml, /node scripts\/|npm (ci|test|run)/, `${f}: nur Skripte der Pipeline und Befehle aus app-release.json`);
    for (const m of yml.matchAll(/uses: ([^.\s]\S*)@(\S+)/g)) assert.match(m[2]!, /^[0-9a-f]{40}$/, `${f}: ${m[1]} auf Commit gepinnt`);
  }
});

test('Starter ruft jeden Workflow der Pipeline in der aktuellen Version auf, mit bekannten Eingaben und genug Rechten', () => {
  const used = new Set<string>();
  for (const f of list('starter/.github/workflows')) {
    const yml = read(`starter/.github/workflows/${f}`);
    for (const m of yml.matchAll(/uses: EliasSteffen\/App-Store-App-Release-Template\/\.github\/workflows\/(\S+)@(\S+)\n((?: {4}.*\n)*)/g)) {
      const [, file, ref, rest] = m as unknown as [string, string, string, string];
      used.add(file);
      assert.equal(ref, `v${version}`, `${f}: Version`);
      const target = read(`.github/workflows/${file}`);
      const inputs = target.slice(target.indexOf('    inputs:'), target.indexOf('\npermissions:'));
      for (const k of rest.matchAll(/^ {6}([\w-]+):/gm)) assert.match(inputs, new RegExp(`^ {6}${k[1]}:`, 'm'), `${f}: ${k[1]} gibt es in ${file} nicht`);
      const given = permissions(yml);
      // Rechte je Job in der Pipeline dürfen die des Aufrufers nicht übersteigen, sonst startet der Lauf nicht
      for (const [, key, level] of target.matchAll(/^ {2,6}(contents|actions|statuses|pull-requests): (read|write)$/gm) as Iterable<[string, string, string]>) {
        assert.ok(given.get(key) === 'write' || given.get(key) === level, `${f}: ${key}: ${level} fehlt für ${file}`);
      }
    }
  }
  assert.deepEqual([...used].sort(), [...reusable].sort());
});

test('Namen, nach denen Skripte suchen', () => {
  const ios = read('.github/workflows/ios.yml');
  assert.ok(ios.includes(`- name: ${UPLOAD_STEP}\n`));
  assert.match(ios, /BUILD: \$\{\{ github\.run_number \}\}/);
  const store = read('.github/workflows/app-store.yml');
  assert.ok(store.includes(`- name: ${DELIVER_STEP}\n`));
  for (const f of [IOS_WORKFLOW, STORE_WORKFLOW, POLL_WORKFLOW]) assert.ok(list('starter/.github/workflows').includes(f), f);
  // Pflicht-Checks aus setup-repo.ts
  assert.match(read('starter/.github/workflows/ios.yml'), /\n {2}ios:\n {4}needs: app\n {4}if: always\(\)/);
  assert.match(read('starter/.github/workflows/release-gate.yml'), /name: Release-Gate\n {4}uses:/);
  assert.match(read('.github/workflows/release-gate.yml'), /name: iOS-Build desselben Codes/);
});

test('Reihenfolge: Texte prüfen → einreichen → Status; Tests vor dem Upload', () => {
  const store = read('.github/workflows/app-store.yml');
  const submit = store.slice(store.indexOf('\n  submit:'), store.indexOf('\n  texts:'));
  const at = ['app-review.ts begin', 'store-metadata.ts', 'fastlane release build:"$BUILD" submit:true auto_release:false', 'app-review.ts submitted'].map((x) => submit.indexOf(x));
  assert.ok(at.every((x, i) => x > (at[i - 1] ?? 0)), at.join());
  assert.match(submit, /group: app-store\n\s+cancel-in-progress: false/);
  assert.match(read('.github/workflows/store-promo.yml'), /group: app-store\n\s+cancel-in-progress: false/);
  const ios = read('.github/workflows/ios.yml');
  assert.ok(ios.indexOf('app-command.ts check') < ios.indexOf('Archivieren'));
  assert.match(ios, /- name: Schlüssel entfernen\n\s+if: always\(\)/);
});
