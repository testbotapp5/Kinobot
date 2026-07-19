'use strict';

const moviesRepo = require('../../database/moviesRepo');
const usersRepo = require('../../database/usersRepo');
const movieService = require('../../services/movieService');
const { t } = require('../../messages/messageStore');
const { buildRankedListWithNumberGrid } = require('../../keyboards/paginationKeyboard');
const { styledButton } = require('../../keyboards/commonButtons');
const { escapeHtmlValue: escapeHtml } = require('../../messages/templateEngine');
const { orDash } = require('../../utils/formatters');
const { CALLBACK } = require('../../config/constants');
const { safeHandler } = require('../../utils/asyncWrapper');
const { replyT, replaceScreen } = require('../../utils/replyHelpers');
const { sendMovieCard } = require('./movieView');

/**
 * Sends search results in the same ranked-list + 1-10 number grid style
 * as Popular/New Movies (per the administrator's reference screenshot),
 * automatically paginated. If there's exactly one result, skips the list
 * entirely and shows the movie card directly — a single-code search
 * shouldn't force the user through an extra tap.
 */
async function presentSearchResults(ctx, query, page = 1) {
  const results = await moviesRepo.search(query);

  await movieService.registerSearch();
  await usersRepo.incrementSearchCount(ctx.from.id);

  if (results.length === 0) {
    return replyT(ctx, 'search_no_results', { query });
  }

  if (results.length === 1) {
    return sendMovieCard(ctx, results[0]);
  }

  ctx.session.lastSearchQuery = query;

  const header = await t('search_results_header', { query, count: results.length });
  const { text, keyboard } = buildRankedListWithNumberGrid({
    items: results,
    page,
    header,
    lineFn: (m) => `${escapeHtml(m.name)} (${orDash(m.year)})`,
    pageCallbackPrefix: CALLBACK.SEARCH_PAGE,
    extraRows: [[styledButton('Bosh menyu', CALLBACK.MAIN_MENU, { style: 'danger', iconEmojiKey: 'HOME' })]]
  });

  await ctx.reply(text, { parse_mode: 'HTML', ...keyboard });
}

async function handleSearchText(ctx) {
  const query = ctx.message.text.trim();
  if (!query) return;
  await presentSearchResults(ctx, query, 1);
}

async function handleSearchPage(ctx) {
  const page = parseInt(ctx.callbackQuery.data.split(':')[2], 10) || 1;
  const query = ctx.session.lastSearchQuery;

  await ctx.answerCbQuery();

  if (!query) {
    return replyT(ctx, 'search_prompt');
  }

  const results = await moviesRepo.search(query);
  const header = await t('search_results_header', { query, count: results.length });
  const { text, keyboard } = buildRankedListWithNumberGrid({
    items: results,
    page,
    header,
    lineFn: (m) => `${escapeHtml(m.name)} (${orDash(m.year)})`,
    pageCallbackPrefix: CALLBACK.SEARCH_PAGE,
    extraRows: [[styledButton('Bosh menyu', CALLBACK.MAIN_MENU, { style: 'danger', iconEmojiKey: 'HOME' })]]
  });

  await replaceScreen(ctx, text, keyboard);
}

async function handleSearchPrompt(ctx) {
  await replyT(ctx, 'search_prompt');
}

module.exports = {
  presentSearchResults,
  handleSearchText: safeHandler('search', handleSearchText),
  handleSearchPage: safeHandler('search', handleSearchPage),
  handleSearchPrompt: safeHandler('search', handleSearchPrompt)
};
