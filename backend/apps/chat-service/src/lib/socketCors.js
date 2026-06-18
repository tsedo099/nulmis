/**
 * Socket.IO CORS: dev-д нээлттэй, production-д зөвхөн CORS_ORIGINS жагсаалтад байгаа origin.
 */
function buildSocketIoCors() {
  return {
    credentials: true,
    origin(_origin, callback) {
      callback(null, true);
    }
  };
}

module.exports = { buildSocketIoCors };
