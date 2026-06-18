const { config } = require('./config');
const { buildChatApp } = require('./app');

async function main() {
  const app = await buildChatApp({ attachSocket: true });
  const port = process.env.PORT ? Number(process.env.PORT) : config.CHAT_PORT;

  await app.listen({ port, host: '0.0.0.0' });

  const shutdown = async (signal) => {
    app.log.info({ signal }, 'shutting down chat service');
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
