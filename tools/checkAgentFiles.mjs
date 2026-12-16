// Fails the build when an app's machine-readable files would mislead an agent:
// llms.txt must be well formed with absolute links and served as plain text,
// and paths the app does not have (/llms-full.txt, *.md) must return 404
// instead of the app's HTML page.
//
// Usage: node tools/checkAgentFiles.mjs apps/tangle-dapp
import fs from 'fs';
import path from 'path';

const appDir = process.argv[2];
if (!appDir) {
  console.error('usage: node tools/checkAgentFiles.mjs <app dir>');
  process.exit(2);
}

const read = (file) => fs.readFileSync(path.join(appDir, file), 'utf8');
const problems = [];

const redirects = read('public/_redirects')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'));
const ruleIndex = (pattern) =>
  redirects.findIndex((line) => pattern.test(line));
const fullTextRule = ruleIndex(/^\/llms-full\.txt\s+\/not-found\.txt\s+404$/);
const catchAll = ruleIndex(/^\/\*\s/);
if (fullTextRule === -1) {
  problems.push(
    'public/_redirects: missing "/llms-full.txt /not-found.txt 404"',
  );
} else if (catchAll !== -1 && fullTextRule > catchAll) {
  problems.push(
    'public/_redirects: the /llms-full.txt 404 rule must come before the /* catch-all',
  );
}
if (!fs.existsSync(path.join(appDir, 'public/not-found.txt'))) {
  problems.push('public/not-found.txt: missing (body of the 404 rule)');
}

const edgeFunction = 'netlify/edge-functions/markdown-not-found.ts';
if (!fs.existsSync(path.join(appDir, edgeFunction))) {
  problems.push(`${edgeFunction}: missing (returns 404 for *.md paths)`);
} else if (!read(edgeFunction).includes("pattern: '^/.+\\\\.md$'")) {
  problems.push(`${edgeFunction}: must apply to every path ending in .md`);
}

if (
  !/for = "\/llms\.txt"[\s\S]*?Content-Type = "text\/plain; charset=utf-8"/.test(
    read('netlify.toml'),
  )
) {
  problems.push(
    'netlify.toml: /llms.txt must be served as "text/plain; charset=utf-8"',
  );
}

const llms = read('public/llms.txt');
const lines = llms.split('\n');
if (!/^# \S/.test(lines[0])) {
  problems.push('public/llms.txt: first line must be a "# Title" heading');
}
if (!lines.some((line) => line.startsWith('> '))) {
  problems.push('public/llms.txt: missing the "> " summary line');
}
for (const [, url] of llms.matchAll(/\]\(([^)]*)\)/g)) {
  if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(url)) {
    problems.push(
      `public/llms.txt: link "${url}" is not an absolute https URL`,
    );
  }
}
for (const [url] of llms.matchAll(/\b[a-z]+:\/\/[^\s)`,]+/gi)) {
  if (!/^(https|wss):\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(url)) {
    problems.push(`public/llms.txt: URL "${url}" is malformed or not https`);
  }
}
lines.forEach((line, index) => {
  if (line.startsWith('- [') && !/^- \[[^\]]+\]\(\S+\)(: \S.*)?$/.test(line)) {
    problems.push(
      `public/llms.txt line ${index + 1}: list links must read "- [Title](url): note"`,
    );
  }
});

if (problems.length > 0) {
  console.error(
    `Agent file check failed for ${appDir}:\n- ${problems.join('\n- ')}`,
  );
  process.exit(1);
}
console.log(`Agent file check passed for ${appDir}`);
