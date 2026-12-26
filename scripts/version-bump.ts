// Versionsnummer automatisch, gemessen an der Version auf release:
//   develop   erster Push nach einem Release → nächste Minor-Version (2.5.0 → 2.6.0); noch nie veröffentlicht
//             (0.0.0 auf release) → 1.0.0
//   hotfix/*  erster Push → nächste Patch-Version (2.6.0 → 2.6.1)
// Weitere Pushes bis zum Release lassen sie stehen; jeder lädt einen neuen TestFlight-Build derselben Version hoch.
// Eine Major-Version (3.0.0) setzt man von Hand in der Versionsdatei – die Automatik senkt nie.
// Mit Live-Updates (app-release.json → liveUpdate): Sind die nativen Teile anders als im veröffentlichten Stand, wird
// minNative in nativeVersionFile die neue Version. Live-Updates mit diesem Stand erreichen nur Apps, die ihn haben.
// Die Release Notes schreibt man weiter selbst; der Pull Request auf release prüft, dass es sie gibt.
//   CI:     .github/workflows/version.yml (committet und startet danach den TestFlight-Build)
//   lokal:  node <pipeline>/scripts/version-bump.ts im App-Ordner
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { appPath, appVersion, loadConfig } from './lib/config.ts';
import { git, releasedVersion } from './lib/git.ts';
import { compareVersions } from './lib/version.ts';

/** Stand der nativen Teile (liveUpdate.nativeVersionFile), von der App gepflegt */
export interface NativeVersion { minNative: string; fingerprint: string }

export type BumpKind = 'develop' | 'hotfix';

/** Welche Erhöhung ein Branch bekommt; andere Branches bekommen keine */
export function kindOf(branch: string): BumpKind | null {
  if (branch === 'develop') return 'develop';
  if (branch.startsWith('hotfix/')) return 'hotfix';
  return null;
}

function parse(version: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!m) throw new Error(`Keine Version x.y.z: „${version}“`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Die Version, die nach dem Release `released` als nächste in den Store geht */
export function targetVersion(released: string, kind: BumpKind): string {
  const [major, minor, patch] = parse(released);
  if (major === 0 && minor === 0 && patch === 0) return '1.0.0';
  return kind === 'develop' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

/** Neue Version, oder null, wenn die aktuelle schon reicht (auch eine von Hand höher gesetzte) */
export function nextVersion(current: string, released: string, kind: BumpKind): string | null {
  parse(current);
  const target = targetVersion(released, kind);
  return compareVersions(current, target) >= 0 ? null : target;
}

/** package.json bzw. package-lock.json mit neuer Version (Wurzel), Format wie npm es schreibt */
export function withVersion(text: string, version: string): string {
  const json = JSON.parse(text) as { version?: string; packages?: Record<string, { version?: string }> };
  json.version = version;
  const root = json.packages?.[''];
  if (root) root.version = version;
  return `${JSON.stringify(json, null, 2)}\n`;
}

/** Native Teile anders als im Store (oder dort unbekannt): Live-Updates mit diesem Stand brauchen die neue Version */
export function nativeChanged(current: NativeVersion, released: NativeVersion | null): boolean {
  return released === null || current.fingerprint !== released.fingerprint;
}

/* ---------- CLI ---------- */

function output(values: Record<string, string>): void {
  const file = process.env.GITHUB_OUTPUT;
  if (file) appendFileSync(file, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(''));
}

function main(): void {
  const config = loadConfig();
  const branch = process.env.BRANCH?.trim() || git('rev-parse', '--abbrev-ref', 'HEAD');
  const kind = kindOf(branch);
  const current = appVersion(config);
  if (!kind) {
    console.log(`${branch}: keine automatische Version (nur develop und hotfix/*), bleibt ${current}`);
    output({ changed: 'false', version: current });
    return;
  }
  git('fetch', '--quiet', 'origin', 'release');
  const released = releasedVersion(config.versionFile);
  if (!released) throw new Error(`${config.versionFile} auf release nicht lesbar`);
  const next = nextVersion(current, released, kind);
  if (!next) {
    console.log(`${branch}: Version ${current} bleibt (release: ${released})`);
    output({ changed: 'false', version: current });
    return;
  }
  const versionFile = appPath(config.versionFile);
  // package-lock.json nennt die Version auch, sie muss zu package.json passen
  const files = [versionFile, ...(config.versionFile.endsWith('package.json') ? [join(dirname(versionFile), 'package-lock.json')] : [])];
  for (const f of files) if (existsSync(f)) writeFileSync(f, withVersion(readFileSync(f, 'utf8'), next));

  const stamp = config.liveUpdate ? stampNative(config.liveUpdate.nativeVersionFile, next) : false;
  console.log(`${branch}: Version ${current} → ${next} (release: ${released})${stamp ? `, minNative → ${next} (native Teile geändert)` : ''}`);
  console.log(`Release Notes für ${next} in ${config.releaseNotes} ergänzen, bevor der Pull Request auf release gemergt wird.`);
  output({ changed: 'true', version: next, notes: config.releaseNotes });
}

/** minNative auf die neue Version setzen, wenn sich die nativen Teile seit dem Release geändert haben */
function stampNative(file: string, next: string): boolean {
  const native = JSON.parse(readFileSync(appPath(file), 'utf8')) as NativeVersion;
  let released: NativeVersion | null = null;
  try { released = JSON.parse(git('show', `origin/release:./${file}`)) as NativeVersion; } catch { /* auf release noch nicht vorhanden */ }
  if (!nativeChanged(native, released) || compareVersions(native.minNative, next) >= 0) return false;
  writeFileSync(appPath(file), `${JSON.stringify({ ...native, minNative: next }, null, 2)}\n`);
  return true;
}

if (import.meta.main) {
  try { main(); } catch (e) { console.log(`::error::${(e as Error).message}`); process.exit(1); }
}
