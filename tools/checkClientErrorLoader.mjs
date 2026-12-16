// Proves the early error loader reports a bundle that throws while it
// evaluates, the way cloud.tangle.tools did on 11 Nov to 16 Dec 2026
// ("Cannot access 'Zb' before initialization").
//
// 1. Loads a page whose only module script hits a temporal dead zone, in
//    headless Chromium, with the loader inlined by the real plugin code. The
//    page must stay blank and POST exactly one report with the right fields.
// 2. For each built app directory given, checks the built index.html carries
//    the loader before its first module script.
//
// Usage: node tools/checkClientErrorLoader.mjs [dist/apps/tangle-cloud ...]
// PLAYWRIGHT_MODULE overrides where Playwright is imported from.
import fs from 'fs';
import http from 'http';
import path from 'path';
import { pathToFileURL } from 'url';
import { CLIENT_ERROR_ENDPOINT, renderLoader } from './clientErrorLoader/plugin.mjs';

const RELEASE = 'b'.repeat(40);
const playwrightModule = process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(path.resolve(process.env.PLAYWRIGHT_MODULE)).href
  : 'playwright';
const { chromium } = await import(playwrightModule);

const problems = [];
const expect = (condition, message) => {
  if (!condition) problems.push(message);
};

for (const dir of process.argv.slice(2)) {
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const loaderAt = html.indexOf(CLIENT_ERROR_ENDPOINT);
  const moduleAt = html.search(/<script[^>]*type="module"/);
  expect(loaderAt !== -1, `${dir}: index.html has no inlined error loader`);
  expect(
    moduleAt === -1 || loaderAt < moduleAt,
    `${dir}: the error loader comes after the first module script`,
  );
  expect(!html.includes('__APP__') && !html.includes('__RELEASE__'), `${dir}: loader placeholders left in`);
}

const page_html = `<!doctype html><html><head><script>${renderLoader({
  app: 'tangle-cloud',
  release: RELEASE,
  endpoint: CLIENT_ERROR_ENDPOINT,
})}</script></head><body><div id="root"></div><script type="module" src="/main.js"></script></body></html>`;
// A module that reads a binding before its declaration runs: a TDZ error.
const main_js = `console.log(Zb);\nconst Zb = 1;\nexport { Zb };\n`;

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://x').pathname;
  if (pathname === '/main.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' }).end(main_js);
  } else {
    res.writeHead(200, { 'content-type': 'text/html' }).end(page_html);
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/some/page?wallet=0xabc#secret`;

const browser = await chromium.launch({ headless: true });
try {
  for (const load of [1, 2]) {
    const page = await browser.newPage();
    const posts = [];
    await page.route(CLIENT_ERROR_ENDPOINT, (route) => {
      posts.push({
        method: route.request().method(),
        type: route.request().headers()['content-type'],
        body: route.request().postData(),
      });
      route.fulfill({
        status: 202,
        headers: { 'access-control-allow-origin': '*' },
        body: '{"data":{"stored":true}}',
      });
    });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const rootChildren = await page.evaluate(() => document.getElementById('root').childElementCount);
    await page.close();
    expect(rootChildren === 0, `load ${load}: the broken page was expected to be blank`);
    expect(posts.length === 1, `load ${load}: expected exactly one report, got ${posts.length}`);
    if (posts.length === 1) {
      const body = JSON.parse(posts[0].body);
      expect(posts[0].method === 'POST', `load ${load}: not a POST`);
      expect(posts[0].type.startsWith('text/plain'), `load ${load}: content-type ${posts[0].type}`);
      expect(body.name === 'ReferenceError', `load ${load}: name ${body.name}`);
      expect(
        body.message === "Cannot access 'Zb' before initialization",
        `load ${load}: message ${body.message}`,
      );
      expect(body.kind === 'error' && body.app === 'tangle-cloud' && body.release === RELEASE, `load ${load}: fields ${posts[0].body}`);
      expect(body.path === '/some/page', `load ${load}: path ${body.path}`);
      expect(!/0xabc|secret|wallet/.test(posts[0].body), `load ${load}: query or fragment leaked`);
    }
  }
} finally {
  await browser.close();
  server.close();
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`FAIL ${problem}`);
  process.exit(1);
}
console.log('client error loader: ok');
