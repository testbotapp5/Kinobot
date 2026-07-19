'use strict';

const { readJson, updateJson } = require('./jsonStore');
const { FILES } = require('./paths');

/**
 * joinRequests.json shape:
 *   { [channelId: string]: { [userId: string]: { requested_at: ISOString } } }
 *
 * WHY THIS EXISTS: for an ordinary channel, "is this user subscribed?" is
 * answered by telegram.getChatMember() returning status 'member' (or
 * better). For a JOIN-REQUEST channel, that question has no equivalent
 * answer from getChatMember() — a user who has sent a join request but
 * not yet been approved by a human admin is not a member, and
 * getChatMember() simply reports them as not-found. If subscription
 * checking only looked at getChatMember(), a join-request channel would
 * NEVER show its users as subscribed until an admin manually approves
 * every single one — which is exactly the bug that was reported ("men
 * asosan qo'shilish so'rovli kanal ulayaman" — join-request is the admin's
 * primary use case, so this bug affected essentially every user).
 *
 * FIX: the bot listens for Telegram's `chat_join_request` update (sent
 * the moment a user taps "Request to Join" on a creates_join_request:true
 * invite link — see bot.js's chat_join_request handler) and records it
 * here immediately. Subscription checking for a join_request-type channel
 * then treats "has an entry here" as sufficient — the requirement the
 * administrator actually wants is "the user has requested to join", not
 * "an admin has manually approved them", per their explicit instruction.
 */

async function recordRequest(channelId, userId) {
  return updateJson(FILES.joinRequests, (all) => {
    const chKey = String(channelId);
    if (!all[chKey]) all[chKey] = {};
    all[chKey][String(userId)] = { requested_at: new Date().toISOString() };
    return all;
  });
}

async function hasRequested(channelId, userId) {
  const all = await readJson(FILES.joinRequests);
  const chKey = String(channelId);
  return Boolean(all[chKey] && all[chKey][String(userId)]);
}

async function removeRequest(channelId, userId) {
  return updateJson(FILES.joinRequests, (all) => {
    const chKey = String(channelId);
    if (all[chKey]) delete all[chKey][String(userId)];
    return all;
  });
}

module.exports = { recordRequest, hasRequested, removeRequest };
