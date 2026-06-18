const { config } = require('../config');

const DEFAULT_CHAT_TEMPERATURE = 0.2;
const DEFAULT_CHAT_TOP_P = 0.7;
const DEFAULT_CHAT_MAX_TOKENS = 1024;

function getNvidiaApiKey(kind) {
  if (kind === 'chat') {
    return config.NVIDIA_CHAT_API_KEY || config.NVIDIA_API_KEY || '';
  }

  if (kind === 'embed') {
    return config.NVIDIA_EMBED_API_KEY || config.NVIDIA_API_KEY || '';
  }

  return config.NVIDIA_API_KEY || '';
}

function requireNvidiaApiKey(kind) {
  const apiKey = getNvidiaApiKey(kind);
  if (!apiKey) {
    throw new Error(
      kind === 'embed' ? 'NVIDIA_EMBED_API_KEY_MISSING' : kind === 'chat' ? 'NVIDIA_CHAT_API_KEY_MISSING' : 'NVIDIA_API_KEY_MISSING'
    );
  }
  return apiKey;
}

function readResponseMessageContent(message) {
  if (!message) return '';
  if (typeof message.content === 'string') return message.content.trim();
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('')
      .trim();
  }
  return '';
}

async function postToNvidia({ pathname, body, kind }) {
  const apiKey = requireNvidiaApiKey(kind);

  const response = await fetch(`${config.NVIDIA_BASE_URL}${pathname}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`NVIDIA API failed (${response.status}): ${text}`);
  }

  return response.json();
}

async function createChatCompletion({
  messages,
  temperature = DEFAULT_CHAT_TEMPERATURE,
  topP = DEFAULT_CHAT_TOP_P,
  maxTokens = DEFAULT_CHAT_MAX_TOKENS
}) {
  const data = await postToNvidia({
    pathname: '/chat/completions',
    kind: 'chat',
    body: {
      model: config.NVIDIA_CHAT_MODEL,
      messages,
      temperature,
      top_p: topP,
      max_tokens: maxTokens,
      stream: false
    }
  });

  const answer = readResponseMessageContent(data?.choices?.[0]?.message);
  if (!answer) {
    throw new Error('NVIDIA chat completion returned empty content');
  }

  return answer;
}

function decodeBase64Embedding(value) {
  const buffer = Buffer.from(value, 'base64');
  if (buffer.length % 4 !== 0) {
    throw new Error('Invalid embedding payload length');
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const vector = new Array(buffer.byteLength / 4);
  for (let index = 0; index < vector.length; index += 1) {
    vector[index] = view.getFloat32(index * 4, true);
  }
  return vector;
}

async function createEmbeddings({ input, inputType = 'passage' }) {
  if (!Array.isArray(input) || input.length === 0) return [];

  const data = await postToNvidia({
    pathname: '/embeddings',
    kind: 'embed',
    body: {
      input,
      model: config.NVIDIA_EMBED_MODEL,
      encoding_format: 'base64',
      extra_body: {
        input_type: inputType,
        truncate: 'START'
      }
    }
  });

  const rows = Array.isArray(data?.data) ? data.data : [];
  if (rows.length !== input.length) {
    throw new Error('Embedding response count mismatch');
  }

  return rows.map((item) => decodeBase64Embedding(item.embedding));
}

async function createTranscription({ buffer, filename = 'audio.webm', language }) {
  const apiKey = requireNvidiaApiKey('chat');

  const formData = new FormData();
  // Node.js fetch accepts Blob in FormData
  const blob = new Blob([buffer], { type: 'audio/webm' });
  formData.append('file', blob, filename);
  formData.append('model', config.NVIDIA_WHISPER_MODEL);
  if (language) {
    formData.append('language', language);
  }
  formData.append('response_format', 'json');

  const response = await fetch(`${config.NVIDIA_BASE_URL}/audio/transcriptions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`
    },
    body: formData
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`NVIDIA Transcription API failed (${response.status}): ${text}`);
  }

  const data = await response.json();
  return data.text;
}

function cosineSimilarity(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length === 0 || left.length !== right.length) {
    return 0;
  }

  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;

  for (let index = 0; index < left.length; index += 1) {
    const leftValue = left[index];
    const rightValue = right[index];
    dot += leftValue * rightValue;
    leftNorm += leftValue * leftValue;
    rightNorm += rightValue * rightValue;
  }

  if (leftNorm === 0 || rightNorm === 0) return 0;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

module.exports = {
  createChatCompletion,
  createEmbeddings,
  createTranscription,
  cosineSimilarity,
  requireNvidiaApiKey,
  getNvidiaApiKey
};
