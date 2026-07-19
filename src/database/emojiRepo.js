'use strict';

const { readJson, updateJson } = require('./jsonStore');
const { FILES } = require('./paths');

/**
 * customEmoji.json shape: { [slotKey: string]: string }
 * slotKey matches one of the SLOT_LABELS keys in config/customEmoji.js
 * (e.g. "SEARCH", "HOME", "WARNING"); the value is the numeric custom
 * emoji document ID as a string (e.g. "5370645742228663667").
 *
 * A slot simply absent from this object means "not configured" — every
 * call site treats that as a safe no-op (button/text renders without an
 * icon), so there is no need for placeholder/null entries.
 */

async function getAll() {
  return readJson(FILES.customEmoji);
}

async function getOne(slotKey) {
  const all = await getAll();
  return all[slotKey] || null;
}

async function setOne(slotKey, emojiId) {
  return updateJson(FILES.customEmoji, (map) => {
    map[slotKey] = String(emojiId).trim();
    return map;
  });
}

async function removeOne(slotKey) {
  return updateJson(FILES.customEmoji, (map) => {
    delete map[slotKey];
    return map;
  });
}

async function clearAll() {
  return updateJson(FILES.customEmoji, () => ({}));
}

module.exports = { getAll, getOne, setOne, removeOne, clearAll };
