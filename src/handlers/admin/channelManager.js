'use strict';

const channelsRepo = require('../../database/channelsRepo');
const subscriptionService = require('../../services/subscriptionService');
const { t } = require('../../messages/messageStore');
const { getChannelsListKeyboard } = require('../../keyboards/adminMenu');
const { Markup } = require('telegraf');
const { CALLBACK, FLOW } = require('../../config/constants');
const { setFlow, getFlow, clearFlow, ensureSessionShape } = require('../../utils/sessionHelper');
const { validateChannelId } = require('../../utils/validators');
const { styledButton } = require('../../keyboards/commonButtons');
const { safeHandler } = require('../../utils/asyncWrapper');
const { replyT, replaceScreen } = require('../../utils/replyHelpers');
const { logger } = require('../../services/logger');

const TYPE_LABELS = Object.freeze({
  public: 'Ommaviy (@username bor)',
  private: "Maxfiy (username yo'q, oddiy taklif havolasi)",
  join_request: "So'rov bilan qo'shiladigan (admin tasdiqlashi kerak)",
  group: 'Guruh'
});

const SCOPE_LABELS = Object.freeze({
  bot: 'Faqat bot (chat)',
  miniapp: 'Faqat Mini App',
  both: 'Ikkalasida ham (bot + Mini App)'
});

async function renderChannelsList() {
  const channels = await channelsRepo.getAll();
  const header = await t('admin_channels_header', { count: channels.length });
  const body = channels.length === 0 ? `\n\n${await t('admin_channels_empty')}` : '';
  const keyboard = getChannelsListKeyboard(channels);
  return { text: header + body, keyboard };
}

async function handleChannelsList(ctx) {
  await ctx.answerCbQuery();
  clearFlow(ctx);
  const { text, keyboard } = await renderChannelsList();
  await replaceScreen(ctx, text, keyboard);
}

async function handleChannelAddStart(ctx) {
  await ctx.answerCbQuery();
  setFlow(ctx, FLOW.CHANNEL_AWAITING_ID);
  await replyT(ctx, 'admin_channel_ask_id');
}

/**
 * Step 1: admin sends the channel/group ID or @username. We only verify
 * that the bot can reach the chat and is an administrator there — we do
 * NOT try to guess the channel's type anymore (see subscriptionService.js
 * verifyChannelAccess doc for why auto-detection was removed: a
 * join-request channel getting misclassified as "private" broke
 * subscription checking for every user).
 */
