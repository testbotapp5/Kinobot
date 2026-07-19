'use strict';

const settingsRepo = require('../database/settingsRepo');
const { t } = require('../messages/messageStore');
const { logger } = require('../services/logger');

/**
 * Global maintenance-mode gate. Runs before every command, text message,
 * and callback query.
 *
 * FIX: maintenance mode previously was only checked inside handleStart()
 * — so a user who had already opened the bot before maintenance was
 * enabled (or who never sends /start again) could still use every
 * button/search/etc. as normal. Per the requirement "texnik ishlar rejimi
 * ... istalgan tugmani bosganda va istalgan xabar yuborganda ishlashi
 * kerak va yoqilganda admindan boshqa odam botdan foydalana olmasin",
 * this is now a global middleware that blocks EVERY update from a
 * non-admin while maintenance is active, not just the initial /start.
 *
 * Admins always bypass this so they can turn maintenance back off from
 * the admin panel — locking out the only person who can disable it would
 * make maintenance mode a one-way trip.
 */
function maintenanceGuard() {
  return async (ctx, next) => {
    if (ctx.state.isAdmin) return next();
    if (!ctx.from) return next();
    // Same fix as subscriptionGuard.js — only ever prompt inside a
    // private 1:1 chat with the bot, never into a channel/group update.
    if (!ctx.chat || ctx.chat.type !== 'private') return next();

    let settings;
    try {
      settings = await settingsRepo.getSettings();
    } catch (err) {
      logger.error('maintenance', "Sozlamalarni o'qib bo'lmadi", { error: err, userId: ctx.from.id });
      // Fail open — a transient read error shouldn't lock out every user.
      return next();
    }

    if (settings.bot_status !== 'maintenance') {
      return next();
    }

    const message = settings.maintenance_message
      ? settings.maintenance_message
      : await t('maintenance_mode');

    try {
      if (ctx.callbackQuery) {
        await ctx.answerCbQuery();
      }
      await ctx.reply(message, { parse_mode: 'HTML' });
    } catch (err) {
      logger.error('maintenance', "Texnik ishlar xabarini yuborib bo'lmadi", { error: err, userId: ctx.from.id });
    }

    // Stop the chain here — nothing past this point runs for a non-admin
    // while maintenance is active, matching "istalgan tugmani bosganda va
    // istalgan xabar yuborganda ishlashi kerak".
  };
}

module.exports = { maintenanceGuard };
