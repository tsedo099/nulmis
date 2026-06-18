# Frontend Deploy Guide

## Required env

Create a `.env` file or deployment env config with:

```env
VITE_AUTH_API_BASE_URL=https://your-auth-api.example.com
VITE_CHAT_API_BASE_URL=https://your-chat-api.example.com
VITE_AI_SEARCH_URL=https://your-chat-api.example.com/ai
VITE_LIVEKIT_URL=wss://your-livekit.example.com
VITE_ENABLE_AI_MOCK_FALLBACK=false
```

Notes:

- `VITE_AUTH_API_BASE_URL` points to the auth service.
- `VITE_CHAT_API_BASE_URL` points to the chat service.
- `VITE_AI_SEARCH_URL` should usually be the AI base on the chat service and end with `/ai`.
- `VITE_ENABLE_AI_MOCK_FALLBACK` must stay `false` in production.
- Missing API URLs only fall back to `127.0.0.1` in local dev.

## Local dev

```bash
npm run dev --prefix backend/apps/auth-service
npm run dev --prefix backend/apps/chat-service
npm run dev --prefix front
```

## Production build

```bash
cd front
npm install
npm run build
```

Deploy the generated static files from `front/dist`.

## Vercel

Use `front` as the Vercel project root.

Set these Vercel environment variables:

```env
VITE_AUTH_API_BASE_URL=https://your-auth-api.onrender.com
VITE_CHAT_API_BASE_URL=https://your-chat-api.onrender.com
VITE_AI_SEARCH_URL=https://your-chat-api.onrender.com/ai
VITE_LIVEKIT_URL=wss://your-livekit.example.com
VITE_ENABLE_AI_MOCK_FALLBACK=false
```

`vercel.json` is included so React Router routes rewrite to `index.html`.

## Deploy checklist

- Auth and chat services are reachable from the browser.
- Backend CORS allows the frontend origin.
- All `VITE_*` URLs point to production services.
- LiveKit URL is set if calls are enabled.
- AI mock fallback is disabled.
