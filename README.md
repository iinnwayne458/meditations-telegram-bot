# Meditations (Ancient Greek) Telegram Bot

Multi-user Telegram bot delivering random Ancient Greek chapters from Marcus Aurelius' *Meditations* (*Τὰ εἰς ἑαυτόν*), built for Cloudflare Workers (Free Tier) with TypeScript, grammY, Hono, Cloudflare D1, Wrangler, and Vitest.

## Source & License Attribution

- **Work**: Marcus Aurelius, *Τὰ εἰς ἑαυτόν* (*M. Antoninus Imperator Ad Se Ipsum*)
- **Greek Text Editor**: Jan Hendrik Leopold (Oxford / Teubner, 1908)
- **Digital Source**: Perseus Digital Library (`urn:cts:greekLit:tlg0562.tlg001.perseus-grc2`) — https://www.perseus.tufts.edu/
- **License**: Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0) — https://creativecommons.org/licenses/by-sa/4.0/

### Editorial Modifications Applied at Build Time

1. Removed `<del>` editorial deletions and preserved `<add>` editorial supplements.
2. Joined multi-section chapters into a single paragraph separated by spaces; joined mid-word line breaks (`τ<lb/>λῆναι` in 7.51) cleanly.
3. Normalized apostrophes/quotes (`ʼ` U+02BC → `’` U+2019, `ʽ` U+02BD → `‘` U+2018), collapsed whitespace, and applied Unicode NFC without altering Greek spelling.
4. Split the merged chapter 12.17/12.18 at the `<del>ιη′</del>` marker right before `"εἰς τὸ πᾶν ἀεὶ ὁρᾶν"`, restoring all 36 chapters of Book 12 (`487` total chapters across 12 books).
5. Flagged incomplete (`1.14`), ellipsis (`. . .`), obelus (`†`), and short (`< 40` chars) chapters for default pool exclusion (configurable via `wrangler.toml` environment variables).

## Corpus Statistics

- **Total chapters**: `487` (`17, 17, 16, 51, 36, 59, 75, 61, 42, 38, 39, 36`)
- **Default eligible pool**: `474` chapters
- **Default excluded (`13` chapters)**:
  - Missing word (`1`): `1.14` (missing noun after `ἐν τῇ τιμῇ τῆς ·`)
  - Ellipsis (`3`): `7.51`, `8.31`, `9.3`
  - Critical obelus `†` (`2`): `3.4`, `4.18`
  - Under 40 characters (`7`): `7.12` (21), `7.42` (35), `7.43` (29), `8.33` (38), `9.20` (38), `11.30` (37), `11.31` (27)
- **Length bounds**: Min `21` chars, Max `3561` chars (max Telegram message `3566` chars, safely under `4096`).

## Development & Testing

```bash
npm install
npm run corpus:build
npm test
npm run lint
```

## Quick Deploy to Cloudflare Workers + D1 (Recommended)

You only need **Node.js 20+**, a free **Cloudflare** account (no paid plan required), and a **Telegram Bot Token** from `@BotFather`.

Run **one command** inside the project folder (Windows PowerShell, macOS, or Linux):

```powershell
npm run deploy
```

Or on Windows PowerShell directly:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1
```

This interactive installer automatically:
1. Runs `npm install` if `grammy`, `hono`, `wrangler`, or `tsx` are missing (preventing `Could not resolve "grammy"` / `"hono"` errors).
2. Opens browser login for Cloudflare (`wrangler login`) if not signed in yet.
3. Creates (or reuses) the D1 database `meditations-greek-db` and updates `wrangler.toml` automatically.
4. Applies D1 database migrations (`migrations/0001_init.sql`).
5. Prompts once for your `@BotFather` token, validates it with Telegram, auto-generates a webhook secret, and uploads both to Cloudflare Secrets.
6. Deploys the Worker (`wrangler deploy`).
7. Registers `/start`, `/about`, the Perseus CC BY-SA 4.0 description, and the Telegram webhook automatically.

---

## Manual Deploy (PowerShell Step-by-Step)

If you prefer running each step manually:

```powershell
# 1. Install dependencies first (required before Wrangler can bundle grammy and hono)
npm install

# 2. Log in to Cloudflare (Free Tier)
npx wrangler login

# 3. Create the D1 database and copy the printed database_id into wrangler.toml
npx wrangler d1 create meditations-greek-db

# 4. Apply D1 schema migrations
npx wrangler d1 migrations apply meditations-greek-db --remote -y

# 5. Generate a webhook secret and upload secrets to Cloudflare
$WebhookSecret = -join ((48..57 + 65..90 + 97..122) | Get-Random -Count 40 | ForEach-Object {[char]$_})
Write-Host "Webhook Secret: $WebhookSecret"
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET

# 6. Deploy the Worker (note the printed https://...workers.dev URL)
npm run worker:deploy

# 7. Register Telegram commands, Perseus /about info, and Webhook
$env:TELEGRAM_BOT_TOKEN = "<YOUR_BOT_TOKEN>"
$env:TELEGRAM_WEBHOOK_SECRET = $WebhookSecret
$env:WORKER_WEBHOOK_URL = "https://meditations-greek-bot.<YOUR_SUBDOMAIN>.workers.dev/webhook"
npm run telegram:setup

# Optional: verify webhook status
Invoke-RestMethod "https://api.telegram.org/bot$env:TELEGRAM_BOT_TOKEN/getWebhookInfo" | ConvertTo-Json -Depth 5
```
