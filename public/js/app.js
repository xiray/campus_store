/* 拾集 · 主站应用 */
(function () {
  'use strict';

  const { $, $$, esc, icon, money, timeAgo, timeFull, toast, slideConfirm, flyTo, openPanel, closePanel } = U;
  const main = $('#main');
  const S = {
    me: null,
    unread: 0,
    favCount: 0,
    pendingApps: 0,
    categories: [],
    feed: { q: '', category: '全部', sort: 'rep', days: 0, minPrice: '', maxPrice: '', page: 1 },
    currentItem: null,
    sell: null,
    chat: { orderId: null, timer: null },
    renderSeq: 0,
    noticed: [],
  };

  /* ---------------------------------------------------------------- 基础 */
  async function api(path, opts) {
    const o = opts || {};
    const res = await fetch(path, {
      method: o.method || 'GET',
      credentials: 'same-origin',
      headers: o.body ? { 'Content-Type': 'application/json' } : undefined,
      body: o.body ? JSON.stringify(o.body) : undefined,
    });
    let data = {};
    try {
      data = await res.json();
    } catch (e) {}
    if (!res.ok) {
      const err = new Error(data.error || `请求失败（${res.status}）`);
      err.status = res.status;
      throw err;
    }
    return data;
  }
  const post = (path, body) => api(path, { method: 'POST', body: body || {} });
  const del = (path) => api(path, { method: 'DELETE' });

  const initial = (u) => esc(((u && (u.realName || u.username)) || '?').trim().slice(0, 1));
  const av = (u, cls) => `<span class="${cls || 'avatar'}" style="background:${esc((u && u.color) || '#188a5a')}">${initial(u)}</span>`;
  const repText = (u) => (u && u.reputation ? u.reputation.toFixed(1) : '新人');
  const stars = (score) => {
    const n = Math.max(0, Math.min(5, Math.round(score || 0)));
    return `<span class="stars" aria-label="信誉 ${n} 星">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`;
  };
  const likes = (n) => (n > 0 ? n : '新人');
  const isMine = () => !!S.me;

  function emptyHTML(icoName, title, text, actionHTML) {
    return `<div class="empty">
      <div class="empty-ico">${icon(icoName)}</div>
      <h3>${esc(title)}</h3><p>${esc(text || '')}</p>${actionHTML || ''}
    </div>`;
  }
  function authWall(title, text) {
    main.innerHTML = `<div style="max-width:520px;margin:8vh auto 0">
      <div class="panel"><div class="panel-body" style="text-align:center;padding:2.4rem 1.4rem">
        <div class="empty-ico" style="width:58px;height:58px;margin:0 auto 1rem;border-radius:18px;display:grid;place-items:center;background:var(--accent-soft);color:var(--accent-ink)">${icon('user')}</div>
        <h3 style="font-size:1.1rem;margin-bottom:.3rem">${esc(title)}</h3>
        <p style="color:var(--text-3);font-size:.85rem;margin-bottom:1.3rem">${esc(text || '登录后就能继续啦，首次使用可以先注册。')}</p>
        <div style="display:flex;gap:.6rem;justify-content:center;flex-wrap:wrap">
          <button class="btn btn-primary" data-login>登录</button>
          <button class="btn" data-register>注册新账号</button>
        </div>
      </div></div></div>`;
    main.querySelector('[data-login]').onclick = () => openAuth('login');
    main.querySelector('[data-register]').onclick = () => openAuth('register');
  }

  /* ---------------------------------------------------------------- 顶栏 / 状态 */
  function renderUser() {
    const avatar = $('#userAvatar');
    const name = $('#userName');
    if (S.me) {
      avatar.textContent = initial(S.me);
      avatar.style.background = S.me.color || '#188a5a';
      name.textContent = S.me.realName || S.me.username;
      $('#userBtn').title = `${S.me.realName} · ${S.me.className}`;
    } else {
      avatar.textContent = '?';
      avatar.style.background = '';
      name.textContent = '登录';
      $('#userBtn').title = '登录 / 注册';
    }
    $('#themeBtn').innerHTML = icon(U.currentTheme() === 'dark' ? 'sun' : 'moon');
    const mt = $('#mThemeBtn');
    if (mt) mt.innerHTML = icon(U.currentTheme() === 'dark' ? 'sun' : 'moon');
    U.showFontIndicator();
  }

  async function refreshMe() {
    try {
      const d = await api('/api/me');
      S.me = d.user;
      S.unread = d.unread || 0;
      S.favCount = d.favCount || 0;
    } catch (e) {
      S.me = null;
    }
    renderUser();
    setCount('favorites', S.me ? S.favCount : 0);
    if (!S.me) {
      $('#bellDot').hidden = true;
      stopChat();
      if (S.poll) {
        clearInterval(S.poll);
        S.poll = null;
      }
    }
  }

  function setCount(name, val) {
    $$(`[data-count="${name}"]`).forEach((el) => {
      if (!val) {
        el.hidden = true;
        el.textContent = '';
      } else {
        el.hidden = false;
        el.textContent = val > 99 ? '99+' : String(val);
      }
    });
  }

  async function loadNotices(silent) {
    if (!S.me) return;
    try {
      const d = await api('/api/notifications');
      S.noticed = d.notifications || [];
      S.pendingApps = d.pendingApps || 0;
      const unreadList = S.noticed.filter((n) => !n.read);
      S.unread = d.unread || 0;
      setCount('business', S.pendingApps);
      setCount('applications', unreadList.filter((n) => n.link === 'applications').length);
      setCount('orders', unreadList.filter((n) => n.link === 'orders' || n.type === 'chat').length);
      const dot = $('#bellDot');
      dot.hidden = !S.unread;
      dot.textContent = S.unread > 9 ? '9+' : S.unread ? String(S.unread) : '';
      const drawer = $('#noticeDrawer');
      if (drawer.classList.contains('open')) renderNoticeList(S.noticed);
      else if (!silent) renderNoticeList(S.noticed);
    } catch (e) {
      if (e.status === 401) refreshMe();
    }
  }

  function renderNoticeList(list) {
    const body = $('#noticeBody');
    if (!list || !list.length) {
      body.innerHTML = emptyHTML('bell', '还没有通知', '发布、申请、成交后的消息都会出现在这里。');
      return;
    }
    const icoMap = { apply: 'inbox', decision: 'check', chat: 'chat', rate: 'star', favorite: 'heart', soldout: 'package' };
    body.innerHTML = list
      .map(
        (n) => `<div class="notice ${n.read ? '' : 'unread'}" data-notice="${esc(n.id)}">
          ${icon(icoMap[n.type] || 'bell')}
          <div class="body"><p>${esc(n.text)}</p><time>${timeAgo(n.createdAt)}</time></div>
        </div>`
      )
      .join('');
    body.querySelectorAll('[data-notice]').forEach((el) => {
      el.addEventListener('click', () => {
        const n = S.noticed.find((x) => x.id === el.dataset.notice);
        post('/api/notifications/read', { ids: [el.dataset.notice] }).catch(() => {});
        closePanel('noticeDrawer');
        if (!n) return;
        if (n.link === 'applications') location.hash = '#applications';
        else if (n.link === 'business') location.hash = '#business';
        else if (n.link === 'orders') location.hash = '#orders';
        else if (n.link === 'chat' && n.orderId) {
          openChat(n.orderId);
        } else if (n.itemId) location.hash = '#item/' + n.itemId;
        loadNotices(true);
      });
    });
  }

  async function openNoticeDrawer() {
    if (!S.me) return openAuth('login');
    const d = await api('/api/notifications');
    S.noticed = d.notifications || [];
    renderNoticeList(S.noticed);
    openPanel('noticeDrawer');
    if (d.unread) {
      await post('/api/notifications/read', {});
      setTimeout(() => loadNotices(true), 200);
    }
  }

  /* ---------------------------------------------------------------- 菜单 */
  function closeMenu() {
    $('#menuRoot').innerHTML = '';
  }
  function openMenu(anchor, items) {
    closeMenu();
    const r = anchor.getBoundingClientRect();
    const root = $('#menuRoot');
    root.innerHTML = `<div class="menu-backdrop" style="position:fixed;inset:0;z-index:74"></div>
      <div class="menu" style="position:fixed;z-index:75;top:${Math.round(r.bottom + 8)}px;right:${Math.max(10, Math.round(innerWidth - r.right))}px">
        ${items
          .map(
            (i) =>
              `${i.sep ? '<div class="sep"></div>' : `<button data-mi="${i.id}" ${i.danger ? 'style="color:var(--danger)"' : ''}>${icon(i.icon || 'arrow-right')}<span>${esc(i.label)}</span></button>`}`
          )
          .join('')}
      </div>`;
    root.querySelector('.menu-backdrop').onclick = closeMenu;
    root.querySelectorAll('[data-mi]').forEach((b) => {
      b.onclick = () => {
        const item = items.find((x) => x.id === b.dataset.mi);
        closeMenu();
        if (item && item.action) item.action();
      };
    });
  }

  /* ---------------------------------------------------------------- 登录 / 注册 */
  let authMode = 'login';
  function openAuth(mode) {
    authMode = mode || 'login';
    openModal(
      `<div class="modal-head">
        <div class="grow">
          <h3 class="auth-brand"><span class="brand-mark" style="width:28px;height:28px;border-radius:9px">${icon('package')}</span><span id="authTitle">${authMode === 'login' ? '欢迎回到拾集' : '加入拾集'}</span></h3>
          <p id="authSub">${authMode === 'login' ? '登录后就能发布、申请和私信' : '只需要班级和姓名，同学之间更好找到彼此'}</p>
        </div>
        <button class="icon-btn" data-close-modal aria-label="关闭">${icon('x')}</button>
      </div>
      <div class="modal-body">
        <div class="auth-tabs" role="tablist" aria-label="登录或注册">
          <button type="button" role="tab" data-auth-tab="login" class="${authMode === 'login' ? 'active' : ''}" aria-selected="${authMode === 'login'}">登录</button>
          <button type="button" role="tab" data-auth-tab="register" class="${authMode === 'register' ? 'active' : ''}" aria-selected="${authMode === 'register'}">注册</button>
        </div>
        <div class="auth-error" id="authError"></div>
        <div id="authFormWrap"></div>
      </div>`,
      { className: 'auth-modal' }
    );
    // 顶部两个标签在 #authFormWrap 之外，需要单独绑定
    $('#modalRoot').querySelectorAll('[data-auth-tab]').forEach((b) => {
      b.onclick = () => switchAuth(b.dataset.authTab);
    });
    renderAuthForm();
  }

  function switchAuth(mode) {
    authMode = mode === 'register' ? 'register' : 'login';
    const err = $('#authError');
    if (err) err.classList.remove('show');
    renderAuthForm();
  }

  function renderAuthForm() {
    const wrap = $('#authFormWrap');
    const sub = $('#authSub');
    const title = $('#authTitle');
    if (!wrap) return;
    if (title) title.textContent = authMode === 'login' ? '欢迎回到拾集' : '加入拾集';
    $$('[data-auth-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.authTab === authMode);
      if (b.getAttribute('role') === 'tab') b.setAttribute('aria-selected', b.dataset.authTab === authMode ? 'true' : 'false');
    });
    if (sub) sub.textContent = authMode === 'login' ? '登录后就能发布、申请和私信' : '只需要班级和姓名，同学之间更好找到彼此';
    if (authMode === 'login') {
      wrap.innerHTML = `<form class="stack" id="loginForm" style="gap:.8rem">
        <div class="field"><label for="lgUser">用户名</label><input class="input" id="lgUser" name="username" autocomplete="username" placeholder="你注册时的用户名" required /></div>
        <div class="field"><label for="lgPass">密码</label><input class="input" id="lgPass" name="password" type="password" autocomplete="current-password" placeholder="至少 6 位" required /></div>
        <label class="remember-row"><input type="checkbox" id="lgRemember" checked /> 保持登录（30 天内免登录）</label>
        <button class="btn btn-primary btn-lg" type="submit" style="width:100%">登录</button>
        <p class="auth-hint">还没有账号？<button type="button" class="link-btn" data-auth-tab="register">直接注册</button></p>
      </form>`;
      $('#loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = e.target.querySelector('button[type=submit]');
        const errBox = $('#authError');
        btn.disabled = true;
        btn.textContent = '登录中…';
        try {
          const d = await post('/api/login', {
            username: $('#lgUser').value.trim(),
            password: $('#lgPass').value,
            remember: $('#lgRemember').checked,
          });
          closeModal();
          await refreshMe();
          loadNotices(true);
          startPoll();
          toast(`欢迎回来，${d.user.realName}`, 'ok');
          render();
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.add('show');
          btn.disabled = false;
          btn.textContent = '登录';
        }
      });
    } else {
      wrap.innerHTML = `<form class="stack" id="regForm" style="gap:.7rem">
        <div class="form-grid">
          <div class="field"><label for="rgName">真实姓名</label><input class="input" id="rgName" placeholder="便于同校同学认识你" required /></div>
          <div class="field"><label for="rgClass">班级</label><input class="input" id="rgClass" placeholder="例如：高二(3)班" required /></div>
        </div>
        <div class="field"><label for="rgUser">用户名 <span class="hint">3~16 位，登录时使用</span></label><input class="input" id="rgUser" placeholder="字母 / 数字 / 下划线" autocomplete="username" required /></div>
        <div class="form-grid">
          <div class="field"><label for="rgPass">密码</label><input class="input" id="rgPass" type="password" autocomplete="new-password" placeholder="至少 6 位" required /></div>
          <div class="field"><label for="rgPass2">再输一次</label><input class="input" id="rgPass2" type="password" autocomplete="new-password" placeholder="两次要一致" required /></div>
        </div>
        <button class="btn btn-primary btn-lg" type="submit" style="width:100%">注册并登录</button>
        <p class="auth-hint">注册即表示你愿意遵守校内二手交易的约定。</p>
      </form>`;
      $('#regForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = e.target.querySelector('button[type=submit]');
        const errBox = $('#authError');
        btn.disabled = true;
        btn.textContent = '创建中…';
        try {
          const d = await post('/api/register', {
            realName: $('#rgName').value.trim(),
            username: $('#rgUser').value.trim(),
            password: $('#rgPass').value,
            password2: $('#rgPass2').value,
            className: $('#rgClass').value.trim(),
          });
          closeModal();
          await refreshMe();
          loadNotices(true);
          startPoll();
          toast(`注册成功，欢迎你，${d.user.realName}`, 'ok');
          render();
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.add('show');
          btn.disabled = false;
          btn.textContent = '注册并登录';
        }
      });
    }
    wrap.querySelectorAll('[data-auth-tab]').forEach((b) => {
      b.onclick = () => switchAuth(b.dataset.authTab);
    });
  }

  /* ---------------------------------------------------------------- 弹层 */
  function openModal(html, opts) {
    const root = $('#modalRoot');
    root.innerHTML = `<div class="overlay"><div class="modal ${opts && opts.className ? opts.className : ''}">${html}</div></div>`;
    const overlay = root.firstElementChild;
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) closeModal();
    });
    root.querySelectorAll('[data-close-modal]').forEach((b) => (b.onclick = closeModal));
    document.body.style.overflow = 'hidden';
    return overlay.querySelector('.modal');
  }
  function closeModal() {
    $('#modalRoot').innerHTML = '';
    document.body.style.overflow = '';
  }

  /* ---------------------------------------------------------------- 商品卡片 */
  function cardHTML(item) {
    const seller = item.seller || {};
    const img = (item.images && item.images[0]) || '';
    const appliedPending = item.applied && item.applied.status === 'pending';
    const sold = item.status !== 'active';
    return `<article class="card magnetic" data-item="${esc(item.id)}" tabindex="0" role="button" aria-label="${esc(item.title)}">
      <div class="card-media">
        ${img ? `<img src="${esc(img)}" alt="${esc(item.title)}" loading="lazy" />` : ''}
        <span class="card-condition">${esc(item.condition)}/10 新</span>
        <button class="card-fav ${item.favorite ? 'on' : ''}" data-fav="${esc(item.id)}" aria-label="${item.favorite ? '取消收藏' : '收藏'}" title="${item.favorite ? '取消收藏' : '收藏'}">${icon('heart')}</button>
        ${sold ? '<div class="card-sold">已售罄</div>' : ''}
      </div>
      <div class="card-body">
        <div class="card-price"><span class="cur">￥</span>${money(item.price)}<span class="stock">${sold ? '已下架' : '剩 ' + item.stock}</span></div>
        <h3 class="card-title">${esc(item.title)}</h3>
        <div class="card-foot">
          ${av(seller, 'avatar avatar-xs')}
          <span class="name">${esc(seller.realName || '同学')}</span>
          ${appliedPending ? '<span class="pending">已申请</span>' : item.mine && item.pendingCount ? `<span class="pending">待审 ${item.pendingCount}</span>` : `<span class="rep">★ ${esc(repText(seller))}</span>`}
        </div>
      </div>
    </article>`;
  }

  function gridHTML(items) {
    if (!items || !items.length) {
      return emptyHTML('search', '没有找到符合条件的闲置', '换个关键词或放宽筛选条件试试。', `<a class="btn btn-primary" href="#sell">${icon('plus')} 发布一件闲置</a>`);
    }
    return `<div class="grid">${items.map(cardHTML).join('')}</div>`;
  }

  /* ---------------------------------------------------------------- 首页 */
  async function renderHome() {
    const seq = ++S.renderSeq;
    const f = S.feed;
    syncSearchBox();
    main.innerHTML = `<div class="grid">${'<div class="skel"></div>'.repeat(6)}</div>`;
    const params = new URLSearchParams();
    if (f.q) params.set('q', f.q);
    if (f.category && f.category !== '全部') params.set('category', f.category);
    if (f.sort) params.set('sort', f.sort);
    if (f.days) params.set('days', f.days);
    if (f.minPrice) params.set('minPrice', f.minPrice);
    if (f.maxPrice) params.set('maxPrice', f.maxPrice);
    params.set('page', f.page);
    let data;
    try {
      data = await api('/api/feed?' + params.toString());
    } catch (e) {
      main.innerHTML = emptyHTML('info', '加载失败', e.message, '<button class="btn" data-retry>重试</button>');
      const b = main.querySelector('[data-retry]');
      if (b) b.onclick = renderHome;
      return;
    }
    if (seq !== S.renderSeq) return;
    S.categories = data.categories.filter((c) => c !== '全部');
    const sum = data.summary || { items: 0, users: 0, orders: 0, pending: 0 };
    const cats = data.catStats || [];
    const catCount = (name) => {
      const c = cats.find((x) => x.name === name);
      return c ? c.count : 0;
    };

    main.innerHTML = `
      <section class="hero">
        <div class="hero-copy">
          <span class="hero-eyebrow"><span class="pulse"></span> 校园闲置 · 同校面交</span>
          <h1>让闲置，<em>再遇见</em>。</h1>
          <p>拾集只属于本校同学。拍张照上架，AI 帮你写描述；申请、审批、私信、评分，都在同一个页面里完成。</p>
          <div class="hero-actions">
            <a class="btn btn-primary btn-lg" href="#sell">${icon('plus')} 发布闲置</a>
            <button class="btn btn-lg" type="button" data-leaderboard>${icon('star')} 信誉排行榜</button>
            <a class="btn btn-lg" href="#applications">看看我的申请</a>
          </div>
        </div>
        <div class="hero-stats">
          <div class="stat-tile accent"><b>${sum.items}</b><span>在架闲置</span></div>
          <div class="stat-tile"><b>${sum.users}</b><span>注册同学</span></div>
          <div class="stat-tile"><b>${sum.orders}</b><span>成交订单</span></div>
          <div class="stat-tile"><b>${sum.pending}</b><span>等待审批</span></div>
        </div>
      </section>

      <div class="section-head">
        <h2><span class="idx">01</span>${f.q ? `搜索「${esc(f.q)}」` : '逛集市'}</h2>
        <span class="sub">${data.total} 件闲置${f.category !== '全部' ? ' · ' + esc(f.category) : ''}</span>
      </div>

      <div class="chip-row">
        ${data.categories
          .map(
            (c) =>
              `<button class="chip ${c === f.category ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}${c !== '全部' ? `<span class="count">${catCount(c)}</span>` : ''}</button>`
          )
          .join('')}
      </div>

      <div class="toolbar">
        <div class="seg" role="group" aria-label="排序">
          ${[
            ['rep', '信誉优先'],
            ['new', '最新'],
            ['price-asc', '价格 ↑'],
            ['price-desc', '价格 ↓'],
          ]
            .map(([k, label]) => `<button data-sort="${k}" class="${f.sort === k ? 'active' : ''}">${label}</button>`)
            .join('')}
        </div>
        <select class="select" id="daysSel" aria-label="发布时间">
          <option value="0">全部时间</option>
          <option value="1">今天</option>
          <option value="3">3 天内</option>
          <option value="7">一周内</option>
          <option value="30">一个月内</option>
        </select>
        <div class="range-group" title="价格区间">
          ￥<input id="minPrice" type="number" min="0" placeholder="最低" value="${esc(f.minPrice)}" aria-label="最低价" />
          <span style="opacity:.5">—</span>
          <input id="maxPrice" type="number" min="0" placeholder="最高" value="${esc(f.maxPrice)}" aria-label="最高价" />
        </div>
        <button class="link-btn" id="resetFilter">清除筛选</button>
        <span class="spacer"></span>
        <span class="result-count">第 ${data.page} 页 · ${data.total} 件</span>
      </div>

      ${gridHTML(data.items)}

      ${data.hasMore ? `<div style="text-align:center;margin:1.4rem 0"><button class="btn" id="loadMore">加载更多</button></div>` : ''}

      <footer class="foot">
        <span>拾集 · 校园二手集市</span>
        <a href="/intro">使用指南</a>
        <a href="/monitor">监控站</a>
        <span class="spacer"></span>
        <span class="mono">CAMPUS LOOP © 2026</span>
      </footer>`;

    const daysSel = $('#daysSel');
    daysSel.value = String(f.days);
    daysSel.onchange = () => {
      f.days = Number(daysSel.value) || 0;
      f.page = 1;
      renderHome();
    };
    ['minPrice', 'maxPrice'].forEach((id) => {
      const el = $('#' + id);
      if (!el) return;
      el.onchange = () => {
        f[id] = el.value.trim();
        f.page = 1;
        renderHome();
      };
    });
    const reset = $('#resetFilter');
    if (reset)
      reset.onclick = () => {
        S.feed = { q: '', category: '全部', sort: 'rep', days: 0, minPrice: '', maxPrice: '', page: 1 };
        renderHome();
      };
    const more = $('#loadMore');
    if (more)
      more.onclick = async () => {
        more.disabled = true;
        more.textContent = '加载中…';
        try {
          f.page += 1;
          const next = await api('/api/feed?' + params.toString().replace(/(^|&)page=\d+/, '') + `&page=${f.page}`);
          if (seq !== S.renderSeq) return;
          const grid = main.querySelector('.grid');
          const tmp = document.createElement('div');
          tmp.innerHTML = gridHTML(next.items);
          grid.insertAdjacentHTML('beforeend', tmp.firstElementChild ? tmp.firstElementChild.innerHTML : '');
          if (!next.hasMore) more.remove();
          else {
            more.disabled = false;
            more.textContent = '加载更多';
          }
        } catch (e) {
          f.page -= 1;
          toast(e.message, 'err');
          more.disabled = false;
          more.textContent = '加载更多';
        }
      };
  }

  async function openLeaderboard() {
    openModal(
      `<div class="modal-head">
        <div class="grow"><h3>信誉排行榜</h3><p>成交后互相评分，信誉越高排序越靠前</p></div>
        <button class="icon-btn" data-close-modal aria-label="关闭">${icon('x')}</button>
      </div>
      <div class="modal-body" id="leaderModalBody">
        <div class="skel" style="min-height:220px"></div>
      </div>`,
      { className: 'wide' }
    );
    const body = $('#leaderModalBody');
    try {
      const d = await api('/api/leaderboard');
      if (!body) return;
      const users = d.users || [];
      if (!users.length) {
        body.innerHTML = emptyHTML('star', '信誉榜还是空的', '完成第一笔交易并互相评分后，就会出现在这里。');
        return;
      }
      body.innerHTML = `<div class="rank-table">${users
        .map(
          (u, i) => `<div class="rank-item ${i < 3 ? 'top' : ''}">
            <span class="rank-pos">${String(u.rank || i + 1).padStart(2, '0')}</span>
            ${av(u, 'avatar avatar-lg')}
            <div class="rank-who">
              <b>${esc(u.realName)} <span class="badge badge-plain" style="font-size:.62rem">${esc(u.className || '同学')}</span></b>
              <span>${stars(u.reputation)} ${u.repCount} 次评价 · 在架 ${u.listed} 件</span>
            </div>
            <div class="rank-point"><b>${u.reputation ? u.reputation.toFixed(1) : '—'}</b><small>信誉分</small></div>
          </div>`
        )
        .join('')}</div>
        <p class="auth-hint">共 ${users.length} 位同学收到过评价 · 评分只能由成交双方各提交一次，提交后不可修改。</p>`;
    } catch (e) {
      if (body) body.innerHTML = emptyHTML('info', '排行榜加载失败', e.message);
    }
  }

  /* ---------------------------------------------------------------- 商品详情 */
  async function renderItem(id) {
    const seq = ++S.renderSeq;
    main.innerHTML = `<div class="skel" style="min-height:420px"></div>`;
    let d;
    try {
      d = await api('/api/items/' + encodeURIComponent(id));
    } catch (e) {
      main.innerHTML = emptyHTML('info', '这件闲置不在了', e.message, '<a class="btn" href="#home">回到集市</a>');
      return;
    }
    if (seq !== S.renderSeq) return;
    const item = d.item;
    S.currentItem = item;
    const seller = item.seller || {};
    const images = item.images && item.images.length ? item.images : [];
    const canApply = item.status === 'active' && !item.mine && !(item.applied && item.applied.status === 'pending' && !item.applied.ack);

    main.innerHTML = `
      <a class="back-link" href="#home">${icon('arrow-left')} 返回集市</a>
      <div class="detail">
        <div class="gallery">
          <div class="gallery-main"><img id="galleryMain" src="${esc(images[0] || '')}" alt="${esc(item.title)}" /></div>
          ${images.length > 1 ? `<div class="gallery-thumbs">${images.map((src, i) => `<button class="${i === 0 ? 'active' : ''}" data-gimg="${esc(src)}"><img src="${esc(src)}" alt="" /></button>`).join('')}</div>` : ''}
        </div>
        <div class="detail-info">
          <div class="detail-top">
            <div class="detail-price"><small>￥</small>${money(item.price)}<small>/ 件</small></div>
            <div style="margin-left:auto;display:flex;gap:.4rem">
              <button class="btn btn-sm ${item.favorite ? 'btn-soft' : ''}" id="detailFav">${icon('heart')} ${item.favorite ? '已收藏' : '收藏'}</button>
            </div>
          </div>
          <h1 class="detail-title">${esc(item.title)}</h1>
          <div class="detail-tags">
            <span class="badge">${esc(item.category)}</span>
            <span class="badge badge-warn">${esc(item.condition)}/10 新</span>
            <span class="badge badge-plain">${timeAgo(item.createdAt)}发布</span>
            ${item.status === 'active' ? `<span class="badge badge-plain">库存 ${item.stock}</span>` : '<span class="badge badge-danger">已售罄</span>'}
          </div>
          <p class="detail-desc">${esc(item.description)}</p>
          <div class="spec-grid">
            <div class="spec"><span>新旧程度</span><b>${esc(item.condition)} / 10</b></div>
            <div class="spec"><span>剩余库存</span><b>${esc(item.stock)} 件</b></div>
            <div class="spec"><span>收到申请</span><b>${esc(item.applyCount || 0)} 条</b></div>
          </div>
          <div class="seller-card">
            ${av(seller, 'avatar avatar-lg')}
            <div class="meta">
              <b>${esc(seller.realName || '同学')} ${seller.className ? `<span class="badge badge-plain" style="font-size:.62rem">${esc(seller.className)}</span>` : ''}</b>
              <span>${stars(seller.reputation)} ${seller.reputation ? seller.reputation.toFixed(1) + ' 分' : '暂无评价'} · ${seller.repCount || 0} 次评价</span>
            </div>
          </div>
          <div class="detail-actions">
            ${
              item.mine
                ? `<div class="own-note" style="flex:1">${icon('store')} 这是你发布的闲置${item.pendingCount ? `，有 ${item.pendingCount} 条申请等你处理` : ''}。<a href="#business" style="text-decoration:underline">去我的生意</a></div>`
                : item.status !== 'active'
                ? `<button class="btn btn-primary btn-lg" disabled>已售罄</button>`
                : item.applied && item.applied.status === 'pending'
                ? `<button class="btn btn-primary btn-lg" disabled>已提交申请，等待卖家回复</button>`
                : item.applied && item.applied.status === 'approved'
                ? `<a class="btn btn-primary btn-lg" href="#orders">卖家已同意，去我的购买</a>`
                : `<button class="btn btn-primary btn-lg" id="applyBtn">${icon('inbox')} 申请购买</button>`
            }
          </div>
          <p class="auth-hint" style="text-align:left">提交申请后不会立即扣库存，卖家同意后才会生成订单并扣减数量。</p>
        </div>
      </div>
      ${d.more && d.more.length ? `<section class="leaderboard-wide more-grid"><div class="section-head"><h2><span class="idx">TA</span>卖家的其他闲置</h2></div><div class="grid">${d.more.map(cardHTML).join('')}</div></section>` : ''}
      <footer class="foot"><a href="/intro">使用指南</a><span class="spacer"></span><span class="mono">拾集 · 校园二手</span></footer>`;

    $$('[data-gimg]').forEach((btn) => {
      btn.onclick = () => {
        $$('[data-gimg]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        $('#galleryMain').src = btn.dataset.gimg;
      };
    });
    const fav = $('#detailFav');
    if (fav)
      fav.onclick = async () => {
        if (!S.me) return openAuth('login');
        try {
          const r = await post('/api/favorites/' + item.id);
          item.favorite = r.favorite;
          fav.classList.toggle('btn-soft', r.favorite);
          fav.innerHTML = `${icon('heart')} ${r.favorite ? '已收藏' : '收藏'}`;
          S.favCount += r.favorite ? 1 : -1;
          setCount('favorites', Math.max(0, S.favCount));
          toast(r.favorite ? '已加入收藏' : '已取消收藏', 'ok');
        } catch (e) {
          toast(e.message, 'err');
        }
      };
    const apply = $('#applyBtn');
    if (apply) apply.onclick = () => openApply(item);
  }

  function openApply(item) {
    if (!S.me) return openAuth('login');
    const modal = openModal(
      `<div class="modal-head">
        <div class="grow"><h3>申请购买</h3><p>卖家同意后，库存会自动扣减</p></div>
        <button class="icon-btn" data-close-modal aria-label="关闭">${icon('x')}</button>
      </div>
      <div class="modal-body">
        <div class="doc">
          <div class="doc-media"><img src="${esc((item.images && item.images[0]) || '')}" alt="" /></div>
          <div class="doc-main">
            <div class="doc-title">${esc(item.title)}</div>
            <div class="doc-meta"><span>￥${money(item.price)} / 件</span><span>库存 ${item.stock}</span><span>${esc(item.category)}</span></div>
          </div>
        </div>
        <div class="form-grid">
          <div class="field"><label>购买数量</label>
            <div class="qty-stepper"><button type="button" class="qty-btn" data-step="-1" aria-label="减少">−</button><input id="applyQty" value="1" inputmode="numeric" aria-label="数量" /><button type="button" class="qty-btn" data-step="1" aria-label="增加">+</button></div>
          </div>
          <div class="field"><label>合计</label><div style="font-family:var(--mono);font-size:1.3rem;font-weight:700;padding-top:.35rem">￥<span id="applyTotal">${money(item.price)}</span></div></div>
        </div>
        <div class="field"><label for="applyNote">给卖家留句话 <span class="hint">选填，最多 200 字</span></label>
          <textarea class="input" id="applyNote" maxlength="200" style="min-height:78px" placeholder="比如：明天中午在二食堂门口可以吗？"></textarea>
        </div>
        <div id="applySlide"></div>
        <p class="auth-hint">同意后你会收到通知，可以在「我的购买」里和卖家私信。</p>
      </div>`
    );
    const qtyInput = modal.querySelector('#applyQty');
    const total = modal.querySelector('#applyTotal');
    const clampQty = () => {
      let v = Math.max(1, Math.min(item.stock, Math.floor(Number(qtyInput.value) || 1)));
      qtyInput.value = v;
      total.textContent = money(v * item.price);
      return v;
    };
    modal.querySelectorAll('[data-step]').forEach((b) => {
      b.onclick = () => {
        qtyInput.value = (Number(qtyInput.value) || 1) + Number(b.dataset.step);
        clampQty();
      };
    });
    qtyInput.oninput = clampQty;
    const slide = slideConfirm({
      label: `滑动提交申请 · 共 ${money(item.price)} 元起`,
      busyLabel: '提交中…',
      onConfirm: async () => {
        const qty = clampQty();
        try {
          await post('/api/applications', { itemId: item.id, qty, note: modal.querySelector('#applyNote').value.trim() });
          toast('申请已提交，等卖家回复', 'ok');
          const img = $('#galleryMain');
          setTimeout(() => {
            closeModal();
            if (img) flyTo(img, '[data-nav="orders"]');
            if (location.hash.startsWith('#item/')) renderItem(item.id);
            loadNotices(true);
          }, 420);
          return true;
        } catch (e) {
          toast(e.message, 'err');
          return false;
        }
      },
    });
    modal.querySelector('#applySlide').appendChild(slide);
  }

  /* ---------------------------------------------------------------- 发布闲置 */
  const COND_TEXT = { 10: '全新未拆', 9: '几乎全新', 8: '九成新', 7: '成色不错', 6: '有使用痕迹', 5: '比较旧' };

  function compressImage(file, maxSide) {
    return new Promise((resolve, reject) => {
      if (!/^image\//.test(file.type)) return reject(new Error('请选择图片文件'));
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const max = maxSide || 1440;
          let { width, height } = img;
          const scale = Math.min(1, max / Math.max(width, height));
          width = Math.round(width * scale);
          height = Math.round(height * scale);
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.84));
        };
        img.onerror = () => reject(new Error('图片读取失败'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('图片读取失败'));
      reader.readAsDataURL(file);
    });
  }

  function renderSell() {
    if (!S.me) return authWall('发布闲置需要先登录', '登录后就能拍照上架，AI 会帮你把描述写好。');
    if (!S.sell) S.sell = { images: [], condition: 8, qty: 1, category: '其他', aiBusy: false, uploading: 0 };
    const st = S.sell;
    const catList = (S.categories.length ? S.categories : ['数码', '书籍', '服装', '文具', '生活', '运动', '乐器', '其他']).filter((c) => c !== '全部');
    main.innerHTML = `
      <div class="section-head"><h2><span class="idx">卖</span>发布闲置</h2><span class="sub">一图一价，AI 帮你写描述</span></div>
      <div class="panel"><div class="panel-body">
        <form id="sellForm" style="display:flex;flex-direction:column;gap:1.1rem">
          <div class="field">
            <label>商品图片 <span class="hint">第一张作为封面 · 最多 5 张</span></label>
            <div class="uploader">
              <div class="upload-drop" id="dropZone" tabindex="0" role="button" aria-label="上传图片">
                ${icon('upload')}
                <b>点击或拖入图片</b>
                <span>支持 jpg / png / webp，建议横图</span>
                <input type="file" id="fileInput" accept="image/*" multiple hidden />
              </div>
              <div class="thumbs" id="thumbs"></div>
            </div>
          </div>

          <div class="form-grid">
            <div class="field span-2">
              <label for="fTitle">商品名称</label>
              <input class="input" id="fTitle" maxlength="60" placeholder="例如：高等数学 第七版 教材（几乎全新）" />
            </div>
            <div class="field span-2">
              <label for="fDesc">商品描述 <span class="hint">上传图片后 AI 会自动填写，可自行修改</span></label>
              <textarea class="input" id="fDesc" maxlength="1200" style="min-height:120px" placeholder="说说成色、入手时间、有没有磕碰，以及面交方式…"></textarea>
              <div style="display:flex;align-items:center;gap:.6rem;flex-wrap:wrap;margin-top:.1rem">
                <button type="button" class="btn btn-sm btn-soft" id="aiBtn">${icon('spark')} AI 重新生成描述</button>
                <span class="auth-hint" id="aiState" style="text-align:left"></span>
              </div>
            </div>

            <div class="field span-2">
              <label>新旧程度 <span class="hint">滑动或快速选择 5 ~ 10</span></label>
              <div class="range-wrap">
                <input class="range" type="range" id="fCond" min="5" max="10" step="1" value="${st.condition}" style="--val:${st.condition}" />
                <div class="condition-value"><span id="condNum">${st.condition}</span> <small>/10 · ${COND_TEXT[st.condition] || ''}</small></div>
              </div>
              <div class="quick-conds" style="margin-top:.6rem">
                ${[5, 6, 7, 8, 9, 10].map((n) => `<button type="button" class="chip ${n === st.condition ? 'active' : ''}" data-cond="${n}">${n} · ${COND_TEXT[n]}</button>`).join('')}
              </div>
            </div>

            <div class="field span-2">
              <label>商品类别</label>
              <div class="chip-row" style="margin:0;flex-wrap:wrap">
                ${catList.map((c) => `<button type="button" class="chip ${c === st.category ? 'active' : ''}" data-sellcat="${esc(c)}">${esc(c)}</button>`).join('')}
              </div>
            </div>

            <div class="field">
              <label>数量</label>
              <div class="qty-stepper"><button type="button" class="qty-btn" data-qty="-1" aria-label="减少">−</button><input id="fQty" value="${st.qty}" inputmode="numeric" aria-label="数量" /><button type="button" class="qty-btn" data-qty="1" aria-label="增加">+</button></div>
            </div>
            <div class="field">
              <label for="fPrice">价格</label>
              <div class="price-input"><span class="cur">￥</span><input class="input" id="fPrice" type="number" min="0.01" step="0.01" placeholder="0.00" /></div>
            </div>
          </div>

          <div id="publishSlide"></div>
          <p class="auth-hint">上架后可以在「我的生意」里查看申请、同意或拒绝，售罄会自动下架。</p>
        </form>
      </div></div>`;

    $('#sellForm').addEventListener('submit', (e) => e.preventDefault());
    const drop = $('#dropZone');
    const fileInput = $('#fileInput');
    const thumbs = $('#thumbs');
    const descEl = $('#fDesc');

    function drawThumbs() {
      thumbs.innerHTML = st.images
        .map(
          (im, i) => `<div class="thumb ${i === 0 ? 'cover' : ''}" data-thumb="${i}">
            <img src="${esc(im.url || im.data)}" alt="" />
            <button type="button" class="thumb-x" data-rm="${i}" aria-label="移除">×</button>
          </div>`
        )
        .join('');
      thumbs.querySelectorAll('[data-rm]').forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          st.images.splice(Number(b.dataset.rm), 1);
          drawThumbs();
        };
      });
    }
    drawThumbs();

    drop.onclick = () => fileInput.click();
    drop.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') fileInput.click();
    };
    drop.ondragover = (e) => {
      e.preventDefault();
      drop.classList.add('drag');
    };
    drop.ondragleave = () => drop.classList.remove('drag');
    drop.ondrop = (e) => {
      e.preventDefault();
      drop.classList.remove('drag');
      handleFiles(e.dataTransfer.files);
    };
    fileInput.onchange = () => {
      handleFiles(fileInput.files);
      fileInput.value = '';
    };

    async function handleFiles(files) {
      const list = Array.from(files || []).slice(0, 5 - st.images.length);
      if (!list.length) {
        toast('最多上传 5 张图片', 'err');
        return;
      }
      for (const file of list) {
        try {
          const data = await compressImage(file);
          const entry = { data, url: '' };
          st.images.push(entry);
          drawThumbs();
          st.uploading += 1;
          updateAiBtn();
          const r = await post('/api/upload', { image: data });
          entry.url = r.url;
          drawThumbs();
        } catch (e) {
          toast(e.message || '图片上传失败', 'err');
        } finally {
          st.uploading = Math.max(0, st.uploading - 1);
          updateAiBtn();
        }
      }
      if (!descEl.value.trim() && st.images[0]) runAI();
    }

    function updateAiBtn() {
      const btn = $('#aiBtn');
      if (!btn) return;
      btn.disabled = st.aiBusy || st.uploading > 0 || !st.images.length;
      btn.innerHTML = st.aiBusy ? `${icon('spark')} AI 生成中…` : `${icon('spark')} AI 重新生成描述`;
    }

    async function runAI() {
      if (!st.images.length || st.aiBusy) return;
      const first = st.images[0];
      st.aiBusy = true;
      updateAiBtn();
      const state = $('#aiState');
      if (state) state.textContent = '正在看图片、写描述…';
      const titleEl = $('#fTitle');
      try {
        const r = await post('/api/ai/describe', {
          image: first.data || first.url,
          title: titleEl ? titleEl.value.trim() : '',
          category: st.category,
          condition: st.condition,
        });
        if (r.description) descEl.value = r.description;
        if (state) {
          if (r.ok) state.textContent = `已由 ${r.model || 'AI'} 生成，可直接修改`;
          else if (r.reason === 'unconfigured') state.textContent = 'AI 未配置（监控站可填 Key），已生成模板描述，可自行修改';
          else state.textContent = `AI 暂时不可用（${r.error || '未知原因'}），已生成模板描述`;
        }
      } catch (e) {
        if (state) state.textContent = 'AI 调用失败，可以自己写描述';
      } finally {
        st.aiBusy = false;
        updateAiBtn();
      }
    }

    $('#aiBtn').onclick = runAI;

    const cond = $('#fCond');
    const condNum = $('#condNum');
    const setCond = (v) => {
      st.condition = Number(v);
      cond.value = st.condition;
      cond.style.setProperty('--val', st.condition);
      condNum.parentElement.innerHTML = `${st.condition} <small>/10 · ${COND_TEXT[st.condition] || ''}</small>`;
      $$('[data-cond]').forEach((b) => b.classList.toggle('active', Number(b.dataset.cond) === st.condition));
    };
    cond.oninput = () => setCond(cond.value);
    $$('[data-cond]').forEach((b) => (b.onclick = () => setCond(b.dataset.cond)));

    $$('[data-sellcat]').forEach((b) => {
      b.onclick = () => {
        st.category = b.dataset.sellcat;
        $$('[data-sellcat]').forEach((x) => x.classList.toggle('active', x === b));
      };
    });

    const qty = $('#fQty');
    $$('[data-qty]').forEach((b) => {
      b.onclick = () => {
        let v = Math.max(1, Math.min(99, (Number(qty.value) || 1) + Number(b.dataset.qty)));
        qty.value = v;
        st.qty = v;
      };
    });
    qty.oninput = () => (st.qty = Math.max(1, Math.min(99, Math.floor(Number(qty.value) || 1))));
    $('#fTitle').onblur = () => {
      if (!descEl.value.trim() && st.images.length) runAI();
    };

    const slide = slideConfirm({
      label: '滑动上架这件闲置',
      busyLabel: '发布中…',
      onConfirm: async () => {
        const title = $('#fTitle').value.trim();
        const description = descEl.value.trim();
        const price = Number($('#fPrice').value);
        const qtyVal = Math.max(1, Math.min(99, Math.floor(Number(qty.value) || 1)));
        if (!st.images.length) {
          toast('至少上传一张图片', 'err');
          return false;
        }
        if (st.images.some((im) => !im.url)) {
          toast('图片还在上传，稍等一下', 'err');
          return false;
        }
        if (!title) {
          toast('给商品起个名字吧', 'err');
          return false;
        }
        if (!description) {
          toast('写点描述，或者点一下 AI 生成', 'err');
          return false;
        }
        if (!Number.isFinite(price) || price <= 0) {
          toast('价格填写有误', 'err');
          return false;
        }
        try {
          const r = await post('/api/items', {
            title,
            description,
            condition: st.condition,
            qty: qtyVal,
            price,
            category: st.category,
            images: st.images.map((im) => im.url),
          });
          toast('已上架，去「我的生意」看看', 'ok');
          const cover = st.images[0];
          const tempImg = document.createElement('img');
          tempImg.src = cover.url || cover.data;
          tempImg.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;left:50%;top:40%';
          document.body.appendChild(tempImg);
          flyTo(tempImg, '[data-nav="business"]');
          setTimeout(() => tempImg.remove(), 1000);
          S.sell = null;
          loadNotices(true);
          setTimeout(() => (location.hash = '#item/' + r.item.id), 420);
          return true;
        } catch (e) {
          toast(e.message, 'err');
          return false;
        }
      },
    });
    $('#publishSlide').appendChild(slide);
    updateAiBtn();
  }

  /* ---------------------------------------------------------------- 我的购买 */
  async function renderOrders() {
    if (!S.me) return authWall('登录后查看你的购买', '卖家同意申请后，订单会出现在这里。');
    const seq = ++S.renderSeq;
    main.innerHTML = `<div class="skel" style="min-height:200px"></div>`;
    let d;
    try {
      d = await api('/api/mine/orders');
    } catch (e) {
      if (e.status === 401) return authWall('登录后查看你的购买');
      main.innerHTML = emptyHTML('info', '加载失败', e.message);
      return;
    }
    if (seq !== S.renderSeq) return;
    const orders = d.orders;
    main.innerHTML = `
      <div class="section-head"><h2><span class="idx">买</span>我的购买</h2><span class="sub">${orders.length} 笔成交</span></div>
      ${
        orders.length
          ? `<div class="stack">${orders.map(orderDocHTML).join('')}</div>`
          : emptyHTML('bag', '还没有成交的订单', '去集市申请一件闲置，卖家同意后就会出现在这里。', '<a class="btn btn-primary" href="#home">去逛集市</a>')
      }
      <footer class="foot"><a href="/intro">怎么交易更稳妥？</a><span class="spacer"></span><span class="mono">校内面交 · 当面验货</span></footer>`;
    orders.forEach((o) => {
      const card = main.querySelector(`[data-order="${o.id}"]`);
      if (!card) return;
      card.querySelectorAll('[data-chat]').forEach((b) => (b.onclick = () => openChat(o.id)));
      const rateBtn = card.querySelector('[data-rate]');
      if (rateBtn) rateBtn.onclick = () => openRate(o);
    });
  }

  function orderDocHTML(o) {
    const item = o.item || {};
    const other = o.other || {};
    return `<div class="doc" data-order="${esc(o.id)}">
      <a class="doc-media" href="#item/${esc(item.id)}"><img src="${esc((item.images && item.images[0]) || '')}" alt="" /></a>
      <div class="doc-main">
        <div class="doc-title">
          <a href="#item/${esc(item.id)}">${esc(item.title)}</a>
          <span class="badge">已成交</span>
          ${o.rated ? `<span class="badge badge-plain">已评价 ${'★'.repeat(o.myRating)}</span>` : ''}
        </div>
        <div class="doc-meta">
          <span>${esc(o.qty)} 件 · 合计 <b style="font-family:var(--mono);color:var(--text)">￥${money(o.total)}</b></span>
          <span>卖家 ${esc(other.realName || '')}</span>
          <span>${timeAgo(o.createdAt)}</span>
        </div>
        ${o.lastMessage ? `<div class="doc-note">最新私信：${esc(o.lastMessage)}</div>` : ''}
        <div class="doc-actions">
          <button class="btn btn-sm" data-chat>${icon('chat')} 私信卖家${o.messageCount ? `（${o.messageCount}）` : ''}</button>
          ${o.rated ? `<span class="badge badge-plain">感谢你的评价</span>` : `<button class="btn btn-sm btn-soft" data-rate>${icon('star')} 给卖家评分</button>`}
        </div>
      </div>
      <div class="doc-side">
        <span class="doc-price">￥${money(o.total)}</span>
        <span class="doc-time">${timeFull(o.createdAt)}</span>
      </div>
    </div>`;
  }

  function openRate(order) {
    let score = 5;
    const modal = openModal(
      `<div class="modal-head"><div class="grow"><h3>给这次交易评个分</h3><p>${esc(order.item.title)} · 卖家 ${esc(order.other.realName)}</p></div>
       <button class="icon-btn" data-close-modal>${icon('x')}</button></div>
       <div class="modal-body">
         <div style="display:flex;gap:.4rem;font-size:2rem;color:var(--accent2);justify-content:center" id="rateStars">
           ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" style="font-size:2rem;line-height:1;color:inherit">★</button>`).join('')}
         </div>
         <p class="auth-hint" id="rateText">5 星 · 很棒的交易</p>
         <div class="field"><label for="rateComment">说点什么 <span class="hint">选填</span></label><textarea class="input" id="rateComment" maxlength="120" style="min-height:80px" placeholder="描述准确吗？卖家好沟通吗？"></textarea></div>
         <button class="btn btn-primary btn-lg" id="rateSubmit">提交评分</button>
         <p class="auth-hint">评分会计入对方的信誉度，之后不能修改。</p>
       </div>`
    );
    const words = { 1: '不太满意', 2: '有待改进', 3: '还行', 4: '挺不错', 5: '很棒的交易' };
    const paint = () => {
      modal.querySelectorAll('[data-star]').forEach((b) => (b.style.opacity = Number(b.dataset.star) <= score ? '1' : '.22'));
      modal.querySelector('#rateText').textContent = `${score} 星 · ${words[score]}`;
    };
    paint();
    modal.querySelectorAll('[data-star]').forEach((b) => {
      b.onclick = () => {
        score = Number(b.dataset.star);
        paint();
      };
    });
    modal.querySelector('#rateSubmit').onclick = async (e) => {
      e.target.disabled = true;
      e.target.textContent = '提交中…';
      try {
        const r = await post(`/api/orders/${order.id}/rate`, { score, comment: modal.querySelector('#rateComment').value.trim() });
        toast(`评分已提交，对方信誉度 ${r.reputation.toFixed(1)} 分`, 'ok');
        closeModal();
        renderOrders();
      } catch (err) {
        toast(err.message, 'err');
        e.target.disabled = false;
        e.target.textContent = '提交评分';
      }
    };
  }

  /* ---------------------------------------------------------------- 我的申请 */
  async function renderApplications() {
    if (!S.me) return authWall('登录后查看你的申请', '提交的购买申请和卖家的处理结果都在这里。');
    const seq = ++S.renderSeq;
    main.innerHTML = `<div class="skel" style="min-height:200px"></div>`;
    let d;
    try {
      d = await api('/api/mine/applications');
    } catch (e) {
      if (e.status === 401) return authWall('登录后查看你的申请');
      main.innerHTML = emptyHTML('info', '加载失败', e.message);
      return;
    }
    if (seq !== S.renderSeq) return;
    const all = d.applications;
    const pending = all.filter((a) => a.status === 'pending');
    const approved = all.filter((a) => a.status === 'approved' && !a.ack);
    const rejected = all.filter((a) => a.status === 'rejected' && !a.ack);
    const empty = !pending.length && !approved.length && !rejected.length;

    main.innerHTML = `
      <div class="section-head"><h2><span class="idx">申</span>我的申请</h2><span class="sub">${pending.length} 条等待回复</span></div>
      ${
        empty
          ? emptyHTML('inbox', '没有进行中的申请', '看到喜欢的闲置，点开详情就能申请购买。', '<a class="btn btn-primary" href="#home">去逛集市</a>')
          : `<div class="stack">
              ${pending.map(appDocHTML).join('')}
              ${approved.map(appDocHTML).join('')}
              ${rejected.map(appDocHTML).join('')}
            </div>`
      }
      <footer class="foot"><span>同意的申请会进入「我的购买」，拒绝的看完就会移出这里。</span><span class="spacer"></span><a href="#orders">我的购买 →</a></footer>`;

    main.querySelectorAll('[data-app]').forEach((el) => {
      const id = el.dataset.app;
      const app = all.find((a) => a.id === id);
      if (!app) return;
      const ack = el.querySelector('[data-ack]');
      if (ack)
        ack.onclick = async () => {
          ack.disabled = true;
          try {
            await post(`/api/applications/${id}/ack`, {});
            if (app.status === 'approved') location.hash = '#orders';
            else {
              toast('已移出列表', 'ok');
              renderApplications();
            }
          } catch (e) {
            toast(e.message, 'err');
            ack.disabled = false;
          }
        };
      const chat = el.querySelector('[data-app-chat]');
      if (chat && app.orderId) chat.onclick = () => openChat(app.orderId);
    });
  }

  function appDocHTML(a) {
    const item = a.item || {};
    const st =
      a.status === 'pending'
        ? '<span class="badge badge-warn">等待卖家回复</span>'
        : a.status === 'approved'
        ? '<span class="badge">卖家已同意</span>'
        : '<span class="badge badge-danger">已被拒绝</span>';
    return `<div class="doc" data-app="${esc(a.id)}" ${a.status === 'approved' ? 'style="border-color:color-mix(in srgb,var(--accent) 45%,var(--line));background:var(--accent-soft)"' : ''}>
      <a class="doc-media" href="#item/${esc(item.id)}"><img src="${esc((item.images && item.images[0]) || '')}" alt="" /></a>
      <div class="doc-main">
        <div class="doc-title"><a href="#item/${esc(item.id)}">${esc(item.title)}</a>${st}</div>
        <div class="doc-meta"><span>数量 ${esc(a.qty)}</span><span>卖家 ${esc((a.seller && a.seller.realName) || '')}</span><span>${timeAgo(a.createdAt)}</span></div>
        ${a.note ? `<div class="doc-note">你的留言：${esc(a.note)}</div>` : ''}
        ${a.status === 'rejected' && a.reason ? `<div class="doc-note">卖家说明：${esc(a.reason)}</div>` : ''}
        <div class="doc-actions">
          ${
            a.status === 'pending'
              ? '<span class="muted" style="font-size:.76rem">卖家处理后会通知你，请稍候。</span>'
              : a.status === 'approved'
              ? `<button class="btn btn-sm btn-primary" data-ack>查看订单并进入我的购买</button><button class="btn btn-sm" data-app-chat>${icon('chat')} 私信卖家</button>`
              : `<button class="btn btn-sm" data-ack>知道了</button>`
          }
        </div>
      </div>
      <div class="doc-side"><span class="doc-price">￥${money((item.price || 0) * a.qty)}</span><span class="doc-time">${timeFull(a.createdAt)}</span></div>
    </div>`;
  }

  /* ---------------------------------------------------------------- 我的生意 */
  let bizFilter = 'all';
  async function renderBusiness() {
    if (!S.me) return authWall('登录后管理你的闲置', '发布的商品、收到的申请都在这里处理。');
    const seq = ++S.renderSeq;
    main.innerHTML = `<div class="skel" style="min-height:200px"></div>`;
    let d;
    try {
      d = await api('/api/mine/sales');
    } catch (e) {
      if (e.status === 401) return authWall('登录后管理你的闲置');
      main.innerHTML = emptyHTML('info', '加载失败', e.message);
      return;
    }
    if (seq !== S.renderSeq) return;
    const sales = d.sales;
    const pendingItems = sales.filter((s) => s.applications.some((a) => a.status === 'pending'));
    const counts = {
      all: sales.length,
      pending: pendingItems.length,
      active: sales.filter((s) => s.item.status === 'active').length,
      done: sales.filter((s) => s.item.status !== 'active').length,
    };
    let filtered = sales;
    if (bizFilter === 'pending') filtered = pendingItems;
    else if (bizFilter === 'active') filtered = sales.filter((s) => s.item.status === 'active');
    else if (bizFilter === 'done') filtered = sales.filter((s) => s.item.status !== 'active');

    main.innerHTML = `
      <div class="section-head"><h2><span class="idx">卖</span>我的生意</h2><span class="sub">有申请的闲置优先显示</span></div>
      ${pendingItems.length ? `<div class="notice" style="margin-bottom:1rem">${icon('bell')}<div class="body"><p>有 <b>${sales.reduce((n, s) => n + s.applications.filter((a) => a.status === 'pending').length, 0)}</b> 条申请等你处理，同意后会自动扣库存。</p></div></div>` : ''}
      <div class="tabs" role="tablist">
        ${[
          ['all', '全部', counts.all],
          ['pending', '待审批', counts.pending],
          ['active', '在架', counts.active],
          ['done', '已结束', counts.done],
        ]
          .map(([k, label, n]) => `<button class="tab ${bizFilter === k ? 'active' : ''}" data-biz="${k}">${label}<span class="n">${n}</span></button>`)
          .join('')}
      </div>
      ${
        filtered.length
          ? `<div class="stack">${filtered.map(bizHTML).join('')}</div>`
          : emptyHTML('store', bizFilter === 'pending' ? '暂时没有待审批的申请' : '你还没有发布闲置', '拍张照上架一件，AI 会帮你写描述。', '<a class="btn btn-primary" href="#sell">发布闲置</a>')
      }
      <footer class="foot"><a href="#sell">再发布一件</a><span class="spacer"></span><span class="mono">卖东西也要好好说话</span></footer>`;

    main.querySelectorAll('[data-biz]').forEach((b) => {
      b.onclick = () => {
        bizFilter = b.dataset.biz;
        renderBusiness();
      };
    });
    main.querySelectorAll('[data-decide]').forEach((b) => {
      b.onclick = () => {
        const sale = sales.find((s) => s.item.id === b.dataset.item);
        const app = sale && sale.applications.find((a) => a.id === b.dataset.decide);
        if (app) openDecide(app, sale.item, b.dataset.action);
      };
    });
    main.querySelectorAll('[data-delist]').forEach((b) => {
      b.onclick = () => {
        const sale = sales.find((s) => s.item.id === b.dataset.delist);
        if (sale) openDelist(sale.item);
      };
    });
    main.querySelectorAll('[data-biz-chat]').forEach((b) => {
      b.onclick = () => openChat(b.dataset.bizChat);
    });
  }

  function bizHTML(sale) {
    const it = sale.item;
    const pending = sale.applications.filter((a) => a.status === 'pending');
    const st = it.status === 'active' ? '<span class="badge">在架</span>' : it.status === 'soldout' ? '<span class="badge badge-plain">已售罄</span>' : '<span class="badge badge-plain">已下架</span>';
    return `<div class="business-item">
      <div class="business-head">
        <a class="doc-media" href="#item/${esc(it.id)}"><img src="${esc((it.images && it.images[0]) || '')}" alt="" /></a>
        <div class="grow">
          <div class="doc-title"><a href="#item/${esc(it.id)}">${esc(it.title)}</a>${st}${pending.length ? `<span class="badge badge-warn">${pending.length} 条待审</span>` : ''}</div>
          <div class="doc-meta"><span>￥${money(it.price)}</span><span>库存 ${esc(it.stock)} / ${esc(it.qty)}</span><span>${esc(it.category)}</span><span>${timeAgo(it.createdAt)}</span></div>
        </div>
        <div class="doc-side">
          ${it.status === 'active' ? `<button class="btn btn-sm btn-ghost" data-delist="${esc(it.id)}">下架</button>` : ''}
        </div>
      </div>
      ${
        sale.applications.length
          ? `<div class="business-apps">
              ${sale.applications
                .map(
                  (a) => `<div class="app-row">
                    ${av(a.buyer, 'avatar avatar-sm')}
                    <div class="grow">
                      <b>${esc(a.buyer.realName)}</b> <span class="muted" style="font-size:.74rem">×${esc(a.qty)} · ${timeAgo(a.createdAt)}</span>
                      ${a.note ? `<div class="note">“${esc(a.note)}”</div>` : ''}
                      ${a.status !== 'pending' ? `<div class="note">${a.status === 'approved' ? '已同意' : '已拒绝'}${a.reason ? '：' + esc(a.reason) : ''}</div>` : ''}
                    </div>
                    ${
                      a.status === 'pending'
                        ? `<div class="acts">
                            <button class="btn btn-sm btn-ghost" data-decide="${esc(a.id)}" data-item="${esc(it.id)}" data-action="reject">拒绝</button>
                            <button class="btn btn-sm btn-primary" data-decide="${esc(a.id)}" data-item="${esc(it.id)}" data-action="approve">同意</button>
                          </div>`
                        : `<div class="acts">
                            ${a.status === 'approved' && a.orderId ? `<button class="btn btn-sm" data-biz-chat="${esc(a.orderId)}">${icon('chat')} 私信</button>` : ''}
                            <span class="badge ${a.status === 'approved' ? '' : 'badge-plain'}">${a.status === 'approved' ? '已成交' : '已拒绝'}</span>
                          </div>`
                    }
                  </div>`
                )
                .join('')}
            </div>`
          : `<div class="business-apps"><span class="muted" style="font-size:.78rem">还没有人申请，分享给同学看看？</span></div>`
      }
    </div>`;
  }

  function openDecide(app, item, action) {
    const approve = action === 'approve';
    const modal = openModal(
      `<div class="modal-head">
        <div class="grow"><h3>${approve ? '同意这笔申请' : '拒绝这笔申请'}</h3><p>${esc(item.title)}</p></div>
        <button class="icon-btn" data-close-modal>${icon('x')}</button>
      </div>
      <div class="modal-body">
        <div class="doc">
          ${av(app.buyer, 'avatar avatar-lg')}
          <div class="doc-main">
            <div class="doc-title">${esc(app.buyer.realName)} <span class="badge badge-plain">${esc(app.buyer.className || '同学')}</span></div>
            <div class="doc-meta"><span>申请 ${esc(app.qty)} 件</span><span>金额 ￥${money(app.qty * item.price)}</span><span>信誉 ${esc(repText(app.buyer))}</span></div>
            ${app.note ? `<div class="doc-note">“${esc(app.note)}”</div>` : ''}
          </div>
        </div>
        ${
          approve
            ? `<p class="auth-hint" style="text-align:left">同意后将生成订单，并从库存中扣减 ${esc(app.qty)} 件${app.qty >= item.stock ? '，商品会售罄并自动下架' : ''}。</p>`
            : `<div class="field"><label for="rejectReason">拒绝理由 <span class="hint">选填，会通知买家</span></label><textarea class="input" id="rejectReason" maxlength="120" style="min-height:72px" placeholder="例如：已经在别处出掉了 / 这个价格暂时不出"></textarea></div>`
        }
        <div id="decideSlide"></div>
      </div>`
    );
    const slide = slideConfirm({
      label: approve ? '滑动确认同意' : '滑动确认拒绝',
      busyLabel: '处理中…',
      doneLabel: approve ? '已同意' : '已拒绝',
      onConfirm: async () => {
        try {
          const r = await post(`/api/applications/${app.id}/decide`, {
            action: approve ? 'approve' : 'reject',
            reason: approve ? '' : modal.querySelector('#rejectReason').value.trim(),
          });
          toast(approve ? `已同意，库存已扣减 ${app.qty} 件` : '已拒绝并通知买家', 'ok');
          closeModal();
          loadNotices(true);
          renderBusiness();
          if (approve && r.order) setTimeout(() => toast('买家已收到通知，可私信约面交', 'ok'), 900);
          return true;
        } catch (e) {
          toast(e.message, 'err');
          return false;
        }
      },
    });
    modal.querySelector('#decideSlide').appendChild(slide);
  }

  function openDelist(item) {
    const modal = openModal(
      `<div class="modal-head"><div class="grow"><h3>下架这件闲置？</h3><p>${esc(item.title)}</p></div><button class="icon-btn" data-close-modal>${icon('x')}</button></div>
       <div class="modal-body">
         <p style="font-size:.86rem;color:var(--text-2)">下架后不会再出现在集市里，正在等待处理的申请会自动关闭并通知买家。</p>
         <div id="delistSlide"></div>
       </div>`
    );
    const slide = slideConfirm({
      label: '滑动确认下架',
      busyLabel: '下架中…',
      doneLabel: '已下架',
      onConfirm: async () => {
        try {
          await del('/api/items/' + item.id);
          toast('已下架', 'ok');
          closeModal();
          renderBusiness();
          return true;
        } catch (e) {
          toast(e.message, 'err');
          return false;
        }
      },
    });
    modal.querySelector('#delistSlide').appendChild(slide);
  }

  /* ---------------------------------------------------------------- 我的收藏 */
  async function renderFavorites() {
    if (!S.me) return authWall('登录后查看收藏', '看到心动的东西，点一下爱心就能存起来。');
    const seq = ++S.renderSeq;
    main.innerHTML = `<div class="skel" style="min-height:200px"></div>`;
    let d;
    try {
      d = await api('/api/favorites');
    } catch (e) {
      if (e.status === 401) return authWall('登录后查看收藏');
      main.innerHTML = emptyHTML('info', '加载失败', e.message);
      return;
    }
    if (seq !== S.renderSeq) return;
    S.favCount = d.count;
    setCount('favorites', d.count);
    main.innerHTML = `
      <div class="section-head"><h2><span class="idx">收</span>我的收藏</h2><span class="sub">${d.count} 件</span></div>
      ${d.items.length ? `<div class="grid">${d.items.map(cardHTML).join('')}</div>` : emptyHTML('heart', '收藏夹空空的', '遇到喜欢的闲置，点一下爱心就存下来了。', '<a class="btn btn-primary" href="#home">去逛集市</a>')}
      <footer class="foot"><span>收藏不影响库存，想买记得提交申请。</span></footer>`;
  }

  /* ---------------------------------------------------------------- 私信 */
  async function openChat(orderId) {
    if (!S.me) return openAuth('login');
    S.chat.orderId = orderId;
    openPanel('chatDrawer');
    $('#chatBody').innerHTML = `<div class="skel" style="min-height:120px"></div>`;
    try {
      const d = await api('/api/chat/' + orderId);
      S.chat.order = d.order;
      $('#chatAvatar').textContent = initial(d.order.other);
      $('#chatAvatar').style.background = (d.order.other && d.order.other.color) || '#188a5a';
      $('#chatName').textContent = d.order.other.realName || '私信';
      $('#chatSub').textContent = `${d.order.role === 'buyer' ? '卖家' : '买家'} · ${d.order.item.title}`;
      $('#chatHint').textContent =
        d.order.role === 'buyer' ? '校内面交，当面验货再付款更稳妥。' : '约定好时间地点，当面收款更安心。';
      renderMessages(d.messages);
      startChatPoll();
    } catch (e) {
      toast(e.message, 'err');
      closePanel('chatDrawer');
    }
  }

  function renderMessages(msgs) {
    const body = $('#chatBody');
    if (!msgs || !msgs.length) {
      body.innerHTML = `<div style="margin:auto;text-align:center;color:var(--text-3);font-size:.82rem;padding:2rem 0">
        <div class="empty-ico" style="margin:0 auto .7rem;width:48px;height:48px;border-radius:16px;display:grid;place-items:center;background:var(--surface);border:1px solid var(--line)">${icon('chat')}</div>
        还没有消息，先打个招呼吧～
      </div>`;
      return;
    }
    body.innerHTML = msgs
      .map(
        (m) => `<div class="msg ${m.mine ? 'mine' : ''}">
          ${m.mine ? '' : av(m.from, 'avatar avatar-sm')}
          <div class="bubble">${esc(m.text)}</div>
          <span class="time">${timeFull(m.at).slice(-5)}</span>
        </div>`
      )
      .join('');
    body.scrollTop = body.scrollHeight;
  }

  function startChatPoll() {
    stopChat(true);
    S.chat.timer = setInterval(async () => {
      if (!S.chat.orderId) return;
      try {
        const d = await api('/api/chat/' + S.chat.orderId);
        const body = $('#chatBody');
        const before = body.querySelectorAll('.msg').length;
        if (d.messages.length !== before) renderMessages(d.messages);
      } catch (e) {}
    }, 4500);
  }
  function stopChat(keepOrder) {
    if (S.chat.timer) {
      clearInterval(S.chat.timer);
      S.chat.timer = null;
    }
    if (!keepOrder) S.chat.orderId = null;
  }

  /* ---------------------------------------------------------------- 搜索 & 路由 */
  function syncSearchBox() {
    const input = $('#searchInput');
    if (!input) return;
    if (document.activeElement !== input) input.value = S.feed.q;
    $('#searchForm').classList.toggle('has-value', !!input.value);
  }

  function setNavActive(view) {
    const nav = view === 'item' ? 'home' : view;
    $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === nav));
  }

  async function route() {
    const raw = (location.hash || '#home').replace(/^#\/?/, '');
    const [view, arg] = raw.split('/');
    closeMenu();
    closePanel('chatDrawer');
    stopChat();
    setNavActive(view || 'home');
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    const v = view || 'home';
    if (v === 'home') return renderHome();
    if (v === 'item' && arg) return renderItem(arg);
    if (v === 'sell') return renderSell();
    if (v === 'orders') return renderOrders();
    if (v === 'applications') return renderApplications();
    if (v === 'business') return renderBusiness();
    if (v === 'favorites') return renderFavorites();
    main.innerHTML = emptyHTML('search', '页面不存在', '这个地址没有对应的内容。', '<a class="btn" href="#home">回到集市</a>');
  }

  /* ---------------------------------------------------------------- 全局事件 */
  function startPoll() {
    if (S.poll) clearInterval(S.poll);
    S.poll = setInterval(() => loadNotices(true), 12000);
  }

  function bindGlobals() {
    $('#searchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      S.feed.q = $('#searchInput').value.trim();
      S.feed.page = 1;
      $('#searchForm').classList.toggle('has-value', !!S.feed.q);
      if (location.hash === '#home' || !location.hash) renderHome();
      else location.hash = '#home';
    });
    $('#searchInput').addEventListener('input', (e) => {
      $('#searchForm').classList.toggle('has-value', !!e.target.value);
    });
    $('#searchClear').addEventListener('click', () => {
      $('#searchInput').value = '';
      S.feed.q = '';
      $('#searchForm').classList.remove('has-value');
      if (location.hash === '#home' || !location.hash) renderHome();
      $('#searchInput').focus();
    });

    const onTheme = (e) => {
      U.toggleTheme(e);
      setTimeout(renderUser, 40);
    };
    $('#themeBtn').addEventListener('click', onTheme);
    $('#mThemeBtn').addEventListener('click', onTheme);
    $('#fontBtn').addEventListener('click', () => U.cycleFont());
    $('#mFontBtn').addEventListener('click', () => U.cycleFont());
    document.addEventListener('themechange', renderUser);

    $('#bellBtn').addEventListener('click', () => openNoticeDrawer());
    $('#noticeReadAll').addEventListener('click', async () => {
      try {
        await post('/api/notifications/read', {});
        S.noticed = S.noticed.map((n) => ({ ...n, read: true }));
        renderNoticeList(S.noticed);
        loadNotices(true);
        toast('都标记为已读', 'ok');
      } catch (e) {
        toast(e.message, 'err');
      }
    });

    $('#userBtn').addEventListener('click', () => {
      const anchor = $('#userBtn');
      if (!S.me) {
        openAuth('login');
        return;
      }
      openMenu(anchor, [
        { id: 'orders', label: '我的购买', icon: 'bag', action: () => (location.hash = '#orders') },
        { id: 'apps', label: '我的申请', icon: 'inbox', action: () => (location.hash = '#applications') },
        { id: 'biz', label: '我的生意', icon: 'store', action: () => (location.hash = '#business') },
        { id: 'fav', label: '我的收藏', icon: 'heart', action: () => (location.hash = '#favorites') },
        { sep: true },
        { id: 'sell', label: '发布闲置', icon: 'plus', action: () => (location.hash = '#sell') },
        { id: 'intro', label: '使用指南', icon: 'info', action: () => (location.href = '/intro') },
        { sep: true },
        {
          id: 'logout',
          label: '退出登录',
          icon: 'logout',
          danger: true,
          action: async () => {
            try {
              await post('/api/logout');
            } catch (e) {}
            S.me = null;
            S.unread = 0;
            S.pendingApps = 0;
            S.favCount = 0;
            ['orders', 'applications', 'business', 'favorites'].forEach((k) => setCount(k, 0));
            $('#bellDot').hidden = true;
            await refreshMe();
            toast('已退出登录', 'ok');
            location.hash = '#home';
            renderHome();
          },
        },
      ]);
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#menuRoot') && !e.target.closest('#userBtn')) closeMenu();
      const lb = e.target.closest('[data-leaderboard]');
      if (lb) {
        e.preventDefault();
        openLeaderboard();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeModal();
        closeMenu();
        closePanel('noticeDrawer');
        closePanel('chatDrawer');
        stopChat();
      }
    });

    const toTop = $('#toTop');
    window.addEventListener(
      'scroll',
      () => {
        toTop.classList.toggle('show', window.scrollY > 520);
      },
      { passive: true }
    );
    toTop.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });

    /* 商品卡片 & 筛选（委托） */
    main.addEventListener('click', async (e) => {
      const fav = e.target.closest('[data-fav]');
      if (fav) {
        e.preventDefault();
        e.stopPropagation();
        if (!S.me) return openAuth('login');
        const id = fav.dataset.fav;
        const on = !fav.classList.contains('on');
        fav.classList.toggle('on', on);
        try {
          const r = await post('/api/favorites/' + id);
          fav.classList.toggle('on', r.favorite);
          S.favCount = Math.max(0, S.favCount + (r.favorite ? 1 : -1));
          setCount('favorites', S.favCount);
          toast(r.favorite ? '已收藏' : '已取消收藏', 'ok');
          if (location.hash === '#favorites') renderFavorites();
        } catch (err) {
          fav.classList.toggle('on', !on);
          toast(err.message, 'err');
        }
        return;
      }
      const cat = e.target.closest('[data-cat]');
      if (cat) {
        S.feed.category = cat.dataset.cat;
        S.feed.page = 1;
        renderHome();
        return;
      }
      const sort = e.target.closest('[data-sort]');
      if (sort) {
        S.feed.sort = sort.dataset.sort;
        S.feed.page = 1;
        renderHome();
        return;
      }
      const item = e.target.closest('[data-item]');
      if (item) {
        location.hash = '#item/' + item.dataset.item;
        return;
      }
    });
    main.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.matches('input, textarea, button, a')) return;
      const item = e.target.closest('[data-item]');
      if (item) location.hash = '#item/' + item.dataset.item;
    });

    $('#chatForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('#chatInput');
      const text = input.value.trim();
      if (!text || !S.chat.orderId) return;
      input.value = '';
      try {
        await post('/api/chat/' + S.chat.orderId, { text });
        const d = await api('/api/chat/' + S.chat.orderId);
        renderMessages(d.messages);
        loadNotices(true);
      } catch (err) {
        toast(err.message, 'err');
        input.value = text;
      }
    });
    $('#chatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        $('#chatForm').requestSubmit();
      }
    });

    window.addEventListener('hashchange', route);
    window.addEventListener('storage', (e) => {
      if (e.key === 'campus_theme') U.applyTheme(e.newValue === 'dark' ? 'dark' : 'light', false);
    });
  }

  /* ---------------------------------------------------------------- 启动 */
  async function boot() {
    bindGlobals();
    if (S.me === null) await refreshMe();
    if (!location.hash) history.replaceState(null, '', '#home');
    await route();
    loadNotices(true);
    refreshMe().then(() => {
      if (S.me) startPoll();
    });
  }

  boot();
})();
