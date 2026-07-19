'use strict';

const { Markup } = require('telegraf');
const moviesRepo = require('../../database/moviesRepo');
const { t } = require('../../messages/messageStore');
const { escapeHtmlValue: escapeHtml } = require('../../messages/templateEngine');
const { chunkButtons, styledButton } = require('../../keyboards/commonButtons');
const { orDash } = require('../../utils/formatters');
const { CALLBACK } = require('../../config/constants');
const { safeHandler } = require('../../utils/asyncWrapper');
const { replyT } = require('../../utils/replyHelpers');

/**
 * Same ranked-list + number-grid style as handlePopularMovies (per the
 * screenshot's UI pattern), but sourced from getNewest() which now
 * auto-expires movies out of this list 3 days after upload (see
 * moviesRepo.NEW_MOVIE_WINDOW_MS) — both the chat and Mini App agree on
 * this window.
 */
async function handleNewMovies(ctx) {
  const movies = await moviesRepo.getNewest(10);

  if (movies.length === 0) {
    return replyT(ctx, 'new_movies_empty');
  }

  const listLines = movies.map((m, i) => {
    const daysAgo = Math.floor((Date.now() - new Date(m.uploaded_at).getTime()) / (24 * 60 * 60 * 1000));
    const ageLabel = daysAgo <= 0 ? 'bugun' : `${daysAgo} kun oldin`;
    return `<b>${i + 1}.</b> ${escapeHtml(m.name)} (${orDash(m.year)}) | 🕒 ${ageLabel}`;
  });
  const text = `🆕 <b>So'nggi ${movies.length} ta yangi qo'shilgan kino</b>\n\n${listLines.join('\n')}`;

  const numberButtons = movies.map((m, i) => {
    const btn = Markup.button.callback(String(i + 1), `${CALLBACK.MOVIE_VIEW}:${m.code}`);
    btn.style = i % 2 === 0 ? 'primary' : 'success';
    return btn;
  });
  const rows = chunkButtons(numberButtons, 5);
  rows.push([styledButton('Bosh menyu', CALLBACK.MAIN_MENU, { style: 'danger', iconEmojiKey: 'HOME' })]);

  await ctx.reply(text, { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
}

/**
 * Renders the TOP-10 most-viewed movies as a single ranked list (per the
 * screenshot the admin shared: "1. Name | 👁 count" for each entry), with
 * a 1-10 number grid underneath (5 columns × 2 rows) — tapping a number
 * opens that exact ranked movie, matching the reference UI precisely.
 * Every number button is colour-coded (Bot API 9.4+ `style`) so the grid
 * has the same visual weight as the reference screenshot's colored keys.
 */
async function handlePopularMovies(ctx) {
  const movies = await moviesRepo.getPopular(10);

  if (movies.length === 0 || movies.every((m) => !m.views)) {
    return replyT(ctx, 'popular_movies_empty');
  }

  const listLines = movies.map((m, i) =>
    `<b>${i + 1}.</b> ${escapeHtml(m.name)} | 👁 ${m.views || 0} ta`
  );
  const text = `📊 <b>Eng ko'p ko'rilgan filmlar top ${movies.length} taligi</b>\n\n${listLines.join('\n')}`;

  const numberButtons = movies.map((m, i) => {
    const btn = Markup.button.callback(String(i + 1), `${CALLBACK.MOVIE_VIEW}:${m.code}`);
    btn.style = i % 2 === 0 ? 'primary' : 'success';
    return btn;
  });
  const rows = chunkButtons(numberButtons, 5);
  rows.push([styledButton('Bosh menyu', CALLBACK.MAIN_MENU, { style: 'danger', iconEmojiKey: 'HOME' })]);

  await ctx.reply(text, { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
}

async function handleHelp(ctx) {
  await ctx.reply(await t('help_text'), { parse_mode: 'HTML' });
}

module.exports = {
  handleNewMovies: safeHandler('new_movies', handleNewMovies),
  handlePopularMovies: safeHandler('popular_movies', handlePopularMovies),
  handleHelp: safeHandler('help', handleHelp)
};
