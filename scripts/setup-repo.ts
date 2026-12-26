// Richtet das GitHub-Repo einer App ein: Branches develop und release, Merge-Einstellungen, Branch-Regeln, Label.
// Aufruf im App-Ordner, mit der eigenen gh-Anmeldung (Admin am Repo):
//   node <pipeline>/scripts/setup-repo.ts           zeigt nur, was sich ändern würde
//   node <pipeline>/scripts/setup-repo.ts --apply   ändert es
// Mehrfach ausführen ist unschädlich: Regeln mit gleichem Namen werden ersetzt, nichts wird doppelt angelegt.
// Secrets setzt das Skript nicht, es nennt nur die fehlenden.
import { execFileSync } from 'node:child_process';
import { loadConfig, type Config } from './lib/config.ts';
import { CHECK, LIVE_UPDATE_LABEL } from './app-review.ts';

/** App „GitHub Actions“: Nur Checks dieser App zählen, ein gleichnamiger Status von anderswo nicht */
const GITHUB_ACTIONS_APP = 15368;
export const RELEASE_RULES = 'release: nur per PR, mit Release-Gate';
export const DEVELOP_RULES = 'develop: kein Löschen, kein Force-Push';
/** Check-Namen aus starter/.github/workflows (ios.yml, release-gate.yml) */
export const BASE_CHECKS: readonly string[] = ['ios', 'Release-Gate / iOS-Build desselben Codes'];

export interface Ruleset { name: string; target: 'branch'; enforcement: 'active'; conditions: unknown; rules: Array<{ type: string; parameters?: Record<string, unknown> }> }

export function rulesets(config: Pick<Config, 'requiredChecks'>): Ruleset[] {
  const on = (branch: string): unknown => ({ ref_name: { include: [`refs/heads/${branch}`], exclude: [] } });
  const keep = [{ type: 'deletion' }, { type: 'non_fast_forward' }];
  return [
    // develop: version.yml committet die Versionsnummer direkt, deshalb ohne Pull-Request-Pflicht
    { name: DEVELOP_RULES, target: 'branch', enforcement: 'active', conditions: on('develop'), rules: keep },
    {
      name: RELEASE_RULES, target: 'branch', enforcement: 'active', conditions: on('release'),
      rules: [
        ...keep,
        {
          type: 'pull_request',
          parameters: {
            allowed_merge_methods: ['merge'], required_approving_review_count: 0, dismiss_stale_reviews_on_push: false,
            require_code_owner_review: false, require_last_push_approval: false, required_review_thread_resolution: false,
          },
        },
        {
          type: 'required_status_checks',
          parameters: {
            strict_required_status_checks_policy: false, do_not_enforce_on_create: false,
            required_status_checks: [
              ...[...BASE_CHECKS, ...config.requiredChecks].map((context) => ({ context, integration_id: GITHUB_ACTIONS_APP })),
              // Commit-Status von app-store.yml: ohne ihn ließe sich ein Release vor Apples Freigabe mergen
              { context: CHECK },
            ],
          },
        },
      ],
    },
  ];
}

export const SECRETS: readonly string[] = ['ASC_KEY_ID', 'ASC_ISSUER_ID', 'ASC_KEY_P8'];
export const VARIABLES: readonly string[] = ['APPLE_TEAM_ID'];

/* ---------- gh ---------- */

function gh(args: string[], body?: unknown): string {
  return execFileSync('gh', body === undefined ? args : [...args, '--input', '-'], {
    encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...(body === undefined ? {} : { input: JSON.stringify(body) }),
  }).trim();
}
const get = <T>(path: string): T => JSON.parse(gh(['api', path])) as T;
/** null nur bei 404; alles andere (keine Rechte, Netz) bricht ab */
function find<T>(path: string): T | null {
  try {
    return get<T>(path);
  } catch (e) {
    if (String((e as { stderr?: string }).stderr ?? '').includes('HTTP 404')) return null;
    throw e;
  }
}

function main(): void {
  const apply = process.argv.includes('--apply');
  const config = loadConfig();
  const { nameWithOwner: repo } = JSON.parse(gh(['repo', 'view', '--json', 'nameWithOwner'])) as { nameWithOwner: string };
  const step = (text: string, run: () => void): void => {
    if (apply) run();
    console.log(`${apply ? '✔' : '○'} ${text}`);
  };
  console.log(`${repo}${apply ? '' : ' (nur Anzeige, --apply ändert es)'}\n`);

  const info = get<{ default_branch: string }>(`repos/${repo}`);
  const head = find<{ object: { sha: string } }>(`repos/${repo}/git/ref/heads/${info.default_branch}`);
  if (!head) throw new Error(`${repo} ist leer: zuerst den Starter committen und pushen`);
  for (const branch of ['develop', 'release']) {
    if (find(`repos/${repo}/git/ref/heads/${branch}`)) continue;
    step(`Branch ${branch} anlegen (von ${info.default_branch})`, () => gh(['api', '-X', 'POST', `repos/${repo}/git/refs`], { ref: `refs/heads/${branch}`, sha: head.object.sha }));
  }
  step('Standard-Branch develop, nur Merge-Commits, gemergte Branches löschen', () => gh(['api', '-X', 'PATCH', `repos/${repo}`], {
    default_branch: 'develop', allow_merge_commit: true, allow_squash_merge: false, allow_rebase_merge: false, delete_branch_on_merge: true,
  }));

  const existing = get<Array<{ id: number; name: string }>>(`repos/${repo}/rulesets?per_page=100`);
  for (const rules of rulesets(config)) {
    const old = existing.find((r) => r.name === rules.name);
    step(`Regeln „${rules.name}“ ${old ? 'ersetzen' : 'anlegen'}`, () => gh(old
      ? ['api', '-X', 'PUT', `repos/${repo}/rulesets/${old.id}`]
      : ['api', '-X', 'POST', `repos/${repo}/rulesets`], rules));
  }
  if (config.liveUpdate && !find(`repos/${repo}/labels/${LIVE_UPDATE_LABEL}`)) {
    step(`Label ${LIVE_UPDATE_LABEL} anlegen`, () => gh(['api', '-X', 'POST', `repos/${repo}/labels`], {
      name: LIVE_UPDATE_LABEL, color: '1d76db', description: 'Release nur als Live-Update, ohne App Store',
    }));
  }

  const names = (kind: 'secrets' | 'variables'): string[] =>
    (get<Record<string, unknown>>(`repos/${repo}/actions/${kind}?per_page=100`)[kind] as Array<{ name: string }>).map((x) => x.name);
  const missing = [
    ...SECRETS.filter((s) => !names('secrets').includes(s)).map((s) => `gh secret set ${s}`),
    ...VARIABLES.filter((v) => !names('variables').includes(v)).map((v) => `gh variable set ${v}`),
  ];
  console.log(missing.length ? `\nFehlt noch (README → Neue App):\n${missing.map((m) => `  ${m}`).join('\n')}` : '\nSecrets und Variablen sind gesetzt.');
}

if (import.meta.main) {
  try {
    main();
  } catch (e) {
    const err = e as { message: string; stderr?: string };
    console.error(`✖ ${err.stderr?.trim() || err.message}`);
    process.exit(1);
  }
}
