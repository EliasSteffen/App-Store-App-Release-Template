import { execFileSync } from 'node:child_process';
import { appRoot } from './config.ts';

/** git im App-Ordner */
export const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: appRoot(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** Version aus versionFile auf release; null, solange es den Branch oder die Datei dort nicht gibt */
export function releasedVersion(versionFile: string): string | null {
  try {
    return (JSON.parse(git('show', `origin/release:./${versionFile}`)) as { version?: string }).version ?? null;
  } catch {
    return null;
  }
}
