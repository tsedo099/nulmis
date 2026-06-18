const { z } = require('zod');

const { config } = require('../config');
const { getAuthHeaderToken, requireUserId } = require('../lib/auth');
const { verifyAccessToken } = require('../lib/jwt');
const { prisma } = require('../lib/prisma');
const { createChatCompletion, requireNvidiaApiKey } = require('../lib/nvidiaAi');
const { runSemanticSearch } = require('../lib/semanticSearch');
const { errorBody } = require('../lib/errors');

const FREE_AI_CHAT_LIMIT = 3;
const AI_CHAT_WINDOW_MS = 24 * 60 * 60 * 1000;

const historyItemSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4000)
});

const chatBodySchema = z.object({
  message: z.string().min(1).max(4000),
  session_id: z.string().optional(),
  history_limit: z.coerce.number().int().min(1).max(20).optional(),
  history: z.array(historyItemSchema).max(20).optional()
});

const searchBodySchema = z.object({
  query: z.string().min(1).max(4000),
  top_k: z.coerce.number().int().min(1).max(10).optional()
});

const aiResultItemSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    kind: { type: 'string', enum: ['message', 'user'] },
    title: { type: 'string' },
    subtitle: { type: 'string' },
    content_snippet: { type: 'string' },
    normalized_text: { type: 'string' },
    score: { type: 'number' }
  }
};

const semanticSearchResponseSchema = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['nvidia_semantic_search'] },
    description: { type: 'string' },
    query: { type: 'string' },
    total_candidates: { type: 'integer' },
    results: { type: 'array', items: aiResultItemSchema }
  }
};

const apiErrorSchema = {
  type: 'object',
  properties: {
    code: { type: 'string' },
    message: { type: 'string' },
    details: { nullable: true },
    requestId: { type: 'string', nullable: true }
  }
};

function buildChatMessages({ message, history = [], historyLimit = 8 }) {
  const normalizedHistory = history
    .map((item) => ({
      role: item.role,
      content: item.content.trim()
    }))
    .filter((item) => item.content)
    .slice(-historyLimit);

  return [
    {
      role: 'system',
      content:
        'You are a helpful AI assistant for a Mongolian social chat app. Reply mostly in Mongolian unless the user clearly asks for another language. Be concise, practical, and friendly.'
    },
    ...normalizedHistory,
    { role: 'user', content: message }
  ];
}

function buildAiQuotaPayload({
  isUnlimited = false,
  used = 0,
  limit = FREE_AI_CHAT_LIMIT,
  windowStartedAt = null,
  resetAt = null,
}) {
  return {
    isUnlimited,
    limit: isUnlimited ? null : limit,
    used: isUnlimited ? null : used,
    remaining: isUnlimited ? null : Math.max(limit - used, 0),
    windowStartedAt,
    resetAt,
  };
}

async function consumeAiChatQuota(userId) {
  const subscription = await prisma.subscription.findUnique({
    where: { userId },
    select: { status: true, expiresAt: true },
  });

  const hasActiveSubscription =
    subscription?.status === 'active' &&
    (!subscription.expiresAt || subscription.expiresAt.getTime() > Date.now());

  if (hasActiveSubscription) {
    return {
      allowed: true,
      quota: buildAiQuotaPayload({ isUnlimited: true }),
    };
  }

  const now = new Date();
  const usage = await prisma.aiChatUsage.findUnique({ where: { userId } });
  const windowExpired =
    !usage?.windowStartedAt || now.getTime() - usage.windowStartedAt.getTime() >= AI_CHAT_WINDOW_MS;

  let nextUsage;
  if (!usage || windowExpired) {
    nextUsage = await prisma.aiChatUsage.upsert({
      where: { userId },
      update: {
        windowStartedAt: now,
        usedCount: 1,
      },
      create: {
        userId,
        windowStartedAt: now,
        usedCount: 1,
      },
    });

    return {
      allowed: true,
      quota: buildAiQuotaPayload({
        used: nextUsage.usedCount,
        windowStartedAt: nextUsage.windowStartedAt?.toISOString() || null,
        resetAt: nextUsage.windowStartedAt
          ? new Date(nextUsage.windowStartedAt.getTime() + AI_CHAT_WINDOW_MS).toISOString()
          : null,
      }),
    };
  }

  if (usage.usedCount >= FREE_AI_CHAT_LIMIT) {
    return {
      allowed: false,
      quota: buildAiQuotaPayload({
        used: usage.usedCount,
        windowStartedAt: usage.windowStartedAt?.toISOString() || null,
        resetAt: usage.windowStartedAt
          ? new Date(usage.windowStartedAt.getTime() + AI_CHAT_WINDOW_MS).toISOString()
          : null,
      }),
    };
  }

  nextUsage = await prisma.aiChatUsage.update({
    where: { userId },
    data: { usedCount: { increment: 1 } },
  });

  return {
    allowed: true,
    quota: buildAiQuotaPayload({
      used: nextUsage.usedCount,
      windowStartedAt: nextUsage.windowStartedAt?.toISOString() || null,
      resetAt: nextUsage.windowStartedAt
        ? new Date(nextUsage.windowStartedAt.getTime() + AI_CHAT_WINDOW_MS).toISOString()
        : null,
    }),
  };
}

