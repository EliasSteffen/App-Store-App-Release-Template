# Starter App

iOS-App. Build, TestFlight und App-Store-Einreichung kommen aus der gemeinsamen
[Release-Pipeline](https://github.com/EliasSteffen/App-Store-App-Release-Template); Ablauf und Einrichtung stehen dort in der README.

- `develop` ist die nächste Version, `release` ist im App Store.
- Release: Release Notes in `release-notes.json` ergänzen, dann Pull Request `develop` → `release`.
- App-Einstellungen für die Pipeline: `app-release.json`. Store-Texte: `fastlane/metadata/`.
