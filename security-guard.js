/* Passive anti-bot, anti-clone, CSP/integrity watchdog & privacy-preserving anomaly telemetry. */
(() => {
  'use strict';
  const CANONICAL_HOST = 'arthurji-cuhk.github.io';
  const MAX_REPORTS_PER_LOAD = 5;
  const ALLOWED_SCRIPTS = new Set([
    'config.js', 'content.js', 'numbers.js', 'app.js', 'research.js',
    'gallery.js', 'visitor-globe-geo.js', 'visitor-globe.js',
    'visitor-counter.js', 'security-guard.js'
  ]);
  const BOT_UA_RE = /(gptbot|oai-searchbot|chatgpt-user|claudebot|claude-web|anthropic-ai|google-extended|applebot-extended|meta-external|bytespider|perplexity|ccbot|amazonbot|cohere-ai|diffbot|omgili|youbot|ai2bot|timpibot|webzio|imagesift|img2dataset|deepseekbot|mistralai|pangubot|petalbot|scrapy|headlesschrome|phantomjs|selenium|puppeteer|playwright|python-requests|python-urllib|curl\/|wget\/|go-http-client|semrush|ahrefs|mj12bot|dotbot|blexbot|ia_archiver|archive\.org_bot)/i;

  const sessionEvents = [];
  const sentKeys = new Set();
  let reportCount = 0;

  function reportEndpoint() {
    try {
      const raw = window.SITE_CONFIG?.securityReportEndpoint;
      if (!raw) return null;
      const u = new URL(raw);
      return u.protocol === 'https:' && u.pathname === '/security-report' && !u.search && !u.hash ? u.href : null;
    } catch { return null; }
  }
  const REPORT_URL = reportEndpoint();

  function sanitize(str, maxLen = 200) {
    return String(str || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
  }

  function recordAnomaly(eventType, detail = '') {
    const cleanType = sanitize(eventType, 48);
    const cleanDetail = sanitize(detail, 220);
    const dedupeKey = `${cleanType}|${cleanDetail}`;
    if (sentKeys.has(dedupeKey)) return;
    sentKeys.add(dedupeKey);

    const entry = {
      eventType: cleanType,
      detail: cleanDetail,
      path: sanitize(location.pathname, 120),
      at: new Date().toISOString()
    };
    sessionEvents.push(entry);
    if (sessionEvents.length > 20) sessionEvents.shift();

    if (!REPORT_URL || reportCount >= MAX_REPORTS_PER_LOAD) return;
    if (location.protocol !== 'https:') return;
    reportCount += 1;

    try {
      fetch(REPORT_URL, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        keepalive: true,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          eventType: entry.eventType,
          detail: entry.detail,
          path: entry.path
        })
      }).catch(() => {});
    } catch {}
  }

  // 1. Passive bot & headless automation fingerprint detection (never blocks real humans).
  function detectBotSignals() {
    const signals = [];
    const ua = navigator.userAgent || '';
    if (BOT_UA_RE.test(ua)) signals.push('ua_matcher');
    if (navigator.webdriver === true) signals.push('webdriver');
    if (window._phantom || window.callPhantom || window.__nightmare) signals.push('phantom');
    if (window.__playwright || window.__pw_manual || window.__puppeteer_evaluation_script__) signals.push('playwright_puppeteer');
    if (Object.keys(document).some(k => /^\$cdc_|^\$wdc_/.test(k))) signals.push('chromedriver_cdc');
    if (navigator.webdriver === true && (!navigator.languages || navigator.languages.length === 0)) signals.push('empty_languages');
    return signals;
  }

  const botSignals = detectBotSignals();
  const botDetected = botSignals.length > 0;
  if (botDetected) {
    recordAnomaly('bot_detected', `signals=${botSignals.join(',')}`);
  }

  // 2. Clickjacking / unauthorized iframe embedding guard.
  try {
    if (window.top !== window.self) {
      recordAnomaly('frame_embedding', `ancestor_blocked host=${location.hostname}`);
      try { window.top.location.replace(location.href); } catch {
        document.documentElement.setAttribute('data-framed', 'blocked');
      }
    }
  } catch {
    recordAnomaly('frame_embedding', 'cross_origin_frame');
  }

  // 3. Domain clone / phishing mirror canary.
  const host = (location.hostname || '').toLowerCase();
  const isLocalDev = host === 'localhost' || host === '127.0.0.1' || host === '';
  if (location.protocol === 'https:' && !isLocalDev && host !== CANONICAL_HOST) {
    recordAnomaly('domain_clone_detected', `cloned_host=${host}`);
  }

  // 4. Native CSP violation listener.
  document.addEventListener('securitypolicyviolation', event => {
    const directive = sanitize(event.violatedDirective || event.effectiveDirective, 60);
    let blocked = sanitize(event.blockedURI, 120);
    try {
      if (blocked && /^https?:/i.test(blocked)) {
        const bu = new URL(blocked);
        blocked = `${bu.origin}${bu.pathname}`.slice(0, 120);
      }
    } catch {}
    recordAnomaly('csp_violation', `dir=${directive} uri=${blocked || 'inline'}`);
  });

  // 5. Runtime error watchdog (only flags errors originating from first-party scripts).
  window.addEventListener('error', event => {
    const src = sanitize(event.filename, 120);
    if (!src || !src.includes(location.origin)) return;
    const file = src.split('/').pop()?.split('?')[0] || 'unknown';
    recordAnomaly('runtime_error', `${file}:${event.lineno || 0} ${sanitize(event.message, 100)}`);
  });

  // 6. Hydrate obfuscated email links so raw addresses never appear in static HTML.
  function hydrateEmailLinks() {
    const rev = s => String(s || '').split('').reverse().join('');
    document.querySelectorAll('[data-em-u][data-em-d]').forEach(node => {
      const address = `${rev(node.dataset.emU)}@${rev(node.dataset.emD)}`;
      const subj = node.dataset.emSubj ? `?subject=${encodeURIComponent(node.dataset.emSubj)}` : '';
      if (node.tagName === 'A') {
        node.setAttribute('href', `mailto:${address}${subj}`);
        if (node.dataset.emShow === 'true') {
          node.textContent = `${address} ↗`;
        }
      }
    });
  }

  // 7. Invisible honeypot trap (hidden offscreen & aria-hidden; only automated scrapers hit it).
  function bindHoneypot() {
    const trap = document.getElementById('secTrap');
    if (trap) {
      const trigger = event => {
        event.preventDefault();
        recordAnomaly('honeypot_triggered', `event=${event.type}`);
      };
      trap.addEventListener('click', trigger);
      trap.addEventListener('focus', trigger);
    }
    if (location.hash === '#archive-index') {
      recordAnomaly('honeypot_triggered', 'hash=#archive-index');
    }
  }

  // 8. Script inventory integrity watchdog.
  function auditLoadedScripts() {
    const unexpected = [];
    document.querySelectorAll('script[src]').forEach(script => {
      try {
        const u = new URL(script.src, location.href);
        const base = u.pathname.split('/').pop() || '';
        if (u.origin !== location.origin || !ALLOWED_SCRIPTS.has(base)) {
          unexpected.push(`${u.origin}${u.pathname}`.slice(0, 100));
        }
      } catch {
        unexpected.push('invalid_src');
      }
    });
    if (unexpected.length > 0) {
      recordAnomaly('unexpected_script', unexpected.slice(0, 3).join(';'));
    }
  }

  // 9. Bulk content-scraping detection & personal photo drag/save protection.
  document.addEventListener('copy', () => {
    try {
      const sel = window.getSelection?.()?.toString() || '';
      if (sel.length >= 3500) {
        recordAnomaly('bulk_copy_detected', `chars=${sel.length}`);
      }
    } catch {}
  });
  document.addEventListener('contextmenu', event => {
    if (event.target instanceof HTMLImageElement && event.target.closest('.portrait, #lifeGallery')) {
      event.preventDefault();
    }
  });
  document.addEventListener('dragstart', event => {
    if (event.target instanceof HTMLImageElement && event.target.closest('.portrait, #lifeGallery, .care-scene, .rx-ring-visual')) {
      event.preventDefault();
    }
  });

  function init() {
    hydrateEmailLinks();
    bindHoneypot();
    auditLoadedScripts();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, {once: true});
  } else {
    init();
  }

  window.SiteSecurity = Object.freeze({
    isBot: () => botDetected,
    getSignals: () => [...botSignals],
    getSessionLog: () => sessionEvents.map(item => ({...item})),
    reportAnomaly: (type, detail) => recordAnomaly(type, detail)
  });
})();
