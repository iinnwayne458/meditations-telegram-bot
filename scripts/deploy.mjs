import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const WRANGLER_TOML_PATH = path.join(ROOT_DIR, 'wrangler.toml');
const PLACEHOLDER_DB_ID = 'REPLACE_WITH_YOUR_D1_DATABASE_ID';

function logStep(step, title) {
  console.log(`\n[${step}] ${title}`);
}

function runCommand(cmd, args, options = {}) {
  const result = spawnSync(cmd, args, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    stdio: options.stdio ?? 'inherit',
    shell: options.shell ?? false,
    input: options.input,
    env: options.env ?? process.env,
  });

  if (result.error) {
    throw result.error;
  }
  return result;
}

function runCommandStreaming(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT_DIR,
      stdio: ['inherit', 'pipe', 'pipe'],
      shell: options.shell ?? false,
      env: options.env ?? process.env,
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdout += text;
      process.stdout.write(text);
    });

    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr += text;
      process.stderr.write(text);
    });

    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ status: code ?? 1, stdout, stderr });
    });
  });
}

function getWranglerBin() {
  return path.join(ROOT_DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
}

function runWrangler(args, options = {}) {
  const wranglerJs = getWranglerBin();
  if (!fs.existsSync(wranglerJs)) {
    throw new Error('Local wrangler binary not found. Please run "npm install" first.');
  }
  return runCommand(process.execPath, [wranglerJs, ...args], options);
}

async function runWranglerStreaming(args, options = {}) {
  const wranglerJs = getWranglerBin();
  if (!fs.existsSync(wranglerJs)) {
    throw new Error('Local wrangler binary not found. Please run "npm install" first.');
  }
  return runCommandStreaming(process.execPath, [wranglerJs, ...args], options);
}

function ensureDependencies() {
  logStep('1/7', 'Checking npm dependencies (grammy, hono, wrangler, tsx)...');
  const requiredPackages = ['grammy', 'hono', 'wrangler', 'tsx'];
  const missing = requiredPackages.filter(
    (pkg) => !fs.existsSync(path.join(ROOT_DIR, 'node_modules', pkg))
  );

  if (missing.length === 0) {
    console.log('All required packages are installed.');
    return;
  }

  console.log(`Missing packages (${missing.join(', ')}). Running npm install...`);
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  let res = runCommand(npmCmd, ['install'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  if (res.status !== 0) {
    console.log('Standard npm install failed; retrying with --legacy-peer-deps...');
    res = runCommand(npmCmd, ['install', '--legacy-peer-deps'], {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
  }

  if (res.status !== 0) {
    throw new Error('npm install failed. Please check Node.js/npm and internet access.');
  }

  const stillMissing = requiredPackages.filter(
    (pkg) => !fs.existsSync(path.join(ROOT_DIR, 'node_modules', pkg))
  );
  if (stillMissing.length > 0) {
    throw new Error(`Packages still missing after npm install: ${stillMissing.join(', ')}`);
  }
  console.log('Dependencies installed successfully.');
}

function ensureCloudflareAuth() {
  logStep('2/7', 'Checking Cloudflare Wrangler login...');
  const check = runWrangler(['whoami'], { stdio: 'pipe' });
  const combined = `${check.stdout ?? ''}\n${check.stderr ?? ''}`;
  const notLoggedIn =
    check.status !== 0 || /not authenticated|not logged in|please run/i.test(combined);

  if (!notLoggedIn) {
    console.log('Cloudflare account authenticated.');
    return;
  }

  console.log('Opening browser to log in to Cloudflare (Free Tier)...');
  const login = runWrangler(['login'], { stdio: 'inherit' });
  if (login.status !== 0) {
    throw new Error('Cloudflare login did not complete. Run "npx wrangler login" and retry.');
  }
}

function parseWranglerToml(content) {
  const nameMatch = content.match(/^\s*name\s*=\s*"([^"]+)"/m);
  const dbNameMatch = content.match(/^\s*database_name\s*=\s*"([^"]+)"/m);
  const dbIdMatch = content.match(/^\s*database_id\s*=\s*"([^"]*)"/m);
  return {
    workerName: nameMatch?.[1] ?? 'meditations-greek-bot',
    databaseName: dbNameMatch?.[1] ?? 'meditations-greek-db',
    databaseId: dbIdMatch?.[1] ?? '',
  };
}

function extractD1List(rawOutput) {
  const start = rawOutput.indexOf('[');
  const end = rawOutput.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) return [];
  try {
    const parsed = JSON.parse(rawOutput.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function ensureD1Database() {
  logStep('3/7', 'Checking Cloudflare D1 database and wrangler.toml...');
  const toml = fs.readFileSync(WRANGLER_TOML_PATH, 'utf8');
  const config = parseWranglerToml(toml);

  if (config.databaseId && config.databaseId !== PLACEHOLDER_DB_ID) {
    console.log(`Using configured D1 database "${config.databaseName}" (${config.databaseId}).`);
    return config;
  }

  console.log(`Looking for existing D1 database "${config.databaseName}"...`);
  const listRes = runWrangler(['d1', 'list', '--json'], { stdio: 'pipe' });
  let dbId = '';
  if (listRes.status === 0) {
    const dbs = extractD1List(listRes.stdout ?? '');
    const existing = dbs.find((db) => db && db.name === config.databaseName);
    if (existing?.uuid) {
      dbId = existing.uuid;
      console.log(`Found existing D1 database "${config.databaseName}" (${dbId}).`);
    }
  }

  if (!dbId) {
    console.log(`Creating D1 database "${config.databaseName}"...`);
    const createRes = runWrangler(['d1', 'create', config.databaseName], { stdio: 'pipe' });
    const output = `${createRes.stdout ?? ''}\n${createRes.stderr ?? ''}`;
    process.stdout.write(output);

    if (createRes.status !== 0) {
      throw new Error(`Failed to create D1 database "${config.databaseName}".`);
    }

    const uuidMatch =
      output.match(/database_id\s*=\s*"([0-9a-f-]{36})"/i) ??
      output.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    if (!uuidMatch) {
      throw new Error('Could not extract D1 database_id from Wrangler output.');
    }
    dbId = uuidMatch[1];
  }

  const updatedToml = toml.replace(
    /database_id\s*=\s*"[^"]*"/,
    `database_id = "${dbId}"`
  );
  fs.writeFileSync(WRANGLER_TOML_PATH, updatedToml, 'utf8');
  console.log(`Updated wrangler.toml with database_id = "${dbId}".`);

  return { ...config, databaseId: dbId };
}

function applyD1Migrations(databaseName) {
  logStep('4/7', `Applying remote D1 migrations to "${databaseName}"...`);
  const res = runWrangler(['d1', 'migrations', 'apply', databaseName, '--remote', '-y'], {
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    throw new Error('D1 migration failed.');
  }
}

function readEnvFileToken() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return '';
  const content = fs.readFileSync(envPath, 'utf8');
  const match = content.match(/^\s*TELEGRAM_BOT_TOKEN\s*=\s*"?([^"\r\n]+)"?/m);
  return match?.[1]?.trim() ?? '';
}

async function verifyTelegramToken(token) {
  const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
  if (!res.ok) return null;
  const data = await res.json();
  if (!data?.ok || !data?.result) return null;
  return data.result;
}

async function configureSecrets(rl) {
  logStep('5/7', 'Configuring Telegram Bot Token and Webhook Secret...');
  const defaultToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || readEnvFileToken();

  let token = '';
  let botInfo = null;
  while (!botInfo) {
    const promptText = defaultToken
      ? `Paste @BotFather token (press Enter to reuse token ending in ...${defaultToken.slice(-6)}): `
      : 'Paste your Telegram bot token from @BotFather: ';
    const answer = (await rl.question(promptText)).trim();
    const candidate = answer || defaultToken;

    if (!candidate || !/^\d+:[A-Za-z0-9_-]{20,}$/.test(candidate)) {
      console.log('Invalid token format. Example: 123456789:AAH...');
      continue;
    }

    try {
      botInfo = await verifyTelegramToken(candidate);
      if (!botInfo) {
        console.log('Telegram rejected that token (getMe failed). Please check and try again.');
        continue;
      }
      token = candidate;
    } catch (err) {
      console.log(`Could not verify token with Telegram API: ${err.message}`);
    }
  }

  console.log(`Verified bot: @${botInfo.username} (${botInfo.first_name})`);

  const webhookSecret =
    process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || crypto.randomBytes(24).toString('hex');

  console.log('Uploading TELEGRAM_BOT_TOKEN secret to Cloudflare Worker...');
  const putToken = runWrangler(['secret', 'put', 'TELEGRAM_BOT_TOKEN'], {
    stdio: ['pipe', 'inherit', 'inherit'],
    input: `${token}\n`,
  });
  if (putToken.status !== 0) {
    throw new Error('Failed to upload TELEGRAM_BOT_TOKEN secret.');
  }

  console.log('Uploading TELEGRAM_WEBHOOK_SECRET secret to Cloudflare Worker...');
  const putSecret = runWrangler(['secret', 'put', 'TELEGRAM_WEBHOOK_SECRET'], {
    stdio: ['pipe', 'inherit', 'inherit'],
    input: `${webhookSecret}\n`,
  });
  if (putSecret.status !== 0) {
    throw new Error('Failed to upload TELEGRAM_WEBHOOK_SECRET secret.');
  }

  return { token, webhookSecret, botInfo };
}

async function deployWorker(rl) {
  logStep('6/7', 'Deploying Cloudflare Worker...');
  const res = await runWranglerStreaming(['deploy']);
  if (res.status !== 0) {
    throw new Error('wrangler deploy failed. See output above.');
  }

  const combined = `${res.stdout}\n${res.stderr}`;
  const urlMatch = combined.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i);
  let workerUrl = urlMatch?.[0] ?? '';

  if (!workerUrl) {
    workerUrl = (
      await rl.question('Enter your deployed Worker URL (e.g. https://meditations-greek-bot.xxx.workers.dev): ')
    ).trim();
  }

  return workerUrl.replace(/\/+$/, '');
}

async function registerTelegramWebhookAndProfile({ token, webhookSecret, workerUrl, botInfo }) {
  logStep('7/7', 'Registering Telegram commands, Perseus /about profile, and webhook...');
  const tsxCli = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const setupScript = path.join(ROOT_DIR, 'scripts', 'setup-telegram.ts');
  const webhookUrl = `${workerUrl}/webhook`;

  const res = runCommand(process.execPath, [tsxCli, setupScript], {
    stdio: 'inherit',
    env: {
      ...process.env,
      TELEGRAM_BOT_TOKEN: token,
      TELEGRAM_WEBHOOK_SECRET: webhookSecret,
      WORKER_WEBHOOK_URL: webhookUrl,
    },
  });

  if (res.status !== 0) {
    throw new Error('Telegram webhook setup failed.');
  }

  const infoRes = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`);
  const info = await infoRes.json();

  console.log('\n=== Deployment Complete ===');
  console.log(`Telegram Bot : https://t.me/${botInfo.username}`);
  console.log(`Worker URL   : ${workerUrl}`);
  console.log(`Webhook URL  : ${info?.result?.url ?? webhookUrl}`);
  console.log(`Last Error   : ${info?.result?.last_error_message || 'None'}`);
  console.log('Open your bot in Telegram and send /start to test.');
}

async function main() {
  console.log('Meditations (Ancient Greek) Telegram Bot — Guided Cloudflare Deploy');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  try {
    ensureDependencies();
    ensureCloudflareAuth();
    const { databaseName } = ensureD1Database();
    applyD1Migrations(databaseName);
    const { token, webhookSecret, botInfo } = await configureSecrets(rl);
    const workerUrl = await deployWorker(rl);
    await registerTelegramWebhookAndProfile({ token, webhookSecret, workerUrl, botInfo });
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(`\n[ERROR] ${err.message}`);
  process.exit(1);
});
