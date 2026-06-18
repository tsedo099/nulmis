const { prisma } = require('./prisma');
const { config } = require('../config');
const { buildSemanticSearchResponse } = require('./aiResponse');
const { cosineSimilarity, createEmbeddings } = require('./nvidiaAi');

const EMBEDDING_BATCH_SIZE = 32;
const MAX_MESSAGE_TEXT = 1000;
const MAX_SNIPPET_TEXT = 220;

function normalizeWhitespace(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function trimText(value, maxLength) {
  const normalized = normalizeWhitespace(value);
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}...`;
}

function chunkArray(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function formatDate(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

function buildMessageTitle(row, currentUserId) {
  if (row.channel?.type === 'group') {
    return row.channel?.name ? `#${row.channel.name}` : 'Group message';
  }
  const otherMember = row.channel?.members?.find((member) => member.userId !== currentUserId);
  const peerName = otherMember?.user?.username || otherMember?.user?.email;
  return peerName ? `DM with ${peerName}` : 'Direct message';
}

function mapMessageCandidate(row, currentUserId) {
  const authorName = row.user?.username || row.user?.email || 'Member';
  const title = buildMessageTitle(row, currentUserId);
  const content = trimText(row.content, MAX_MESSAGE_TEXT);
  const subtitleDate = formatDate(row.createdAt);
  return {
    id: `message:${row.id}`,
    itemId: row.id,
    kind: 'message',
    title,
    subtitle: subtitleDate ? `${authorName} | ${subtitleDate}` : authorName,
    content_snippet: trimText(row.content, MAX_SNIPPET_TEXT),
    normalized_text: content,
    embeddingText: normalizeWhitespace(`Message from ${authorName} in ${title}: ${content}`)
  };
}

function mapUserCandidate(row) {
  const username = row.username || row.email || 'User';
  const email = row.email || '';
  const profileText = normalizeWhitespace(`User profile for ${username}. Email: ${email}`);
  return {
    id: `user:${row.id}`,
    itemId: row.id,
    kind: 'user',
    title: username,
    subtitle: email,
    content_snippet: email ? `Connect with ${username} via ${email}` : `Connect with ${username}`,
    normalized_text: profileText,
    embeddingText: profileText
  };
}

async function loadAccessibleMessageCandidates(userId) {
  const rows = await prisma.message.findMany({
    where: {
      channel: {
        members: {
          some: { userId }
        }
      }
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      userId: true,
      content: true,
      createdAt: true,
      user: {
        select: {
          id: true,
          username: true,
          email: true
        }
      },
      channel: {
        select: {
          id: true,
          type: true,
          name: true,
          members: {
            select: {
              userId: true,
              user: {
                select: {
                  id: true,
                  username: true,
                  email: true
                }
              }
            }
          }
        }
      }
    }
  });

  return rows
    .filter((row) => normalizeWhitespace(row.content))
    .map((row) => mapMessageCandidate(row, userId));
}

async function loadUserCandidates(userId) {
  const rows = await prisma.user.findMany({
    where: {
      id: { not: userId }
    },
    orderBy: { username: 'asc' },
    select: {
      id: true,
      username: true,
      email: true
    }
  });

  return rows.map(mapUserCandidate);
}

async function rankCandidates({ query, candidates, topK }) {
  if (candidates.length === 0) return [];

  const [queryVector] = await createEmbeddings({
    input: [normalizeWhitespace(query)],
    inputType: 'query'
  });

  const scored = [];
  const candidateChunks = chunkArray(candidates, EMBEDDING_BATCH_SIZE);

  for (const chunk of candidateChunks) {
    const embeddings = await createEmbeddings({
      input: chunk.map((candidate) => candidate.embeddingText),
      inputType: 'passage'
    });

    embeddings.forEach((embedding, index) => {
      const candidate = chunk[index];
      scored.push({
        ...candidate,
        score: cosineSimilarity(queryVector, embedding)
      });
    });
  }

  return scored
    .sort((left, right) => right.score - left.score)
    .slice(0, topK)
    .map(({ embeddingText, ...result }) => result);
}

async function runSemanticSearch({ userId, query, topK = 8 }) {
  const [messageCandidates, userCandidates] = await Promise.all([
    loadAccessibleMessageCandidates(userId),
    loadUserCandidates(userId)
  ]);

  const candidates = [...messageCandidates, ...userCandidates];
  const results = await rankCandidates({ query, candidates, topK });

  return buildSemanticSearchResponse({
    query,
    results,
    embedModel: `${config.NVIDIA_EMBED_MODEL} across accessible chat messages and users`,
    totalCandidates: candidates.length
  });
}

module.exports = {
  runSemanticSearch
};
