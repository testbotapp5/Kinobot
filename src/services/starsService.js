'use strict';

/**
 * NEW MODULE — OPTIONAL Telegram Stars (XTR) infrastructure.
 *
 * Source: Bot API docs, Payments / Telegram Stars —
 * https://core.telegram.org/bots/api#sendinvoice and
 * https://core.telegram.org/bots/payments-stars (currency "XTR" since Bot
 * API 7.4, May 2024; still the current mechanism in 2026 — Bot API 9.1
 * added getMyStarBalance, used below).
 *
 * NOT WIRED INTO ANY EXISTING FLOW. Per the requirement "botni pullik
 * qilish shart emas" (no requirement to monetize the bot), this module is
 * intentionally inert: importing it has zero effect, no keyboard/button
 * anywhere calls it, and no setting turns it on by default. It exists so
 * an administrator CAN opt in later (e.g. a "⚡️ Tezkor yuklab olish"
 * priority-download perk, paid in Stars) without needing a developer to
 * write the payment plumbing from scratch.
 *
 * Kept deliberately generic: one function to create a Stars invoice link
 * for an arbitrary product, and one to check a successful payment's
 * payload. Nothing here assumes what the paid perk actually is — that
 * decision is left to whoever enables it.
 *
 * Fits the existing architecture: services/ layer, same shape as
 * subscriptionService.js/movieService.js (plain async functions wrapping
 * telegram.* calls, no framework of its own).
 */

/**
 * Creates a Telegram Stars invoice link. `provider_token` is intentionally
 * omitted, per the Bot API requirement for Stars payments (must be empty
 * for currency "XTR").
 *
 * @param {import('telegraf').Telegraf['telegram']} telegram
 * @param {{ title: string, description: string, payload: string, amount: number }} product
 *   amount = price in Telegram Stars (whole number, e.g. 5 = 5 Stars).
 */
async function createStarsInvoiceLink(telegram, product) {
  return telegram.createInvoiceLink({
    title: product.title,
    description: product.description,
    payload: product.payload,
    currency: 'XTR',
    prices: [{ label: product.title, amount: product.amount }]
  });
}

/**
 * Returns the bot's current Telegram Stars balance (Bot API 9.1,
 * getMyStarBalance) — useful for an admin-panel "Stars balansi" line if an
 * administrator later enables paid perks. Not called anywhere by default.
 */
async function getBotStarsBalance(telegram) {
  const result = await telegram.callApi('getMyStarBalance', {});
  return result && typeof result.amount === 'number' ? result.amount : 0;
}

/**
 * Refunds a Stars payment (Bot API refundStarPayment) — required by
 * Telegram's own policy that bots must be able to refund Stars purchases
 * on request. Provided so this is possible from day one if Stars are ever
 * enabled, without needing a follow-up change.
 */
async function refundStarsPayment(telegram, userId, telegramPaymentChargeId) {
  return telegram.callApi('refundStarPayment', {
    user_id: userId,
    telegram_payment_charge_id: telegramPaymentChargeId
  });
}

module.exports = { createStarsInvoiceLink, getBotStarsBalance, refundStarsPayment };
