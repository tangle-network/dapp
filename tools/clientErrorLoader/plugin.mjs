// Vite plugin that inlines loader.js at the top of <head> in a production
// build, so it runs before the app's module script. One source for both apps.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLIENT_ERROR_ENDPOINT = 'https://id.tangle.tools/v1/client-errors';

const LOADER_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  'loader.js',
);

// Netlify exposes the built commit as COMMIT_REF, GitHub Actions as GITHUB_SHA;
// a local build asks git. 'unknown' is the contract's value for none.
export const resolveRelease = (env = process.env) => {
  for (const candidate of [env.COMMIT_REF, env.GITHUB_SHA]) {
    if (candidate && /^[0-9a-f]{40}$/i.test(candidate)) {
      return candidate.toLowerCase();
    }
  }
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return /^[0-9a-f]{40}$/.test(head) ? head : 'unknown';
  } catch {
    return 'unknown';
  }
};

export const renderLoader = ({ app, release, endpoint }) => {
  const source = readFileSync(LOADER_PATH, 'utf8');
  return source
    .replace("'__APP__'", JSON.stringify(app))
    .replace("'__RELEASE__'", JSON.stringify(release))
    .replace("'__ENDPOINT__'", JSON.stringify(endpoint));
};

export const clientErrorLoader = ({ app, release = resolveRelease() }) => ({
  name: 'client-error-loader',
  apply: 'build',
  transformIndexHtml: {
    order: 'pre',
    handler: () => [
      {
        tag: 'script',
        children: renderLoader({
          app,
          release,
          endpoint: CLIENT_ERROR_ENDPOINT,
        }),
        injectTo: 'head-prepend',
      },
    ],
  },
});
