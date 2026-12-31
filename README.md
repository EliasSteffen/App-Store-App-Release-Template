# App-Store-App-Release-Template

Gemeinsame Release-Pipeline für iOS-Apps: Build, TestFlight, Einreichung bei Apple, automatischer Merge nach der Freigabe, Versionsnummern und Tags. Sie steht hier an einer Stelle; jede App ruft sie in einer festen Version auf und bekommt neue Versionen als Pull Request von Dependabot.

| Ordner | Inhalt |
|---|---|
| `.github/workflows/` | die wiederverwendbaren Workflows (und `ci.yml`, das dieses Repo prüft) |
| `scripts/`, `fastlane/`, `bin/` | die Logik dahinter; kennt keine App, liest alles aus deren `app-release.json` |
| `starter/` | Vorlage für eine neue App: SwiftUI-Projekt, kurze Workflows, Store-Texte |

## Ablauf

1. **`develop`** ist die nächste Version. Der erste Push nach einem Release setzt die Nummer (2.5.0 → 2.6.0, auf `hotfix/*` 2.5.0 → 2.5.1, vor dem ersten Release 0.0.0 → 1.0.0). Eine Major-Version setzt man von Hand.
2. Jeder Push auf `develop` oder `hotfix/*` lädt einen Build zu TestFlight hoch, solange die Version neuer ist als auf `release`.
3. **Release:** Release Notes ergänzen, dann Pull Request `develop` → `release`. Das **Release-Gate** prüft, dass genau dieser Code (gleicher Git-Tree) in TestFlight liegt; dann gehen Store-Texte und Build zu Apple. Den Stand zeigt der Status **Apple-Prüfung** am Pull Request.
4. **Freigegeben:** Die stündliche Abfrage mergt den Pull Request, startet den `deployWorkflow` auf `release` und gibt die Version im App Store frei. **Abgelehnt:** Kommentar am Pull Request; ein neuer Commit reicht neu ein.
5. Am Ende bekommt die Version ein Tag `v<Version>` mit GitHub-Release.

## Neue App

1. Leeres GitHub-Repo anlegen und klonen, dieses Repo daneben klonen. Dann hier:

   ```bash
   npm run new-app -- ../MeineApp --name "Meine App" --bundle-id de.beispiel.meineapp
   ```

2. In App Store Connect die App mit dieser Bundle-ID anlegen (*Apps → +*). Im neuen Repo committen und pushen.
3. Repo einrichten (Branches, Merge-Einstellungen, Branch-Regeln). Ohne `--apply` zeigt das Skript nur, was es tun würde:

   ```bash
   node ../App-Store-App-Release-Template/scripts/setup-repo.ts --apply
   ```

4. Zugang zu App Store Connect hinterlegen: Team-Schlüssel mit Rolle **Admin** (*Benutzer und Zugriff → Integrationen*). Ein Schlüssel reicht für alle Apps des Teams, GitHub braucht ihn aber in jedem Repo.

   ```bash
   gh secret set ASC_KEY_ID
   ```

   ```bash
   gh secret set ASC_ISSUER_ID
   ```

   ```bash
   gh secret set ASC_KEY_P8 < AuthKey_XXXXXXXXXX.p8
   ```

   ```bash
   gh variable set APPLE_TEAM_ID
   ```

