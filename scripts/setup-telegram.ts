import 'dotenv/config';
import { Bot } from 'grammy';
import { registerTelegramProfile } from '../src/bot/grammy-bot';

async function main() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.error('Missing TELEGRAM_BOT_TOKEN in environment.');
    process.exit(1);
  }

  await registerTelegramProfile(token, 'en');
  console.log('Updated Telegram commands (/start, /about), short description, and about text.');

  const webhookUrl = process.env.WORKER_WEBHOOK_URL;
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;

  if (webhookUrl) {
    if (!webhookSecret) {
      console.error('WORKER_WEBHOOK_URL is set, but TELEGRAM_WEBHOOK_SECRET is missing.');
      process.exit(1);
    }
    const bot = new Bot(token);
    const normalizedUrl = webhookUrl.endsWith('/webhook')
      ? webhookUrl
      : `${webhookUrl.replace(/\/+$/, '')}/webhook`;

    await bot.api.setWebhook(normalizedUrl, {
      secret_token: webhookSecret,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true,
    });
    console.log(`Webhook configured at: ${normalizedUrl}`);
  } else {
    console.log('WORKER_WEBHOOK_URL not set; skipped setWebhook.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
