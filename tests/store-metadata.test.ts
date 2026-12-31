// Store-Texte für fastlane deliver (scripts/store-metadata.ts) und die Einreichung in app-store.yml.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGE_RATING_BOOL_KEYS, AGE_RATING_LEVEL_KEYS, checkAgeRating, checkPromo, checkReviewAnswers, checkReviewNotes, checkSubmission,
  checkTexts, localeFolders, plistEncryption, prepare, releaseNotes,
} from '../scripts/store-metadata.ts';
import { notesLang, type Release } from '../scripts/lib/releases.ts';

const release: Release = {
  version: '9.9.0',
  title: { de: 'Neuer Titel', en: 'New title' },
  highlights: [{ de: 'Erstens', en: 'First' }, { de: 'Zweitens', en: 'Second' }],
};

function metadataDir(locales: Record<string, Record<string, string>>): string {
  const dir = mkdtempSync(join(tmpdir(), 'store-metadata-'));
  for (const [locale, fields] of Object.entries(locales)) {
    mkdirSync(join(dir, locale));
    for (const [f, text] of Object.entries(fields)) writeFileSync(join(dir, locale, `${f}.txt`), text);
  }
  return dir;
}
const complete = { name: 'Kopfrechner', description: 'Rechnen im Kopf', keywords: 'kopfrechnen,mathe' };

test('notesLang: eigene Sprache, sonst Englisch, sonst die erste', () => {
  assert.equal(notesLang('de-DE', release), 'de');
  assert.equal(notesLang('en-US', release), 'en');
  assert.equal(notesLang('fr-FR', release), 'en');
  assert.equal(notesLang('en-US', { ...release, title: { it: 'Nuovo' } }), 'it');
});

test('releaseNotes: Titel, Leerzeile, Highlights als Aufzählung', () => {
  assert.equal(releaseNotes(release, 'de'), 'Neuer Titel\n\n• Erstens\n• Zweitens');
  assert.equal(releaseNotes(release, 'en'), 'New title\n\n• First\n• Second');
});

test('releaseNotes mit storeSince: nimmt Versionen mit, die nie im Store waren', () => {
  const hl = [{ de: 'a', en: 'a' }, { de: 'b', en: 'b' }];
  const r = (version: string, storeSince?: string): Release => ({ version, title: { de: `T${version}`, en: `T${version}` }, highlights: hl, ...(storeSince ? { storeSince } : {}) });
  const list = [r('3.1.1', '3.0.0'), r('3.1.0'), r('3.0.1'), r('3.0.0'), r('2.9.0')];
  assert.equal(releaseNotes(list[0]!, 'de', list), ['T3.1.1', 'T3.1.0', 'T3.0.1'].map((t) => `${t}\n\n• a\n• b`).join('\n\n'));
  assert.equal(releaseNotes(list[1]!, 'de', list), 'T3.1.0\n\n• a\n• b');
});

test('checkTexts: Pflichtfelder, Höchstlängen, keine Sprache', () => {
  assert.deepEqual(checkTexts([{ locale: 'de-DE', fields: { ...complete, release_notes: 'Neu' } }]), []);
  const errors = checkTexts([{ locale: 'de-DE', fields: { name: 'K'.repeat(31), description: ' ', keywords: 'a', release_notes: 'Neu' } }]);
  assert.ok(errors.some((e) => e.includes('de-DE/name.txt hat 31 Zeichen')));
  assert.ok(errors.some((e) => e.includes('de-DE/description.txt fehlt')));
  // Emoji zählt wie bei Apple als ein Zeichen
  assert.deepEqual(checkTexts([{ locale: 'en-US', fields: { ...complete, name: '🧠'.repeat(30), release_notes: 'x' } }]), []);
  assert.match(checkTexts([])[0] ?? '', /download_metadata/);
});

