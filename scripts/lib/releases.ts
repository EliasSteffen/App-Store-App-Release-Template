// Release Notes der App: Quelle für „Neu in dieser Version“ im App Store und für die GitHub-Releases.
// Datei aus app-release.json → releaseNotes: entweder JSON (Liste von Releases) oder ein TypeScript-/JavaScript-Modul,
// das die Liste als RELEASES exportiert (dann kann die App sie zugleich selbst anzeigen).
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { appPath, loadConfig } from './config.ts';

/** Text je Sprache, Schlüssel wie „de“ oder „en“ */
export type Localized = Readonly<Record<string, string>>;

export interface Release {
  version: string;
  title: Localized;
  highlights: readonly Localized[];
  /** Letzte Version im App Store, falls Versionen dazwischen nie dort ankamen: Die Notes fassen dann alle danach zusammen */
  storeSince?: string;
  /** false: fehlt in dieser Zusammenfassung (nur Store- oder Technikänderungen) */
  storeNotes?: false;
}

/** Bricht mit klarer Meldung ab, wenn die Liste nicht die erwartete Form hat */
export function parseReleases(value: unknown, source: string): Release[] {
  if (!Array.isArray(value)) throw new Error(`${source}: erwartet eine Liste von Releases`);
  const localized = (v: unknown): boolean => typeof v === 'object' && v !== null && Object.keys(v).length > 0
    && Object.values(v).every((t) => typeof t === 'string');
  for (const [i, r] of (value as Array<Partial<Release> | null>).entries()) {
    const where = `${source}, Eintrag ${i + 1}`;
    if (!r || typeof r.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(r.version)) throw new Error(`${where}: version x.y.z fehlt`);
    if (!localized(r.title)) throw new Error(`${where} (${r.version}): title braucht mindestens eine Sprache, z. B. { "en": "…" }`);
    if (!Array.isArray(r.highlights) || !r.highlights.every(localized)) throw new Error(`${where} (${r.version}): highlights ist keine Liste von Texten je Sprache`);
  }
  return value as Release[];
}

export async function loadReleases(): Promise<Release[]> {
  const file = loadConfig().releaseNotes;
  const path = appPath(file);
  if (file.endsWith('.json')) return parseReleases(JSON.parse(readFileSync(path, 'utf8')), file);
  const mod = (await import(pathToFileURL(path).href)) as { RELEASES?: unknown };
  return parseReleases(mod.RELEASES, `${file} (Export RELEASES)`);
}

/** Text in der gewünschten Sprache, sonst Englisch, sonst die erste vorhandene */
export const textIn = (t: Localized, lang: string): string => t[lang] ?? t['en'] ?? Object.values(t)[0] ?? '';

/** Sprache der Release Notes für eine App-Store-Sprache: de-DE → de, wenn vorhanden, sonst Englisch, sonst die erste */
export function notesLang(locale: string, release: Release): string {
  const own = locale.toLowerCase().split('-')[0] ?? '';
  const langs = Object.keys(release.title);
  if (langs.includes(own)) return own;
  return langs.includes('en') ? 'en' : (langs[0] ?? 'en');
}
