// Führt einen Befehl der App aus app-release.json → commands im App-Ordner aus:
//   node scripts/app-command.ts install | check | prepare
import { spawnSync } from 'node:child_process';
import { appRoot, loadConfig, type Config } from './lib/config.ts';

function main(): number {
  const name = process.argv[2] as keyof Config['commands'];
  const { commands } = loadConfig();
  if (!(name in commands)) throw new Error(`Befehl ${Object.keys(commands).join(' | ')} erwartet, nicht „${name}“`);
  const command = commands[name].trim();
  if (!command) {
    console.log(`commands.${name}: nichts zu tun`);
    return 0;
  }
  console.log(`$ ${command}`);
  const r = spawnSync('bash', ['-eo', 'pipefail', '-c', command], { cwd: appRoot(), stdio: 'inherit' });
  if (r.status !== 0) console.log(`::error::commands.${name} ist fehlgeschlagen (Exit ${String(r.status)})`);
  return r.status ?? 1;
}

if (import.meta.main) {
  try { process.exitCode = main(); } catch (e) { console.log(`::error::${(e as Error).message}`); process.exitCode = 1; }
}
