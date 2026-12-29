# FutbolRadar Vercel Deploy

## Project root

Deploy this directory as the Vercel project root:

`futbolradar-ana-sayfas-n-ba-tan`

The root must contain `index.html`, `page.css`, `app.js`, `api/`, `data/`, `sitemap.xml`, `robots.txt`, and `.env.example`.

The active Production domain `www.futbolradar.com` is attached to the Vercel
project named `futbolradar`. Do not publish the production domain from the
duplicate projects `futbolradar-5l9r` or `futbolradar-ana-sayfas-n-ba-tan`.

## Vercel settings

- Framework Preset: Other
- Build Command: `npm run build`
- Output Directory: `.`
- Install Command: `npm ci --include=dev && node scripts/install-browser.mjs`
- Ignored Build Step: leave empty in the dashboard; `vercel.json` forces builds to continue
- Production Branch: `main`
- Git deployments: enabled for `main` only (`preview/*`, `cursor/*`, `grok/*` skipped)

`vercel.json` keeps `.html` URLs stable and overrides stale dashboard settings
that can block a deployment before it starts:

```json
{
  "buildCommand": "npm run build",
  "framework": null,
  "ignoreCommand": "node scripts/vercel-continue-build.mjs",
  "installCommand": "npm ci --include=dev && node scripts/install-browser.mjs",
  "outputDirectory": ".",
  "git": {
    "deploymentEnabled": {
      "main": true
    }
  },
  "cleanUrls": false,
  "trailingSlash": false
}
```

Vercel's Ignored Build Step treats exit code `0` as "skip this deployment" and
exit code `1` as "continue building". The `scripts/vercel-continue-build.mjs`
helper exits with `1` on purpose so Production commits are not marked Blocked
because of an old dashboard ignore command. `scripts/lib/buildDecision.mjs`
skips every preview / non-`main` branch, and on `main` still skips docs-only
changes.

## Prebuilt production deploy (GitHub Actions)

`.github/workflows/vercel-prebuilt-deploy.yml` builds on GitHub Actions and
uploads the output with `vercel deploy --prebuilt --prod`. That keeps the
35–42 minute `npm run build` off Vercel Build CPU Minutes.

Required GitHub Actions secrets:

- `VERCEL_TOKEN`
- `VERCEL_ORG_ID`
- `VERCEL_PROJECT_ID`

If `VERCEL_TOKEN` is missing, the workflow skips without failing CI.

Switchover, after this workflow is on `main`:

1. Add the three secrets in GitHub → Settings → Secrets and variables → Actions.
2. Run **Vercel prebuilt production deploy** once (`workflow_dispatch`) or wait
   for the next `main` push, and confirm Production is READY.
3. Only then turn off Vercel native Git production auto-build
   (Project Settings → Git, or set `git.deploymentEnabled.main` to `false`).
   Leaving both on builds every `main` commit twice.

## Commit author (deployments fail if this is wrong)

Vercel maps the **author** of the commit that triggers a deployment to a GitHub
account, and refuses to build when that account has no contributing access to
the project. A Hobby team cannot add members on a private repository, so the
only author Vercel accepts here is the project owner, `ugursivrikaya22`.

Every commit that reaches `main` must therefore be authored by:

```
ugursivrikaya22 <295430257+ugursivrikaya22@users.noreply.github.com>
```

Two places set this, and both must keep using that identity:

- `.github/workflows/match-analysis.yml` — the `Commit changes if any` step in
  both jobs. It previously used `futbolradar-bot
  <actions@users.noreply.github.com>`, which GitHub attributes to the unrelated
  account `actions`; every automated commit blocked Production.
- `.claude/hooks/session-start.sh` — sets the same identity in the repository's
  local git config for Claude Code sessions, whose container default is
  `Claude <noreply@anthropic.com>` (attributed to the account `claude`).

Check an existing commit's attribution with:

```bash
curl -s https://api.github.com/repos/ugursivrikaya22/futbolradar/commits/main \
  | grep -E '"login"|"email"'
```

A blocked deployment cannot be rescued by re-deploying: the stored commit keeps
its original author. Land a new commit authored by the owner instead. When
merging a pull request, use a merge commit or rebase rather than squash —
squashing preserves the original (wrong) author on the resulting commit.

## API-Football veri güncellemeleri durduruldu (30 Kasım 2026)

Site sahibinin kararıyla ücretli API-Football istekleri durduruldu:

