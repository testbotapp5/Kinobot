'use strict';

const { Markup } = require('telegraf');
const { checkSubscriptionButton } = require('./commonButtons');

const TYPE_ICONS = Object.freeze({
  public: '🌐',
  private: '🔒',
  join_request: '🙋',
  group: '👥'
});

/**
 * Builds the "join these channels" keyboard: one Join button per missing
 * channel, followed by a single "Check subscription" button. Supports
 * every channel/group type the admin panel can register:
 *   - public channel/group (@username)   -> https://t.me/username
 *   - private channel/group              -> stored invite_link
 *   - join-request channel/group         -> stored invite_link generated
 *                                            with creates_join_request:true,
 *                                            so Telegram shows "Request to
 *                                            join" instead of joining
 *                                            instantly
 * Each button is styled primary (blue) except the final check button,
 * which is success (green) to visually mark it as the confirming action.
 */
function getSubscriptionKeyboard(missingChannels) {
  const rows = missingChannels.map((channel) => {
    const url = resolveChannelUrl(channel);
    const icon = TYPE_ICONS[channel.type] || '📢';
    const btn = Markup.button.url(`${icon} ${channel.title}`, url);
    btn.style = 'primary';
    return [btn];
  });
  rows.push([checkSubscriptionButton()]);
  return Markup.inlineKeyboard(rows);
}

function resolveChannelUrl(channel) {
  if (channel.invite_link) return channel.invite_link;
  if (typeof channel.id === 'string' && channel.id.startsWith('@')) {
    return `https://t.me/${channel.id.slice(1)}`;
  }
  return `https://t.me/${channel.id}`;
}

module.exports = { getSubscriptionKeyboard, resolveChannelUrl };
