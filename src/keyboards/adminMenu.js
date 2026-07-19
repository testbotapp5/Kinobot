'use strict';

const { Markup } = require('telegraf');
const { CALLBACK } = require('../config/constants');
const { styledButton, autoGrid, backButton, cancelButton, skipButton, confirmButton } = require('./commonButtons');

/**
 * Root admin panel keyboard. Every admin sub-feature is reachable from
 * here, grouped logically (movies together, communication together,
 * system together) with no duplicated buttons or callback ids. All
 * buttons use the 'primary' (blue) style, except destructive-adjacent
 * ones (delete, blocks) which use 'danger' (red) so their weight is
 * visually distinct at a glance across a fairly dense panel.
 */
function getAdminRootKeyboard() {
  return Markup.inlineKeyboard([
    [
      styledButton("Kino qo'shish", CALLBACK.ADMIN_UPLOAD_START, { style: 'success', iconEmojiKey: 'MOVIE' }),
      styledButton("Kinolar ro'yxati", CALLBACK.ADMIN_LIST_MOVIES, { style: 'primary', iconEmojiKey: 'FILM' })
    ],
    [
      styledButton('Kino tahrirlash', CALLBACK.ADMIN_EDIT_START, { style: 'primary' }),
      styledButton("Kino o'chirish", CALLBACK.ADMIN_DELETE_START, { style: 'danger', iconEmojiKey: 'BLOCK' })
    ],
    [
      styledButton('Majburiy kanallar', CALLBACK.ADMIN_CHANNELS, { style: 'primary', iconEmojiKey: 'CHANNEL' }),
      styledButton('Broadcast', CALLBACK.ADMIN_BROADCAST_START, { style: 'primary', iconEmojiKey: 'BROADCAST' })
    ],
    [
      styledButton('Fikr-mulohazalar', CALLBACK.ADMIN_FEEDBACK_LIST, { style: 'primary', iconEmojiKey: 'FEEDBACK' }),
      styledButton('Statistika', CALLBACK.ADMIN_STATS, { style: 'primary', iconEmojiKey: 'STATS' })
    ],
    [
      styledButton('Backup', CALLBACK.ADMIN_BACKUP_LIST, { style: 'primary' }),
      styledButton('Administratorlar', CALLBACK.ADMIN_MANAGE_ADMINS, { style: 'primary', iconEmojiKey: 'USERS' })
    ],
    [
      styledButton('Bloklanganlar', CALLBACK.ADMIN_MANAGE_BLOCKS, { style: 'danger' }),
      styledButton('Sozlamalar', CALLBACK.ADMIN_SETTINGS, { style: 'primary', iconEmojiKey: 'SETTINGS' })
    ],
    [
      styledButton('Xabarlar tahriri', CALLBACK.ADMIN_MESSAGE_EDITOR, { style: 'primary' }),
      styledButton('Custom Emoji', CALLBACK.ADMIN_EMOJI_LIST, { style: 'primary' })
    ],
    [
      styledButton('Bosh menyuga qaytish', CALLBACK.MAIN_MENU, { style: 'danger', iconEmojiKey: 'HOME' })
    ]
  ]);
}

function getBackToAdminKeyboard() {
  return Markup.inlineKeyboard([
    [styledButton('Admin panelga qaytish', CALLBACK.ADMIN_PANEL, { style: 'primary', iconEmojiKey: 'BACK' })]
  ]);
}

function getUploadWizardKeyboard({ showSkip, showBack }) {
  const row = [];
  if (showBack) row.push(backButton(CALLBACK.ADMIN_UPLOAD_BACK));
  if (showSkip) row.push(skipButton(CALLBACK.ADMIN_UPLOAD_SKIP));
  row.push(cancelButton(CALLBACK.ADMIN_UPLOAD_CANCEL));
  return Markup.inlineKeyboard([row]);
}

function getUploadPreviewKeyboard() {
  return Markup.inlineKeyboard([
    [confirmButton(CALLBACK.ADMIN_UPLOAD_CONFIRM, 'Saqlash')],
    [cancelButton(CALLBACK.ADMIN_UPLOAD_CANCEL)]
  ]);
}

const TYPE_ICONS = Object.freeze({
  public: '🌐',
  private: '🔒',
  join_request: '🙋',
  group: '👥'
});

const SCOPE_ICONS = Object.freeze({
  bot: '🤖',
  miniapp: '📱',
  both: '🤖📱'
});

function getChannelsListKeyboard(channels) {
  const rows = channels.map((c) => {
    const scopeIcon = SCOPE_ICONS[c.scope] || SCOPE_ICONS.both;
    const toggleBtn = styledButton(
      `${c.is_enabled ? '✅' : '⛔️'} ${TYPE_ICONS[c.type] || '📢'}${scopeIcon} ${c.title}`,
      `${CALLBACK.ADMIN_CHANNEL_TOGGLE}:${c.id}`,
      { style: c.is_enabled ? 'success' : 'danger' }
    );
    const delBtn = styledButton('🗑', `${CALLBACK.ADMIN_CHANNEL_DEL}:${c.id}`, { style: 'danger' });
    return [toggleBtn, delBtn];
  });
  rows.push([styledButton("Kanal qo'shish", CALLBACK.ADMIN_CHANNEL_ADD, { style: 'success', iconEmojiKey: 'CHANNEL' })]);
  rows.push([styledButton('Admin panelga qaytish', CALLBACK.ADMIN_PANEL, { style: 'primary', iconEmojiKey: 'BACK' })]);
  return Markup.inlineKeyboard(rows);
}

function getBroadcastConfirmKeyboard() {
  return Markup.inlineKeyboard([
    [confirmButton(CALLBACK.ADMIN_BROADCAST_CONFIRM, 'Yuborish')],
    [cancelButton(CALLBACK.ADMIN_BROADCAST_CANCEL)]
  ]);
}

function getFeedbackItemKeyboard(feedbackId) {
  return Markup.inlineKeyboard([
    [
      styledButton('Javob berish', `${CALLBACK.ADMIN_FEEDBACK_REPLY}:${feedbackId}`, { style: 'primary', iconEmojiKey: 'MESSAGES' }),
      styledButton("O'chirish", `${CALLBACK.ADMIN_FEEDBACK_DELETE}:${feedbackId}`, { style: 'danger' })
    ],
    [styledButton("Ro'yxatga qaytish", CALLBACK.ADMIN_FEEDBACK_LIST, { style: 'primary', iconEmojiKey: 'BACK' })]
  ]);
}

function getBackupListKeyboard(backups) {
  const rows = backups.map((b) => [
    styledButton(b.name, `${CALLBACK.ADMIN_BACKUP_RESTORE}:${b.name}`, { style: 'primary' })
  ]);
  rows.push([styledButton('Yangi backup yaratish', CALLBACK.ADMIN_BACKUP_CREATE, { style: 'success' })]);
  rows.push([styledButton('Admin panelga qaytish', CALLBACK.ADMIN_PANEL, { style: 'primary', iconEmojiKey: 'BACK' })]);
  return Markup.inlineKeyboard(rows);
}

module.exports = {
  getAdminRootKeyboard,
  getBackToAdminKeyboard,
  getUploadWizardKeyboard,
  getUploadPreviewKeyboard,
  getChannelsListKeyboard,
  getBroadcastConfirmKeyboard,
  getFeedbackItemKeyboard,
  getBackupListKeyboard
};
