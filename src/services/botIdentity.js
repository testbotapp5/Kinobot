'use strict';

/**
 * NEW MODULE — tiny in-memory holder for the bot's own @username,
 * resolved once via getMe() at startup. Used only to let the Mini App's
 * static index.html know its own bot's username for building t.me deep
 * links in miniapp/app.js's shareMovie() (see "Deep Linking" in prompt 1
 * and "Ulashish" in prompt 2). Nothing reads this before it's set; every
 * consumer treats an empty value as "unknown yet" and degrades gracefully
 * (shareMovie() falls back to clipboard-copy of the movie code).
 */

let botUsername = '';

function setBotUsername(username) {
  botUsername = username || '';
}

function getBotUsername() {
  return botUsername;
}

module.exports = { setBotUsername, getBotUsername };
