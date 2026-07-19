'use strict';

const { Markup } = require('telegraf');
const adminsRepo = require('../../database/adminsRepo');
const { t } = require('../../messages/messageStore');
const { getBackToAdminKeyboard } = require('../../keyboards/adminMenu');
const { styledButton } = require('../../keyboards/commonButtons');
const { getConfig } = require('../../config/botConfig');
const { FLOW, ROLES, CALLBACK } = require('../../config/constants');
const { setFlow, getFlow, clearFlow, ensureSessionShape } = require('../../utils/sessionHelper');
const { validateTelegramId } = require('../../utils/validators');
const { safeHandler } = require('../../utils/asyncWrapper');
const { replyT, replaceScreen } = require('../../utils/replyHelpers');
const { logger } = require('../../services/logger');

async function handleAdminsList(ctx) {
  await ctx.answerCbQuery();
  clearFlow(ctx);

  const { SUPER_ADMIN_ID } = getConfig();
  const admins = await adminsRepo.getAll();
  const isOwner = String(ctx.from.id) === String(SUPER_ADMIN_ID);

  const lines = [`👑 Bosh administrator (Owner): <code>${SUPER_ADMIN_ID}</code>`];
  const adminList = Object.values(admins);
  for (const admin of adminList) {
    const labelSuffix = admin.label ? ` — 🏷 ${admin.label}` : '';
    lines.push(`👮 <code>${admin.id}</code>${labelSuffix}`);
  }

  const header = await t('admin_admins_header');
  const text = `${header}\n\n${lines.join('\n')}`;

  // FIX: this screen previously only ever showed getBackToAdminKeyboard()
  // — no way to actually reach handleAdminAddStart/handleAdminRemove,
  // even though both were fully implemented and wired to their
  // callbacks. That's the actual cause of "admin panelda yangi adminlar
  // qo'shish yo'q": the entry point was simply missing from this list
  // screen. Per the ownership rule, only the owner sees these controls —
  // a regular admin can view the list but has no way to add/remove
  // anyone (requireSuperAdmin() on the callbacks enforces this
  // server-side too, this is just about not showing buttons that would
  // be rejected anyway).
  const rows = [];
  if (isOwner) {
    rows.push([styledButton('Admin qo\'shish', CALLBACK.ADMIN_ADD_ADMIN, { style: 'success', iconEmojiKey: 'USERS' })]);
    adminList.forEach((admin) => {
      const label = admin.label ? ` (${admin.label})` : '';
      rows.push([styledButton(`🗑 ${admin.id}${label} o'chirish`, `${CALLBACK.ADMIN_REMOVE_ADMIN}:${admin.id}`, { style: 'danger' })]);
    });
  }
  rows.push([styledButton('Admin panelga qaytish', CALLBACK.ADMIN_PANEL, { style: 'primary', iconEmojiKey: 'BACK' })]);

  await replaceScreen(ctx, text, Markup.inlineKeyboard(rows));
}

async function handleAdminAddStart(ctx) {
  await ctx.answerCbQuery();
  ensureSessionShape(ctx);
  setFlow(ctx, FLOW.ADMIN_AWAITING_ID);
  await ctx.reply('👮 Yangi administrator Telegram ID raqamini kiriting:');
}

async function handleAdminIdAnswer(ctx) {
  // Defense in depth: the callback that STARTS this flow
  // (ADMIN_ADD_ADMIN) is already gated to the super admin only, but this
  // text-message step is reached via the generic FLOW-state router, which
  // has no per-flow role check of its own. Re-checking here means a
  // regular admin can never complete this flow even if they somehow ended
  // up with FLOW.ADMIN_AWAITING_ID set (e.g. a leftover session from
  // before a role change).
  const { SUPER_ADMIN_ID } = getConfig();
  if (String(ctx.from.id) !== String(SUPER_ADMIN_ID)) {
    clearFlow(ctx);
    return; // Silent no-op, matching requireRole's security-log-and-ignore posture for this sensitive action.
  }

  const raw = ctx.message.text.trim();
  const validation = validateTelegramId(raw);

  if (!validation.valid) {
    return ctx.reply(`⚠️ ${validation.error}`);
  }

  // NEW: optional label/tag for the new admin (e.g. "Moderator",
  // "Kontent"), per "unga istalgan teg qo'yoladi (bu ixtiyoriy)". Stored
  // alongside the admin record and shown in the admin list.
  ensureSessionShape(ctx);
  ctx.session.temp.pendingAdminId = validation.normalized || raw;
  setFlow(ctx, FLOW.ADMIN_AWAITING_LABEL);

  const rows = [[styledButton("O'tkazib yuborish", CALLBACK.ADMIN_ADD_SKIP_LABEL, { style: 'primary', iconEmojiKey: 'SKIP' })]];
  await ctx.reply(
    "🏷 Bu administrator uchun teg/nom kiriting (masalan: \"Moderator\", \"Kontent menejeri\").\n\n" +
    "Bu ixtiyoriy — agar kerak bo'lmasa, pastdagi tugmani bosing.",
    Markup.inlineKeyboard(rows)
  );
}

