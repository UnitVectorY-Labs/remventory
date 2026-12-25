// Self-contained unit test for internal/httpapi/static/pwa.js using only Node built-ins.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const pwaSource = readFileSync(path.resolve(__dirname, '../internal/httpapi/static/pwa.js'), 'utf8');

function createElement(id, tag = 'div') {
  const listeners = new Map();
  const el = {
    id,
    tagName: tag.toUpperCase(),
    hidden: true,
    open: false,
    textContent: '',
    children: [],
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    click() {
      for (const fn of listeners.get('click') || []) fn({ target: el });
    },
    replaceChildren(...nodes) {
      el.children = nodes;
    },
    appendChild(node) {
      el.children.push(node);
    },
    showModal() {
      el.open = true;
    },
    close() {
      el.open = false;
    },
    setAttribute(name) {
      if (name === 'open') el.open = true;
    },
  };
  return el;
}

function runPWA({
  userAgent = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
  platform = 'Linux armv8l',
  maxTouchPoints = 5,
  standaloneNav = false,
  standaloneMedia = false,
  coarsePointer = true,
  initialStorage = {},
} = {}) {
  const elements = {
    '#install-banner': createElement('install-banner', 'aside'),
    '#install-banner-text': createElement('install-banner-text', 'p'),
    '#install-banner-action': createElement('install-banner-action', 'button'),
    '#install-banner-dismiss': createElement('install-banner-dismiss', 'button'),
    '#install-app-trigger': createElement('install-app-trigger', 'button'),
    '#install-guide-modal': createElement('install-guide-modal', 'dialog'),
    '#install-guide-steps': createElement('install-guide-steps', 'ol'),
    '#close-install-guide': createElement('close-install-guide', 'button'),
    '#install-guide-done': createElement('install-guide-done', 'button'),
  };

  const storageMap = new Map(Object.entries(initialStorage));
  const localStorage = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
  };

  const winListeners = new Map();
  const swRegistrations = [];
  const navigator = {
    userAgent,
    platform,
    maxTouchPoints,
    standalone: standaloneNav,
    serviceWorker: {
      register(url, opts) {
        swRegistrations.push({ url, opts });
        return Promise.resolve({});
      },
    },
  };

  const windowObj = {
    navigator,
    localStorage,
    matchMedia(query) {
      const matches = (query === '(display-mode: standalone)' && standaloneMedia) ||
        (query === '(pointer: coarse)' && coarsePointer);
      return { matches, addEventListener() {} };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of winListeners.get(type) || []) fn(event);
    },
  };

  const document = {
    querySelector(sel) { return elements[sel] || null; },
    createElement(tag) { return createElement('', tag); },
  };

  const context = vm.createContext({ window: windowObj, document, navigator, localStorage });
  new vm.Script(pwaSource).runInContext(context);

  return { window: windowObj, elements, storageMap, swRegistrations };
}

(async () => {
  // 1. Android: beforeinstallprompt shows gentle banner & sidebar trigger; dismissal persists.
  {
    const env = runPWA();
    assert.equal(env.swRegistrations.length, 1);
    assert.equal(env.swRegistrations[0].url, '/sw.js');
    assert.equal(env.elements['#install-banner'].hidden, true, 'Hidden before install prompt');
    assert.equal(env.elements['#install-app-trigger'].hidden, true);

    let prevented = false;
    let prompted = false;
    env.window.dispatch('beforeinstallprompt', {
      preventDefault() { prevented = true; },
      prompt() { prompted = true; return Promise.resolve(); },
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    assert.equal(prevented, true);
    assert.equal(env.elements['#install-banner'].hidden, false);
    assert.equal(env.elements['#install-banner-action'].textContent, 'Install');
    assert.equal(env.elements['#install-app-trigger'].hidden, false);

    // Dismissing hides banner permanently, keeps quiet sidebar trigger available.
    env.elements['#install-banner-dismiss'].click();
    assert.equal(env.elements['#install-banner'].hidden, true);
    assert.equal(env.storageMap.get('remventory-install-dismissed'), '1');
    assert.equal(env.elements['#install-app-trigger'].hidden, false);

    // Clicking sidebar trigger invokes native prompt and hides everything when accepted.
    env.elements['#install-app-trigger'].click();
    await new Promise(r => setImmediate(r));
    assert.equal(prompted, true);
    assert.equal(env.elements['#install-app-trigger'].hidden, true);
    assert.equal(env.elements['#install-banner'].hidden, true);
  }

  // 2. Android: previously dismissed banner never reappears automatically.
  {
    const env = runPWA({ initialStorage: { 'remventory-install-dismissed': '1' } });
    env.window.dispatch('beforeinstallprompt', {
      preventDefault() {},
      prompt() { return Promise.resolve(); },
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    });
    assert.equal(env.elements['#install-banner'].hidden, true, 'Must not nag after dismissal');
    assert.equal(env.elements['#install-app-trigger'].hidden, false, 'Quiet opt-in remains available');
  }

  // 3. Desktop browser: never shows banner, only quiet sidebar trigger.
  {
    const env = runPWA({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      platform: 'Linux x86_64',
      maxTouchPoints: 0,
      coarsePointer: false,
    });
    env.window.dispatch('beforeinstallprompt', {
      preventDefault() {},
      prompt() { return Promise.resolve(); },
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    });
    assert.equal(env.elements['#install-banner'].hidden, true);
    assert.equal(env.elements['#install-app-trigger'].hidden, false);
  }

  // 4. iPhone Safari: shows gentle banner with "How to add" and opens Safari guide modal.
  {
    const env = runPWA({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
    });
    assert.equal(env.elements['#install-banner'].hidden, false);
    assert.equal(env.elements['#install-banner-action'].textContent, 'How to add');
    assert.equal(env.elements['#install-app-trigger'].hidden, false);

    env.elements['#install-banner-action'].click();
    assert.equal(env.elements['#install-guide-modal'].open, true);
    assert.equal(env.elements['#install-guide-steps'].children.length, 3);
    assert(env.elements['#install-guide-steps'].children[0].textContent.includes('Safari'));

    env.elements['#install-guide-done'].click();
    assert.equal(env.elements['#install-guide-modal'].open, false);
    assert.equal(env.elements['#install-banner'].hidden, true);
    assert.equal(env.storageMap.get('remventory-install-dismissed'), '1');
  }

  // 5. iPadOS (MacIntel + touch) & iOS Chrome (CriOS) detection.
  {
    const ipad = runPWA({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    });
    assert.equal(ipad.elements['#install-banner'].hidden, false);

    const iosChrome = runPWA({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.0.0 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
    });
    iosChrome.elements['#install-banner-action'].click();
    assert(iosChrome.elements['#install-guide-steps'].children[1].textContent.includes('Safari'));
  }

  // 6. Standalone mode (already installed): hides everything on both Android and iOS.
  {
    const androidStandalone = runPWA({ standaloneMedia: true });
    androidStandalone.window.dispatch('beforeinstallprompt', { preventDefault() {} });
    assert.equal(androidStandalone.elements['#install-banner'].hidden, true);
    assert.equal(androidStandalone.elements['#install-app-trigger'].hidden, true);

    const iosStandalone = runPWA({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
      platform: 'iPhone',
      standaloneNav: true,
    });
    assert.equal(iosStandalone.elements['#install-banner'].hidden, true);
    assert.equal(iosStandalone.elements['#install-app-trigger'].hidden, true);
  }

  console.log('PASS: PWA install hint, Android prompt, iOS/iPadOS guide, dismissal, and standalone mode');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
