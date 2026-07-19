'use strict';

const channelsRepo = require('../database/channelsRepo');
const joinRequestsRepo = require('../database/joinRequestsRepo');
const { logger } = require('./logger');

/**
 * Checks whether a given Telegram user is a member of every enabled
 * mandatory channel for the given surface. Designed to be called from a
 * global middleware before any bot action executes, and separately from
 * the Mini App's REST API for Mini-App-scoped channels.
 *
 * @param {string} [scope] - 'bot' or 'miniapp'. Channels scoped to the
 *   other surface (and not 'both') are skipped. Omit to check every
 *   enabled channel regardless of scope (legacy/administrative use).
 *
 * Returns { subscribed: boolean, missing: Channel[] }
 */
async function checkSubscription(telegram, userId, scope) {
  const channels = await channelsRepo.getEnabled(scope);
  if (channels.length === 0) {
    return { subscribed: true, missing: [] };
  }

  const missing = [];

  for (const channel of channels) {
    const isMember = await isChannelMember(telegram, channel.id, userId, channel.type);
    if (!isMember) {
      missing.push(channel);
    }
  }

  return { subscribed: missing.length === 0, missing };
}

/**
 * Safely checks membership for a single channel. Handles both numeric
 * channel IDs and @username channels, and never throws — if Telegram's
 * API call fails (bot not admin, channel invalid, network error), the
 * user is treated as NOT subscribed and the failure is logged, so a
 * misconfigured channel fails closed rather than silently bypassing the
 * subscription requirement... except we also don't want one broken
 * channel to permanently lock out every user, so we log loudly for the
 * administrator to notice and fix it.
 *
 * FIX: for a join_request-type channel, getChatMember() structurally
 * cannot confirm subscription — a user who tapped "Request to Join" is
 * NOT a member until a human admin manually approves them, so
 * getChatMember() reports them as not-found indefinitely. That made every
 * join-request channel permanently un-passable, which is the reported
 * bug ("bot ham mini app ham foydalanuvchi kanalga qo'shish so'rovi
 * yuborganini tekshirmayabdi"). The fix checks joinRequestsRepo first for
 * join_request channels — populated the instant Telegram delivers a
 * chat_join_request update (see bot.js) — treating "has requested to
 * join" as sufficient, exactly as the administrator specified. It still
 * falls through to getChatMember() afterward so a user who is a genuine
 * member (approved earlier, or was already in the chat before it became
 * join-request-only) is also correctly recognized.
 */
async function isChannelMember(telegram, channelId, userId, channelType) {
  if (channelType === 'join_request') {
    try {
      const requested = await joinRequestsRepo.hasRequested(channelId, userId);
      if (requested) return true;
    } catch (err) {
      logger.warn('subscription', `Join-request holatini tekshirib bo'lmadi: ${channelId}`, {
        channelId, userId, error: err.message
      });
      // Fall through to getChatMember() below rather than failing closed
      // here — a join-request record lookup failing shouldn't be worse
      // than the pre-fix behavior.
    }
  }

  try {
    const member = await telegram.getChatMember(channelId, userId);
    const allowedStatuses = ['creator', 'administrator', 'member'];
    return allowedStatuses.includes(member.status);
  } catch (err) {
    logger.warn('subscription', `Kanal a'zoligini tekshirib bo'lmadi: ${channelId}`, {
      channelId,
      userId,
      error: err.message
    });
    return false;
  }
}

/**
 * Verifies the bot itself has admin rights in a channel/group and the
 * chat is reachable. Used when the administrator adds a new mandatory
 * channel, to catch configuration mistakes immediately instead of
 * silently blocking every user later.
 *
 * FIX: this used to also *auto-detect* the channel's type (public/
 * private/join_request/group) from chat.join_by_request and chat.username,
 * and generate an invite link based on that guess. That guess was wrong
 * often enough to be a real problem: a join-request channel misdetected
 * as "private" got an ordinary (non-request) invite link, which either
 * let users bypass the approval queue or — worse, as reported — silently
 * broke subscription checking for everyone once the mismatch compounded
 * with how membership gets verified. Auto-detection is removed entirely;
 * the administrator now explicitly picks the type via buttons (see
 * channelManager.js's type-selection step), and generateInviteLink()
 * below builds the link for EXACTLY that type — no guessing.
 */
async function verifyChannelAccess(telegram, channelId) {
  try {
    const [chat, me] = await Promise.all([
      telegram.getChat(channelId),
      telegram.getMe()
    ]);
    const botMember = await telegram.getChatMember(channelId, me.id);
    const isBotAdmin = botMember && ['administrator', 'creator'].includes(botMember.status);

    return {
      ok: true,
      isBotAdmin,
      title: chat.title || chat.username || String(channelId),
      hasUsername: Boolean(chat.username),
      username: chat.username || null,
      chatType: chat.type,
      warning: isBotAdmin
        ? null
        : 'Bot ushbu kanal/guruhda administrator emas. Obuna tekshiruvi va taklif havolasi ishlamasligi mumkin.'
    };
  } catch (err) {
    return {
      ok: false,
      isBotAdmin: false,
      title: String(channelId),
      hasUsername: false,
      username: null,
      chatType: null,
      warning: `Kanalga ulanib bo'lmadi: ${err.message}`
    };
  }
}

/**
 * Generates the correct invite link for the ADMIN-SELECTED channel type
 * (see verifyChannelAccess doc above for why this is no longer guessed).
 *   - 'public'                      -> https://t.me/<username> (no API call needed)
 *   - 'join_request'                -> a fresh invite link with
 *                                       creates_join_request:true, so
 *                                       Telegram shows "Request to join"
 *                                       instead of joining instantly —
 *                                       this is the exact link type that
 *                                       was missing for the reported bug
 *   - 'private' or 'group' (no username) -> an ordinary standing invite link
 * Returns null if the bot lacks the rights to create/export an invite
 * link; the caller surfaces that as a warning rather than failing the
 * whole "add channel" flow, since the channel can still be added and
 * fixed later once permissions are corrected.
 */
async function generateInviteLink(telegram, chat, type) {
  if (type === 'public' && chat.username) {
    return `https://t.me/${chat.username}`;
  }
  // Public @username chats can still be marked join_request/group by the
  // admin (a public group that requires approval, for instance) — the
  // https://t.me/<username> link still works for those since Telegram
  // shows the request-to-join screen itself based on the chat's actual
  // settings, independent of which link format was used to get there.
  if (chat.username) {
    return `https://t.me/${chat.username}`;
  }

  try {
    if (type === 'join_request') {
      const link = await telegram.createChatInviteLink(chat.id, { creates_join_request: true });
      return link.invite_link;
    }
    const exported = chat.invite_link || await telegram.exportChatInviteLink(chat.id).catch(() => null);
    return exported || null;
  } catch (_) {
    return null;
  }
}

module.exports = { checkSubscription, isChannelMember, verifyChannelAccess, generateInviteLink };
