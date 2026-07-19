'use strict';

const emojiRepo = require('../database/emojiRepo');
const { logger } = require('../services/logger');

/**
 * Admin-managed registry of Telegram Premium custom emoji document IDs.
 *
 * Two independent places in the bot use custom emoji:
 *
 * 1. Inline/reply button icons — `icon_custom_emoji_id` field (Bot API
 *    9.4+, see https://core.telegram.org/bots/api#inlinekeyboardbutton).
 *    Requires the BOT OWNER's account to have an active Telegram Premium
 *    subscription (or the bot to have a Fragment-purchased username) —
 *    this is a Telegram-side requirement, not something fixable in code.
 *    If that requirement isn't met, Telegram silently ignores the field
 *    and shows the button without an icon — it does not error out, so
 *    nothing breaks if these IDs are wrong or premium isn't active.
 *
 * 2. Inline text emoji — the `<tg-emoji emoji-id="...">🔥</tg-emoji>` tag
 *    inside HTML-parsed message text (see messages/templateEngine.js).
 *    Same Premium requirement applies to whoever SENDS the message (the
 *    bot), not the recipient — any user can view custom emoji sent by
 *    others regardless of their own Premium status.
 *
 * SOURCE OF TRUTH: data/customEmoji.json (via database/emojiRepo.js),
 * editable live through Admin panel → "Custom Emoji sozlamalari"
 * (see handlers/admin/emojiManager.js). Every keyboard builder that needs
 * an emoji ID reads it synchronously from the in-memory cache below —
 * repo reads are async, but button-building code throughout the codebase
 * is synchronous, so the cache is populated once at startup
 * (loadEmojiCache, called from bot.js) and kept in sync on every write
 * made through this module's setSlot/removeSlot (which the admin handler
 * uses instead of calling emojiRepo directly).
 */

const SLOT_LABELS = Object.freeze({
  // Bosh menyu tugmalari (keyboards/mainMenu.js)
  HOME: "🏠 Bosh menyu tugmasi",
  SEARCH: "🔍 \"Qidirish\" tugmasi",
  FAVORITES: "⭐️ \"Sevimlilar\" tugmasi",
  NEW_MOVIES: "🆕 \"Yangi kinolar\" tugmasi",
  POPULAR_MOVIES: "🔥 \"Mashhur kinolar\" tugmasi",
  FEEDBACK: "💬 \"Aloqa\" tugmasi",
  HELP: "❓ \"Yordam\" tugmasi",
  MINI_APP: "📱 \"Barcha kinolar\" (Mini App) tugmasi",

  // Umumiy navigatsiya (barcha panellarda)
  BACK: '⬅️ "Orqaga" tugmasi',
  CHECK: '✅ "Tasdiqlash" tugmasi',
  CANCEL: '❌ "Bekor qilish" tugmasi',
  SKIP: "⏭ \"O'tkazib yuborish\" tugmasi",
  WARNING: '⚠️ Ogohlantirish belgisi (matnlarda)',
  ERROR: '‼️ Xatolik belgisi (matnlarda)',
  BLOCK: "🚫 \"Bloklash/O'chirish\" tugmasi",

  // Admin panel bo'limlari (keyboards/adminMenu.js)
  ADMIN: '🛠 "Admin panel" tugmasi',
  MOVIE: "🎬 \"Kino qo'shish\" tugmasi",
  CHANNEL: '📢 "Majburiy kanallar" tugmasi',
  STATS: '📊 "Statistika" tugmasi',
  SETTINGS: '⚙️ "Sozlamalar" tugmasi',
  BROADCAST: '📣 "Broadcast" tugmasi',
  USERS: '👥 "Administratorlar" tugmasi',
  MESSAGES: '✉️ "Xabarlar tahriri" tugmasi',
  GENRES: '🎭 "Janrlar" bo\'limi (Mini App)',
  PROFILE: '👤 "Profil" bo\'limi (Mini App)',

  // Kino kartasi tugmalari (keyboards/movieKeyboards.js)
  FILM: '🎥 "Kinoni yuborish" tugmasi',
  STAR: "🌟 TOP-10 ro'yxatidagi raqam belgisi",
  PLAY: "▶️ \"Tomosha qilish\" tugmasi",
  SHARE: '📤 "Ulashish" tugmasi'
});

// In-memory mirror of data/customEmoji.json — see the module docstring
// above for why this exists alongside the async repo.
let cache = {};

async function loadEmojiCache() {
  try {
    cache = await emojiRepo.getAll();
  } catch (err) {
    logger.warn('custom_emoji', "Emoji keshini yuklab bo'lmadi, bo'sh holatda davom etilmoqda.", { error: err.message });
    cache = {};
  }
}

/**
 * Synchronous lookup used by every keyboard builder. Returns null (never
 * throws) for an unconfigured slot or an unknown key, which every call
 * site already treats as "render without an icon".
 */
function getSlot(key) {
  return cache[key] || null;
}

async function setSlot(key, emojiId) {
  if (!SLOT_LABELS[key]) {
    throw new Error(`Noma'lum emoji slot: ${key}`);
  }
  await emojiRepo.setOne(key, emojiId);
  cache[key] = String(emojiId).trim();
}

async function removeSlot(key) {
  await emojiRepo.removeOne(key);
  delete cache[key];
}

async function clearAllSlots() {
  await emojiRepo.clearAll();
  cache = {};
}

function getAllSlotsWithStatus() {
  return Object.keys(SLOT_LABELS).map((key) => ({
    key,
    label: SLOT_LABELS[key],
    emojiId: cache[key] || null
  }));
}

// Backward-compatible EMOJI proxy: existing call sites (commonButtons.js
// etc.) read `EMOJI.SEARCH` etc. exactly like before — this Proxy just
// redirects that property access to the live cache instead of a frozen
// object, so no other file needs to change.
const EMOJI = new Proxy({}, {
  get(_target, prop) {
    return getSlot(prop);
  }
});

module.exports = {
  EMOJI,
  SLOT_LABELS,
  loadEmojiCache,
  getSlot,
  setSlot,
  removeSlot,
  clearAllSlots,
  getAllSlotsWithStatus
};
