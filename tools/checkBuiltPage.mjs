// Fails when an app's page would be blank for a visitor: it loads the page in
// headless Chromium and fails on any uncaught page error or on an empty #root.
// cloud.tangle.tools served a blank page for 34 days (11 Nov to 16 Dec 2026)
// because a bundle threw "Cannot access 'Zb' before initialization" at load,
// and nothing loaded the built page before it went live.
//
// Usage:
//   node tools/checkBuiltPage.mjs dist/apps/tangle-cloud dist/apps/tangle-dapp
//   node tools/checkBuiltPage.mjs https://cloud.tangle.tools
// A directory is served locally with the app's single-page fallback.
// PLAYWRIGHT_MODULE overrides where Playwright is imported from.
import fs from 'fs';
import http from 'http';
import path from 'path';
import { pathToFileURL } from 'url';

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error('usage: node tools/checkBuiltPage.mjs <dist dir | url>...');
  process.exit(2);
}

const SETTLE_MS = Number(process.env.CHECK_PAGE_SETTLE_MS ?? 5000);
const TIMEOUT_MS = Number(process.env.CHECK_PAGE_TIMEOUT_MS ?? 30000);

const playwrightModule = process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(path.resolve(process.env.PLAYWRIGHT_MODULE)).href
  : 'playwright';
const { chromium } = await import(playwrightModule);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

// Serves a built app the way Netlify does: real files first, then index.html.
const serveDir = (dir) =>
  new Promise((resolve) => {
    const root = path.resolve(dir);
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = path.join(root, urlPath);
      if (
        !file.startsWith(root) ||
        !fs.existsSync(file) ||
        fs.statSync(file).isDirectory()
      ) {
        file = path.join(root, 'index.html');
      }
      res.writeHead(200, {
        'content-type':
          TYPES[path.extname(file)] ?? 'application/octet-stream',
      });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }),
    );
  });

const checkPage = async (browser, url) => {
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(url, { waitUntil: 'load', timeout: TIMEOUT_MS });
  await page.waitForTimeout(SETTLE_MS);
  const root = await page.evaluate(() => {
    const el = document.getElementById('root');
    return el
      ? { children: el.childElementCount, text: el.innerText.trim().length }
      : null;
  });
  await page.close();

  const problems = [];
  if (!root) {
    problems.push('no #root element');
  } else if (root.children === 0 || root.text === 0) {
    problems.push(
      `#root is empty (${root.children} elements, ${root.text} characters of text)`,
    );
  }
  for (const message of pageErrors) {
    problems.push(`uncaught page error: ${message}`);
  }
  return problems;
};

const browser = await chromium.launch({ headless: true });
let failed = false;
try {
  for (const target of targets) {
    const isUrl = /^https?:\/\//.test(target);
    if (!isUrl && !fs.existsSync(path.join(target, 'index.html'))) {
      console.error(`${target}: no index.html (build the app first)`);
      failed = true;
      continue;
    }
    const served = isUrl ? null : await serveDir(target);
    try {
      const problems = await checkPage(browser, served ? served.url : target);
      if (problems.length > 0) {
        failed = true;
        console.error(`${target}: FAIL`);
        for (const problem of problems) {
          console.error(`  ${problem}`);
        }
      } else {
        console.log(`${target}: ok`);
      }
    } finally {
      served?.server.close();
    }
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
