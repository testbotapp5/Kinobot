'use strict';

const { loadEnv, ConfigError } = require('./src/config/env');
const { ensureAllFiles } = require('./src/database/jsonStore');
const { installProcessGuards } = require('./src/middlewares/errorBoundary');

/**
 * Startup sequence, in order:
 *   1. Validate environment variables (fail fast with a readable error).
 *   2. Ensure every database file exists and is structurally valid,
 *      repairing anything corrupted.
 *   3. Install process-level safety nets (uncaught exception / rejection).
 *   4. Create and launch the Telegraf bot.
 *   5. Register graceful shutdown handlers for SIGINT/SIGTERM.
 *
 * If step 1 fails, the process exits immediately with a clear message —
 * the bot must never start with invalid configuration. Every later step
 * degrades gracefully instead of crashing where possible.
 */
async function main() {
  let config;
  try {
    config = loadEnv();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error('\n========================================');
      console.error('  BOT ISHGA TUSHIRILMADI');
      console.error('========================================\n');
      console.error(err.message);
      console.error('\n========================================\n');
      process.exit(1);
    }
    throw err;
  }

  const { logger } = require('./src/services/logger');

  logger.info('startup', `${config.BOT_NAME} ishga tushmoqda...`, { nodeEnv: config.NODE_ENV });

  const repairActions = await ensureAllFiles();
  if (repairActions.length > 0) {
    for (const action of repairActions) {
      logger.warn('startup', action);
    }
  }

  // NEW: populate the in-memory custom-emoji cache (see
  // config/customEmoji.js) before any keyboard is ever built, so button
  // icons are correct from the very first /start.
  const { loadEmojiCache } = require('./src/config/customEmoji');
  await loadEmojiCache();

  installProcessGuards();

  const { createBot } = require('./src/bot');
  const bot = createBot();

  // NEW: resolve the bot's own @username once at startup, so the Mini
  // App can build t.me deep links (see src/services/botIdentity.js).
  // Best-effort: if this fails for any reason (network hiccup, invalid
  // token — already validated above so unlikely), the Mini App's share
  // feature just falls back to copying the movie code instead of a link.
  const { setBotUsername } = require('./src/services/botIdentity');
  bot.telegram.getMe()
    .then((me) => setBotUsername(me.username))
    .catch((err) => logger.warn('startup', 'Bot username aniqlanmadi', { error: err.message }));

  // IMPORTANT: bot.launch() does not reliably resolve while polling is
  // active — awaiting it here would block everything after it (including
  // starting the Mini App API server) for the entire lifetime of the
  // bot. We fire it and attach a rejection handler for startup failures
  // (e.g. invalid token), without blocking the rest of main().
  //
  // FIX (root cause of "join request kanal ishlamayabdi"): Telegram only
  // delivers update types the bot has explicitly opted into via
  // allowed_updates — chat_join_request is NOT part of the implicit
  // default set (same as chat_member). The bot.on('chat_join_request')
  // handler in src/bot.js was correct, but without this option Telegram
  // never sent that update type at all, so join requests were never
  // recorded and subscription checking for join-request channels always
  // fell through to getChatMember() (which can never confirm a pending
  // request — see subscriptionService.js's isChannelMember doc). Every
  // update type the bot actually listens for elsewhere is included here
  // too, so adding this doesn't silently narrow what already worked.
  bot.launch({
    allowedUpdates: [
      'message', 'edited_message', 'channel_post', 'edited_channel_post',
      'callback_query', 'inline_query', 'chosen_inline_result',
      'my_chat_member', 'chat_member', 'chat_join_request'
    ]
  }).catch((err) => {
    logger.error('startup', 'Botni ishga tushirishda xato', { error: err });
    process.exit(1);
  });
  logger.info('startup', `${config.BOT_NAME} muvaffaqiyatli ishga tushdi va so'rovlarni kutmoqda.`);

  // Mini App REST API + static file server. Only started when explicitly
  // enabled via API_ENABLED=true, so plain bot-only deployments never
  // open an unused port. Serves the Mini App's own index.html/style.css/
  // app.js alongside the /api/* JSON endpoints on the same port.
  let apiServer = null;
  if (config.API_ENABLED) {
    const { startApiServer, setTelegramClient } = require('./src/api/server');
    // FIX: without this, the Mini App's REST API had no way to call
    // Telegram's getChatMember() and therefore could not enforce mandatory
    // subscription at all — see the FIX comment in src/api/server.js.
    setTelegramClient(bot.telegram);
    apiServer = startApiServer(config.API_PORT);
    logger.info('startup', `Mini App REST API ${config.API_PORT}-portda ishga tushdi.`);
  }

  const shutdown = (signal) => {
    logger.info('shutdown', `${signal} qabul qilindi, bot to'xtatilmoqda...`);
    bot.stop(signal);
    if (apiServer) apiServer.close();
    logger.info('shutdown', 'Bot toza to\'xtatildi.');
    process.exit(0);
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Kutilmagan startup xatosi:', err);
  process.exit(1);
});
