// Run with node --test tests/home.test.cjs (Node.js 18+).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Script } = require('node:vm');
const source = readFileSync(join(__dirname, '..', 'Bilibili-Minimalist.user.js'), 'utf8');
const script = new Script(source);

test('installation link and userscript metadata use the same repository and file', () => {
  const repo = 'HappyWhite666/Bilibili-Minimalist';
  const raw = `https://raw.githubusercontent.com/${repo}/main/Bilibili-Minimalist.user.js`;
  const header = source.split('// ==/UserScript==')[0];
  const meta = Object.fromEntries([...header.matchAll(/^\/\/ @(\w+) +(.+)$/gm)].map(m => [m[1], m[2]]));
  assert.equal(meta.name, 'Bilibili Minimalist');
  assert.equal(meta.homepageURL, `https://github.com/${repo}`);
  assert.equal(meta.supportURL, `${meta.homepageURL}/issues`);
  assert.equal(meta.updateURL, raw);
  assert.equal(meta.downloadURL, raw);
  const readme = readFileSync(join(__dirname, '..', 'README.md'), 'utf8');
  assert.ok(readme.includes(`[安装脚本](${raw})`));
  assert.ok(readme.includes(`[反馈问题](${meta.supportURL})`));
});

// Minimal DOM model. Layout and browser extension injection need a real browser.
function page(path = 'www.bilibili.com/', mode = '', program = script) {
  const location = new URL('https://' + path);
  const events = {};
  function listen(type, fn) {
    const previous = events[type];
    events[type] = () => { previous?.(); fn(); };
  }
  const theme = {
    matches: false,
    addEventListener(_, fn) { this.paint = fn; },
    removeEventListener() { delete this.paint; },
  };
  let observer;
  location.assign = href => { location.next = new URL(href); };
  const fetch = async () => 'network';
  const window = { fetch, addEventListener: listen, navigation: { addEventListener: listen } };
  window.top = mode === 'frame' ? {} : window;
  class Element {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.events = {};
      this.style = { setProperty(k, v) { this[k] = v; } };
    }
    setAttribute(k, v) { this[k] = v; }
    append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
    appendChild(node) { node.parent = this; this.children.push(node); }
    get isConnected() { return Boolean(this.parent); }
    attachShadow() {
      if (mode === 'unsupported') throw Error('no shadow DOM');
      this.shadowRoot = new Element('shadow');
      return this.shadowRoot;
    }
    getBoundingClientRect() {
      if (mode === 'error') throw Error('no layout');
      const width = mode === 'hidden' && this.tag === 'input' ? 0 : 250;
      return { width, height: 44, left: 0, right: width, top: 200, bottom: 244 };
    }
    remove() {
      if (this.parent) this.parent.children = this.parent.children.filter(el => el !== this);
      this.parent = null;
    }
    addEventListener(type, fn) { this.events[type] = fn; }
    focus() { this.focused = true; }
  }
  const root = new Element('html');
  const body = new Element('body');
  const head = new Element('head');
  const document = {
    head,
    documentElement: mode === 'before-root' ? null : root,
    createElement: tag => new Element(tag),
    getElementById: id => [...head.children, ...root.children].find(el => el.id === id),
    addEventListener: listen,
  };
  function parseBody() { document.body = body; root.appendChild(body); }
  if (mode !== 'delayed') parseBody();
  class MutationObserver {
    constructor(fn) { observer = fn; }
    observe() {}
    disconnect() { observer = null; }
  }
  program.runInNewContext({
    window, document, location, URL, URLSearchParams, Request, Response, MutationObserver,
    matchMedia: () => theme, innerWidth: 390, innerHeight: 844,
    getComputedStyle: () => ({ opacity: '1', visibility: 'visible' }),
    console: { warn() {} },
  });
  if (mode === 'before-root') {
    assert.equal(head.children.length, 0);
    document.documentElement = root;
    observer();
    assert.equal(observer, null);
    events.DOMContentLoaded();
  }
  if (mode === 'delayed') {
    assert.equal(root.children.length, 0);
    parseBody();
    observer();
    assert.equal(observer, null);
    events.DOMContentLoaded();
  }
  assert.equal(root.children[0], body);
  return { root, head, location, window, fetch, events, theme };
}

test('homepages, encoded keywords, blank submissions and mobile routing', () => {
  for (const host of ['bilibili.com', 'www.bilibili.com', 'm.bilibili.com', 'search.bilibili.com']) {
    for (const suffix of ['/', '/?spm_id_from=333.1', '/index.html', '/#top']) {
      const { root, location } = page(host + suffix);
      const [form] = root.children[1].shadowRoot.children;
      const [input, button] = form.children;
      assert.equal(input.type, 'search');
      assert.equal(button.type, 'submit');
      for (const q of [' ', '', '  C++ 复习 #22 & 3/?  ', '卷积神经网络', '100% = 🎵 + {2}']) {
        input.value = q;
        location.next = null;
        let cancelled = false;
        form.events.submit({ preventDefault() { cancelled = true; }, stopPropagation() {} });
        assert.ok(cancelled);
        if (!q.trim()) { assert.equal(location.next, null); continue; }
        const url = location.next;
        assert.equal(url.origin + url.pathname, host === 'm.bilibili.com'
          ? 'https://m.bilibili.com/search' : 'https://search.bilibili.com/all');
        assert.deepEqual([...url.searchParams], [['keyword', q.trim()]]);
      }
    }
  }
});

