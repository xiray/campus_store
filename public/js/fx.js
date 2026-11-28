/* 拾集 · 动态交互层（无依赖） */
(function () {
  'use strict';

  const doc = document;
  const $ = (sel, root) => (root || doc).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || doc).querySelectorAll(sel));
  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (name, cls) => `<svg class="ico${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const money = (n) => {
    const v = Number(n) || 0;
    return v % 1 === 0 ? String(v) : v.toFixed(2).replace(/0$/, '');
  };
  const pad = (n) => String(n).padStart(2, '0');

  function timeAgo(ts) {
    if (!ts) return '';
    const diff = Date.now() - ts;
    const m = Math.floor(diff / 60000);
    if (m < 1) return '刚刚';
    if (m < 60) return m + ' 分钟前';
    const h = Math.floor(m / 60);
    if (h < 24) return h + ' 小时前';
    const d = Math.floor(h / 24);
    if (d < 7) return d + ' 天前';
    const date = new Date(ts);
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function timeFull(ts) {
    const d = new Date(ts);
    return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /* ------------------------------------------------ 主题 & 字号 */
  const THEME_BG = { light: '#f7f5f0', dark: '#0f1412' };

  function applyTheme(theme, persist) {
    if (theme === 'dark') doc.documentElement.dataset.theme = 'dark';
    else delete doc.documentElement.dataset.theme;
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_BG[theme] || THEME_BG.light);
    if (persist !== false) {
      try { localStorage.setItem('campus_theme', theme); } catch (e) {}
    }
    doc.dispatchEvent(new CustomEvent('themechange', { detail: { theme } }));
  }

  function currentTheme() {
    return doc.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  let liquidBusy = false;
  function toggleTheme(evt) {
    if (liquidBusy) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    if (reduce) {
      applyTheme(next);
      return;
    }
    const layer = $('#liquid');
    const x = evt && typeof evt.clientX === 'number' ? evt.clientX : window.innerWidth / 2;
    const y = evt && typeof evt.clientY === 'number' ? evt.clientY : 60;
    if (!layer) {
      applyTheme(next);
      return;
    }
    liquidBusy = true;
    layer.style.setProperty('--lx', x + 'px');
    layer.style.setProperty('--ly', y + 'px');
    layer.style.background = THEME_BG[next];
    layer.classList.remove('fade', 'expand');
    layer.style.opacity = '1';
    // 先让过渡从 0 开始，确保每次都能重放
    void layer.offsetWidth;
    layer.classList.add('expand');
    setTimeout(() => {
      applyTheme(next);
      layer.classList.add('fade');
      setTimeout(() => {
        layer.classList.remove('expand', 'fade');
        layer.style.opacity = '';
        liquidBusy = false;
      }, 500);
    }, 570);
  }

  const FONT_CYCLE = ['', 's', 'l'];
  const FONT_NAME = { '': '标准', s: '小', l: '大' };
  function currentFont() {
    const v = doc.documentElement.dataset.fs || '';
    return FONT_CYCLE.includes(v) ? v : '';
  }
  function cycleFont() {
    const cur = currentFont();
    const next = FONT_CYCLE[(FONT_CYCLE.indexOf(cur) + 1) % FONT_CYCLE.length];
    if (next) doc.documentElement.dataset.fs = next;
    else delete doc.documentElement.dataset.fs;
    try { localStorage.setItem('campus_font', next); } catch (e) {}
    showFontIndicator();
    toast(`字号：${FONT_NAME[next]}`, 'ok');
  }
  function showFontIndicator() {
    const el = $('#mFontInd');
    if (el) el.textContent = currentFont() === 's' ? 'A-' : currentFont() === 'l' ? 'A+' : 'A';
  }

  /* ------------------------------------------------ Toast */
  function toast(msg, type) {
    const wrap = $('#toastWrap');
    if (!wrap) return;
    const el = doc.createElement('div');
    el.className = 'toast ' + (type || '');
    el.innerHTML = (type === 'err' ? icon('info') : icon('check')) + `<span>${esc(msg)}</span>`;
    wrap.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 320);
    }, 2600);
  }

  /* ------------------------------------------------ 滑动确认（动态UI 04） */
  function slideConfirm(opts) {
    const o = Object.assign({ label: '滑动确认', doneLabel: '已完成', busyLabel: '处理中…', onConfirm: null }, opts || {});
    const el = doc.createElement('div');
    el.className = 'slide';
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', o.label);
    el.innerHTML =
      '<div class="slide-fill"></div>' +
      `<div class="slide-label">${esc(o.label)}</div>` +
      `<div class="slide-thumb">${icon('arrow-right', 'ico-arrow')}${icon('check', 'ico-check')}</div>`;
    const thumb = el.querySelector('.slide-thumb');
    const label = el.querySelector('.slide-label');
    let p = 0, max = 1, dragging = false, busy = false, done = false, startX = 0;

    function setP(v) {
      p = Math.max(0, Math.min(100, v));
      el.style.setProperty('--p', p.toFixed(2));
      thumb.style.transform = `translateX(${((max * p) / 100).toFixed(1)}px)`;
    }
    function measure() {
      max = Math.max(1, el.clientWidth - 54);
    }
    function reset() {
      done = false;
      busy = false;
      el.classList.remove('done', 'busy', 'dragging');
      label.textContent = o.label;
      setP(0);
    }
    function highlight(v) {
      let text = o.label;
      if (v > 4) text = v >= 96 ? o.busyLabel : `继续滑… ${Math.round(v)}%`;
      label.textContent = text;
    }
    async function finish() {
      if (busy || done) return;
      measure();
      done = true;
      busy = true;
      el.classList.add('done', 'busy');
      setP(100);
      label.textContent = o.busyLabel;
      let result;
      try {
        result = o.onConfirm ? await o.onConfirm() : true;
      } catch (e) {
        console.error(e);
        result = false;
      }
      if (result === false) {
        reset();
        return;
      }
      busy = false;
      el.classList.remove('busy');
      label.textContent = o.doneLabel;
    }

    el.addEventListener('pointerdown', (e) => {
      if (busy || done) return;
      measure();
      dragging = true;
      startX = e.clientX - (max * p) / 100;
      el.classList.add('dragging');
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const next = ((e.clientX - startX) / max) * 100;
      setP(next);
      highlight(p);
    });
    function end() {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('dragging');
      if (p >= 92) finish();
      else {
        setP(0);
        label.textContent = o.label;
      }
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (p >= 60) finish();
        else {
          setP(100);
          label.textContent = o.busyLabel;
          setTimeout(finish, 160);
        }
      }
    });

    el._reset = reset;
    el._finish = finish;
    return el;
  }

  /* ------------------------------------------------ 飞入我的购买（动态UI 05） */
  function flyTo(fromEl, targetSelector) {
    if (!fromEl) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const targets = $$(targetSelector).filter((t) => t.offsetParent !== null && t.getBoundingClientRect().width > 0);
    if (!targets.length) return;
    const src = fromEl.getBoundingClientRect();
    const to = targets[0].getBoundingClientRect();
    if (!src.width || !to.width) return;
    const img = fromEl.tagName === 'IMG' ? fromEl : fromEl.querySelector('img');
    const clone = doc.createElement('img');
    clone.className = 'fly-clone';
    clone.src = img ? img.currentSrc || img.src : '';
    clone.alt = '';
    const size = 110;
    Object.assign(clone.style, {
      left: src.left + src.width / 2 - size / 2 + 'px',
      top: src.top + src.height / 2 - size / 2 + 'px',
      width: size + 'px',
      height: size + 'px',
    });
    doc.body.appendChild(clone);
    const dx = to.left + to.width / 2 - (src.left + src.width / 2);
    const dy = to.top + to.height / 2 - (src.top + src.height / 2);
    const anim = clone.animate(
      [
        { transform: 'translate(0,0) scale(1)', opacity: 1, offset: 0 },
        { transform: `translate(${(dx * 0.3).toFixed(1)}px, ${(dy * 0.15 - 70).toFixed(1)}px) scale(.9)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(.1)`, opacity: 0, offset: 1 },
      ],
      { duration: 860, easing: 'cubic-bezier(.35,.05,.25,1)' }
    );
    anim.onfinish = () => {
      clone.remove();
      targets.forEach((t) => {
        t.animate(
          [
            { transform: 'scale(1)' },
            { transform: 'scale(1.28) rotate(-4deg)' },
            { transform: 'scale(1)' },
          ],
          { duration: 480, easing: 'cubic-bezier(.2,1.6,.4,1)' }
        );
      });
    };
  }

  /* ------------------------------------------------ 磁吸光晕（动态UI 03） */
  let magEl = null;
  function releaseMag() {
    if (!magEl) return;
    magEl.style.setProperty('--mx', '0px');
    magEl.style.setProperty('--my', '0px');
    magEl = null;
  }
  function initMagnetic() {
    if (window.matchMedia('(hover: none)').matches) return;
    doc.addEventListener(
      'pointermove',
      (e) => {
        const card = e.target.closest && e.target.closest('.magnetic');
        if (magEl && magEl !== card) releaseMag();
        if (!card) return;
        magEl = card;
        const r = card.getBoundingClientRect();
        if (!r.width) return;
        const nx = (e.clientX - r.left) / r.width - 0.5;
        const ny = (e.clientY - r.top) / r.height - 0.5;
        card.style.setProperty('--mx', (nx * 6).toFixed(2) + 'px');
        card.style.setProperty('--my', (ny * 5 - 1.5).toFixed(2) + 'px');
        card.style.setProperty('--px', (((e.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
        card.style.setProperty('--py', (((e.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
      },
      { passive: true }
    );
    window.addEventListener('scroll', releaseMag, { passive: true });
    doc.addEventListener('pointerleave', releaseMag);
  }

  /* ------------------------------------------------ 打开/关闭抽屉 & 弹层 */
  function openPanel(id) {
    const el = doc.getElementById(id);
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
  }
  function closePanel(id) {
    const el = doc.getElementById(id);
    if (!el) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
  }

  window.U = {
    $, $$, esc, icon, money, timeAgo, timeFull,
    applyTheme, currentTheme, toggleTheme,
    cycleFont, currentFont, showFontIndicator,
    toast, slideConfirm, flyTo, initMagnetic, openPanel, closePanel,
  };

  /* 初始化 */
  function boot() {
    applyTheme(currentTheme(), false);
    showFontIndicator();
    initMagnetic();
    doc.addEventListener('click', (e) => {
      const close = e.target.closest('[data-close]');
      if (close) closePanel(close.getAttribute('data-close'));
    });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
