// Plant den iOS-Lauf (ios.yml): Version, Xcode-Projekt und ob der Build zu TestFlight geht.
//   Run workflow mit „hochladen“              → ja
//   Push auf develop oder hotfix/*            → ja, solange die Version neuer ist als auf release (Release-Kandidat).
//                                               Jeder weitere Push lädt einen neuen Build derselben Version hoch, denn das
//                                               Release-Gate verlangt einen Build genau dieses Codes.
//   alles andere (Pull Requests, andere Branches) → nein, nur Simulator-Build
import { appendFileSync } from 'node:fs';
import { appVersion, loadConfig } from './lib/config.ts';
import { releasedVersion } from './lib/git.ts';
import { compareVersions } from './lib/version.ts';

export function shouldUpload(o: { event: string; ref: string; requested: boolean; version: string; released: string | null }): boolean {
  if (o.event === 'workflow_dispatch') return o.requested;
  if (o.event !== 'push') return false;
  if (o.ref !== 'refs/heads/develop' && !o.ref.startsWith('refs/heads/hotfix/')) return false;
  return compareVersions(o.version, o.released ?? '0.0.0') > 0;
}

function main(): void {
  const config = loadConfig();
  const version = appVersion(config);
  const released = releasedVersion(config.versionFile);
  let upload = shouldUpload({
    event: process.env.GITHUB_EVENT_NAME ?? '', ref: process.env.GITHUB_REF ?? '',
    requested: process.env.UPLOAD === 'true', version, released,
  });
  console.log(`Version ${version}, auf release ${released ?? 'noch keine'}, hochladen: ${upload}`);
  if (upload && process.env.HAS_KEY !== 'true') {
    console.log('::warning::Upload übersprungen: Secrets ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 oder Variable APPLE_TEAM_ID fehlen (README → Neue App)');
    upload = false;
  }
  const out = {
    version, upload: String(upload), scheme: config.ios.scheme, project: config.ios.project,
    project_flag: config.ios.project.endsWith('.xcworkspace') ? '-workspace' : '-project',
  };
  const file = process.env.GITHUB_OUTPUT;
  if (file) appendFileSync(file, Object.entries(out).map(([k, v]) => `${k}=${v}\n`).join(''));
}

if (import.meta.main) {
  try { main(); } catch (e) { console.log(`::error::${(e as Error).message}`); process.exit(1); }
}