test('no search panel or fetch wrapper on videos, results, hash routes or frames', () => {
  for (const path of ['www.bilibili.com/video/BV1x', 'www.bilibili.com/v/popular/all',
    'm.bilibili.com/search?keyword=test', 'search.bilibili.com/all?keyword=test',
    'search.bilibili.com/?keyword=test', 'www.bilibili.com/#/video']) {
    const p = page(path);
    assert.equal(p.root.children.length, 1);
    assert.equal(p.window.fetch, p.fetch);
  }
  assert.equal(page(undefined, 'frame').root.children.length, 1);
});

test('delayed body and display failures', () => {
  assert.equal(page(undefined, 'delayed').root.children.length, 2);
  for (const mode of ['unsupported', 'error', 'hidden']) {
    const p = page(undefined, mode);
    assert.equal(p.root.children.length, 1);
    assert.equal(p.window.fetch, p.fetch);
  }
});

test('live dark mode, back navigation and no duplicate panels', () => {
  const p = page();
  p.theme.matches = true;
  p.theme.paint();
  assert.equal(p.root.children[1].style.background, '#13161b');
  p.location.hash = '#/video';
  p.events.hashchange();
  assert.equal(p.root.children.length, 1);
  assert.equal(p.window.fetch, p.fetch);
  assert.equal(p.theme.paint, undefined);
  p.location.hash = '';
  p.events.popstate();
  p.events.pageshow();
  assert.equal(p.root.children.length, 2);
});

test('only matching feed GETs while mounted, including Request objects', async () => {
  const p = page();
  const feed = 'https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd';
  const other = 'https://api.bilibili.com/x/web-interface/index/top/rcmd';
  for (const input of [feed + '?a=1', new Request(feed), new URL(other)]) {
    const response = await p.window.fetch(input);
    assert.deepEqual((await response.json()).data.item, []);
  }
  for (const input of [feed + '2', feed.replace('api.', 'other.'), '/search', new Request(feed, {method: 'POST'})]) {
    assert.equal(await p.window.fetch(input), 'network');
  }
  assert.equal(await p.window.fetch(feed, {method: 'POST'}), 'network');
  p.root.children[1].remove();
  assert.equal(await p.window.fetch(feed), 'network');
});

test('comment styles on content pages, without home takeover or network changes', () => {
  for (const path of ['www.bilibili.com/video/BV1', 'www.bilibili.com/bangumi/play/ep1',
    'www.bilibili.com/list/watchlater', 'www.bilibili.com/read/cv12', 'www.bilibili.com/opus/123',
    't.bilibili.com/', 't.bilibili.com/123', 'space.bilibili.com/123/dynamic', 'm.bilibili.com/video/BV1']) {
    const p = page(path);
    assert.equal(p.root.children.length, 1);
    assert.equal(p.window.fetch, p.fetch);
    assert.equal(p.head.children.length, 1);
    const [style] = p.head.children;
    assert.equal(style.tag, 'style');
    assert.match(style.textContent, /display: none !important/);
    const rules = style.textContent.split('{')[0].trim().split(',\n');
    for (const selector of ['bili-comments', '#commentapp', '#comment', '.comment-container',
      '.bili-dyn-item__footer .bili-dyn-action.comment']) assert.ok(rules.includes(selector));
    assert.equal(rules.includes('.reply-list'), path.startsWith('m.'));
    assert.doesNotMatch(style.textContent, /danmaku|danmu|video-desc|video-pod|bili-dyn-item__main|recommend-list/);
  }
});

test('early injection, repeated navigation and cleanup outside content pages', () => {
  const p = page('www.bilibili.com/video/BV2', 'before-root');
  p.events.pageshow();
  assert.equal(p.head.children.length, 1);
  p.location.pathname = '/v/popular/all';
  p.events.currententrychange();
  assert.equal(p.head.children.length, 0);
  p.location.pathname = '/read/cv1';
  p.events.popstate();
  assert.equal(p.head.children.length, 1);
  for (const path of ['www.bilibili.com/', 'www.bilibili.com/v/popular/all',
    'search.bilibili.com/all?keyword=video', 'www.bilibili.com/videogame']) {
    assert.equal(page(path).head.children.length, 0);
  }
  assert.equal(page('www.bilibili.com/video/BV1', 'frame').head.children.length, 0);
});

test('the two switches work independently', () => {
  const noCommentsFilter = new Script(source.replace('HIDE_COMMENTS = true', 'HIDE_COMMENTS = false'));
  const noHome = new Script(source.replace('SEARCH_ONLY = true', 'SEARCH_ONLY = false'));
  const video = 'www.bilibili.com/video/BV1';
  assert.equal(page(video, '', noCommentsFilter).head.children.length, 0);
  assert.equal(page(undefined, '', noCommentsFilter).root.children.length, 2);
  assert.equal(page(video, '', noHome).head.children.length, 1);
  assert.equal(page(undefined, '', noHome).root.children.length, 1);
});
