'use strict';

/**
 * Globally enforces `protect_content: true` on every outgoing message the
 * bot sends (text, photo, video, document, etc.), so users cannot forward
 * or save-as any message from this bot — per the requirement "botda
 * nusxa olish va uzatish taqiqlansin" (copying/forwarding must be
 * disabled in the bot).
 *
 * WHY A LOW-LEVEL PATCH INSTEAD OF PASSING protect_content EVERYWHERE:
 * Telegraf has no global "default extra options" setting, and this bot
 * calls ctx.reply/ctx.replyWithPhoto/ctx.replyWithVideo/telegram.send* in
 * dozens of places across many files (chat handlers, broadcasts, the Mini
 * App delivery bridge, admin previews, etc.). Requiring every call site to
 * remember to pass protect_content is exactly the kind of thing that gets
 * missed on the next feature added six months from now. Patching
 * `Telegraf.prototype` — specifically the `telegram.callApi` method that
 * every send* helper (ctx.reply, ctx.replyWithPhoto, telegram.sendVideo,
 * etc.) ultimately funnels through — makes it structurally impossible to
 * forget, without touching any existing call site.
 *
 * EXPLICIT EXCEPTION — bot's own share flow: this only affects messages
 * the BOT sends. The Mini App's "📤 Ulashish" button uses
 * Telegram.WebApp.switchInlineQuery, which asks Telegram itself to
 * compose a brand-new message via the bot's inline mode in whatever chat
 * the user picks — it is not a forward of a protected message, so
 * protect_content here does not interfere with it at all. This matches
 * the requirement precisely: forwarding/copying existing bot messages is
 * blocked, but sharing via the bot's own link/inline flow still works.
 *
 * SCOPE: only applied to outgoing content methods (send*, copy*). Methods
 * like answerCallbackQuery, deleteMessage, getChat, editMessageText, etc.
 * don't take a protect_content field and are left untouched — the patch
 * only injects the field for method names that Telegram's Bot API
 * actually defines it for.
 */

const PROTECTABLE_METHODS = new Set([
  'sendMessage',
  'sendPhoto',
  'sendVideo',
  'sendAnimation',
  'sendDocument',
  'sendAudio',
  'sendVoice',
  'sendVideoNote',
  'sendMediaGroup',
  'sendSticker',
  'copyMessage'
]);

/**
 * Patches a Telegraf `Telegram` instance (bot.telegram) so every call to
 * a protectable method automatically has protect_content injected unless
 * the caller explicitly set it to `false` — an explicit `false` is
 * respected so a future admin-only "share preview" feature could still
 * opt out deliberately, but nothing in this codebase currently does.
 *
 * Defensive by design: if telegram.callApi isn't a function (a Telegraf
 * version with a different internal shape than expected), this silently
 * does nothing rather than throwing — content protection is a hardening
 * feature, not something that should be able to crash bot startup.
 */
function enforceProtectContent(telegram) {
  if (!telegram || typeof telegram.callApi !== 'function') {
    return telegram;
  }

  const originalCallApi = telegram.callApi.bind(telegram);

  telegram.callApi = function patchedCallApi(method, payload, ...rest) {
    if (PROTECTABLE_METHODS.has(method) && payload && typeof payload === 'object') {
      if (payload.protect_content === undefined) {
        payload = { ...payload, protect_content: true };
      }
    }
    return originalCallApi(method, payload, ...rest);
  };

  return telegram;
}

module.exports = { enforceProtectContent, PROTECTABLE_METHODS };
