'use strict';

const { Markup } = require('telegraf');

/**
 * Builds a generic paginated list keyboard: one button per item (using
 * `labelFn` to render its text and `dataFn` for its callback data), plus
 * a Prev/Next navigation row when there is more than one page.
 *
 * `pageCallbackPrefix` receives the target page number appended as
 * `${prefix}:${page}` for the Prev/Next buttons.
 */
function getPaginatedKeyboard({ items, page, pageSize, labelFn, dataFn, pageCallbackPrefix, extraRows = [] }) {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const start = (safePage - 1) * pageSize;
  const pageItems = items.slice(start, start + pageSize);

  const rows = pageItems.map((item) => [
    Markup.button.callback(labelFn(item), dataFn(item))
  ]);

  const navRow = [];
  if (safePage > 1) {
    const prevBtn = Markup.button.callback('⬅️', `${pageCallbackPrefix}:${safePage - 1}`);
    prevBtn.style = 'primary';
    navRow.push(prevBtn);
  }
  if (totalPages > 1) {
    navRow.push(Markup.button.callback(`${safePage}/${totalPages}`, 'noop:page'));
  }
  if (safePage < totalPages) {
    const nextBtn = Markup.button.callback('➡️', `${pageCallbackPrefix}:${safePage + 1}`);
    nextBtn.style = 'primary';
    navRow.push(nextBtn);
  }
  if (navRow.length > 0) rows.push(navRow);

  for (const row of extraRows) rows.push(row);

  return { keyboard: Markup.inlineKeyboard(rows), totalPages, safePage, pageItems };
}

const { CALLBACK } = require('../config/constants');
const { styledButton, chunkButtons } = require('./commonButtons');

/**
 * Builds the "ranked list + 1-10 number grid" UI style (matching the
 * screenshot the administrator shared for Popular/New movies), now
 * reused for Favorites and Search results too. Automatically paginates
 * into pages of 10 when there are more items, with Prev/Next buttons
 * below the number grid — exactly like the existing Popular/New Movies
 * screens, but generalized so any ranked movie list can use it.
 *
 * @param {object} opts
 * @param {Array}  opts.items - full (unpaginated) list of movies for this screen
 * @param {number} opts.page - 1-indexed current page
 * @param {(movie:object, indexOnPage:number) => string} opts.lineFn -
 *   renders one line of the ranked list (the "N. Name | extra info" part,
 *   WITHOUT the leading "N." — that's added automatically so numbering
 *   always matches the number-grid buttons below it)
 * @param {string} opts.pageCallbackPrefix - callback data prefix for
 *   Prev/Next buttons; receives ":<page>" appended
 * @param {string} [opts.header] - text shown above the ranked list
 * @param {Array}  [opts.extraRows] - additional button rows appended
 *   after the number grid (e.g. a "Bosh menyu" button)
 */
function buildRankedListWithNumberGrid({ items, page, lineFn, pageCallbackPrefix, header, extraRows = [] }) {
  const PAGE_SIZE = 10;
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const start = (safePage - 1) * PAGE_SIZE;
  const pageItems = items.slice(start, start + PAGE_SIZE);

  const listLines = pageItems.map((item, i) => `<b>${start + i + 1}.</b> ${lineFn(item, i)}`);
  const text = (header ? `${header}\n\n` : '') + listLines.join('\n');

  const numberButtons = pageItems.map((item, i) => {
    const btn = Markup.button.callback(String(start + i + 1), `${CALLBACK.MOVIE_VIEW}:${item.code}`);
    btn.style = i % 2 === 0 ? 'primary' : 'success';
    return btn;
  });
  const rows = chunkButtons(numberButtons, 5);

  const navRow = [];
  if (safePage > 1) {
    navRow.push(styledButton('Oldingi', `${pageCallbackPrefix}:${safePage - 1}`, { style: 'primary' }));
  }
  if (totalPages > 1) {
    navRow.push(Markup.button.callback(`${safePage}/${totalPages}`, 'noop:page'));
  }
  if (safePage < totalPages) {
    navRow.push(styledButton('Keyingi', `${pageCallbackPrefix}:${safePage + 1}`, { style: 'primary' }));
  }
  if (navRow.length > 0) rows.push(navRow);

  for (const row of extraRows) rows.push(row);

  return { text, keyboard: Markup.inlineKeyboard(rows), totalPages, safePage };
}

module.exports = { getPaginatedKeyboard, buildRankedListWithNumberGrid };
