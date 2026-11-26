// Brief view tracking + forward gate, with no server: runs entirely in the browser.
// Hosting: GitHub Pages (static files only). Data: Mixpanel.
//
// Personal link: /<brief>/?r=<token>, one random token per recap recipient. Nothing
// about the recipient is published with the page; R17 keeps who owns each token in the
// sales repo (recipients.json).
//
// On a device that has no identity for this brief yet, everyone, the recipient included,
// gives name and work email once. The browser makes a new token for that device and puts
// name + email on its Mixpanel profile and Gate Submitted event, with via_token = the link
// they came in on. R8 matches the email: the recipient's own email = the recipient;
// any other email = someone the link was forwarded to.
(function () {
  'use strict';
  var cfg = window.BRIEF_CONFIG || {};
  var BRIEF = document.body.getAttribute('data-brief');
  var started = Date.now();
  var maxScroll = 0;
  var TOKEN_RE = /^[a-z0-9]{6,12}$/;
  var EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

  function store(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; }
  }
  function randomToken() {
    var alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    var a = new Uint8Array(8); crypto.getRandomValues(a);
    var t = ''; for (var i = 0; i < a.length; i++) t += alphabet[a[i] % alphabet.length];
    return t;
  }
  function deviceId() {
    var d = store('tlb_device');
    if (!d) { var a = new Uint8Array(12); crypto.getRandomValues(a); d = Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); store('tlb_device', d); }
    return d;
  }

  var device = deviceId();
  var mineKey = 'tlb_token:' + BRIEF;
  var mine = store(mineKey);
  var urlToken = (new URLSearchParams(location.search).get('r') || '').toLowerCase();
  if (!TOKEN_RE.test(urlToken)) urlToken = '';

  var mpOptions = { api_payload_format: 'json', persistence: 'localStorage', track_pageview: false, batch_flush_interval_ms: 1000, ip: true };
  if (cfg.mixpanelHost) mpOptions.api_host = cfg.mixpanelHost; // only the local test relay sets this
  mixpanel.init(cfg.mixpanelToken, mpOptions);
  mixpanel.register({ brief: BRIEF, device: device });

  var gate = document.getElementById('gate');

  function reveal() { document.documentElement.classList.remove('gated'); gate.hidden = true; }
  function setUrlToken(t) {
    var u = new URL(location.href);
    u.searchParams.set('r', t);
    history.replaceState(null, '', u.toString());
  }

  function startTracking(token, viaToken, extra) {
    if (token) mixpanel.identify(token);
    var props = { visitor_token: token || null, via_token: viaToken || null };
    for (var k in (extra || {})) props[k] = extra[k];
    mixpanel.track('Brief Viewed', props);

    var seen = {};
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var id = e.target.getAttribute('data-section');
        // Read = half the section on screen, or, for a section taller than the screen,
        // the section filling half the screen.
        var read = e.intersectionRatio >= 0.5 || e.intersectionRect.height >= 0.5 * window.innerHeight;
        if (e.isIntersecting && read && !seen[id]) { seen[id] = true; mixpanel.track('Section Viewed', { visitor_token: token || null, section: id }); }
      });
    }, { threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] });
    document.querySelectorAll('[data-section]').forEach(function (s) { io.observe(s); });

    window.addEventListener('scroll', function () {
      var h = document.documentElement;
      var pct = Math.round(100 * (h.scrollTop + h.clientHeight) / h.scrollHeight);
      if (pct > maxScroll) maxScroll = pct;
    }, { passive: true });

    var left = false;
    function leave() {
      if (left) return; left = true;
      mixpanel.track('Brief Left', { visitor_token: token || null, seconds_on_page: Math.round((Date.now() - started) / 1000), max_scroll_pct: maxScroll },
        { transport: 'sendBeacon', send_immediately: true });
    }
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') leave(); });
  }

  function showForm(viaToken) {
    gate.hidden = false;
    mixpanel.track('Gate Shown', { via_token: viaToken || null });
    var form = gate.querySelector('form');
    var msg = gate.querySelector('[data-gate-error]');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var name = form.elements.name.value.trim().slice(0, 120);
      var email = form.elements.email.value.trim().toLowerCase();
      if (!name || !EMAIL_RE.test(email)) { msg.textContent = 'Please enter your name and a work email.'; return; }
      var t = randomToken();
      store(mineKey, t);
      setUrlToken(t);
      mixpanel.identify(t);
      mixpanel.people.set({ $name: name, $email: email, via_token: viaToken || null, brief: BRIEF });
      mixpanel.track('Gate Submitted', { via_token: viaToken || null, visitor_token: t, name: name, email: email });
      reveal();
      startTracking(t, viaToken);
    });
  }

  if (mine) {
    // This device already belongs to someone for this brief.
    reveal();
    if (urlToken !== mine) setUrlToken(mine);
    startTracking(mine, null, urlToken && urlToken !== mine ? { opened_link_of: urlToken } : null);
  } else {
    // New device: everyone gives name and work email once, whichever link they came in on.
    showForm(urlToken);
  }
})();
