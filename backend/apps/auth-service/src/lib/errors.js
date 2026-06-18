function errorBody({ request, code, message, details }) {
  return {
    code,
    message,
    details: details ?? null,
    requestId: request?.id ?? null
  };
}

module.exports = { errorBody };