test('prepare: schreibt Release Notes in jede Sprache, ignoriert Kontaktdaten-Ordner', () => {
  const dir = metadataDir({ 'de-DE': complete, 'en-US': complete, 'fr-FR': complete, review_information: { email_address: 'x' } });
  try {
    assert.deepEqual(localeFolders(dir), ['de-DE', 'en-US', 'fr-FR']);
    const r = prepare(dir, '9.9.0', [release]);
    assert.deepEqual(r, { locales: ['de-DE', 'en-US', 'fr-FR'], errors: [] });
    assert.equal(readFileSync(join(dir, 'de-DE', 'release_notes.txt'), 'utf8'), releaseNotes(release, 'de'));
    assert.equal(readFileSync(join(dir, 'fr-FR', 'release_notes.txt'), 'utf8'), releaseNotes(release, 'en'));
    assert.match(prepare(dir, '1.0.0', [release]).errors[0] ?? '', /keine Release Notes für Version 1\.0\.0/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prepare: fehlende Sprachordner oder Pflichtfelder halten die Einreichung an', () => {
  const empty = mkdtempSync(join(tmpdir(), 'store-metadata-'));
  const partial = metadataDir({ 'de-DE': { name: 'Kopfrechner' } });
  try {
    assert.equal(prepare(join(empty, 'fehlt'), '9.9.0', [release]).errors.length, 1);
    assert.ok(prepare(partial, '9.9.0', [release]).errors.some((e) => e.includes('de-DE/description.txt')));
  } finally {
    rmSync(empty, { recursive: true, force: true });
    rmSync(partial, { recursive: true, force: true });
  }
});

test('öffentliches Repo: Kontaktdaten für die Prüfung und erzeugte Release Notes sind ignoriert', () => {
  const ignore = readFileSync(new URL('../starter/.gitignore', import.meta.url), 'utf8');
  assert.match(ignore, /^fastlane\/metadata\/review_information\/$/m);
  assert.match(ignore, /^fastlane\/metadata\/trade_representative_contact_information\/$/m);
  assert.match(ignore, /^fastlane\/metadata\/\*\/release_notes\.txt$/m);
  const fastfile = readFileSync(new URL('../fastlane/Fastfile', import.meta.url), 'utf8');
  assert.match(fastfile, /PRIVATE_METADATA = %w\[review_information trade_representative_contact_information\]/);
});

test('Fastfile: setzt die App-Namen aus name.txt vor deliver – neue Sprachen erben sonst den der Hauptsprache', () => {
  const fastfile = readFileSync(new URL('../fastlane/Fastfile', import.meta.url), 'utf8');
  assert.match(fastfile, /Dir\.glob\(File\.join\(metadata_dir, '\*', 'name\.txt'\)\)/);
  assert.match(fastfile, /loc\.update\(attributes: \{ name: name \}\)/);
  assert.match(fastfile, /info\.create_app_info_localization\(attributes: \{ locale: locale, name: name \}\)/);
  // Ohne Version in Vorbereitung gibt es keine bearbeitbare App-Information: erst die Version anlegen wie deliver (2.6.0)
  assert.match(fastfile, /def ensure_app_names\(version\)\n/);
  assert.match(fastfile, /app\.ensure_version!\(version, platform: ios\)/);
  assert.match(fastfile, /info = edit_app_info\(app, version\)/);
  // Nach der Anmeldung, vor deliver (das legt sonst zuerst die Sprachen an)
  const login = fastfile.indexOf('app_store_connect_api_key(key_id:');
  const names = fastfile.indexOf('\n    ensure_app_names(version)\n');
  const deliver = fastfile.indexOf('\n    deliver(');
  assert.ok(login > 0 && names > login && deliver > names, 'ensure_app_names zwischen Anmeldung und deliver');
});

test('releaseNotes: Versionen mit storeNotes: false fehlen in der Zusammenfassung', () => {
  const hl = [{ de: 'a', en: 'a' }, { de: 'b', en: 'b' }];
  const r = (version: string, extra: Partial<Release> = {}): Release => ({ version, title: { de: `T${version}`, en: `T${version}` }, highlights: hl, ...extra });
  const list = [r('3.1.2', { storeSince: '3.0.0', storeNotes: false }), r('3.1.1', { storeNotes: false }), r('3.1.0'), r('3.0.0')];
  assert.equal(releaseNotes(list[0]!, 'en', list), 'T3.1.0\n\n• a\n• b');
});

test('Fastfile: keine typografischen Anführungszeichen – fastlane ersetzt sie vor dem Einlesen durch gerade', () => {
  // fastlane/lib/fastlane/fast_file.rb: content.tr!('“”‘’‛', …) – in einem String in "…" bricht das die Syntax (2.5.2)
  const fastfile = readFileSync(new URL('../fastlane/Fastfile', import.meta.url), 'utf8');
  const lines = fastfile.split('\n').map((l, i) => `${i + 1}: ${l}`).filter((l) => /[“”‘’‛]/.test(l));
  assert.deepEqual(lines, []);
});

/* ---------- Prüfungsfragen und Werbetext (fastlane release / promo) ---------- */

const allNone = (): Record<string, unknown> => ({
  ...Object.fromEntries(AGE_RATING_LEVEL_KEYS.map((k) => [k, 'NONE'])),
  ...Object.fromEntries(AGE_RATING_BOOL_KEYS.map((k) => [k, false])),
});

test('checkAgeRating: jede Frage beantwortet, nur bekannte Schlüssel und Werte', () => {
  assert.deepEqual(checkAgeRating(allNone()), []);
  assert.deepEqual(checkAgeRating({ ...allNone(), kidsAgeBand: null, ageRatingOverrideV2: 'NONE', socialMedia: false }), []);
  const missing = allNone();
  delete missing['contests'];
  assert.match(checkAgeRating(missing)[0] ?? '', /contests fehlt/);
  assert.match(checkAgeRating({ ...allNone(), violenceRealistic: 2 })[0] ?? '', /violenceRealistic/);
  assert.match(checkAgeRating({ ...allNone(), lootBox: 'NO' })[0] ?? '', /lootBox muss true oder false/);
  // Veraltete Schlüssel (gamblingAndContests) nimmt die API nicht mehr an
  assert.match(checkAgeRating({ ...allNone(), gamblingAndContests: false })[0] ?? '', /unbekannte Frage gamblingAndContests/);
  assert.equal(checkAgeRating([]).length, 1);
});

test('checkSubmission: beide Fragen beantwortet, Verschlüsselung wie im Info.plist', () => {
  const ok = { export_compliance_uses_encryption: false, content_rights_contains_third_party_content: true };
  assert.deepEqual(checkSubmission(ok, false), []);
  assert.deepEqual(checkSubmission(ok, null), []);
  assert.match(checkSubmission(ok, true)[0] ?? '', /Info\.plist/);
  assert.match(checkSubmission({ export_compliance_uses_encryption: false }, false)[0] ?? '', /content_rights/);
  assert.match(checkSubmission({ ...ok, add_id_info_uses_idfa: false }, false)[0] ?? '', /unbekannter Schlüssel/);
});

test('plistEncryption: liest ITSAppUsesNonExemptEncryption', () => {
  assert.equal(plistEncryption('<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>'), false);
  assert.equal(plistEncryption('<key>ITSAppUsesNonExemptEncryption</key><true/>'), true);
  assert.equal(plistEncryption('<key>CFBundleName</key><string>App</string>'), null);
});

test('Starter: Altersfreigabe und Angaben beim Einreichen sind vollständig und passen zur Info.plist', () => {
  const starter = (p: string): string => fileURLToPath(new URL(`../starter/${p}`, import.meta.url));
  const { errors, warnings } = checkReviewAnswers({
    ageRating: starter('fastlane/age_rating.json'), submission: starter('fastlane/submission.json'),
    notes: starter('fastlane/review_notes.txt'), plist: starter('Config/Info.plist'),
  });
  assert.deepEqual(errors, []);
  // Was die App kann, weiß der Starter nicht: Ein Platzhalter ginge sonst zu Apple
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? '', /review_notes\.txt fehlt/);
});

test('checkReviewNotes: nicht leer, höchstens 4000 Bytes (Umlaute zählen doppelt)', () => {
  assert.deepEqual(checkReviewNotes('No account needed.\n'), []);
  assert.deepEqual(checkReviewNotes('ü'.repeat(2000)), []);
  assert.match(checkReviewNotes('ü'.repeat(2001))[0] ?? '', /4002 Bytes/);
  assert.match(checkReviewNotes(' \n')[0] ?? '', /leer/);
});

test('checkPromo: nur Werbetexte, bis 170 Zeichen, ohne Release Notes', () => {
  const dir = metadataDir({ 'de-DE': { promotional_text: 'Kurz' }, 'en-US': { promotional_text: 'x'.repeat(171) }, 'en-GB': { name: 'ohne' } });
  try {
    const r = checkPromo(dir);
    assert.deepEqual(r.locales, ['de-DE', 'en-US']);
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0] ?? '', /en-US\/promotional_text\.txt hat 171 Zeichen/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Fastfile: release beantwortet die Prüfungsfragen aus dem Repo, promo setzt nur den Werbetext', () => {
  const fastfile = readFileSync(new URL('../fastlane/Fastfile', import.meta.url), 'utf8');
  assert.match(fastfile, /app_rating_config_path: rating/);
  assert.match(fastfile, /submission_information: submission/);
  assert.match(fastfile, /app_review_information: review,/);
  // Ein Demo-Zugang aus App Store Connect bleibt erhalten und steht nicht im öffentlichen Protokoll
  const review = fastfile.slice(fastfile.indexOf('def review_info'), fastfile.indexOf('def read_json'));
  assert.match(review, /demo_user: detail\.demo_account_name, demo_password: detail\.demo_account_password/);
  assert.ok(review.indexOf('::add-mask::') > 0 && review.indexOf('::add-mask::') < review.indexOf('demo_user:'));
  assert.match(fastfile, /lane :promo do/);
  // promo ändert ausschließlich promotionalText – nie Beschreibung, Keywords oder URLs der Version im Store
  const promo = fastfile.slice(fastfile.indexOf('lane :promo do'), fastfile.indexOf('lane :download_metadata'));
  assert.deepEqual([...promo.matchAll(/attributes: \{ (\w+):/g)].map((m) => m[1]), ['promotionalText']);
  assert.doesNotMatch(promo, /deliver\(/);
});

