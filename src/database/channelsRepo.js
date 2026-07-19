'use strict';

const { readJson, updateJson } = require('./jsonStore');
const { FILES } = require('./paths');

/**
 * channels.json shape: Array<{
 *   id: string,           // numeric channel/group id OR "@username"
 *   title: string,
 *   invite_link: string,  // for private/join-request channels, or https://t.me/username
 *   type: string,         // 'public' | 'private' | 'join_request' | 'group'
 *   scope: string,        // 'bot' | 'miniapp' | 'both' — which surface enforces this channel
 *   is_enabled: boolean,
 *   order: number,
 *   added_at: string
 * }>
 *
 * scope lets the administrator require different mandatory channels for
 * the chat bot vs. the Mini App (per "mini app uchun alohida majburiy
 * kanal ulash imkoni bo'lsin ... mini app uchun yoki bot uchunligi
 * tanlanadi"). Existing channels created before this field existed default
 * to 'both' (see readJson's schema migration in jsonStore.js / schema.js)
 * so nothing already configured silently stops being enforced anywhere.
 */

async function getAll() {
  return readJson(FILES.channels);
}

/**
 * Returns enabled channels for a given enforcement surface. `scope`
 * is 'bot' or 'miniapp'; a channel matches if its own scope is exactly
 * that surface, or 'both' (enforced everywhere). Omitting `scope`
 * preserves the old behavior of returning every enabled channel
 * regardless of surface, for any caller that hasn't been updated to
 * care about the distinction.
 */
async function getEnabled(scope) {
  const channels = await readJson(FILES.channels);
  return channels
    .filter((c) => c.is_enabled)
    .filter((c) => !scope || !c.scope || c.scope === 'both' || c.scope === scope)
    .sort((a, b) => a.order - b.order);
}

async function addChannel({ id, title, invite_link, type, scope }) {
  return updateJson(FILES.channels, (channels) => {
    if (channels.some((c) => c.id === id)) {
      throw new Error(`Bu kanal allaqachon ro'yxatda mavjud: ${id}`);
    }
    const maxOrder = channels.reduce((max, c) => Math.max(max, c.order || 0), 0);
    channels.push({
      id,
      title: title || id,
      invite_link: invite_link || '',
      type: type || 'public',
      scope: scope || 'both',
      is_enabled: true,
      order: maxOrder + 1,
      added_at: new Date().toISOString()
    });
    return channels;
  });
}

async function removeChannel(id) {
  return updateJson(FILES.channels, (channels) => channels.filter((c) => c.id !== id));
}

async function toggleChannel(id) {
  return updateJson(FILES.channels, (channels) => {
    const channel = channels.find((c) => c.id === id);
    if (channel) channel.is_enabled = !channel.is_enabled;
    return channels;
  });
}

async function reorderChannel(id, newOrder) {
  return updateJson(FILES.channels, (channels) => {
    const channel = channels.find((c) => c.id === id);
    if (channel) channel.order = newOrder;
    return channels;
  });
}

module.exports = { getAll, getEnabled, addChannel, removeChannel, toggleChannel, reorderChannel };
