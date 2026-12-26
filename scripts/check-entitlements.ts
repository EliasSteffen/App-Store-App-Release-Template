// Prüft die Entitlements der signierten App gegen app-release.json → ios.requiredEntitlements, bevor sie hochgeht.
// Fehlt z. B. „webcredentials:“, scheitern Passkeys erst auf dem Gerät.   codesign … | node scripts/check-entitlements.ts
import { readFileSync } from 'node:fs';
import { loadConfig } from './lib/config.ts';

export const missingEntitlements = (entitlements: string, required: readonly string[]): string[] =>
  required.filter((r) => !entitlements.includes(r));

if (import.meta.main) {
  const missing = missingEntitlements(readFileSync(0, 'utf8'), loadConfig().ios.requiredEntitlements);
  for (const m of missing) {
    console.log(`::error::Signierte App ohne „${m}“ in den Entitlements: .entitlements-Datei und die Capabilities der App-ID auf developer.apple.com → Identifiers prüfen`);
  }
  if (missing.length) process.exit(1);
  console.log('Entitlements vollständig');
}
