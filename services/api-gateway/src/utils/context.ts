import { AsyncLocalStorage } from 'async_hooks';

/** Carries the request ID through async calls so logs, HTTP calls and events can be correlated. */
export const requestContext = new AsyncLocalStorage<{ requestId: string }>();

export const currentRequestId = (): string | undefined => requestContext.getStore()?.requestId;
