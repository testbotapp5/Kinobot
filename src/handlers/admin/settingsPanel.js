'use strict';

const settingsRepo = require('../../database/settingsRepo');
const blockedRepo = require('../../database/blockedRepo');
const usersRepo = require('../../database/usersRepo');
const { t } = require('../../messages/messageStore');
const { getBackToAdminKeyboard } = require('../../keyboards/adminMenu');
const { Markup } = require('telegraf');
const { CALLBACK, FLOW } = require('../../config/constants');
const { styledButton } = require('../../keyboards/commonButtons');
const { clearFlow, setFlow, getFlow, ensureSessionShape } = require('../../utils/sessionHelper');
const { replaceScreen } = require('../../utils/replyHelpers');
const { safeHandler } = require('../../utils/asyncWrapper');
const { logger } = require('../../services/logger');
const { getConfig } = require('../../config/botConfig');

async function handleSettingsView(ctx) {
  await ctx.answerCbQuery();
  clearFlow(ctx);

  const settings = await settingsRepo.getSettings();
  const header = await t('admin_settings_header');
  const statusLine = `\n\n🛠 Holat: ${settings.bot_status === 'active' ? '✅ Faol' : '⛔️ Texnik ishlar'}`;

  const keyboard = Markup.inlineKeyboard([
    [styledButton(
      settings.bot_status === 'active' ? 'Texnik ishlarni yoqish' : 'Botni faollashtirish',
      CALLBACK.ADMIN_SETTINGS_TOGGLE_MAINTENANCE,
      { style: settings.bot_status === 'active' ? 'danger' : 'success' }
    )],
    [styledButton('Admin panelga qaytish', CALLBACK.ADMIN_PANEL, { style: 'primary', iconEmojiKey: 'BACK' })]
  ]);

  await replaceScreen(ctx, header + statusLine, keyboard);
}

async function handleToggleMaintenance(ctx) {
  const settings = await settingsRepo.toggleMaintenance();
  logger.admin('settings', `Bot holati o'zgartirildi: ${settings.bot_status}`, { adminId: ctx.from.id });
  await ctx.answerCbQuery('✅ Holat o\'zgartirildi');
  await handleSettingsView(ctx);
}

async function handleBlockedList(ctx) {
  await ctx.answerCbQuery();
  clearFlow(ctx);

  const blocked = await blockedRepo.getAll();
  const ids = Object.keys(blocked);

  // NEW: "Foydalanuvchini bloklash" entry point — previously this screen
  // only ever showed already-blocked users with an unblock button; there
  // was no way to block someone new by ID or username at all, which is
  // the reported "foydalanuvchilarni ban qlish yoq id yoki username
  // orqali" gap. handleBlockUserStart (below) starts that flow.
  const rows = ids.slice(0, 30).map((id) => [
    styledButton(`🚫 ${id}`, `${CALLBACK.ADMIN_UNBLOCK}:${id}`, { style: 'danger' })
  ]);
  rows.push([styledButton('Foydalanuvchini bloklash', CALLBACK.ADMIN_BLOCK_START, { style: 'danger', iconEmojiKey: 'BLOCK' })]);
  rows.push([styledButton('Admin panelga qaytish', CALLBACK.ADMIN_PANEL, { style: 'primary', iconEmojiKey: 'BACK' })]);

  const header = ids.length === 0
    ? "🚫 Hozircha bloklangan foydalanuvchilar yo'q."
    : `🚫 Bloklangan foydalanuvchilar (${ids.length}):\n\nBlokdan chiqarish uchun bosing, yoki yangi birovni bloklash uchun pastdagi tugmani bosing:`;

  await replaceScreen(ctx, header, Markup.inlineKeyboard(rows));
}

async function handleUnblock(ctx) {
  const id = ctx.callbackQuery.data.split(':')[3];
  await blockedRepo.unblock(id);
  logger.admin('block_management', `Foydalanuvchi blokdan chiqarildi: ${id}`, { adminId: ctx.from.id });
  await ctx.answerCbQuery('✅ Blokdan chiqarildi');
  await handleBlockedList(ctx);
}