- GitHub Actions: "FutbolRadar Scheduled Updates" (`.github/workflows/match-analysis.yml`) **devre dışı** (disabled_manually).
- Vercel: `vercel.json` takviminden şu cron'lar çıkarıldı — `/api/cron/scheduled-update`, `/api/cron/scheduled-update?phase=resume`, `/api/cron/full-update`, `/api/cron/full-update?phase=resume`. Rota (`server/cronRoute.js`) yerinde; yalnızca zamanlanmış tetikleme yok.
- Diğer cron'lar (haber, X/Telegram, bülten, sağlık, search-demand, deploy, tarihte bugün) çalışmaya devam eder.
- Süper Lig puan durumu `npm run build` başında `scripts/sync-superlig-standings-from-teams.mjs` ile depodaki `data/teams.json`'dan kurulur (ağ isteği yok).
- `data/teams.json` puan durumu ücretsiz resmî kaynaktan (TFF) güncellenir: `node scripts/sync-superlig-standings-tff.mjs --apply`. Betik TFF cetvelini 1..güncel hafta maç sonuçlarından yeniden hesaplayıp birebir karşılaştırır; fark varsa ya da son 150 dakikada başlamış (sürüyor olabilecek) bir maç varsa hiçbir şey yazmaz. Vekil sunucu arkasında `NODE_USE_ENV_PROXY=1` ile çalıştırın.

- **Ziyaretçi isteğiyle çalışan uçlar da kapalı.** Zamanlanmış koşular durduktan sonra da `/api/matches`, canlı skor akışı, maç detayı, kadro ve puan durumu uçları anahtar tanımlı olduğu sürece ücretli istek atıyordu. `data/operations-policy.json` → `externalSources` bunu tek yerden kapatır (`services/externalSources.js`): `paidProvider`, `footballData` ve `theSportsDb` "disabled". API anahtarı ve kod yerinde durur; yalnızca istek atılmaz. Uçlar depodaki son doğrulanmış kaydı sunar.
- Ücretsiz resmî kaynak eşitlemesi (TFF): `.github/workflows/official-data.yml` — Süper Lig fikstürü ve sonuçları, puan durumu, gol krallığı. Anahtar kullanmaz.

Yeniden açmak sahibin açık kararını gerektirir: cron'ları `vercel.json`'a geri ekleyin, `data/operations-policy.json` içinde ilgili `externalSources` değerini "enabled" yapın (ya da `FUTBOLRADAR_PAID_PROVIDER_REQUESTS=enabled` ortam değişkenini tanımlayın), `scripts/test-vercel-cron.mjs` ve `scripts/test-data-staleness.mjs` içindeki "durduruldu" denetimlerini güncelleyin ve iş akışını GitHub'da yeniden etkinleştirin.

## Environment variables

Set these only in the Vercel dashboard. Do not commit real API keys.

```text
FOOTBALL_API_PROVIDER=football-data
FOOTBALL_API_KEY=
FOOTBALL_API_BASE_URL=https://api.football-data.org/v4
FOOTBALL_COMPETITION_CODE=TSL
```

`FOOTBALL_API_KEY` is the preferred key name. The API layer also accepts these
aliases so an existing Vercel variable can still activate the live provider:

```text
FOOTBALL_DATA_API_KEY
FOOTBALLDATA_API_KEY
FOOTBALL_DATA_ORG_API_KEY
FOOTBALL_DATA_AUTH_TOKEN
FOOTBALL_DATA_TOKEN
FOOTBALLDATA_TOKEN
FOOTBALL_API_TOKEN
```

The base URL and competition code also have safe aliases:

```text
FOOTBALL_DATA_BASE_URL
FOOTBALLDATA_BASE_URL
FOOTBALL_DATA_COMPETITION_CODE
FOOTBALLDATA_COMPETITION_CODE
COMPETITION_CODE
```

After changing Vercel variables, create a new Production deployment. Serverless
functions only see the updated environment after a fresh deployment.

Automatic repository-backed refreshes are configured separately in GitHub
Actions. See `docs/scheduled-updates.md` for schedules, required Actions
secrets, failure handling, locks, and the admin status view.

## Live API health check

Use `/api/health` after deployment. It never returns the secret value, only
whether an accepted environment variable name is present.

- `mode: "live-ready"`: Production can see an accepted API key env name.
- `mode: "mock"`: Production cannot see an accepted API key env name.
- `providerSource`: tells which provider family the API will use.
- `apiKeyConfigured: true`: `/api/matches` and `/api/standings` can use the live provider.
- `apiKeyConfigured: false`: live provider is not visible to Production, so the site uses Mock API data.
- `baseUrlConfigured: true`: the default or configured football-data base URL is active.
- `competitionCodeConfigured: true`: the default or configured competition code is active.
- `acceptedApiKeyEnvNames`: accepted Vercel variable names for the API key.
- `apiKeyEnvNamesPresent`: accepted variable names that are currently visible to the function.
- `nextAction`: short human-readable explanation of what to fix next.

