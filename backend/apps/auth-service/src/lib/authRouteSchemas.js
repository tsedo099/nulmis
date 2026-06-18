const healthResponse = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    service: { type: 'string' },
    uptimeSec: { type: 'integer' }
  }
};

const readyResponse = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    redis: { type: 'boolean' }
  }
};

module.exports = {
  healthGet: {
    tags: ['system'],
    summary: 'Health',
    response: { 200: healthResponse }
  },
  readyGet: {
    tags: ['system'],
    summary: 'Readiness (DB + optional Redis)',
    response: {
      200: readyResponse,
      503: { type: 'object', properties: { ok: { type: 'boolean' } } }
    }
  },
  csrfGet: {
    tags: ['auth'],
    summary: 'CSRF token (cookie + JSON)',
    description:
      'Cookie-based SPA clients should send X-CSRF-Token for mutating requests so it matches the csrf_token cookie.',
    response: {
      200: {
        type: 'object',
        required: ['csrfToken'],
        properties: { csrfToken: { type: 'string', minLength: 16 } }
      }
    }
  },
  registerPost: {
    tags: ['auth'],
    summary: 'Register',
    description:
      'Password strength rules are enforced in the handler. This schema keeps the transport validation simple so user-friendly errors can be returned.',
    body: {
      type: 'object',
      required: ['username', 'email', 'password'],
      properties: {
        username: { type: 'string', minLength: 1, maxLength: 32 },
        email: { type: 'string', minLength: 3, maxLength: 254 },
        password: { type: 'string', minLength: 1, maxLength: 128 }
      }
    }
  },
  loginPost: {
    tags: ['auth'],
    summary: 'Login',
    body: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email' },
        password: { type: 'string', minLength: 1 }
      }
    }
  },
  refreshPost: {
    tags: ['auth'],
    summary: 'Refresh access token',
    description:
      'Primary flow uses the HttpOnly refresh_token cookie. A refreshToken body field is accepted for script or API clients.',
    body: {
      type: 'object',
      properties: { refreshToken: { type: 'string', minLength: 10 } }
    }
  },
  logoutPost: {
    tags: ['auth'],
    summary: 'Logout',
    description: 'Clears HttpOnly cookies. A refreshToken body field is optional for script or API clients.',
    body: {
      type: 'object',
      properties: { refreshToken: { type: 'string', minLength: 10 } }
    }
  },
  meGet: {
    tags: ['auth'],
    summary: 'Current user',
    security: [{ bearerAuth: [] }]
  },
  permissionsGet: {
    tags: ['auth'],
    summary: 'Permission list',
    security: [{ bearerAuth: [] }]
  },
  forgotPasswordPost: {
    tags: ['auth'],
    summary: 'Request password reset',
    body: {
      type: 'object',
      required: ['email'],
      properties: { email: { type: 'string', format: 'email' } }
    }
  },
  resetPasswordPost: {
    tags: ['auth'],
    summary: 'Set a new password',
    body: {
      type: 'object',
      required: ['token', 'newPassword'],
      properties: {
        token: { type: 'string', minLength: 32 },
        newPassword: { type: 'string', minLength: 8, maxLength: 128 }
      }
    }
  },
  profileImagePost: {
    tags: ['auth'],
    summary: 'Upload profile image (multipart)',
    consumes: ['multipart/form-data'],
    security: [{ bearerAuth: [] }]
  },
  adminAuditLogsGet: {
    tags: ['admin'],
    summary: 'Audit log list (ADMIN_EMAIL)',
    security: [{ bearerAuth: [] }],
    querystring: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        cursor: { type: 'string' },
        action: { type: 'string' },
        actorUserId: { type: 'string', format: 'uuid' },
        subject: { type: 'string' },
        subjectId: { type: 'string' }
      }
    }
  },
  adminPasswordResetCleanupPost: {
    tags: ['admin'],
    summary: 'Cleanup password reset records',
    security: [{ bearerAuth: [] }]
  }
};
