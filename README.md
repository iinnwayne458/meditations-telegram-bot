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

## Deploy to Cloudflare Workers + D1 (PowerShell)

1. **Authenticate Wrangler** (Free Tier account, no Workers Paid plan needed):

```powershell
npx wrangler login
```

2. **Create the D1 database** and copy the returned `database_id` into `wrangler.toml`:

```powershell
npx wrangler d1 create meditations-greek-db
```

3. **Apply D1 migrations**:

```powershell
npx wrangler d1 migrations apply meditations-greek-db --remote
```

4. **Generate a webhook secret & set Worker secrets**:

```powershell
$WebhookSecret = -join ((48..57 + 65..90 + 97..122) | Get-Random -Count 40 | ForEach-Object {[char]$_})
Write-Host "Webhook Secret: $WebhookSecret"

npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
```

5. **Deploy the Worker**:

```powershell
npx wrangler deploy
```

6. **Register Telegram commands, Perseus About/Description, and Webhook**:

```powershell
$env:TELEGRAM_BOT_TOKEN = "<YOUR_BOT_TOKEN>"
$env:TELEGRAM_WEBHOOK_SECRET = $WebhookSecret
$env:WORKER_WEBHOOK_URL = "https://meditations-greek-bot.<YOUR_SUBDOMAIN>.workers.dev/webhook"

npm run telegram:setup
```

Verify the deployed webhook status:

```powershell
Invoke-RestMethod "https://api.telegram.org/bot$env:TELEGRAM_BOT_TOKEN/getWebhookInfo" | ConvertTo-Json -Depth 5
```