async function registerAiRoutes(app) {
  await app.register(
    async (scope) => {
      if (config.aiRequireAuth) {
        scope.addHook('preHandler', async (request, reply) => {
          const token = getAuthHeaderToken(request);
          if (!token) {
            return reply.status(401).send(
              errorBody({
                request,
                code: 'UNAUTHORIZED',
                message:
                  'AI endpoints require a valid access token (HttpOnly access_token cookie or Authorization: Bearer) when AI_REQUIRE_AUTH is enabled'
              })
            );
          }
          try {
            verifyAccessToken(token);
          } catch {
            return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
          }
        });
      }

      scope.post(
        '/chat',
        {
          schema: {
            tags: ['ai'],
            summary: 'NVIDIA Chat Bot',
            description: 'NVIDIA Inference API chat completion endpoint for the in-app chat bot.',
            body: {
              type: 'object',
              required: ['message'],
              properties: {
                message: { type: 'string', maxLength: 4000 },
                session_id: { type: 'string' },
                history_limit: { type: 'integer', minimum: 1, maximum: 20 },
                history: {
                  type: 'array',
                  items: {
                    type: 'object',
                    required: ['role', 'content'],
                    properties: {
                      role: { type: 'string', enum: ['user', 'assistant'] },
                      content: { type: 'string', maxLength: 4000 }
                    }
                  }
                }
              }
            },
            response: {
              200: {
                type: 'object',
                properties: { answer: { type: 'string' } }
              },
              401: apiErrorSchema,
              502: apiErrorSchema,
              503: apiErrorSchema
            }
          }
        },
        async (request, reply) => {
          let userId;
          try {
            userId = await requireUserId(app, request);
          } catch {
            return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
          }

          if (!config.NVIDIA_CHAT_API_KEY && !config.NVIDIA_API_KEY) {
            return reply.status(503).send(
              errorBody({
                request,
                code: 'AI_NOT_CONFIGURED',
                message: 'Set NVIDIA_CHAT_API_KEY in backend/.env'
              })
            );
          }

          const body = chatBodySchema.parse(request.body);
          try {
            const quotaCheck = await consumeAiChatQuota(userId);
            if (!quotaCheck.allowed) {
              return reply.status(429).send(
                errorBody({
                  request,
                  code: 'AI_CHAT_LIMIT_REACHED',
                  message:
                    'Free AI chat limit reached. You can ask up to 3 questions per 24 hours from your first question.',
                  details: quotaCheck.quota,
                })
              );
            }

            requireNvidiaApiKey('chat');
            const answer = await createChatCompletion({
              messages: buildChatMessages({
                message: body.message,
                history: body.history || [],
                historyLimit: body.history_limit ?? 8
              })
            });
            return reply.send({ answer, quota: quotaCheck.quota });
          } catch (err) {
            request.log.error({ err }, 'NVIDIA chat request failed');
            return reply
              .status(502)
              .send(errorBody({ request, code: 'AI_UPSTREAM_ERROR', message: 'AI upstream request failed' }));
          }
        }
      );

      const runSearch = async (request, reply) => {
        if (!config.NVIDIA_EMBED_API_KEY && !config.NVIDIA_API_KEY) {
          return reply.status(503).send(
            errorBody({
              request,
              code: 'AI_NOT_CONFIGURED',
              message: 'Set NVIDIA_EMBED_API_KEY in backend/.env'
            })
          );
        }

        let userId;
        try {
          userId = await requireUserId(app, request);
        } catch {
          return reply.status(401).send(errorBody({ request, code: 'UNAUTHORIZED', message: 'Unauthorized' }));
        }

        const body = searchBodySchema.parse(request.body);
        try {
          requireNvidiaApiKey('embed');
          const payload = await runSemanticSearch({
            userId,
            query: body.query,
            topK: body.top_k ?? 8
          });
          return reply.send(payload);
        } catch (err) {
          request.log.error({ err }, 'NVIDIA semantic search failed');
          return reply
            .status(502)
            .send(errorBody({ request, code: 'AI_UPSTREAM_ERROR', message: 'AI upstream request failed' }));
        }
      };

      scope.post(
        '/llm-query',
        {
          schema: {
            tags: ['ai'],
            summary: 'AI semantic search alias',
            description:
              'Alias of POST /ai/search. Uses NVIDIA embeddings to rank messages and users semantically.',
            body: {
              type: 'object',
              required: ['query'],
              properties: {
                query: { type: 'string', maxLength: 4000 },
                top_k: { type: 'integer', minimum: 1, maximum: 10 }
              }
            },
            response: {
              200: semanticSearchResponseSchema,
              401: apiErrorSchema,
              502: apiErrorSchema,
              503: apiErrorSchema
            }
          }
        },
        runSearch
      );

      scope.post(
        '/search',
        {
          schema: {
            tags: ['ai'],
            summary: 'NVIDIA semantic search',
            description: 'Semantic search across accessible chat messages and users using NVIDIA embeddings.',
            body: {
              type: 'object',
              required: ['query'],
              properties: {
                query: { type: 'string', maxLength: 4000 },
                top_k: { type: 'integer', minimum: 1, maximum: 10 }
              }
            },
            response: {
              200: semanticSearchResponseSchema,
              401: apiErrorSchema,
              502: apiErrorSchema,
              503: apiErrorSchema
            }
          }
        },
        runSearch
      );
    },
    { prefix: '/ai' }
  );
}

module.exports = { registerAiRoutes };
