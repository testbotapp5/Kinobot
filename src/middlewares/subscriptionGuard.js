'use strict';

const subscriptionService = require('../services/subscriptionService');
const { getSubscriptionKeyboard } = require('../keyboards/subscriptionKeyboard');
const { t } = require('../messages/messageStore');
const { CALLBACK } = require('../config/constants');
const { logger } = require('../services/logger');

/**
 * Global mandatory-subscription gate. Runs before every command, text
 * message, and callback query. If the user is missing any enabled
 * channel, the requested action is stopped and a "please subscribe"
 * prompt is shown instead — EXCEPT for the "Check subscription" button
 * itself, which must always be allowed through so the user can retry.
 *
 * Admins bypass the check entirely so a misconfigured or unreachable
 * channel can never lock an administrator out of the admin panel.
 */
function subscriptionGuard() {
  return async (ctx, next) => {
    if (ctx.state.isAdmin) return next();
    if (!ctx.from) return next();

    // FIX: root cause of the bot posting the "please subscribe" prompt
    // into its own mandatory channel (visible in the reported
    // screenshots as the bot replying to itself inside "1 - kanal" over
    // and over). This guard used to run for ANY update with a ctx.from,
    // but Telegram sends update types whose ctx.chat is NOT the user's
    // private chat with the bot — e.g. updates related to a channel the
    // bot administers. ctx.reply() always replies into ctx.chat, so once
    // such an update slipped through, the subscription prompt (and its
    // inline keyboard) got posted into the CHANNEL itself rather than to
    // any actual user, and then kept re-triggering on every subsequent
    // update in that channel — exactly the observed infinite loop ending
    // in "Xatolik yuz berdi" once Telegram started rate-limiting the
    // bot's repeated posts into a channel it's merely an admin of.
    // Restricting to private chats (a 1:1 conversation with the bot) is
    // the correct scope for a personal "you must subscribe" prompt —
    // group/channel/supergroup updates never need this gate at all.
    if (!ctx.chat || ctx.chat.type !== 'private') return next();

    // Always allow the check-subscription button itself through, so the
    // dedicated handler can re-verify and respond appropriately.
    if (ctx.callbackQuery && ctx.callbackQuery.data === CALLBACK.CHECK_SUB) {
      return next();
    }

    let result;
    try {
      result = await subscriptionService.checkSubscription(ctx.telegram, ctx.from.id, 'bot');
    } catch (err) {
      logger.error('subscription', 'Obunani tekshirishda xato', { error: err, userId: ctx.from.id });
      // Fail open on unexpected errors so a transient Telegram API issue
      // doesn't lock every user out of the entire bot at once.
      return next();
    }

    if (result.subscribed) {
      return next();
    }

    const text = await t('subscription_required');
    const keyboard = getSubscriptionKeyboard(result.missing);

    try {
      if (ctx.callbackQuery) {
        await ctx.answerCbQuery();
      }
      await ctx.reply(text, { parse_mode: 'HTML', ...keyboard });
    } catch (err) {
      logger.error('subscription', 'Obuna talabini yuborib bo\'lmadi', { error: err, userId: ctx.from.id });
    }

    // Stop the chain here — the originally requested action never runs
    // until the user subscribes and taps "Check subscription".
  };
}

module.exports = { subscriptionGuard };