If `/api/health` shows `mode: "mock"` on the live domain, check the Vercel
project's Production environment variables first. The most common causes are:

- the key exists only in Preview or Development, not Production
- the variable name is different from every accepted key name
- the variable was added after the last Production deployment
- the domain is attached to a different Vercel project than expected

After changing Vercel variables, redeploy the Production deployment. A refresh
alone is not enough for serverless functions to see new values.

## Daily health check

`/api/daily-health-check` reports page reachability, stale match-card and
stale ticker-item counts (read-only — it never deletes anything, see
`services/dailyHealthCheckService.js`), and live-score latency stats read
from Supabase. It requires a shared secret:

```text
curl -H "x-health-check-secret: $DAILY_HEALTH_CHECK_SECRET" \
  https://www.futbolradar.com/api/daily-health-check
```

- `401 UNAUTHORIZED`: secret missing or wrong.
- `503 HEALTH_CHECK_NOT_CONFIGURED`: `DAILY_HEALTH_CHECK_SECRET` is not set
  in this environment's Production variables yet.

`.github/workflows/daily-health-check.yml` runs `scripts/daily-health-check.mjs`
every day at 05:05 Europe/Istanbul. That script does the actual cleanup —
pruning stale pre-match analyses and ticker items older than three days —
locally in the checkout (so the deletions become a commit), then calls this
endpoint with the same secret to read live production numbers for the page
check and latency section, and writes the merged result to
`data/daily-health-check-report.json`.

## Post-deploy QA

Run local static/API checks before pushing:

```bash
npm run qa
```

Regenerate static player profile pages when `data/players.json` changes:

```bash
npm run generate:players
```

Run live checks after the Production deployment finishes:

```bash
npm run qa:live
```

The live check verifies pages, API response shape, sitemap/robots, manifest,
Open Graph image, security headers, and accidental secret exposure markers.
It uses Node's system certificate store via `node --use-system-ca`.

Check these pages:

- `/`
- `/puan-durumu.html`
- `/takimlar.html`
- `/oyuncu-radari.html`
- `/canli-skor.html`
- `/bugunun-maclari.html`
- `/momentum.html`
- `/analizler.html`
- `/oyuncular/mauro-icardi.html`
- `/oyuncular/kerem-akturkoglu.html`
- `/oyuncular/edina-dzeko.html`
- `/oyuncular/sebastian-szymanski.html`
- `/oyuncular/gedson-fernandes.html`
- `/oyuncular/ugurcan-cakir.html`
- `/oyuncular/abdulkerim-bardakci.html`
- `/oyuncular/semih-kilicsoy.html`
- `/sitemap.xml`
- `/robots.txt`

Check these API routes:

- `/api/matches`
- `/api/standings`
- `/api/teams`
- `/api/players`
- `/api/momentum`
- `/api/signals`
- `/api/analyses`
- `/api/health`

Expected API response shape:

```json
{
  "ok": true,
  "source": "FutbolRadar Mock API or FutbolRadar Live API",
  "updatedAt": "ISO date",
  "data": []
}
```

## Maç bazlı push bildirimi

Telefon bildirimi yalnızca okurun favoriye aldığı (★) **ve** bildirimini açtığı (🔔) maçlardan gelir: gol, kırmızı kart, penaltı. Takım bazlı bildirim kaldırıldı.

1. Supabase SQL Editor'de `supabase/migrations/20261214120000_push_match_subscriptions.sql` çalıştırılır (tekilleştirme için `0015_push_reminder_log.sql` de uygulanmış olmalı).
2. Vercel ortam değişkenleri: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (ve isteğe bağlı `VAPID_SUBJECT`). Anahtarlar depoya **yazılmaz**; genel anahtar tarayıcıya `/api/match-push` GET yanıtıyla gider.
3. Olaylar mevcut canlı skor akışından (`services/liveScoreStream.js` → `services/pushNotifier.js`) yakalanır; yeni veri isteği yoktur. Maç bitince (ya da başlama + 4 saat dolunca) abonelikler silinir; `/api/cron/match-push-cleanup` saatlik temizlik yapar.
   İki giriş aynı karşılaştırmayı paylaşır: SSE canlı akışı açıkken hub'ın kendi yoklaması, açık değilken de `/api/matches`in zaten okuduğu bugünkü/canlı liste (`LiveScoreHub.observe`). Sitede o an hiçbir okur yoksa canlı skor da okunmaz; bu durumda olay, 10 dakika içinde gelen bir sonraki okumada gecikmeli gider; daha uzun boşlukta kaçırılır (eski olay "yeni" diye gönderilmez).
4. Uçtan uca deneme: `npm run test:match-push-e2e`.