/**
 * Step 1: admin taps "Foydalanuvchini bloklash" — prompts for either a
 * numeric Telegram ID or an @username.
 */
async function handleBlockUserStart(ctx) {
  await ctx.answerCbQuery();
  ensureSessionShape(ctx);
  setFlow(ctx, FLOW.BLOCK_AWAITING_TARGET);

  const rows = [[styledButton('Bekor qilish', CALLBACK.ADMIN_MANAGE_BLOCKS, { style: 'danger', iconEmojiKey: 'CANCEL' })]];
  await ctx.reply(
    "🚫 Bloklamoqchi bo'lgan foydalanuvchining Telegram ID raqamini yoki @username'ini yuboring.\n\n" +
    "Masalan: <code>123456789</code> yoki <code>@someuser</code>\n\n" +
    "Eslatma: @username orqali qidirish faqat botga avval xabar yozgan foydalanuvchilar uchun ishlaydi — Telegram botlarga boshqa foydalanuvchilarning username'ini erkin qidirish imkonini bermaydi.",
    { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) }
  );
}

/**
 * Step 2: resolves whatever the admin sent (numeric ID or @username) to a
 * concrete Telegram user ID, then blocks them. A super admin/owner can
 * never be blocked (even by themselves) — that would be an unrecoverable
 * lockout with no way to undo it from inside the bot.
 */
async function handleBlockTargetAnswer(ctx) {
  const raw = ctx.message.text.trim();
  const { SUPER_ADMIN_ID } = getConfig();

  let targetId = null;
  let targetLabel = raw;

  if (/^@?\w{5,32}$/.test(raw) && !/^\d+$/.test(raw.replace(/^@/, ''))) {
    // Looks like a username (not purely numeric) — resolve via users.json.
    const user = await usersRepo.findByUsername(raw);
    if (!user) {
      return ctx.reply(
        `❌ @${raw.replace(/^@/, '')} nomli foydalanuvchi topilmadi. ` +
        `U hali botga xabar yozmagan bo'lishi mumkin — bu holda uning Telegram ID raqamini kiriting.`
      );
    }
    targetId = user.id;
    targetLabel = user.username ? `@${user.username}` : String(user.id);
  } else if (/^\d{5,15}$/.test(raw.replace(/^@/, ''))) {
    targetId = raw.replace(/^@/, '');
  } else {
    return ctx.reply('⚠️ Noto\'g\'ri format. Telegram ID (masalan 123456789) yoki @username kiriting.');
  }

  if (String(targetId) === String(SUPER_ADMIN_ID)) {
    return ctx.reply("❌ Bosh administratorni (Owner) bloklab bo'lmaydi.");
  }

  await blockedRepo.block(targetId, 'blocked_by_admin');
  logger.admin('block_management', `Foydalanuvchi bloklandi: ${targetId} (${targetLabel})`, { adminId: ctx.from.id });

  clearFlow(ctx);
  await ctx.reply(`✅ ${targetLabel} (<code>${targetId}</code>) bloklandi.`, { parse_mode: 'HTML', ...getBackToAdminKeyboard() });
}

function isAwaitingBlockTarget(ctx) {
  return getFlow(ctx) === FLOW.BLOCK_AWAITING_TARGET;
}

module.exports = {
  handleSettingsView: safeHandler('settings_panel', handleSettingsView),
  handleToggleMaintenance: safeHandler('settings_panel', handleToggleMaintenance),
  handleBlockedList: safeHandler('block_management', handleBlockedList),
  handleUnblock: safeHandler('block_management', handleUnblock),
  handleBlockUserStart: safeHandler('block_management', handleBlockUserStart),
  handleBlockTargetAnswer: safeHandler('block_management', handleBlockTargetAnswer),
  isAwaitingBlockTarget
};
