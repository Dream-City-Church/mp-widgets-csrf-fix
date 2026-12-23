/*!
 * mp-widgets-csrf-fix.js
 * Fixes "There was an error creating your registration" (and other failed widget
 * submissions) caused by MinistryPlatform widget CSRF tokens.
 *
 * THE PROBLEM
 * MP widget CSRF tokens (GET /widgets/Home/CSRFToken) contain the visitor's IP
 * address. The widgets reuse a token for up to 30 minutes, so the server rejects
 * a submission (403 "Bad or missing CSRF Token") whenever the visitor's IP has
 * changed since the page loaded: iPhones on iCloud Private Relay, phones moving
 * between Wi-Fi and cellular, VPNs and security apps, or a page left open too long.
 *
 * WHAT THIS DOES
 * Before every widget submission it gets a fresh token and sends it with the
 * request. If the server still rejects the token, it gets another and retries
 * once. It doesn't change any MP widget code.
 *
 * HOW TO USE IT
 * Add this tag to your site's <head>, above the MP widget scripts (MPWidgets.js):
 *
 *   <script src="mp-widgets-csrf-fix.js"></script>
 *
 * No setup needed: it finds your MP address from the page's MPWidgets.js tag.
 * If your widgets are loaded some other way, tell it your MP address instead:
 *
 *   <script src="mp-widgets-csrf-fix.js" data-mp-host="https://my.yourchurch.org"></script>
 *
 * To check it's working, open your browser's developer console on a widget page
 * and type:  mpCsrfFix.status()
 */
(function () {
  'use strict';
  if (window.mpCsrfFix) return;

  var STORAGE_KEY = 'mpp-widgets_CSRFToken'; // where the stock widgets keep the token
  var HEADER = 'X-CSRF-Token';
  var WIDGET_SCRIPT_RE = /\/widgets\/dist\/MPWidgets\.js/i;

  var me = document.currentScript;
  var configured = me && me.getAttribute('data-mp-host');
  var nativeFetch = window.fetch && window.fetch.bind(window);
  if (!nativeFetch) return;

  var hosts = null;    // MP origins this script acts for
  var pending = {};    // origin|credentials mode -> in-flight token request
  var stats = { refreshed: 0, tokenErrors: 0, retried: 0, retrySucceeded: 0, retryRejectedAgain: 0, retryOtherStatus: 0 };

  function originOf(url) {
    try { return new URL(url, location.href).origin.toLowerCase(); } catch (e) { return null; }
  }

  // Find the MP origin(s): the data-mp-host attribute, or wherever MPWidgets.js loads from.
  // Looked up when first needed, so the MP widget tags can come after this one.
  function mpHosts() {
    if (hosts && hosts.length) return hosts;
    var found = [];
    if (configured) {
      configured.split(',').forEach(function (h) {
        var o = originOf(h.trim());
        if (o) found.push(o);
      });
    } else {
      var scripts = document.getElementsByTagName('script');
      for (var i = 0; i < scripts.length; i++) {
        if (WIDGET_SCRIPT_RE.test(scripts[i].src)) {
          var o = originOf(scripts[i].src);
          if (o && found.indexOf(o) < 0) found.push(o);
        }
      }
    }
    hosts = found;
    return hosts;
  }

  function urlOf(input) {
    if (typeof input === 'string') return input;
    if (input && typeof input.url === 'string') return input.url;
    return String(input);
  }

  function methodOf(input, init) {
    var m = (init && init.method) || (input && typeof input === 'object' && input.method) || 'GET';
    return String(m).toUpperCase();
  }

  // A widget submission: a non-GET call to <MP origin>/widgets/api/...
  function widgetOrigin(url, method) {
    if (method === 'GET' || method === 'HEAD') return null;
    var o = originOf(url);
    if (!o || mpHosts().indexOf(o) < 0) return null;
    var path;
    try { path = new URL(url, location.href).pathname; } catch (e) { return null; }
    return /^\/widgets\/api\//i.test(path) ? o : null;
  }

  // The token request must use the same credentials mode as the submission:
  // browsers keep separate connections for each mode, and with iCloud Private
  // Relay each connection can leave from a different IP address.
  function credentialsOf(input, init) {
    return (init && init.credentials) || (input instanceof Request ? input.credentials : 'same-origin');
  }

  // Gets a new token for every submission. Calls made at the same moment share
  // one request; a retry always gets its own.
  function getToken(origin, mode, isRetry) {
    var key = origin + '|' + mode;
    if (!isRetry && pending[key]) return pending[key];
    var request = nativeFetch(origin + '/widgets/Home/CSRFToken', { credentials: mode, cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('CSRFToken ' + r.status);
        return r.json();
      })
      .then(function (data) {
        if (!data || !data.token) throw new Error('CSRFToken: no token');
        stats.refreshed++;
        // Keep the widgets' own stored token current too. The widgets keep one
        // token per page, so only do this for the page's main MP host.
        if (origin === mpHosts()[0]) {
          try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) { /* storage blocked */ }
        }
        return data.token;
      })
      .catch(function (err) { stats.tokenErrors++; throw err; })
      .finally(function () { if (pending[key] === request) pending[key] = null; });
    if (!isRetry) pending[key] = request;
    return request;
  }

  function withToken(input, init, token) {
    var base = input instanceof Request ? input.headers : undefined;
    var headers = new Headers((init && init.headers) || base || undefined);
    headers.set(HEADER, token);
    return Object.assign({}, init || {}, { headers: headers });
  }

  function isCsrfRejection(resp) {
    if (resp.status !== 403) return Promise.resolve(false);
    return resp.clone().text().then(function (t) { return /csrf/i.test(t); }, function () { return false; });
  }

  window.fetch = function (input, init) {
    var origin = widgetOrigin(urlOf(input), methodOf(input, init));
    if (!origin) return nativeFetch(input, init);

    var spare = input instanceof Request ? input.clone() : input; // a Request body can only be sent once
    var mode = credentialsOf(input, init);

    return getToken(origin, mode, false).then(function (token) {
      return nativeFetch(input, withToken(input, init, token));
    }, function () {
      return nativeFetch(input, init); // couldn't get a token: behave as before
    }).then(function (resp) {
      return isCsrfRejection(resp).then(function (rejected) {
        if (!rejected) return resp;
        stats.retried++;
        return getToken(origin, mode, true).then(function (token) {
          return nativeFetch(spare, withToken(spare, init, token)).then(function (r2) {
            return isCsrfRejection(r2).then(function (again) {
              if (r2.ok) stats.retrySucceeded++;
              else if (again) stats.retryRejectedAgain++;
              else stats.retryOtherStatus++; // e.g. 401 not signed in: the token was accepted
              return r2;
            });
          });
        }, function () { return resp; });
      });
    });
  };

  window.mpCsrfFix = {
    version: '1.1.0',
    status: function () {
      var h = mpHosts();
      return {
        active: h.length > 0,
        mpHosts: h,
        detectedFrom: configured ? 'data-mp-host attribute' : (h.length ? 'MPWidgets.js script tag' : 'not found yet'),
        freshTokens: stats.refreshed,
        tokenErrors: stats.tokenErrors,
        retries: stats.retried,
        retriesSucceeded: stats.retrySucceeded,
        retriesRejectedAgain: stats.retryRejectedAgain,
        retriesOtherStatus: stats.retryOtherStatus
      };
    }
  };
})();
