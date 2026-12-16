// node --test tools/clientErrorLoader/loader.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {
  CLIENT_ERROR_ENDPOINT,
  clientErrorLoader,
  renderLoader,
  resolveRelease,
} from './plugin.mjs';

const RELEASE = 'a'.repeat(40);

// A window that records listeners and every request the loader makes.
const load = ({ fetch, href = 'https://cloud.tangle.tools/a/b?x=1#frag' } = {}) => {
  const listeners = {};
  const requests = [];
  const url = new URL(href);
  const win = {
    location: { pathname: url.pathname, href },
    URL,
    Blob,
    addEventListener: (type, fn) => {
      (listeners[type] ??= []).push(fn);
    },
    fetch:
      fetch === undefined
        ? (target, init) => {
            requests.push({ target, init, body: JSON.parse(init.body) });
            return Promise.resolve({ status: 202 });
          }
        : fetch,
  };
  win.window = win;
  vm.runInNewContext(
    renderLoader({ app: 'tangle-cloud', release: RELEASE, endpoint: CLIENT_ERROR_ENDPOINT }),
    win,
  );
  const fire = (type, event) => listeners[type].forEach((fn) => fn(event));
  return { win, listeners, requests, fire };
};

test('registers both listeners synchronously', () => {
  const { listeners } = load();
  assert.equal(listeners.error.length, 1);
  assert.equal(listeners.unhandledrejection.length, 1);
});

test('reports a module-evaluation error with the contract fields', () => {
  const { fire, requests } = load();
  const error = new ReferenceError("Cannot access 'Zb' before initialization");
  fire('error', { error, message: error.message });
  assert.equal(requests.length, 1);
  const { target, init, body } = requests[0];
  assert.equal(target, 'https://id.tangle.tools/v1/client-errors');
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.keepalive, true);
  assert.equal(init.headers['content-type'], 'text/plain;charset=UTF-8');
  assert.equal(body.app, 'tangle-cloud');
  assert.equal(body.release, RELEASE);
  assert.equal(body.kind, 'error');
  assert.equal(body.name, 'ReferenceError');
  assert.equal(body.message, "Cannot access 'Zb' before initialization");
  assert.ok(body.stack.includes('ReferenceError'));
  assert.deepEqual(Object.keys(body).sort(), [
    'app', 'kind', 'message', 'name', 'path', 'release', 'stack',
  ]);
});

test('sends the path without query or fragment', () => {
  const { fire, requests } = load({
    href: 'https://cloud.tangle.tools/blueprints/7?wallet=0xabc#token=secret',
  });
  fire('error', { error: new Error('x') });
  assert.equal(requests[0].body.path, '/blueprints/7');
  assert.ok(!requests[0].init.body.includes('wallet'));
  assert.ok(!requests[0].init.body.includes('secret'));
});

test('reports an unhandled rejection of an Error and of a bare string', () => {
  const { fire, requests } = load();
  fire('unhandledrejection', { reason: new TypeError('boom') });
  fire('unhandledrejection', { reason: 'plain string' });
  assert.equal(requests[0].body.kind, 'unhandledrejection');
  assert.equal(requests[0].body.name, 'TypeError');
  assert.equal(requests[1].body.name, 'UnhandledRejection');
  assert.equal(requests[1].body.message, 'plain string');
});

test('reports a script that failed to load', () => {
  const { fire, requests } = load();
  const script = { tagName: 'SCRIPT', src: 'https://cloud.tangle.tools/assets/index-1.js?v=2' };
  fire('error', { target: script });
  assert.equal(requests[0].body.name, 'ScriptLoadError');
  assert.equal(requests[0].body.message, 'Failed to load script https://cloud.tangle.tools/assets/index-1.js');
});

test('ignores an image or style load failure', () => {
  const { fire, requests } = load();
  fire('error', { target: { tagName: 'IMG', src: 'https://x/y.png' } });
  assert.equal(requests.length, 0);
});

test('caps a page load at five reports', () => {
  const { fire, requests } = load();
  for (let i = 0; i < 20; i += 1) fire('error', { error: new Error(`e${i}`) });
  assert.equal(requests.length, 5);
});

test('truncates a long message and stack', () => {
  const { fire, requests } = load();
  const error = new Error('m'.repeat(5000));
  error.stack = 's'.repeat(9000);
  fire('error', { error });
  assert.equal(requests[0].body.message.length, 1024);
  assert.equal(requests[0].body.stack.length, 4096);
});

test('swallows a synchronous fetch failure and a rejected request', async () => {
  const sync = load({
    fetch: () => {
      throw new Error('blocked');
    },
  });
  assert.doesNotThrow(() => sync.fire('error', { error: new Error('x') }));
  const rejected = load({ fetch: () => Promise.reject(new Error('offline')) });
  assert.doesNotThrow(() => rejected.fire('error', { error: new Error('x') }));
  await new Promise((resolve) => setImmediate(resolve));
});

test('never throws on a malformed event', () => {
  const { fire } = load();
  assert.doesNotThrow(() => fire('error', undefined));
  assert.doesNotThrow(() => fire('error', { error: { get message() { throw new Error('getter'); } } }));
  assert.doesNotThrow(() => fire('unhandledrejection', { get reason() { throw new Error('getter'); } }));
});

test('falls back to sendBeacon without fetch', () => {
  const beacons = [];
  const { win, fire } = load({ fetch: null });
  win.fetch = undefined;
  win.navigator = { sendBeacon: (target, blob) => beacons.push({ target, blob }) };
  fire('error', { error: new Error('x') });
  assert.equal(beacons.length, 1);
  assert.equal(beacons[0].target, CLIENT_ERROR_ENDPOINT);
});

test('the plugin injects the loader first in head, for a production build only', () => {
  const plugin = clientErrorLoader({ app: 'tangle-dapp', release: RELEASE });
  assert.equal(plugin.apply, 'build');
  const [tag] = plugin.transformIndexHtml.handler();
  assert.equal(tag.injectTo, 'head-prepend');
  assert.ok(tag.children.includes('"tangle-dapp"'));
  assert.ok(tag.children.includes(RELEASE));
  assert.ok(!tag.children.includes('__APP__'));
});

test('release is the build commit, else git, never a branch name', () => {
  assert.equal(resolveRelease({ COMMIT_REF: RELEASE.toUpperCase() }), RELEASE);
  assert.equal(resolveRelease({ GITHUB_SHA: RELEASE }), RELEASE);
  assert.match(resolveRelease({ COMMIT_REF: 'main' }), /^([0-9a-f]{40}|unknown)$/);
});