5. Auf `develop` pushen: Die Pipeline setzt 1.0.0 und lädt den ersten Build hoch.
6. Vor dem ersten Release-PR: Store-Texte in `fastlane/metadata/` und Screenshots in `fastlane/screenshots/<Sprache>/`. Dazu `fastlane/review_notes.txt`, siehe [Hinweise für die Prüfung](#hinweise-für-die-prüfung). In App Store Connect von Hand: App-Datenschutz, Preis, Kontaktdaten und Demo-Zugang für die Prüfung, Händlerstatus (EU).

## app-release.json

Alles, was eine App von der anderen unterscheidet. Pfade gelten ab dem App-Ordner, unbekannte Felder sind ein Fehler.

| Feld | Bedeutung | Standard |
|---|---|---|
| `bundleId` | Bundle-ID | Pflicht |
| `versionFile` | JSON-Datei mit `version` | `package.json` |
| `releaseNotes` | JSON-Liste oder TypeScript-Modul mit Export `RELEASES` | `release-notes.json` |
| `ios.project` | `.xcodeproj` oder `.xcworkspace` | Pflicht |
| `ios.scheme` | Xcode-Schema | `App` |
| `ios.infoPlist` | Info.plist, deren Verschlüsselungs-Angabe zu `fastlane/submission.json` passen muss | keine Prüfung |
| `ios.requiredEntitlements` | muss in der signierten App stehen, sonst kein Upload, z. B. `applinks:` | – |
| `commands.install`, `check`, `prepare` | Abhängigkeiten, Tests (nur vor einem Upload), Xcode-Projekt vorbereiten | nichts |
| `deployWorkflow` | startet nach dem Merge auf `release`; ruft am Ende `tag.yml` auf | `release.yml` |
| `liveUpdate.nativeVersionFile` | JSON mit `minNative` und `fingerprint` der nativen Teile; schaltet das Label `live-update` frei | keine Live-Updates |
| `requiredChecks` | weitere Pflicht-Checks für `release`, z. B. `test` | – |

Beispiel für eine Capacitor-App:

```json
{
  "bundleId": "de.beispiel.app",
  "releaseNotes": "src/releases.ts",
  "ios": {
    "project": "ios/App/App.xcodeproj",
    "infoPlist": "ios/App/App/Info.plist",
    "requiredEntitlements": ["webcredentials:", "applinks:"]
  },
  "commands": {
    "install": "npm ci",
    "check": "npm run typecheck && npm test",
    "prepare": "npm run ios:sync"
  },
  "deployWorkflow": "deploy.yml",
  "requiredChecks": ["test"]
}
```

`ios.yml` nimmt zusätzlich Eingaben: `runner` (Standard `xcode-27`), `min-sdk` (27), `node-cache` (`npm`), `build-env` (öffentliche Variablen, je Zeile `NAME=Wert`) und `app-path` (App in einem Unterordner).

## Store-Texte

Eine Datei je Feld unter `fastlane/metadata/<Sprache>/`. „Neu in dieser Version“ entsteht aus den Release Notes. Eine bestehende App holt ihre Texte einmalig aus App Store Connect, im App-Ordner:

```bash
ASC_KEY_ID=… ASC_ISSUER_ID=… ASC_KEY_PATH=… ../App-Store-App-Release-Template/bin/fastlane download_metadata
```

Texte prüfen:

```bash
node ../App-Store-App-Release-Template/scripts/store-metadata.ts
```

Wer Texte direkt in App Store Connect ändert, holt sie danach ins Repo, sonst überschreibt die nächste Einreichung sie. Der Werbetext geht sofort live, sobald er sich auf `develop` oder `release` ändert.

### Hinweise für die Prüfung

`fastlane/review_notes.txt` landet bei jeder Einreichung im Feld *Hinweise* (Notes) der App-Prüfung, ohne Sprachordner und mit höchstens 4000 Bytes. Hinein gehört, was neu ist, wo man es findet und wie man es ausprobiert, am besten auf Englisch. Vor jedem Release anpassen. Fehlt die Datei, bleibt der Text in App Store Connect, wie er ist.

Die Datei ist so öffentlich wie das App-Repo. Kontaktdaten und Demo-Zugang stehen deshalb nur in App Store Connect; die Pipeline lässt sie unverändert.

## Regeln für App-Repos

- `ios.yml`, `app-store.yml` und `app-review-poll.yml` nicht umbenennen: Die Lauf-Nummer von `ios.yml` ist die Build-Nummer, und die Pipeline sucht die Dateien unter diesen Namen.
- Der Job `ios` in `ios.yml` und der Jobname `Release-Gate` in `release-gate.yml` sind Pflicht-Checks und müssen so heißen.
- Ein öffentliches App-Repo kann nur öffentliche Workflows aufrufen. Dieses Repo bleibt deshalb öffentlich; Secrets gehören nie hierher.

## Pipeline ändern

Pull Request nach `main`, `CI` muss grün sein: Tests, actionlint, Fastfile und ein Simulator-Build der Starter-App über denselben `ios.yml`, den die Apps nutzen. Upload und Einreichung laufen dort nicht, dieses Repo hat bewusst keine Secrets. Vor einer neuen Version deshalb eine App auf einem Branch auf den Commit zeigen lassen (`uses: …/ios.yml@<Commit-SHA>`) und dort *iOS → Run workflow* starten.

Neue Version: `version` in `package.json` und die `@v…` in `starter/.github/workflows/` gemeinsam anheben (ein Test prüft das), mergen, dann Tag `v<Version>` mit GitHub-Release anlegen. Ändern sich Eingaben, `app-release.json` oder die Namen der Pflicht-Checks, die Major-Version erhöhen (vor 1.0.0 die Minor-Version).
