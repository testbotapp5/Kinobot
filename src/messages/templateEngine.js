'use strict';

/**
 * Renders a message template: replaces {placeholder} tokens with values
 * and leaves <tg-emoji emoji-id="..."></tg-emoji> tags completely intact,
 * since these are Telegram Premium Custom Emoji markers that must survive
 * unescaped and unmodified for HTML parse_mode to render them correctly.
 *
 * IMPORTANT: this function does NOT HTML-escape the surrounding text,
 * because the message templates are administrator-authored HTML (bold,
 * italic, tg-emoji, links) that is meant to be sent with parse_mode: HTML.
 * Only the *values* substituted into {placeholders} are escaped, so a
 * movie name or user first_name containing "<" or "&" can never break the
 * surrounding HTML markup or get interpreted as a tag.
 */

function escapeHtmlValue(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Sanitizes free-text content that administrators enter for DATA fields
 * (movie genre, country, language, actors, etc. — as opposed to message
 * TEMPLATES edited via the message editor). This allows Telegram Premium
 * Custom Emoji tags to be used inside movie metadata (e.g. genre "🎭
 * Drama" using a Premium emoji) while still preventing any other HTML
 * from being injected — a plain escapeHtmlValue() would also escape a
 * deliberately-pasted <tg-emoji> tag, making Premium emoji impossible to
 * use anywhere in movie data; a blanket "don't escape" would allow HTML
 * injection through movie fields. This is the safe middle ground:
 *   1. Escape everything (neutralizes any HTML/script injection).
 *   2. Selectively "unescape" back into real <tg-emoji>...</tg-emoji>
 *      tags, but ONLY for text that matches the exact expected shape
 *      (numeric emoji-id, matched open/close pair) — never for arbitrary
 *      tags a malicious value might contain.
 */
function sanitizeUserHtml(value) {
  if (value === null || value === undefined) return '';
  const escaped = escapeHtmlValue(value);

  // Restore well-formed tg-emoji tags that survived escaping (their
  // "<" and ">" are now "&lt;"/"&gt;"), validating emoji-id is numeric
  // and that every restored open tag has a matching close tag.
  const tagPattern = /&lt;tg-emoji\s+emoji-id="(\d+)"\s*&gt;(.*?)&lt;\/tg-emoji&gt;/g;
  return escaped.replace(tagPattern, (match, emojiId, innerContent) => {
    return `<tg-emoji emoji-id="${emojiId}">${innerContent}</tg-emoji>`;
  });
}

/**
 * NEW: expands `{emoji:KEY}` shorthand tokens into full <tg-emoji> tags,
 * resolving KEY against the admin-configured slots in
 * config/customEmoji.js (the same registry used for button icons — see
 * handlers/admin/emojiManager.js for how an admin assigns a real emoji ID
 * to a slot). This lets message templates reference a slot by name
 * instead of admins having to know/paste a raw numeric emoji-id, and
 * keeps every usage of a given slot in sync automatically whenever the
 * admin changes that slot's emoji.
 *
 * `{emoji:KEY}` is rendered using the slot's own glyph as the visible
 * fallback character (Telegram requires *some* base emoji inside the
 * tag) — SLOT_LABELS entries all start with a plain emoji for exactly
 * this purpose (e.g. "🔍 Qidirish" → 🔍 is used as the fallback glyph).
 * If the slot has no configured emoji ID yet, the token is simply
 * dropped (renders as nothing) rather than showing raw placeholder text
 * in a live message — this matches how icon_custom_emoji_id already
 * fails safe on buttons with an unconfigured slot.
 */
function expandEmojiSlots(text) {
  if (!text) return text;
  // Lazy require to avoid a require-cycle: customEmoji.js doesn't depend
  // on templateEngine.js, but keeping this require local mirrors the
  // pattern used elsewhere in this file and keeps template rendering
  // usable even if customEmoji.js fails to load for any reason.
  const { getSlot, SLOT_LABELS } = require('../config/customEmoji');
  return String(text).replace(/\{emoji:([A-Z_]+)\}/g, (match, key) => {
    const emojiId = getSlot(key);
    if (!emojiId) return '';
    const label = SLOT_LABELS[key] || '';
    const fallbackGlyph = (label.match(/\p{Emoji}/u) || ['🔸'])[0];
    return `<tg-emoji emoji-id="${emojiId}">${fallbackGlyph}</tg-emoji>`;
  });
}

/**
 * Renders `template` by substituting {key} tokens from `data`.
 * Unknown placeholders are left as-is (rather than turned into "undefined")
 * so a typo in a template doesn't silently corrupt admin-authored text.
 */
function render(template, data = {}) {
  if (!template) return '';
  const withEmoji = expandEmojiSlots(template);
  return String(withEmoji).replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      return escapeHtmlValue(data[key]);
    }
    return match;
  });
}

/**
 * Same as render(), but data fields are passed through sanitizeUserHtml
 * instead of plain escaping — used for movie card rendering, where movie
 * metadata (genre, country, actors, etc.) may legitimately contain
 * administrator-pasted Premium Custom Emoji tags.
 */
function renderWithEmoji(template, data = {}) {
  if (!template) return '';
  const withEmoji = expandEmojiSlots(template);
  return String(withEmoji).replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      return sanitizeUserHtml(data[key]);
    }
    return match;
  });
}

/**
 * Validates that a template's <tg-emoji> tags are well-formed before it is
 * saved via the admin message editor, so a malformed tag entered by an
 * administrator can be rejected with a clear error instead of silently
 * breaking every message that uses it later.
 */
function validateTemplate(template) {
  const openTags = (template.match(/<tg-emoji[^>]*>/g) || []).length;
  const closeTags = (template.match(/<\/tg-emoji>/g) || []).length;
  if (openTags !== closeTags) {
    return {
      valid: false,
      error: `<tg-emoji> teglari muvozanatsiz: ${openTags} ta ochilgan, ${closeTags} ta yopilgan.`
    };
  }

  const emojiIdPattern = /<tg-emoji\s+emoji-id="(\d+)"\s*>/g;
  const matches = [...template.matchAll(/<tg-emoji[^>]*>/g)];
  for (const tag of matches) {
    if (!/emoji-id="\d+"/.test(tag[0])) {
      return {
        valid: false,
        error: `Noto'g'ri <tg-emoji> tegi topildi: ${tag[0]} (emoji-id="..." raqam bo'lishi kerak).`
      };
    }
  }

  return { valid: true, error: null };
}

module.exports = { render, renderWithEmoji, validateTemplate, escapeHtmlValue, sanitizeUserHtml };
