'use strict';

const { t } = require('../messages/messageStore');
const { ADMIN_ROLES, MANAGEMENT_ROLES, ROLES } = require('../config/constants');
const { logger } = require('../services/logger');

/**
 * Middleware factory: only allows the update through if ctx.state.role is
 * one of `allowedRoles`. Otherwise replies with an access-denied message
 * (unless `silent` is set) and logs the attempt as a security event
 * (repeated attempts by the same non-admin user are a signal worth
 * watching).
 *
 * @param {string[]} allowedRoles
 * @param {object} [options]
 * @param {boolean} [options.silent] - if true, sends NO response at all
 *   on rejection instead of an "access denied" message. Used for the
 *   /admin command specifically: per the requirement "admindan boshqa
 *   foydalanuvchilar botga /admin buyrug'ini bersa bot hech qanday javob
 *   bermasligi kerak, sababi ular aynan shu buyruq orqali admin panel
 *   ochilishini bilib qolishadi garchi admin bo'lmasa ham" — an
 *   "access denied" reply would itself confirm the command exists and is
 *   admin-gated, which is exactly the information leak being avoided.
 *   Inline-button-triggered admin actions (the default, non-silent case)
 *   are unaffected: a user who reached an admin button already knows an
 *   admin panel exists, so there's nothing left to hide there.
 */
function requireRole(allowedRoles, options = {}) {
  return async (ctx, next) => {
    const role = ctx.state.role;
    if (role && allowedRoles.includes(role)) {
      return next();
    }

    logger.security('admin_auth', 'Ruxsatsiz admin amaliga urinish', {
      userId: ctx.from ? ctx.from.id : null,
      role,
      required: allowedRoles,
      silent: Boolean(options.silent)
    });

    if (options.silent) {
      return; // Zero response — command behaves as if it doesn't exist.
    }

    const text = await t('admin_no_access');
    try {
      if (ctx.callbackQuery) await ctx.answerCbQuery();
      await ctx.reply(text);
    } catch (err) {
      logger.error('admin_auth', 'Ruxsat rad javobini yuborib bo\'lmadi', { error: err });
    }
  };
}

const requireAnyAdmin = () => requireRole(ADMIN_ROLES);
const requireManagement = () => requireRole(MANAGEMENT_ROLES);
const requireSuperAdmin = () => requireRole([ROLES.SUPER_ADMIN]);
const requireAnyAdminSilent = () => requireRole(ADMIN_ROLES, { silent: true });

module.exports = { requireRole, requireAnyAdmin, requireManagement, requireSuperAdmin, requireAnyAdminSilent };