async function handleChannelIdAnswer(ctx) {
  const raw = ctx.message.text.trim();
  const validation = validateChannelId(raw);

  if (!validation.valid) {
    return ctx.reply(`⚠️ ${validation.error}`);
  }

  const access = await subscriptionService.verifyChannelAccess(ctx.telegram, validation.normalized);

  if (!access.ok) {
    clearFlow(ctx);
    return replyT(ctx, 'admin_channel_invalid');
  }

  // Step 2: hand off to explicit type selection — the admin knows
  // whether they just configured this channel/group as join-request,
  // private, or public; the bot should never guess this again.
  ensureSessionShape(ctx);
  ctx.session.temp.pendingChannel = {
    id: validation.normalized,
    title: access.title,
    hasUsername: access.hasUsername,
    username: access.username,
    isBotAdmin: access.isBotAdmin,
    warning: access.warning
  };
  setFlow(ctx, FLOW.CHANNEL_AWAITING_TYPE);

  const warningLine = access.warning ? `\n\n⚠️ ${access.warning}` : '';
  const suggestionLine = access.hasUsername
    ? `\n\nEslatma: bu kanalda @${access.username} username bor — odatda bu "Ommaviy" turga mos keladi, lekin agar siz uni qo'shilish so'rovi (join request) rejimida sozlagan bo'lsangiz, albatta "So'rov bilan" turini tanlang.`
    : '';

  const rows = [
    [styledButton('🌐 Ommaviy', `${CALLBACK.ADMIN_CHANNEL_TYPE_SELECT}:public`, { style: 'primary' })],
    [styledButton("🙋 So'rov bilan (Join Request)", `${CALLBACK.ADMIN_CHANNEL_TYPE_SELECT}:join_request`, { style: 'primary' })],
    [styledButton('🔒 Maxfiy', `${CALLBACK.ADMIN_CHANNEL_TYPE_SELECT}:private`, { style: 'primary' })],
    [styledButton('👥 Guruh', `${CALLBACK.ADMIN_CHANNEL_TYPE_SELECT}:group`, { style: 'primary' })],
    [styledButton('Bekor qilish', CALLBACK.ADMIN_CHANNELS, { style: 'danger', iconEmojiKey: 'CANCEL' })]
  ];

  await ctx.reply(
    `✅ <b>${access.title}</b> topildi.${warningLine}\n\n` +
    `Endi bu kanal/guruhning <b>turini</b> tanlang. Bu juda muhim: ` +
    `noto'g'ri tur tanlansa, obuna tekshiruvi ishlamay qolishi mumkin.\n\n` +
    `🌐 <b>Ommaviy</b> — @username orqali istalgan kishi to'g'ridan-to'g'ri qo'shiladi.\n` +
    `🙋 <b>So'rov bilan</b> — foydalanuvchi so'rov yuboradi, admin tasdiqlaydi (Join Request).\n` +
    `🔒 <b>Maxfiy</b> — faqat taklif havolasi orqali, so'rovsiz to'g'ridan-to'g'ri qo'shiladi.\n` +
    `👥 <b>Guruh</b> — oddiy guruh (kanal emas).${suggestionLine}`,
    { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) }
  );
}

/**
 * Step 3: admin picked the exact type. Instead of saving immediately, we
 * now ask ONE more question — which surface this channel is mandatory
 * for (bot chat, Mini App, or both) — per "mini app uchun alohida
 * majburiy kanal ulash imkoni bo'lsin ... mini app uchun yoki bot
 * uchunligi tanlanadi". The invite link is generated here (it only
 * depends on type, not scope) and carried forward to the final save step.
 */
async function handleChannelTypeSelect(ctx) {
  const type = ctx.callbackQuery.data.split(':')[3];
  await ctx.answerCbQuery();

  const pending = ctx.session && ctx.session.temp && ctx.session.temp.pendingChannel;
  if (!pending) {
    clearFlow(ctx);
    return ctx.reply("❌ Sessiya eskirgan, qaytadan boshlang: Majburiy kanallar → Kanal qo'shish.");
  }

  if (!TYPE_LABELS[type]) {
    return ctx.reply("❌ Noma'lum tur tanlandi, qaytadan urinib ko'ring.");
  }

  const chatForLink = { id: pending.id, username: pending.username };
  const inviteLink = await subscriptionService.generateInviteLink(ctx.telegram, chatForLink, type);

  pending.type = type;
  pending.inviteLink = inviteLink;
  setFlow(ctx, FLOW.CHANNEL_AWAITING_SCOPE);

  const rows = [
    [styledButton('🤖 Faqat bot', `${CALLBACK.ADMIN_CHANNEL_SCOPE_SELECT}:bot`, { style: 'primary' })],
    [styledButton('📱 Faqat Mini App', `${CALLBACK.ADMIN_CHANNEL_SCOPE_SELECT}:miniapp`, { style: 'primary' })],
    [styledButton('🤖📱 Ikkalasida ham', `${CALLBACK.ADMIN_CHANNEL_SCOPE_SELECT}:both`, { style: 'success' })],
    [styledButton('Bekor qilish', CALLBACK.ADMIN_CHANNELS, { style: 'danger', iconEmojiKey: 'CANCEL' })]
  ];

  await ctx.reply(
    `✅ Tur tanlandi: <b>${TYPE_LABELS[type]}</b>\n\n` +
    `Endi bu kanal <b>qayerda</b> majburiy bo'lishini tanlang:\n\n` +
    `🤖 <b>Faqat bot</b> — foydalanuvchi botga xabar yozganda tekshiriladi, Mini App'da tekshirilmaydi.\n` +
    `📱 <b>Faqat Mini App</b> — foydalanuvchi Mini App'ni ochganda tekshiriladi, oddiy chatda tekshirilmaydi.\n` +
    `🤖📱 <b>Ikkalasida ham</b> — har ikkala joyda ham majburiy.`,
    { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) }
  );
}

