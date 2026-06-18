const bearer = { bearerAuth: [] };

const healthResponse = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    service: { type: 'string' },
    uptimeSec: { type: 'integer' }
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
    summary: 'Readiness (PostgreSQL + Redis)',
    response: {
      200: { type: 'object', properties: { ok: { type: 'boolean' } } },
      503: { type: 'object', properties: { ok: { type: 'boolean' } } }
    }
  },
  csrfGet: {
    tags: ['system'],
    summary: 'CSRF token (chat origin)',
    description: 'Double-submit: `X-CSRF-Token` нь `csrf_token_chat` cookie-тай таарна (auth-ийн `csrf_token`-аас тусдаа).',
    response: {
      200: {
        type: 'object',
        required: ['csrfToken'],
        properties: { csrfToken: { type: 'string', minLength: 16 } }
      }
    }
  },
  channelsListGet: {
    tags: ['channels'],
    summary: 'Миний сувгийн жагсаалт',
    security: [bearer],
    querystring: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        cursor: { type: 'string' }
      }
    }
  },
  channelsDmPost: {
    tags: ['channels'],
    summary: 'DM суваг үүсгэх эсвэл олох',
    security: [bearer],
    body: {
      type: 'object',
      properties: {
        withUserId: { type: 'string', format: 'uuid' },
        withUsername: { type: 'string', minLength: 3, maxLength: 64 }
      }
    }
  },
  channelsGroupPost: {
    tags: ['channels'],
    summary: 'Бүлгийн суваг үүсгэх',
    security: [bearer],
    body: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 64 },
        memberIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
        memberUsernames: { type: 'array', items: { type: 'string', minLength: 3, maxLength: 64 } }
      }
    }
  },
  channelByIdGet: {
    tags: ['channels'],
    summary: 'Суваг дэлгэрэнгүй',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId'],
      properties: { channelId: { type: 'string', format: 'uuid' } }
    }
  },
  messagesListGet: {
    tags: ['messages'],
    summary: 'Сувгийн мессежүүд',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId'],
      properties: { channelId: { type: 'string', format: 'uuid' } }
    },
    querystring: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        cursor: { type: 'string' }
      }
    }
  },
  messagesPost: {
    tags: ['messages'],
    summary: 'Мессеж илгээх',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId'],
      properties: { channelId: { type: 'string', format: 'uuid' } }
    },
    body: {
      type: 'object',
      required: ['content'],
      properties: {
        content: { type: 'string', minLength: 1, maxLength: 8000 },
        replyToMessageId: { type: 'string', format: 'uuid' }
      }
    }
  },
  messagesByIdDelete: {
    tags: ['messages'],
    summary: 'Delete a message',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId', 'messageId'],
      properties: {
        channelId: { type: 'string', format: 'uuid' },
        messageId: { type: 'string', format: 'uuid' }
      }
    }
  },
  reactionsPost: {
    tags: ['messages'],
    summary: 'Reaction нэмэх/шинэчлэх',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId'],
      properties: { channelId: { type: 'string', format: 'uuid' } }
    },
    body: {
      type: 'object',
      required: ['messageId', 'emoji'],
      properties: {
        messageId: { type: 'string', format: 'uuid' },
        emoji: { type: 'string', minLength: 1, maxLength: 16 }
      }
    }
  },
  usersSearchGet: {
    tags: ['users'],
    summary: 'Хэрэглэгч хайх',
    security: [bearer],
    querystring: {
      type: 'object',
      required: ['q'],
      properties: {
        q: { type: 'string', minLength: 2, maxLength: 64 },
        limit: { type: 'integer', minimum: 1, maximum: 20 }
      }
    }
  },
  usersProfileGet: {
    tags: ['users'],
    summary: 'User profile preview',
    security: [bearer],
    params: {
      type: 'object',
      required: ['userId'],
      properties: { userId: { type: 'string', format: 'uuid' } }
    }
  },
  friendsListGet: {
    tags: ['friends'],
    summary: 'Найзын жагсаалт',
    security: [bearer]
  },
  friendsRequestPost: {
    tags: ['friends'],
    summary: 'Найзын хүсэлт илгээх',
    security: [bearer],
    body: {
      type: 'object',
      required: ['targetUserId'],
      properties: { targetUserId: { type: 'string', format: 'uuid' } }
    }
  },
  friendsBlockUserPost: {
    tags: ['friends'],
    summary: 'Block user by userId',
    security: [bearer],
    body: {
      type: 'object',
      required: ['targetUserId'],
      properties: { targetUserId: { type: 'string', format: 'uuid' } }
    }
  },
  presenceMeGet: {
    tags: ['presence'],
    summary: 'Миний presence тохиргоо (бусдад offline харагдах эсэх)',
    security: [bearer]
  },
  presenceMeVisibilityPost: {
    tags: ['presence'],
    summary: 'Бусдад offline харагдах горим асаах/унтраах',
    security: [bearer],
    body: {
      type: 'object',
      required: ['appearOffline'],
      properties: { appearOffline: { type: 'boolean' } }
    }
  },
  presenceGet: {
    tags: ['presence'],
    summary: 'Хэрэглэгчийн online эсэх',
    security: [bearer],
    params: {
      type: 'object',
      required: ['userId'],
      properties: { userId: { type: 'string', format: 'uuid' } }
    }
  },
  callsTokenPost: {
    tags: ['calls'],
    summary: 'LiveKit token',
    security: [bearer],
    body: {
      type: 'object',
      properties: {
        roomName: { type: 'string' },
        mode: { type: 'string', enum: ['video', 'audio'] }
      }
    }
  },
  locationsPost: {
    tags: ['locations'],
    summary: 'Байршил бүртгэх',
    security: [bearer],
    body: {
      type: 'object',
      required: ['lat', 'lng'],
      properties: {
        lat: { type: 'number' },
        lng: { type: 'number' }
      }
    }
  },
  locationsMeGet: {
    tags: ['locations'],
    summary: 'Миний сүүлийн байршлууд',
    security: [bearer],
    querystring: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }
    }
  },
  locationsLivePost: {
    tags: ['locations'],
    summary: 'Live location share update',
    security: [bearer],
    body: {
      type: 'object',
      required: ['lat', 'lng'],
      properties: {
        lat: { type: 'number' },
        lng: { type: 'number' },
        inviteId: { type: 'string', format: 'uuid' }
      }
    }
  },
  locationsLiveStateGet: {
    tags: ['locations'],
    summary: 'Live location share state',
    security: [bearer]
  },
  locationsShareInvitesPost: {
    tags: ['locations'],
    summary: 'Live location share invite',
    security: [bearer],
    body: {
      type: 'object',
      required: ['targetUserId'],
      properties: {
        targetUserId: { type: 'string', format: 'uuid' }
      }
    }
  },
  channelPatch: {
    tags: ['channels'],
    summary: 'Бүлгийн сувгийн нэр өөрчлөх',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId'],
      properties: { channelId: { type: 'string', format: 'uuid' } }
    },
    body: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string', minLength: 1, maxLength: 64 } }
    }
  },
  channelMembersPost: {
    tags: ['channels'],
    summary: 'Гишүүд нэмэх',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId'],
      properties: { channelId: { type: 'string', format: 'uuid' } }
    },
    body: {
      type: 'object',
      required: ['userIds'],
      properties: { userIds: { type: 'array', items: { type: 'string', format: 'uuid' } } }
    }
  },
  channelMemberMeDelete: {
    tags: ['channels'],
    summary: 'Сувагнаас өөрийг хасах',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId'],
      properties: { channelId: { type: 'string', format: 'uuid' } }
    }
  },
  channelMemberTargetDelete: {
    tags: ['channels'],
    summary: 'Бүлгээс гишүүн хасах',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId', 'targetUserId'],
      properties: {
        channelId: { type: 'string', format: 'uuid' },
        targetUserId: { type: 'string', format: 'uuid' }
      }
    }
  },
  channelMemberTargetPatch: {
    tags: ['channels'],
    summary: 'Update group member chat access',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId', 'targetUserId'],
      properties: {
        channelId: { type: 'string', format: 'uuid' },
        targetUserId: { type: 'string', format: 'uuid' }
      }
    },
    body: {
      type: 'object',
      required: ['canSendMessages'],
      properties: {
        canSendMessages: { type: 'boolean' }
      }
    }
  },
  channelDelete: {
    tags: ['channels'],
    summary: 'Суваг устгах',
    security: [bearer],
    params: {
      type: 'object',
      required: ['channelId'],
      properties: { channelId: { type: 'string', format: 'uuid' } }
    }
  },
  friendsAcceptPost: {
    tags: ['friends'],
    summary: 'Найзын хүсэлт зөвшөөрөх',
    security: [bearer],
    params: {
      type: 'object',
      required: ['friendshipId'],
      properties: { friendshipId: { type: 'string', format: 'uuid' } }
    }
  },
  friendsByIdDelete: {
    tags: ['friends'],
    summary: 'Найзын холбоо устгах',
    security: [bearer],
    params: {
      type: 'object',
      required: ['friendshipId'],
      properties: { friendshipId: { type: 'string', format: 'uuid' } }
    }
  },
  friendsBlockPost: {
    tags: ['friends'],
    summary: 'Найз блоклох',
    security: [bearer],
    params: {
      type: 'object',
      required: ['friendshipId'],
      properties: { friendshipId: { type: 'string', format: 'uuid' } }
    }
  },
  notificationsListGet: {
    tags: ['notifications'],
    summary: 'Мэдэгдлийн жагсаалт',
    security: [bearer],
    querystring: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 100 }
      }
    }
  },
  notificationsMarkReadPost: {
    tags: ['notifications'],
    summary: 'Мэдэгдлийг уншсан тэмдэглэх',
    security: [bearer],
    body: {
      type: 'object',
      properties: {
        all: { type: 'boolean' },
        ids: { type: 'array', items: { type: 'string', format: 'uuid' } }
      }
    }
  },
  notificationsByIdDelete: {
    tags: ['notifications'],
    summary: 'Нэг мэдэгдэл устгах',
    security: [bearer],
    params: {
      type: 'object',
      required: ['notificationId'],
      properties: { notificationId: { type: 'string', format: 'uuid' } }
    }
  },
  notificationsClearPost: {
    tags: ['notifications'],
    summary: 'Бүх мэдэгдлийг устгах',
    security: [bearer],
    body: { type: 'object', properties: {} }
  },
  notificationsPushConfigGet: {
    tags: ['notifications'],
    summary: 'Web Push VAPID нийтийн түлхүүр',
    response: {
      200: {
        type: 'object',
        required: ['enabled', 'publicKey'],
        properties: {
          enabled: { type: 'boolean' },
          publicKey: { type: 'string' }
        }
      }
    }
  },
  notificationsPushSubscribePost: {
    tags: ['notifications'],
    summary: 'Web Push subscription хадгалах',
    security: [bearer],
    body: {
      type: 'object',
      required: ['endpoint', 'keys'],
      properties: {
        endpoint: { type: 'string', minLength: 8 },
        keys: {
          type: 'object',
          required: ['p256dh', 'auth'],
          properties: {
            p256dh: { type: 'string', minLength: 1 },
            auth: { type: 'string', minLength: 1 }
          }
        }
      }
    }
  },
  notificationsPushUnsubscribePost: {
    tags: ['notifications'],
    summary: 'Web Push subscription устгах',
    security: [bearer],
    body: {
      type: 'object',
      required: ['endpoint'],
      properties: { endpoint: { type: 'string', minLength: 8 } }
    }
  }
};
