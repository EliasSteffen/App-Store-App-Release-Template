// Neue App aus dem Starter anlegen:
//   npm run new-app -- ../MeineApp --name "Meine App" --bundle-id de.beispiel.meineapp
// Kopiert starter/ in einen leeren Ordner (ein frisch geklontes, leeres Repo ist auch recht) und setzt Name und Bundle-ID ein.
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const STARTER = fileURLToPath(new URL('../starter', import.meta.url));
const STARTER_NAME = 'Starter App';
const STARTER_BUNDLE_ID = 'com.example.starter';
/** Dateien, die unverändert bleiben */
const BINARY = /\.(png|jpe?g)$/;

export function createApp(target: string, o: { name: string; bundleId: string }): string[] {
  // Der Name landet in Xcode-Projekt, JSON und Store-Texten: Zeichen, die dort eine Sonderbedeutung haben, nicht zulassen
  if (!o.name.trim() || [...o.name].length > 30 || /["\\<>&$\n]/.test(o.name)) throw new Error('Name: 1 bis 30 Zeichen, ohne " \\ < > & $');
  if (!/^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)+$/.test(o.bundleId)) throw new Error(`Bundle-ID ungültig: ${o.bundleId}`);
  if (existsSync(target) && readdirSync(target).some((f) => f !== '.git')) throw new Error(`${target} ist nicht leer`);
  cpSync(STARTER, target, { recursive: true, filter: (src) => !src.endsWith('release_notes.txt') });
  const changed: string[] = [];
  for (const entry of readdirSync(target, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    if (!entry.isFile() || BINARY.test(entry.name) || path.startsWith(join(target, '.git', '/'))) continue;
    const text = readFileSync(path, 'utf8');
    const next = text.replaceAll(STARTER_NAME, () => o.name).replaceAll(STARTER_BUNDLE_ID, () => o.bundleId);
    if (next !== text) {
      writeFileSync(path, next);
      changed.push(path.slice(target.length + 1));
    }
  }
  return changed.sort();
}

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { name: { type: 'string' }, 'bundle-id': { type: 'string' } } });
    const [dir] = positionals;
    if (!dir || !values.name || !values['bundle-id']) throw new Error('Aufruf: npm run new-app -- <Ordner> --name "Meine App" --bundle-id de.beispiel.meineapp');
    const target = resolve(dir);
    const changed = createApp(target, { name: values.name, bundleId: values['bundle-id'] });
    console.log(`App angelegt in ${target}\nName und Bundle-ID eingesetzt in: ${changed.join(', ')}\nWeiter: README → Neue App`);
  } catch (e) {
    console.error(`✖ ${(e as Error).message}`);
    process.exit(1);
  }
}
