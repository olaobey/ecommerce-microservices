import axios from 'axios';
import { env } from '../config/env';
import { currentRequestId } from './context';

/** HTTP client for calls to other services. */
export const internalClient = axios.create({ timeout: 5000 });

internalClient.interceptors.request.use((config) => {
  config.headers.set('x-internal-token', env.INTERNAL_SERVICE_TOKEN);
  const requestId = currentRequestId();
  if (requestId) config.headers.set('x-request-id', requestId);
  return config;
});
