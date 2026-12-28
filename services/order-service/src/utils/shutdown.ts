import { Server } from 'http';
import { logger } from './logger';

/** Stops accepting requests, lets in-flight work finish, then releases resources. */
export const registerShutdown = (server: Server, cleanup: Array<() => Promise<unknown> | unknown>) => {
  let closing = false;
  const shutdown = (reason: string, exitCode: number) => {
    if (closing) return;
    closing = true;
    logger.info({ reason }, 'shutting down');
    setTimeout(() => process.exit(1), 15_000).unref();
    server.close(async () => {
      await Promise.allSettled(cleanup.map(async (fn) => fn()));
      process.exit(exitCode);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM', 0));
  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('unhandledRejection', (err) => {
    logger.fatal({ err }, 'unhandled rejection');
    shutdown('unhandledRejection', 1);
  });
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'uncaught exception');
    shutdown('uncaughtException', 1);
  });
};
