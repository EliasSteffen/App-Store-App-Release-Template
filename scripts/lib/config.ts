// Konfiguration der App: app-release.json im App-Ordner. Alles, was eine App von der anderen unterscheidet, steht dort;
// die Pipeline selbst kennt keine App. Beschreibung aller Felder: README → app-release.json.
// App-Ordner: APP_ROOT (relativ zum Workspace von GitHub Actions bzw. zum aktuellen Ordner), Standard „.“.
import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export const CONFIG_FILE = 'app-release.json';

export interface Config {
  bundleId: string;
  /** JSON-Datei mit dem Feld „version“ (package.json oder z. B. version.json) */
  versionFile: string;
  /** Release Notes: JSON-Liste oder Modul mit Export RELEASES */
  releaseNotes: string;
  ios: {
    /** .xcodeproj oder .xcworkspace */
    project: string;
    scheme: string;
    /** Info.plist mit ITSAppUsesNonExemptEncryption (Abgleich mit fastlane/submission.json) */
    infoPlist: string | null;
    /** Texte, die in den Entitlements der signierten App stehen müssen, z. B. „applinks:“ */
    requiredEntitlements: readonly string[];
  };
  /** Shell-Befehle im App-Ordner; leer = nichts zu tun */
  commands: { install: string; check: string; prepare: string };
  /** Workflow, der nach dem Merge auf release startet (Deploy, Tag) */
  deployWorkflow: string;
  /** Live-Updates ohne App Store (Label „live-update“); null = die App hat keine */
  liveUpdate: { nativeVersionFile: string } | null;
  /** Weitere Pflicht-Checks für Pull Requests auf release (scripts/setup-repo.ts) */
  requiredChecks: readonly string[];
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Prüft app-release.json: Pflichtfelder, Typen, keine unbekannten Schlüssel (Tippfehler fielen sonst erst in CI auf) */
export function parseConfig(raw: unknown): Config {
  const errors: string[] = [];
  const object = (v: unknown, at: string, keys: readonly string[]): Json => {
    if (v === undefined) return {};
    if (!isObject(v)) { errors.push(`${at || CONFIG_FILE}: erwartet ein Objekt`); return {}; }
    for (const k of Object.keys(v)) if (!keys.includes(k)) errors.push(`unbekanntes Feld ${at ? `${at}.` : ''}${k}`);
    return v;
  };
  const text = (o: Json, key: string, at: string, fallback?: string): string => {
    const v = o[key];
    if (v === undefined && fallback !== undefined) return fallback;
    if (typeof v !== 'string' || (fallback === undefined && !v.trim())) { errors.push(`${at}${key}: Text fehlt`); return ''; }
    return v;
  };
  const list = (o: Json, key: string, at: string): string[] => {
    const v = o[key] ?? [];
    if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) { errors.push(`${at}${key}: erwartet eine Liste von Texten`); return []; }
    return v as string[];
  };
  const o = object(raw ?? null, '', ['$schema', 'bundleId', 'versionFile', 'releaseNotes', 'ios', 'commands', 'deployWorkflow', 'liveUpdate', 'requiredChecks']);
  const ios = object(o['ios'], 'ios', ['project', 'scheme', 'infoPlist', 'requiredEntitlements']);
  const commands = object(o['commands'], 'commands', ['install', 'check', 'prepare']);
  const live = o['liveUpdate'] == null ? null : object(o['liveUpdate'], 'liveUpdate', ['nativeVersionFile']);
  const config: Config = {
    bundleId: text(o, 'bundleId', ''),
    versionFile: text(o, 'versionFile', '', 'package.json'),
    releaseNotes: text(o, 'releaseNotes', '', 'release-notes.json'),
    ios: {
      project: text(ios, 'project', 'ios.'),
      scheme: text(ios, 'scheme', 'ios.', 'App'),
      infoPlist: ios['infoPlist'] == null ? null : text(ios, 'infoPlist', 'ios.'),
      requiredEntitlements: list(ios, 'requiredEntitlements', 'ios.'),
    },
    commands: { install: text(commands, 'install', 'commands.', ''), check: text(commands, 'check', 'commands.', ''), prepare: text(commands, 'prepare', 'commands.', '') },
    deployWorkflow: text(o, 'deployWorkflow', '', 'release.yml'),
    liveUpdate: live ? { nativeVersionFile: text(live, 'nativeVersionFile', 'liveUpdate.') } : null,
    requiredChecks: list(o, 'requiredChecks', ''),
  };
  if (config.bundleId && !/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(config.bundleId)) errors.push(`bundleId ungültig: ${config.bundleId}`);
  if (config.ios.project && !/\.(xcodeproj|xcworkspace)$/.test(config.ios.project)) errors.push('ios.project: erwartet .xcodeproj oder .xcworkspace');
  if (errors.length) throw new Error(`${CONFIG_FILE}: ${errors.join('; ')}`);
  return config;
}

const workspace = (): string => process.env.GITHUB_WORKSPACE || process.cwd();
/** Absoluter Pfad des App-Ordners */
export const appRoot = (): string => resolve(workspace(), process.env.APP_ROOT || '.');
/** Absoluter Pfad einer Datei der App */
export const appPath = (...parts: string[]): string => join(appRoot(), ...parts);
/** Pfad einer Datei der App ab Wurzel des Repos (für die GitHub-API) */
export const repoPath = (file: string): string => relative(workspace(), appPath(file)).replaceAll('\\', '/');

export function loadConfig(): Config {
  let raw: string;
  try {
    raw = readFileSync(appPath(CONFIG_FILE), 'utf8');
  } catch {
    throw new Error(`${CONFIG_FILE} fehlt in ${appRoot()} (README → app-release.json)`);
  }
  return parseConfig(JSON.parse(raw));
}

/** Version der App aus versionFile */
export function appVersion(config: Config = loadConfig()): string {
  const { version } = JSON.parse(readFileSync(appPath(config.versionFile), 'utf8')) as { version?: string };
  if (!version || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${config.versionFile}: version x.y.z fehlt`);
  return version;
}
