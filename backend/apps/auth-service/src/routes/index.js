const { config } = require('../config');
const { registerAuthRoutes } = require('./auth.routes');
const { registerAdminRoutes } = require('./admin.routes');
const { registerBillingRoutes } = require('./billing.routes');

async function registerRoutes(app, routeOpts = {}) {
  const csrfEnabled =
    typeof routeOpts.csrfEnabled === 'boolean' ? routeOpts.csrfEnabled : config.csrfEnabled;
  await registerAuthRoutes(app, { csrfEnabled });
  await registerAdminRoutes(app);
  await registerBillingRoutes(app);
}

module.exports = { registerRoutes };

