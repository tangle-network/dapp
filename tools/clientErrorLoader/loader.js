// Early browser error reporter, inlined into each app's index.html ahead of the
// main bundle by plugin.mjs. It registers its listeners synchronously, so a
// bundle that throws while it evaluates (cloud.tangle.tools served a blank page
// for 34 days on "Cannot access 'Zb' before initialization") still reports.
//
// Sends only the error class, message, stack, the page's path (no query, no
// fragment), the app and the build's commit; a script that failed to load is
// named by its origin and path. The server owns the origin, the
// user agent, scrubbing and de-duplication. Every failure in here is swallowed:
// a reporter must never become the next error.
(function (w, app, release, endpoint) {
  try {
    var MAX_REPORTS = 5;
    var sent = 0;

    var cut = function (value, limit) {
      var text = value == null ? '' : String(value);
      return text.length > limit ? text.slice(0, limit) : text;
    };

    var pagePath = function () {
      var raw = (w.location && w.location.pathname) || '/';
      return cut(String(raw).split(/[?#]/)[0], 512) || '/';
    };

    var report = function (kind, name, message, stack) {
      try {
        if (sent >= MAX_REPORTS) return;
        sent += 1;
        var body = JSON.stringify({
          app: app,
          release: release,
          kind: kind,
          name: cut(name, 100) || 'Error',
          message: cut(message, 1024),
          stack: cut(stack, 4096),
          path: pagePath(),
        });
        if (typeof w.fetch === 'function') {
          var pending = w.fetch(endpoint, {
            method: 'POST',
            body: body,
            headers: { 'content-type': 'text/plain;charset=UTF-8' },
            keepalive: true,
            credentials: 'omit',
            mode: 'cors',
          });
          if (pending && typeof pending.catch === 'function') {
            pending.catch(function () {});
          }
        } else if (w.navigator && typeof w.navigator.sendBeacon === 'function') {
          w.navigator.sendBeacon(
            endpoint,
            new w.Blob([body], { type: 'text/plain;charset=UTF-8' }),
          );
        }
      } catch (ignored) {}
    };

    w.addEventListener(
      'error',
      function (event) {
        try {
          var target = event && event.target;
          if (target && target !== w && target.tagName === 'SCRIPT') {
            // A script that failed to load: the page never gets its code.
            var src = '';
            try {
              // Origin and path, never the query or fragment: the sink tells
              // our own script from a third party's by the origin.
              var url = new w.URL(target.src, w.location.href);
              src = url.origin + url.pathname;
            } catch (ignored) {}
            report('error', 'ScriptLoadError', 'Failed to load script ' + src, '');
            return;
          }
          if (target && target !== w) return;
          var error = event && event.error;
          report(
            'error',
            (error && error.name) || 'Error',
            (error && error.message) || (event && event.message) || '',
            (error && error.stack) || '',
          );
        } catch (ignored) {}
      },
      true,
    );

    w.addEventListener('unhandledrejection', function (event) {
      try {
        var reason = event && event.reason;
        var isObject = reason !== null && typeof reason === 'object';
        report(
          'unhandledrejection',
          (isObject && reason.name) || 'UnhandledRejection',
          isObject ? reason.message || '' : reason,
          (isObject && reason.stack) || '',
        );
      } catch (ignored) {}
    });
  } catch (ignored) {}
})(window, '__APP__', '__RELEASE__', '__ENDPOINT__');
