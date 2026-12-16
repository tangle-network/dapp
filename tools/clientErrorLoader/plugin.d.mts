import type { Plugin } from 'vite';

export const CLIENT_ERROR_ENDPOINT: string;
export function resolveRelease(env?: Record<string, string | undefined>): string;
export function renderLoader(options: {
  app: string;
  release: string;
  endpoint: string;
}): string;
export function clientErrorLoader(options: {
  app: 'tangle-cloud' | 'tangle-dapp';
  release?: string;
}): Plugin;