async function handleAdminLabelAnswer(ctx) {
  const { SUPER_ADMIN_ID } = getConfig();
  if (String(ctx.from.id) !== String(SUPER_ADMIN_ID)) {
    clearFlow(ctx);
    return;
  }

  const pendingId = ctx.session.temp.pendingAdminId;
  if (!pendingId) {
    clearFlow(ctx);
    return ctx.reply("❌ Sessiya eskirgan, qaytadan boshlang.");
  }

  const label = ctx.message.text.trim().slice(0, 40);
  await finalizeAddAdmin(ctx, pendingId, label);
}

async function handleAdminSkipLabel(ctx) {
  await ctx.answerCbQuery();
  const { SUPER_ADMIN_ID } = getConfig();
  if (String(ctx.from.id) !== String(SUPER_ADMIN_ID)) {
    clearFlow(ctx);
    return;
  }

  const pendingId = ctx.session.temp.pendingAdminId;
  if (!pendingId) {
    clearFlow(ctx);
    return ctx.reply("❌ Sessiya eskirgan, qaytadan boshlang.");
  }

  await finalizeAddAdmin(ctx, pendingId, '');
}

async function finalizeAddAdmin(ctx, adminId, label) {
  await adminsRepo.addAdmin(adminId, ROLES.ADMIN, ctx.from.id, label);
  logger.admin('admin_management', `Yangi administrator qo'shildi: ${adminId}${label ? ` (${label})` : ''}`, { addedBy: ctx.from.id });

  clearFlow(ctx);
  ctx.session.temp.pendingAdminId = null;
  const labelSuffix = label ? ` — 🏷 ${label}` : '';
  await ctx.reply(`✅ Administrator qo'shildi: <code>${adminId}</code>${labelSuffix}`, { parse_mode: 'HTML', ...getBackToAdminKeyboard() });
}

async function handleAdminRemove(ctx) {
  const id = ctx.callbackQuery.data.split(':')[3];
  const { SUPER_ADMIN_ID } = getConfig();

  await ctx.answerCbQuery();

  // Defense in depth: mirrors the same reasoning as handleAdminIdAnswer
  // above — the callback route is already gated to requireSuperAdmin(),
  // but re-checking here costs nothing and closes off any path where a
  // non-owner could otherwise trigger this (e.g. a stale/forwarded
  // callback_data with an old message).
  if (String(ctx.from.id) !== String(SUPER_ADMIN_ID)) {
    return;
  }

  if (String(id) === String(SUPER_ADMIN_ID)) {
    return replyT(ctx, 'admin_admin_cannot_remove_super');
  }

  await adminsRepo.removeAdmin(id);
  logger.admin('admin_management', `Administrator olib tashlandi: ${id}`, { removedBy: ctx.from.id });

  await replyT(ctx, 'admin_admin_removed', { user_id: id }, getBackToAdminKeyboard());
}

function isAwaitingAdminId(ctx) {
  return getFlow(ctx) === FLOW.ADMIN_AWAITING_ID;
}

function isAwaitingAdminLabel(ctx) {
  return getFlow(ctx) === FLOW.ADMIN_AWAITING_LABEL;
}

module.exports = {
  handleAdminsList: safeHandler('admin_management', handleAdminsList),
  handleAdminAddStart: safeHandler('admin_management', handleAdminAddStart),
  handleAdminIdAnswer: safeHandler('admin_management', handleAdminIdAnswer),
  handleAdminLabelAnswer: safeHandler('admin_management', handleAdminLabelAnswer),
  handleAdminSkipLabel: safeHandler('admin_management', handleAdminSkipLabel),
  handleAdminRemove: safeHandler('admin_management', handleAdminRemove),
  isAwaitingAdminId,
  isAwaitingAdminLabel
};