/**
 * Step 4 (final): admin picked the enforcement scope. Persist the
 * channel with its explicit type AND scope — both always the
 * administrator's explicit choice, never guessed.
 */
async function handleChannelScopeSelect(ctx) {
  const scope = ctx.callbackQuery.data.split(':')[3];
  await ctx.answerCbQuery();

  const pending = ctx.session && ctx.session.temp && ctx.session.temp.pendingChannel;
  if (!pending || !pending.type) {
    clearFlow(ctx);
    return ctx.reply("❌ Sessiya eskirgan, qaytadan boshlang: Majburiy kanallar → Kanal qo'shish.");
  }

  if (!SCOPE_LABELS[scope]) {
    return ctx.reply("❌ Noma'lum tanlov, qaytadan urinib ko'ring.");
  }

  await channelsRepo.addChannel({
    id: pending.id,
    title: pending.title,
    invite_link: pending.inviteLink || '',
    type: pending.type,
    scope
  });

  logger.admin('channel_add', `Kanal qo'shildi: ${pending.id} (${pending.type}, scope=${scope})`, { adminId: ctx.from.id });

  clearFlow(ctx);
  ctx.session.temp.pendingChannel = null;

  let confirmationText = await t('admin_channel_added', {
    title: pending.title,
    type_label: `${TYPE_LABELS[pending.type]}, ${SCOPE_LABELS[scope]}`
  });
  if (!pending.inviteLink && pending.type !== 'public') {
    confirmationText += `\n\n⚠️ Taklif havolasi yaratilmadi. Botga "Invite Users via Link" huquqini bering va kanalni qayta qo'shing, aks holda foydalanuvchilar bu kanalga qo'shila olmaydi.`;
  }
  if (pending.warning) {
    confirmationText += `\n\n⚠️ ${pending.warning}`;
  }

  await ctx.reply(confirmationText, { parse_mode: 'HTML' });
  const { text, keyboard } = await renderChannelsList();
  await ctx.reply(text, { parse_mode: 'HTML', ...keyboard });
}

async function handleChannelToggle(ctx) {
  const id = ctx.callbackQuery.data.split(':').slice(3).join(':');
  await channelsRepo.toggleChannel(id);
  await ctx.answerCbQuery('✅ Holat o\'zgartirildi');

  const { text, keyboard } = await renderChannelsList();
  await replaceScreen(ctx, text, keyboard);
}

async function handleChannelRemove(ctx) {
  const id = ctx.callbackQuery.data.split(':').slice(3).join(':');
  await channelsRepo.removeChannel(id);
  logger.admin('channel_remove', `Kanal o'chirildi: ${id}`, { adminId: ctx.from.id });
  await ctx.answerCbQuery('✅ Kanal o\'chirildi');

  const { text, keyboard } = await renderChannelsList();
  await replaceScreen(ctx, text, keyboard);
}

function isAwaitingChannelId(ctx) {
  return getFlow(ctx) === FLOW.CHANNEL_AWAITING_ID;
}

module.exports = {
  handleChannelsList: safeHandler('channels', handleChannelsList),
  handleChannelAddStart: safeHandler('channels', handleChannelAddStart),
  handleChannelIdAnswer: safeHandler('channels', handleChannelIdAnswer),
  handleChannelTypeSelect: safeHandler('channels', handleChannelTypeSelect),
  handleChannelScopeSelect: safeHandler('channels', handleChannelScopeSelect),
  handleChannelToggle: safeHandler('channels', handleChannelToggle),
  handleChannelRemove: safeHandler('channels', handleChannelRemove),
  isAwaitingChannelId
};
