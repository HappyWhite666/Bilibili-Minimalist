// ==UserScript==
// @name         B 站首页 · 只留搜索框
// @name:en      Bilibili Search Only
// @namespace    local.bilibili.search.only
// @version      2.1.0
// @description  首页只留一个搜索框，回车直达 B 站搜索结果。跟随系统深浅色。
// @description:en Replace the Bilibili home feed with a single search field.
// @homepageURL  https://github.com/HappyWhite666/Bilibili-Search-Only
// @supportURL   https://github.com/HappyWhite666/Bilibili-Search-Only/issues
// @match        https://www.bilibili.com/*
// @match        https://bilibili.com/*
// @match        https://m.bilibili.com/*
// @match        https://search.bilibili.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(() => {
  'use strict';
  const id = 'bso-search-panel-v2';
  const mobile = location.hostname === 'm.bilibili.com';
  function isHome() {
    return /^\/(?:index\.html?)?$/.test(location.pathname)
      && !location.hash.startsWith('#/')
      && !new URLSearchParams(location.search).has('keyword');
  }
  if (window !== window.top || !isHome()) return;

  const theme = matchMedia('(prefers-color-scheme: dark)');
  let panel = null;
  let cleanup = () => {};

  // 只处理首页上经 fetch 发出的推荐列表 GET。页面切走或浮层消失时直接放行。
  function reduceFeed() {
    const original = window.fetch;
    if (typeof original !== 'function' || typeof Response !== 'function') return () => {};
    const paths = new Set([
      '/x/web-interface/wbi/index/top/feed/rcmd',
      '/x/web-interface/index/top/rcmd',
    ]);
    function filteredFetch(resource, options) {
      if (panel?.isConnected && isHome()) {
        try {
          const request = resource instanceof Request ? resource : null;
          const method = options?.method ?? request?.method ?? 'GET';
          const url = new URL(request ? request.url : resource, location.href);
          if (method === 'GET' && url.origin === 'https://api.bilibili.com' && paths.has(url.pathname)) {
            return Promise.resolve(new Response('{"code":0,"message":"0","data":{"item":[],"has_more":false}}', {
              headers: { 'Content-Type': 'application/json' },
            }));
          }
        } catch { /* 让浏览器处理不识别的输入 */ }
      }
      return Reflect.apply(original, this, arguments);
    }
    try { window.fetch = filteredFetch; } catch { /* 独立沙箱可能不允许覆盖 fetch */ }
    return () => {
      if (window.fetch === filteredFetch) window.fetch = original;
    };
  }

  function visible(el) {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return r.width > 32 && r.height > 20 && r.left >= -1 && r.right <= innerWidth + 1
      && r.bottom > 0 && r.top < innerHeight && style.visibility === 'visible'
      && Number(style.opacity) > 0;
  }

  function unmount() {
    panel?.remove();
    panel = null;
    cleanup();
    cleanup = () => {};
  }

  function mount() {
    if (document.getElementById(id)) return;
    const host = document.createElement('div');
    host.id = id;
    host.lang = 'zh-CN';
    const shadow = host.attachShadow({ mode: 'open' });
    const form = document.createElement('form');
    const input = document.createElement('input');
    const button = document.createElement('button');
    form.setAttribute('role', 'search');
    form.autocomplete = 'off';
    input.type = 'search';
    input.placeholder = '搜索哔哩哔哩';
    input.setAttribute('aria-label', input.placeholder);
    input.enterKeyHint = 'search';
    input.autocomplete = 'off';
    input.spellcheck = false;
    button.type = 'submit';
    button.textContent = '搜索';

    host.style.cssText = `
      all:initial!important; display:flex!important; position:fixed!important;
      inset:0!important; width:100%!important; height:100%!important;
      box-sizing:border-box!important; padding:0 5vw 12vh!important;
      align-items:center!important; justify-content:center!important;
      z-index:2147483647!important; background:transparent!important;
      visibility:visible!important; opacity:1!important; pointer-events:auto!important;
      overflow:hidden!important; overscroll-behavior:contain!important;
    `;
    form.style.cssText = `
      box-sizing:border-box; display:flex; align-items:center; width:100%; max-width:600px;
      padding:5px; margin:0; border-radius:32px; border:1px solid var(--edge);
      background:var(--box); box-shadow:0 6px 24px #16294112;
    `;
    input.style.cssText = `
      appearance:none; min-width:0; flex:1; padding:0 10px 0 16px; height:46px;
      outline:none; border:0; font:17px/1.45 system-ui,sans-serif;
      color:var(--ink); background:transparent;
    `;
    button.style.cssText = `
      appearance:none; flex:none; padding:0 20px; height:44px; cursor:pointer;
      border-radius:24px; border:0; background:#007aa5; color:#fff;
      font:600 16px system-ui,sans-serif;
    `;
    function paint() {
      const dark = theme.matches;
      form.style.colorScheme = dark ? 'dark' : 'light';
      form.style.setProperty('--ink', dark ? '#f3f6fb' : '#19222e');
      form.style.setProperty('--edge', dark ? '#46515d' : '#d3dce6');
      form.style.setProperty('--box', dark ? '#212731' : '#fff');
      host.style.setProperty('background', dark ? '#13161b' : '#f8fafc', 'important');
    }
    input.addEventListener('focus', () => { form.style.borderColor = '#00aeec'; });
    input.addEventListener('blur', () => { form.style.borderColor = 'var(--edge)'; });
    for (const type of ['keydown', 'keypress', 'keyup']) {
      form.addEventListener(type, event => event.stopPropagation());
    }
    form.addEventListener('submit', event => {
      event.preventDefault();
      event.stopPropagation();
      const keyword = input.value.trim();
      if (!keyword) { input.focus(); return; }
      const url = new URL(mobile ? 'https://m.bilibili.com/search' : 'https://search.bilibili.com/all');
      url.searchParams.set('keyword', keyword);
      location.assign(url.href);
    });
    form.append(input, button);
    shadow.appendChild(form);
    panel = host;
    document.documentElement.appendChild(host);

    // 先确认表单已经排版。任何一步失败都保留原页面。
    if (![host, form, input, button].every(visible)) return unmount();
    paint();
    const css = document.createElement('style');
    css.textContent = `
      :root:has(> #${id}) { overflow:hidden!important; }
      :root:has(> #${id}) > body { display:none!important; }
    `;
    host.appendChild(css);
    theme.addEventListener?.('change', paint);
    const restore = reduceFeed();
    cleanup = () => {
      theme.removeEventListener?.('change', paint);
      restore();
    };
    if (matchMedia('(pointer:fine)').matches) input.focus({ preventScroll: true });
  }

  function sync() {
    if (!isHome() || (panel && !panel.isConnected)) unmount();
    if (!isHome() || panel || !document.body) return;
    try { mount(); } catch (error) {
      unmount();
      console.warn('[Bilibili Search Only] 已保留原页面', error);
    }
  }

  if (!document.body) {
    const observer = new MutationObserver(() => {
      if (!document.body) return;
      observer.disconnect();
      sync();
    });
    observer.observe(document, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', sync, { once: true });
  } else {
    sync();
  }
  for (const type of ['pageshow', 'popstate', 'hashchange']) window.addEventListener(type, sync);
  window.navigation?.addEventListener('currententrychange', sync);
})();
