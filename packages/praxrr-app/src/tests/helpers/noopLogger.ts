import { logger } from '$logger/logger.ts';

/** Silence the app logger's warn/info/error/debug/errorWithTrace; call the returned function to restore it. */
export function withNoopLogger(): () => void {
  const originalWarn = logger.warn;
  const originalInfo = logger.info;
  const originalError = logger.error;
  const originalDebug = logger.debug;
  const originalErrorWithTrace = logger.errorWithTrace;

  logger.warn = async () => {};
  logger.info = async () => {};
  logger.error = async () => {};
  logger.debug = async () => {};
  logger.errorWithTrace = async () => {};

  return () => {
    logger.warn = originalWarn;
    logger.info = originalInfo;
    logger.error = originalError;
    logger.debug = originalDebug;
    logger.errorWithTrace = originalErrorWithTrace;
  };
}
