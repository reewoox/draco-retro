// Back office of the Draco site (admin.html → /api/admin/*, site/lib/admin.mjs).
// Sign-in: Draco account + 6-digit code of the authenticator app; the session is an HttpOnly cookie (the page never sees it).
// Sections: Statistiques (charts drawn here in SVG: hover tooltip, table view of every chart), Alertes, Modération, Métiers, Vies, Journal.
(() => {
  'use strict';
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const NF = new Intl.NumberFormat('fr-FR');
  const fmt = n => NF.format(Math.round(Number(n) || 0));
  const compact = n => { const v = Math.abs(Number(n) || 0), s = n < 0 ? '-' : ''; return v >= 1e9 ? s + (v / 1e9).toFixed(v >= 1e10 ? 0 : 1).replace('.', ',') + ' Md' : v >= 1e6 ? s + (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace('.', ',') + ' M' : v >= 1e4 ? s + (v / 1e3).toFixed(v >= 1e5 ? 0 : 1).replace('.', ',') + ' k' : s + fmt(v); };
  const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const dayLabel = k => `${k % 100} ${MONTHS[Math.floor(k / 100) % 100 - 1]}`;
  const dateTime = ms => new Date(ms).toLocaleString('fr-FR', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
  const hourLabel = ms => new Date(ms).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'});
  const dayOf = ms => new Date(ms).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'});
  const state = {view: 'stats', days: 30, me: null, charts: new Set(), alerts: null, timer: null};

  // ---------- theme (per viewer convenience: may be unavailable) ----------
  const THEME_KEY = 'draco-admin-theme';
  try { const t = localStorage.getItem(THEME_KEY); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch {}
  $('#theme-btn').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, document.documentElement.dataset.theme); } catch {}
    redrawCharts();
  });

  // ---------- server ----------
  async function api(path, body) {
    const res = await fetch(path, body === undefined ? {credentials: 'same-origin'} : {method: 'POST', credentials: 'same-origin', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
    let data = null;
    try { data = await res.json(); } catch {}
    if (res.status === 401 && path !== '/api/admin/login') { showLogin(); throw Error('Connexion requise'); }
    if (!res.ok) throw Error(data?.message || `Erreur ${res.status}`);
    return data;
  }
  function toast(text, bad = false) {
    const t = document.createElement('div');
    t.className = 'toast' + (bad ? ' bad' : '');
    t.setAttribute('role', 'status');
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), bad ? 6000 : 3500);
  }

  // ---------- sign-in ----------
  function showLogin() {
    clearInterval(state.timer);
    $('#shell').hidden = true;
    $('#login').hidden = false;
    $('#login-form input[name="email"]').focus();
  }
  async function showShell(me) {
    state.me = me;
    $('#who').textContent = me.email;
    $('#login').hidden = true;
    $('#shell').hidden = false;
    const v = location.hash.slice(1);
    go(['stats', 'alerts', 'moderation', 'jobs', 'lives', 'journal'].includes(v) ? v : 'stats');
    refreshBadge();
    clearInterval(state.timer);
    state.timer = setInterval(() => { if (document.hidden) return; refreshBadge(); if (state.view === 'stats') viewStats(true); }, 120000);
  }
  $('#login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('#login-error'), btn = f.querySelector('button');
    err.hidden = true;
    btn.disabled = true;
    try {
      const r = await api('/api/admin/login', {email: f.email.value, password: f.password.value, code: f.code.value});
      f.password.value = ''; f.code.value = '';
      await showShell(r.admin);
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
      f.code.value = '';
      f.code.focus();
    } finally { btn.disabled = false; }
  });
  $('#logout-btn').addEventListener('click', async () => {
    try { await api('/api/admin/logout', {}); } catch {}
    state.me = null;
    showLogin();
  });

  // ---------- navigation ----------
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) go(b.dataset.view); });
  function go(view, arg) {
    state.view = view;
    history.replaceState(null, '', '#' + view);
    for (const b of document.querySelectorAll('#tabs [data-view]')) b.classList.toggle('on', b.dataset.view === view);
    state.charts.clear();
    const main = $('#view');
    main.innerHTML = '<p class="muted">Chargement…</p>';
    ({stats: viewStats, alerts: viewAlerts, moderation: viewModeration, jobs: viewJobs, lives: viewLives, journal: viewJournal})[view](false, arg).catch(x => { main.innerHTML = `<div class="alert">${esc(x.message)}</div>`; });
  }
  /** #view emptied and without the listeners of the section shown before. */
  function freshView() { const old = $('#view'), main = old.cloneNode(false); old.replaceWith(main); return main; }
  async function refreshBadge() {
    try {
      state.alerts = await api('/api/admin/alerts');
      const n = state.alerts.alerts.length, badge = $('#alerts-badge');
      badge.hidden = !n;
      badge.textContent = n;
    } catch {}
  }

  // ---------- charts (SVG, drawn at the width of their box) ----------
  const NS = 'http://www.w3.org/2000/svg';
  const S = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); if (parent) parent.appendChild(e); return e; };
  const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'];
  function scaleY(max) {
    const target = Math.max(max, 1) / 4, p = 10 ** Math.floor(Math.log10(target)), m = target / p;
    const step = Math.max(1, (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p);
    const top = Math.max(step, Math.ceil(Math.max(max, 1) / step) * step), ticks = [];
    for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
    return {top, ticks};
  }
  const tick = (v, top) => (top >= 10000 ? compact(v) : fmt(v));
  const tip = $('#tip');
  function showTip(e, title, rows) {
    tip.replaceChildren();
    const t = document.createElement('div'); t.className = 'tip-title'; t.textContent = title; tip.appendChild(t);
    for (const r of rows) {
      const row = document.createElement('div'); row.className = 'tip-row';
      if (r.color) { const i = document.createElement('i'); i.style.background = r.color; row.appendChild(i); }
      const b = document.createElement('b'); b.textContent = r.value; row.appendChild(b);
      const s = document.createElement('span'); s.textContent = r.name || ''; row.appendChild(s);
      tip.appendChild(row);
    }
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(innerWidth - w - 8, e.clientX + 14) + 'px';
    tip.style.top = Math.max(8, Math.min(innerHeight - h - 8, e.clientY - h - 10)) + 'px';
  }
  const hideTip = () => { tip.hidden = true; };
  const ro = new ResizeObserver(entries => { for (const en of entries) en.target._draw?.(); });
  function chartBox(container, draw, empty, height = 160) {
    const box = document.createElement('div');
    box.className = 'chart';
    container.appendChild(box);
    box._draw = () => { box.replaceChildren(); if (empty) { const p = document.createElement('div'); p.className = 'empty'; p.textContent = empty; box.style.height = Math.max(60, height) + 'px'; box.appendChild(p); return; } draw(box, Math.max(240, box.clientWidth || container.clientWidth || 600)); };
    state.charts.add(box);
    ro.observe(box);
    box._draw();
    return box;
  }
  function redrawCharts() { for (const b of state.charts) if (b.isConnected) b._draw(); }
  const barPath = (x, y, w, h, r = 4) => { r = Math.min(r, w / 2, h); return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; };

  /** Columns: labels (x), series [{name, color, values}], stacked or side by side; one hover target per column. */
  function bars(container, {labels, titles = labels, series, stacked = false, height = 210, unit = '', empty}) {
    return chartBox(container, (box, W) => {
      const H = height, m = {l: 46, r: 8, t: 10, b: 26}, iw = W - m.l - m.r, ih = H - m.t - m.b, n = labels.length;
      const totals = labels.map((_, i) => (stacked ? series.reduce((a, s) => a + (s.values[i] || 0), 0) : Math.max(0, ...series.map(s => s.values[i] || 0))));
      const {top, ticks} = scaleY(Math.max(0, ...totals));
      const svg = S('svg', {width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': series.map(s => s.name).join(', ')}, box);
      for (const t of ticks) {
        const y = m.t + ih - (t / top) * ih;
        if (t > 0) S('line', {class: 'grid-line', x1: m.l, x2: m.l + iw, y1: y, y2: y}, svg);
        S('text', {x: m.l - 6, y: y + 4, 'text-anchor': 'end'}, svg).textContent = tick(t, top);
      }
      const band = iw / n, cols = [];
      for (let i = 0; i < n; i++) {
        const cx = m.l + band * i + band / 2, g = S('g', {}, svg), parts = [];
        if (stacked) {
          const w = Math.min(24, band * 0.72);
          let y = m.t + ih;
          const visible = series.map((s, j) => [j, s.values[i] || 0]).filter(([, v]) => v > 0);
          visible.forEach(([j, v], idx) => {
            const h = (v / top) * ih, last = idx === visible.length - 1, gap = idx > 0 ? 2 : 0;
            const hh = Math.max(0, h - gap);
            if (hh > 0) parts.push(S('path', {class: 'bar', d: last ? barPath(cx - w / 2, y - h, w, hh) : `M${cx - w / 2},${y - gap}V${y - h}H${cx + w / 2}V${y - gap}Z`, fill: series[j].color}, g));
            y -= h;
          });
        } else {
          const k = series.length, gw = Math.min(band * 0.8, k * 24 + (k - 1) * 2), w = (gw - (k - 1) * 2) / k;
          series.forEach((s, j) => {
            const v = s.values[i] || 0, h = (v / top) * ih;
            if (h > 0) parts.push(S('path', {class: 'bar', d: barPath(cx - gw / 2 + j * (w + 2), m.t + ih - h, w, h), fill: s.color}, g));
          });
        }
        cols.push(parts);
        const hit = S('rect', {x: m.l + band * i, y: m.t, width: band, height: ih, fill: 'transparent', tabindex: 0}, svg);
        const enter = e => {
          cols.forEach((p, idx) => p.forEach(el => el.classList.toggle('dim', idx !== i)));
          const r = hit.getBoundingClientRect();
          showTip(e.clientX ? e : {clientX: r.left + r.width / 2, clientY: r.top + 20}, titles[i], series.map(s => ({color: s.color, value: fmt(s.values[i] || 0) + unit, name: series.length > 1 ? s.name : ''})));
        };
        hit.addEventListener('pointermove', enter);
        hit.addEventListener('focus', enter);
        const leave = () => { cols.forEach(p => p.forEach(el => el.classList.remove('dim'))); hideTip(); };
        hit.addEventListener('pointerleave', leave);
        hit.addEventListener('blur', leave);
      }
      S('line', {class: 'axis-line', x1: m.l, x2: m.l + iw, y1: m.t + ih, y2: m.t + ih}, svg);
      const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 58))));
      for (let i = n - 1; i >= 0; i -= every) S('text', {x: m.l + band * i + band / 2, y: H - 8, 'text-anchor': 'middle'}, svg).textContent = labels[i];
    }, empty, height);
  }

  /** A line over time (players online): crosshair on the nearest sample, gaps where nothing was sampled. */
  function line(container, {points, from, to, slot, height = 210, color = 'var(--series-1)', name = '', spark = false, empty}) {
    return chartBox(container, (box, W) => {
      const H = height, m = spark ? {l: 2, r: 6, t: 6, b: 4} : {l: 46, r: 10, t: 10, b: 26}, iw = W - m.l - m.r, ih = H - m.t - m.b;
      const {top, ticks} = scaleY(Math.max(0, ...points.map(p => p[1])));
      const X = t => m.l + ((t - from) / Math.max(1, to - from)) * iw, Y = v => m.t + ih - (v / top) * ih;
      const svg = S('svg', {width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': name}, box);
      if (!spark) for (const t of ticks) {
        const y = Y(t);
        if (t > 0) S('line', {class: 'grid-line', x1: m.l, x2: m.l + iw, y1: y, y2: y}, svg);
        S('text', {x: m.l - 6, y: y + 4, 'text-anchor': 'end'}, svg).textContent = tick(t, top);
      }
      let d = '', area = '', run = [];
      const flush = () => { if (run.length) { area += `M${X(run[0][0])},${Y(0)}` + run.map(p => `L${X(p[0])},${Y(p[1])}`).join('') + `L${X(run[run.length - 1][0])},${Y(0)}Z`; } run = []; };
      points.forEach((p, i) => {
        const gap = i > 0 && p[0] - points[i - 1][0] > slot * 3;
        if (gap) flush();
        d += `${i === 0 || gap ? 'M' : 'L'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`;
        run.push(p);
      });
      flush();
      S('path', {class: 'area', d: area, fill: color}, svg);
      S('path', {class: 'line', d, stroke: color}, svg);
      const last = points[points.length - 1];
      if (last) S('circle', {class: 'dot', cx: X(last[0]), cy: Y(last[1]), r: 4, fill: color}, svg);
      if (!spark) {
        S('line', {class: 'axis-line', x1: m.l, x2: m.l + iw, y1: m.t + ih, y2: m.t + ih}, svg);
        const span = to - from, count = Math.max(2, Math.min(7, Math.floor(iw / 80)));
        for (let i = 0; i <= count; i++) {
          const t = from + (span * i) / count;
          S('text', {x: X(t), y: H - 8, 'text-anchor': i === 0 ? 'start' : i === count ? 'end' : 'middle'}, svg).textContent = span <= 2 * 86400000 ? hourLabel(t) : dayOf(t);
        }
      }
      // crosshair
      const cross = S('line', {class: 'cross', x1: 0, x2: 0, y1: m.t, y2: m.t + ih, visibility: 'hidden'}, svg);
      const mark = S('circle', {class: 'dot', r: 4, fill: color, visibility: 'hidden'}, svg);
      const hit = S('rect', {x: m.l, y: 0, width: iw, height: H, fill: 'transparent'}, svg);
      hit.addEventListener('pointermove', e => {
        if (!points.length) return;
        const r = svg.getBoundingClientRect(), t = from + ((e.clientX - r.left - m.l) / iw) * (to - from);
        let lo = 0, hi = points.length - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (points[mid][0] < t) lo = mid + 1; else hi = mid; }
        const p = lo > 0 && Math.abs(points[lo - 1][0] - t) < Math.abs(points[lo][0] - t) ? points[lo - 1] : points[lo];
        cross.setAttribute('x1', X(p[0])); cross.setAttribute('x2', X(p[0])); cross.setAttribute('visibility', 'visible');
        mark.setAttribute('cx', X(p[0])); mark.setAttribute('cy', Y(p[1])); mark.setAttribute('visibility', 'visible');
        showTip(e, slot >= 3600000 ? `${dayOf(p[0])} · ${hourLabel(p[0])} (plus haut sur ${slot / 3600000} h)` : slot > 300000 ? `${dayOf(p[0])} · ${hourLabel(p[0])} (plus haut sur ${slot / 60000} min)` : `${dayOf(p[0])} · ${hourLabel(p[0])}`, [{color, value: fmt(p[1]), name}]);
      });
      hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); mark.setAttribute('visibility', 'hidden'); hideTip(); });
    }, empty, height);
  }

  /** A chart card: title, sub-title, legend (2 series or more), the chart, and its table (button "Tableau"). */
  function card(parent, {title, sub, legend, table, wide}, drawChart) {
    const c = document.createElement('section');
    c.className = 'card' + (wide ? ' span-2' : '');
    c.innerHTML = `<h3>${esc(title)}${table ? '<button class="btn small act" type="button" aria-expanded="false"><span class="ms">table_rows</span>Tableau</button>' : ''}</h3>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}${legend && legend.length > 1 ? `<div class="legend">${legend.map(l => `<span><i style="background:${l.color}"></i>${esc(l.name)}</span>`).join('')}</div>` : ''}`;
    parent.appendChild(c);
    const holder = document.createElement('div');
    c.appendChild(holder);
    drawChart(holder);
    if (table) {
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      wrap.hidden = true;
      wrap.innerHTML = `<table class="data"><thead><tr>${table.head.map((h, i) => `<th${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${table.rows.map(r => `<tr>${r.map((v, i) => `<td${i ? ' class="num"' : ''}>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      c.appendChild(wrap);
      const btn = c.querySelector('h3 .btn');
      btn.addEventListener('click', () => { wrap.hidden = !wrap.hidden; btn.setAttribute('aria-expanded', String(!wrap.hidden)); });
    }
    return c;
  }

  // ---------- Statistiques ----------
  /** Over 90 days the columns are weeks (13 columns instead of 90). */
  function period(keys, ...lists) {
    if (keys.length <= 31) return {labels: keys.map(dayLabel), titles: keys.map(dayLabel), lists, keys};
    const groups = [];
    for (let end = keys.length; end > 0; end -= 7) groups.unshift([Math.max(0, end - 7), end]);
    return {labels: groups.map(([a]) => dayLabel(keys[a])), titles: groups.map(([a, b]) => `semaine du ${dayLabel(keys[a])} au ${dayLabel(keys[b - 1])}`),
      lists: lists.map(l => groups.map(([a, b]) => l.slice(a, b).reduce((s, v) => s + (v || 0), 0))), keys: groups.map(([a]) => keys[a])};
  }
  const sum = l => l.reduce((a, b) => a + (b || 0), 0);
  async function viewStats(quiet) {
    const y = scrollY;
    const st = await api(`/api/admin/stats?days=${state.days}`);
    if (state.view !== 'stats') return;
    const main = freshView();
    state.charts.clear();
    main.innerHTML = `<div class="head"><h2>Statistiques</h2><div class="grow"></div>
      <div class="chips" role="group" aria-label="Période">${[7, 30, 90].map(d => `<button type="button" class="chip${d === state.days ? ' on' : ''}" data-days="${d}">${d} jours</button>`).join('')}</div></div>`;
    main.querySelector('.chips').addEventListener('click', e => { const b = e.target.closest('[data-days]'); if (b) { state.days = Number(b.dataset.days); viewStats(); } });
    const S1 = SERIES[0], S2 = SERIES[1], S3 = SERIES[2], keys = st.days, se = st.series;
    // hero: players online now
    const top = document.createElement('div');
    top.className = 'grid';
    main.appendChild(top);
    const hero = document.createElement('section');
    hero.className = 'card';
    hero.innerHTML = `<div class="hero"><div><div class="label">Joueurs en ligne</div><div class="figure">${fmt(st.online.now)}</div><div class="peak">Plus haut sur 24 h : ${fmt(st.online.peak24)}</div></div><div class="spark"></div></div>`;
    top.appendChild(hero);
    line(hero.querySelector('.spark'), {points: st.online.recent, from: st.now - 86400000, to: st.now, slot: 300000, height: 70, spark: true, name: 'Joueurs en ligne sur 24 heures', empty: st.online.recent.length ? null : 'La courbe se remplit toutes les 5 minutes.'});
    const tiles = document.createElement('div');
    tiles.className = 'tiles';
    const dl = st.totals.downloads, dlPeriod = sum(se.downloads.windows) + sum(se.downloads.mac) + sum(se.downloads.bot);
    const tile = (label, value, sub) => `<div class="tile"><span class="t-label">${esc(label)}</span><span class="t-value">${esc(value)}</span>${sub ? `<span class="t-sub">${esc(sub)}</span>` : ''}</div>`;
    tiles.innerHTML = [
      tile('Comptes Draco', compact(st.totals.masters), `+${fmt(sum(se.masters))} en ${state.days} jours`),
      tile('Comptes de jeu', compact(st.totals.accounts), `+${fmt(sum(se.accounts))} en ${state.days} jours`),
      tile('Personnages', compact(st.totals.characters), `${fmt(st.totals.level200)} au niveau 200`),
      tile('Launchers actifs', fmt(st.totals.launchers7), `sur 7 jours (${fmt(st.totals.launchers24)} sur 24 h)`),
      tile('Téléchargements', compact(dl.windows + dl.mac + dl.bot), st.since.downloads ? `+${fmt(dlPeriod)} sur la période` : 'compteurs GitHub, relevés chaque jour'),
      tile('Ogrines dépensées', compact(sum(se.shopOgrines)), `${fmt(sum(se.shopOrders))} achat(s) en boutique`),
    ].join('');
    top.appendChild(tiles);
    const grid = document.createElement('div');
    grid.className = 'grid';
    main.appendChild(grid);
    const since = st.since.samples ? `relevés depuis le ${dateTime(st.since.samples)}` : 'pas encore de relevé';
    // players online over the period
    const pts = st.online.series, from = st.now - state.days * 86400000;
    card(grid, {title: 'Joueurs en ligne', sub: `Le plus haut de chaque ${st.online.slot >= 3600000 ? `tranche de ${st.online.slot / 3600000} h` : `demi-heure`}, ${since}.`, wide: true,
      table: {head: ['Moment', 'Joueurs'], rows: pts.slice().reverse().map(p => [dateTime(p[0]), fmt(p[1])])}},
      h => line(h, {points: pts, from, to: st.now, slot: st.online.slot, name: 'joueurs', empty: pts.length ? null : 'Pas encore de relevé : le site compte les joueurs en ligne toutes les 5 minutes depuis sa mise à jour.'}));
    // sign-ups
    const su = period(keys, se.masters, se.accounts);
    card(grid, {title: 'Inscriptions', sub: 'Nouveaux comptes Draco (site) et comptes de jeu.', legend: [{name: 'Comptes Draco', color: S1}, {name: 'Comptes de jeu', color: S2}],
      table: {head: ['Jour', 'Comptes Draco', 'Comptes de jeu'], rows: su.titles.map((t, i) => [t, fmt(su.lists[0][i]), fmt(su.lists[1][i])]).reverse()}},
      h => bars(h, {labels: su.labels, titles: su.titles, series: [{name: 'Comptes Draco', color: S1, values: su.lists[0]}, {name: 'Comptes de jeu', color: S2, values: su.lists[1]}]}));
    // active players
    const ac = period(keys, se.active);
    card(grid, {title: 'Joueurs actifs', sub: `Comptes de jeu vus en ligne au moins une fois (${since}).`,
      table: {head: ['Jour', 'Comptes'], rows: ac.titles.map((t, i) => [t, fmt(ac.lists[0][i])]).reverse()}},
      h => bars(h, {labels: ac.labels, titles: ac.titles, series: [{name: 'comptes', color: S1, values: ac.lists[0]}], empty: sum(se.active) ? null : 'Se remplit à chaque relevé des joueurs en ligne.'}));
    // downloads
    const dw = period(keys, se.downloads.windows, se.downloads.mac, se.downloads.bot);
    card(grid, {title: 'Téléchargements', sub: `Launcher Windows, launcher Mac et Bot Draco (compteurs des versions publiées sur GitHub). Total : ${fmt(dl.windows)} · ${fmt(dl.mac)} · ${fmt(dl.bot)}.`,
      legend: [{name: 'Launcher Windows', color: S1}, {name: 'Launcher Mac', color: S2}, {name: 'Bot Draco', color: S3}],
      table: {head: ['Jour', 'Windows', 'Mac', 'Bot'], rows: dw.titles.map((t, i) => [t, fmt(dw.lists[0][i]), fmt(dw.lists[1][i]), fmt(dw.lists[2][i])]).reverse()}},
      h => bars(h, {labels: dw.labels, titles: dw.titles, stacked: true, series: [{name: 'Windows', color: S1, values: dw.lists[0]}, {name: 'Mac', color: S2, values: dw.lists[1]}, {name: 'Bot Draco', color: S3, values: dw.lists[2]}],
        empty: st.since.downloads ? null : 'Le premier relevé des compteurs sert de point de départ : les téléchargements par jour s\'affichent dès le lendemain.'}));
    // sign-ins
    const lg = period(keys, se.siteLogins, se.launchers);
    card(grid, {title: 'Connexions', sub: 'Connexions au site, et launchers connectés pour la première fois (un par PC).', legend: [{name: 'Connexions au site', color: S1}, {name: 'Nouveaux launchers', color: S2}],
      table: {head: ['Jour', 'Site', 'Launchers'], rows: lg.titles.map((t, i) => [t, fmt(lg.lists[0][i]), fmt(lg.lists[1][i])]).reverse()}},
      h => bars(h, {labels: lg.labels, titles: lg.titles, series: [{name: 'Site', color: S1, values: lg.lists[0]}, {name: 'Launchers', color: S2, values: lg.lists[1]}]}));
    // shop
    const sh = period(keys, se.shopOgrines, se.shopOrders);
    card(grid, {title: 'Boutique', sub: `Ogrines dépensées par jour (${fmt(sum(se.shopOrders))} achat(s) sur la période).`,
      table: {head: ['Jour', 'Ogrines', 'Achats'], rows: sh.titles.map((t, i) => [t, fmt(sh.lists[0][i]), fmt(sh.lists[1][i])]).reverse()}},
      h => bars(h, {labels: sh.labels, titles: sh.titles, unit: ' ogrines', series: [{name: 'ogrines', color: S1, values: sh.lists[0]}]}));
    // ogrines in and out
    const og = period(keys, se.ogrinesIn, se.ogrinesOut);
    card(grid, {title: 'Ogrines', sub: 'Gagnées (votes, loterie, échanges…) et dépensées, d\'après le journal des ogrines.', legend: [{name: 'Gagnées', color: S1}, {name: 'Dépensées', color: S2}],
      table: {head: ['Jour', 'Gagnées', 'Dépensées'], rows: og.titles.map((t, i) => [t, fmt(og.lists[0][i]), fmt(og.lists[1][i])]).reverse()}},
      h => bars(h, {labels: og.labels, titles: og.titles, series: [{name: 'Gagnées', color: S1, values: og.lists[0]}, {name: 'Dépensées', color: S2, values: og.lists[1]}]}));
    // votes and lottery
    const vl = period(keys, se.votes, se.spins);
    card(grid, {title: 'Votes et loterie', legend: [{name: 'Votes', color: S1}, {name: 'Tours de loterie', color: S2}],
      table: {head: ['Jour', 'Votes', 'Loterie'], rows: vl.titles.map((t, i) => [t, fmt(vl.lists[0][i]), fmt(vl.lists[1][i])]).reverse()}},
      h => bars(h, {labels: vl.labels, titles: vl.titles, series: [{name: 'Votes', color: S1, values: vl.lists[0]}, {name: 'Loterie', color: S2, values: vl.lists[1]}]}));
    // successes
    const sc = period(keys, se.successes);
    card(grid, {title: 'Succès débloqués',
      table: {head: ['Jour', 'Succès'], rows: sc.titles.map((t, i) => [t, fmt(sc.lists[0][i])]).reverse()}},
      h => bars(h, {labels: sc.labels, titles: sc.titles, series: [{name: 'succès', color: S1, values: sc.lists[0]}]}));
    // characters by level
    card(grid, {title: 'Personnages par niveau', sub: `${fmt(st.totals.characters)} personnage(s) sur le serveur.`,
      table: {head: ['Niveaux', 'Personnages'], rows: st.levels.map(l => [l.label, fmt(l.count)])}},
      h => bars(h, {labels: st.levels.map(l => l.label), series: [{name: 'personnages', color: S1, values: st.levels.map(l => l.count)}]}));
    // classes
    const cl = card(grid, {title: 'Classes', table: {head: ['Classe', 'Personnages'], rows: st.classes.map(c => [c.name, fmt(c.count)])}}, h => {
      const max = Math.max(1, ...st.classes.map(c => c.count));
      h.innerHTML = `<div class="hbars">${st.classes.map(c => `<div class="hbar" title="${esc(c.name)} : ${fmt(c.count)}"><span>${esc(c.name)}</span><div class="track"><div class="fill" style="width:${(c.count / max) * 100}%"></div></div><span class="v">${fmt(c.count)}</span></div>`).join('')}</div>`;
    });
    cl.classList.add('classes');
    if (quiet) scrollTo(0, y);
  }

  // ---------- Alertes ----------
  async function viewAlerts() {
    const a = await api('/api/admin/alerts');
    state.alerts = a;
    if (state.view !== 'alerts') return;
    const main = freshView();
    const unit = k => (k === 'kamas' ? 'kamas' : 'ogrines');
    main.innerHTML = `<div class="head"><h2>Alertes</h2></div>
      <section class="card"><h3>Seuils sur 24 heures</h3><p class="sub">Une alerte quand un compte de jeu gagne plus que ça en 24 heures (personnages + banque + banque web pour les kamas). Rouge : plus de 3 fois le seuil.</p>
        <form class="form-row" id="th-form"><label class="field">Kamas<input type="number" name="kamas" min="1000" step="1000" value="${a.thresholds.kamas}"></label>
        <label class="field">Ogrines<input type="number" name="ogrines" min="10" step="10" value="${a.thresholds.ogrines}"></label>
        <button class="btn primary" type="submit"><span class="ms">save</span>Enregistrer</button></form></section>
      ${a.coverage.enough ? '' : `<div class="note"><span class="ms">schedule</span> Les alertes comparent 24 heures de relevés (un par heure)${a.coverage.first ? ` : premier relevé le ${esc(dateTime(a.coverage.first))}, premières alertes possibles 24 heures après` : ' : le premier relevé arrive dans l\'heure qui suit la mise à jour du site'}.</div>`}
      <section class="card"><h3>Gains anormaux</h3><div class="alerts" id="alert-list"></div></section>
      <section class="card"><h3>Connexions refusées au back-office (24 h)</h3><div id="refused"></div></section>`;
    $('#alert-list').innerHTML = a.alerts.length ? a.alerts.map(x => `<div class="alert-card ${x.level}">
        <span class="ms" aria-hidden="true">${x.level === 'critical' ? 'error' : 'warning'}</span>
        <div><div class="a-head"><span class="a-level">${x.level === 'critical' ? 'Critique' : 'À vérifier'}</span><b>${esc(x.who.login)}${x.who.pseudo ? ` (${esc(x.who.pseudo)})` : ''}</b>
          <span>+${fmt(x.gain)} ${unit(x.kind)} en 24 h</span><span class="muted small">de ${fmt(x.from)} à ${fmt(x.to)}${x.who.email ? ` · compte Draco ${esc(x.who.email)}` : ''}</span></div>
          ${x.lines.length ? `<ul class="a-lines">${x.lines.map(l => `<li>${esc(dateTime(l.at))} : ${l.delta > 0 ? '+' : ''}${fmt(l.delta)} — ${esc(l.reason)}</li>`).join('')}</ul>` : `<p class="muted small" style="margin:6px 0 0">Rien dans le journal des ${unit(x.kind)} du site : le gain vient du jeu (combats, ventes à l'HDV, échanges).</p>`}
          <div class="a-actions"><button class="btn small" type="button" data-look="${esc(x.who.login)}"><span class="ms">person_search</span>Voir le compte</button><button class="btn small" type="button" data-journal="${esc(x.who.login)}"><span class="ms">receipt_long</span>Son journal</button></div></div></div>`).join('')
      : '<p class="muted" style="margin:0">Aucun gain au-dessus des seuils sur les dernières 24 heures.</p>';
    $('#refused').innerHTML = a.refused.length ? `<div class="table-wrap" style="margin:0"><table class="data"><thead><tr><th>Quand</th><th>Raison</th><th>Adresse IP</th></tr></thead><tbody>${a.refused.map(r => `<tr><td>${esc(dateTime(r.at))}</td><td>${esc(r.detail || '')}</td><td>${esc(r.ip || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">Aucune.</p>';
    $('#th-form').addEventListener('submit', async e => {
      e.preventDefault();
      try { await api('/api/admin/thresholds', {kamas: Number(e.target.kamas.value), ogrines: Number(e.target.ogrines.value)}); toast('Seuils enregistrés.'); viewAlerts(); refreshBadge(); } catch (x) { toast(x.message, true); }
    });
    main.addEventListener('click', e => {
      const look = e.target.closest('[data-look]'), j = e.target.closest('[data-journal]');
      if (look) go('moderation', look.dataset.look);
      if (j) go('journal', j.dataset.journal);
    });
  }

  // ---------- Modération ----------
  const BAN_DAYS = [[1, '1 jour'], [3, '3 jours'], [7, '7 jours'], [30, '30 jours'], [0, 'Définitif']];
  const MUTE_MINUTES = [[10, '10 minutes'], [60, '1 heure'], [1440, '24 heures'], [10080, '7 jours']];
  function accountHtml(a) {
    const until = t => (t ? `jusqu'au ${dateTime(t)}` : 'définitivement');
    return `<div class="acc" data-acc="${a.id}">
      <div class="acc-head"><b>${esc(a.login)}</b><span class="muted">${esc(a.pseudo || '')}</span>
        ${a.online ? '<span class="tag on"><span class="ms">circle</span>En ligne</span>' : ''}
        ${a.banned ? `<span class="tag ban"><span class="ms">block</span>Banni ${esc(until(a.banned.until))}</span>` : ''}
        ${a.muted ? `<span class="tag mute"><span class="ms">volume_off</span>Muet jusqu'au ${esc(dateTime(a.muted.until))}</span>` : ''}</div>
      <div class="acc-info">${a.draco ? `<span>Compte Draco : ${esc(a.draco)}</span>` : ''}${a.email ? `<span>E-mail du compte de jeu : ${esc(a.email)}</span>` : ''}${a.ip ? `<span>Dernière IP : ${esc(a.ip)}${a.ipPrivate ? ' (réseau local ou Docker : pas l’adresse du joueur)' : ''}</span>` : ''}<span>${fmt(a.ogrines)} ogrines</span></div>
      ${a.characters.length ? `<div class="acc-chars">${a.characters.map(c => `<span>${esc(c.name)} · ${esc(c.className)} ${c.level}${c.online ? ' · en ligne' : ''}</span>`).join('')}</div>` : '<p class="muted small" style="margin:0">Aucun personnage.</p>'}
      ${a.history.length ? `<ul class="acc-hist">${a.history.map(h => `<li>${esc(dateTime(h.at))} : ${esc(h.action)}${h.detail ? ` — ${esc(h.detail)}` : ''}</li>`).join('')}</ul>` : ''}
      <div class="acc-actions">
        ${a.banned ? '<button class="btn small" type="button" data-act="unban"><span class="ms">lock_open</span>Débannir</button>' : '<button class="btn small danger" type="button" data-form="ban"><span class="ms">block</span>Bannir</button>'}
        ${a.muted ? '<button class="btn small" type="button" data-act="unmute"><span class="ms">volume_up</span>Rendre la parole</button>' : '<button class="btn small" type="button" data-form="mute"><span class="ms">volume_off</span>Rendre muet</button>'}
        ${a.online ? '<button class="btn small" type="button" data-act="kick"><span class="ms">logout</span>Déconnecter</button>' : ''}
      </div><div class="acc-slot"></div></div>`;
  }
  async function viewModeration(quiet, query = '') {
    const main = freshView();
    main.innerHTML = `<div class="head"><h2>Modération</h2></div>
      <section class="card"><h3>Chercher un compte</h3><p class="sub">Identifiant, pseudo, nom de personnage, e-mail (compte de jeu ou compte Draco) ou adresse IP.</p>
        <form class="search" id="search-form"><input type="search" name="q" placeholder="Au moins 2 caractères" value="${esc(query)}" autocomplete="off"><button class="btn primary" type="submit"><span class="ms">search</span>Chercher</button></form>
        <div class="accounts" id="results" style="margin-top:12px"></div></section>
      <div class="note"><span class="ms">info</span> Un bannissement est refusé tout de suite par le serveur de connexion ; le serveur de jeu l'applique en 15 secondes environ et déconnecte le joueur (à la fin de son combat s'il en a un).</div>
      <section class="card"><h3>Sanctions en cours</h3><div class="accounts" id="sanctions"><p class="muted">Chargement…</p></div></section>
      <section class="card"><h3>Adresses IP partagées</h3><p class="sub">Plusieurs comptes de jeu dont la dernière connexion vient de la même adresse : comptes d'un même joueur, ou d'une même maison.</p><div id="shared"></div></section>`;
    const results = $('#results');
    async function search(q) {
      if (q.trim().length < 2) { results.innerHTML = ''; return; }
      results.innerHTML = '<p class="muted">Recherche…</p>';
      const r = await api(`/api/admin/search?q=${encodeURIComponent(q.trim())}`);
      results.innerHTML = r.accounts.length ? r.accounts.map(accountHtml).join('') : '<p class="muted" style="margin:0">Aucun compte trouvé.</p>';
    }
    async function sanctions() {
      const r = await api('/api/admin/sanctions');
      $('#sanctions').innerHTML = r.accounts.length ? r.accounts.map(accountHtml).join('') : '<p class="muted" style="margin:0">Aucune sanction en cours.</p>';
      const shared = r.sharedIps.groups;
      $('#shared').innerHTML = (r.sharedIps.privateAccounts ? `<p class="muted small" style="margin:0 0 8px">${fmt(r.sharedIps.privateAccounts)} compte(s) n'ont qu'une adresse du réseau local ou de Docker (le serveur ne voit pas l'adresse réelle de ces joueurs) : ils ne sont pas comptés ici.</p>` : '') + (shared.length ? `<div class="table-wrap" style="margin:0"><table class="data"><thead><tr><th>Adresse IP</th><th class="num">Comptes</th><th>Lesquels</th></tr></thead><tbody>${shared.map(i => `<tr><td>${esc(i.ip)}</td><td class="num">${i.count}</td><td>${i.accounts.map(a => `<a href="#" data-look="${esc(a.login)}">${esc(a.login)}</a>${a.banned ? ' (banni)' : ''}`).join(', ')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">Aucune.</p>');
    }
    $('#search-form').addEventListener('submit', e => { e.preventDefault(); search(e.target.q.value).catch(x => toast(x.message, true)); });
    main.addEventListener('click', async e => {
      const look = e.target.closest('[data-look]');
      if (look) { e.preventDefault(); $('#search-form').q.value = look.dataset.look; search(look.dataset.look).catch(x => toast(x.message, true)); scrollTo({top: 0, behavior: 'smooth'}); return; }
      const box = e.target.closest('[data-acc]');
      if (!box) return;
      const id = Number(box.dataset.acc), login = box.querySelector('.acc-head b').textContent;
      const formBtn = e.target.closest('[data-form]'), act = e.target.closest('[data-act]'), cancel = e.target.closest('[data-cancel]');
      if (cancel) { box.querySelector('.acc-slot').replaceChildren(); return; }
      if (formBtn) {
        const kind = formBtn.dataset.form, opts = kind === 'ban' ? BAN_DAYS : MUTE_MINUTES;
        box.querySelector('.acc-slot').innerHTML = `<form class="acc-form" data-send="${kind}">
          <label class="field">Durée<select name="d">${opts.map(([v, l]) => `<option value="${v}"${v === (kind === 'ban' ? 7 : 60) ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="field" style="flex:1 1 220px">Raison (gardée dans le journal)<input type="text" name="reason" maxlength="200" required minlength="3"></label>
          <button class="btn ${kind === 'ban' ? 'danger' : 'primary'}" type="submit">${kind === 'ban' ? 'Bannir' : 'Rendre muet'}</button><button class="btn" type="button" data-cancel>Annuler</button></form>`;
        box.querySelector('.acc-slot input[name="reason"]').focus();
        return;
      }
      if (act) {
        const what = {unban: `Débannir ${login} ?`, unmute: `Rendre la parole à ${login} ?`, kick: `Déconnecter ${login} maintenant ?`}[act.dataset.act];
        if (!confirm(what)) return;
        await send(box, {account: id, action: act.dataset.act});
      }
    });
    main.addEventListener('submit', async e => {
      const f = e.target.closest('[data-send]');
      if (!f) return;
      e.preventDefault();
      const box = f.closest('[data-acc]'), kind = f.dataset.send, d = Number(f.d.value), login = box.querySelector('.acc-head b').textContent;
      if (kind === 'ban' && !confirm(`Bannir ${login} ${d ? `pendant ${d} jour(s)` : 'définitivement'} ?`)) return;
      await send(box, kind === 'ban' ? {account: Number(box.dataset.acc), action: 'ban', days: d, reason: f.reason.value} : {account: Number(box.dataset.acc), action: 'mute', minutes: d, reason: f.reason.value});
    });
    async function send(box, body) {
      try {
        const r = await api('/api/admin/moderate', body);
        for (const el of document.querySelectorAll(`[data-acc="${body.account}"]`)) el.outerHTML = accountHtml(r.account);
        toast({ban: 'Compte banni.', unban: 'Compte débanni.', mute: 'Joueur rendu muet.', unmute: 'Parole rendue.', kick: 'Déconnexion demandée au serveur de jeu.'}[body.action]);
        sanctions().catch(() => {});
      } catch (x) { toast(x.message, true); }
    }
    sanctions().catch(x => { $('#sanctions').innerHTML = `<div class="alert">${esc(x.message)}</div>`; });
    if (query) await search(query);
  }

  // ---------- Métiers ----------
  // Every job raised on the server and who raised it. The accounts marked "robot" are left out (chip "Avec les robots"
  // to see them); the mark is set here, account by account, and kept by the site.
  let jobsWithRobots = false;
  async function viewJobs(quiet) {
    const y = scrollY;
    const d = await api('/api/admin/jobs');
    if (state.view !== 'jobs') return;
    const main = freshView();
    const keep = p => jobsWithRobots || !p.robot;
    const shown = d.jobs.map(j => ({...j, people: j.people.filter(keep)})).filter(j => j.people.length);
    const all = shown.flatMap(j => j.people), hidden = d.jobs.flatMap(j => j.people).filter(p => p.robot);
    const robots = [...new Map(d.jobs.flatMap(j => j.people).filter(p => p.robot).map(p => [p.account, p])).values()];
    const tile = (label, value, sub) => `<div class="tile"><span class="t-label">${esc(label)}</span><span class="t-value">${esc(value)}</span>${sub ? `<span class="t-sub">${esc(sub)}</span>` : ''}</div>`;
    const who = p => `${esc(p.login)}${p.pseudo ? ` <span class="muted">(${esc(p.pseudo)})</span>` : ''}`;
    const bar = p => `<div class="job-bar" title="${fmt(p.xp)} XP${p.next ? ` sur ${fmt(p.next)} pour le niveau ${p.level + 1}` : ''}"><div style="width:${p.level}%"></div></div>`;
    const log = d.log.filter(keep);
    main.innerHTML = `<div class="head"><h2>Métiers</h2><div class="grow"></div>
        <div class="chips" role="group" aria-label="Robots"><button type="button" class="chip${jobsWithRobots ? '' : ' on'}" data-robots="0">Sans les robots</button><button type="button" class="chip${jobsWithRobots ? ' on' : ''}" data-robots="1">Avec les robots</button></div></div>
      <div class="tiles">${[
        tile('Métiers montés', fmt(shown.length), `sur ${fmt(d.jobs.length)} avec les robots`),
        tile('Artisans', fmt(new Set(all.map(p => p.player)).size), `${fmt(new Set(all.map(p => p.account)).size)} compte(s) de jeu`),
        tile('Métiers au niveau 100', fmt(all.filter(p => p.level >= 100).length), `${fmt(all.filter(p => p.level >= 60).length)} au niveau 60 ou plus`),
        tile('Métiers des robots', fmt(hidden.length), jobsWithRobots ? 'affichés' : 'laissés de côté'),
      ].join('')}</div>
      <div class="note"><span class="ms">smart_toy</span> ${robots.length ? `Comptes marqués « robot » : ${robots.map(p => `<b>${esc(p.login)}</b>`).join(', ')}.` : 'Aucun compte n\'est marqué « robot ».'} Leurs métiers ne sont pas comptés. Pour marquer ou démarquer un compte : « Avec les robots », puis le bouton de sa ligne.</div>
      <section class="card"><h3>Qui a monté quoi</h3><p class="sub">Niveau de métier lu dans la sauvegarde du jeu (toutes les 5 minutes). « Depuis » : la première fois que le site a vu ce métier sur ce personnage${d.since ? ` (relevés depuis le ${esc(dateTime(d.since))})` : ''}.</p>
        ${shown.length ? `<div class="table-wrap" style="max-height:none;margin:0"><table class="data jobs"><thead><tr><th>Métier</th><th>Personnage</th><th>Compte (pseudo)</th><th class="num">Niveau</th><th>Progression</th><th>Depuis</th><th>Dernière montée</th><th></th></tr></thead><tbody>${shown.map(j => j.people.map((p, i) => `<tr${i ? '' : ' class="first"'}>
          <td>${i ? '' : `<b>${esc(j.name)}</b> <span class="muted">${j.people.length}</span>`}</td>
          <td>${esc(p.name)} <span class="muted">${esc(p.className)} ${p.characterLevel}</span>${p.online ? ' <span class="tag on"><span class="ms">circle</span>En ligne</span>' : ''}${p.robot ? ' <span class="tag mute"><span class="ms">smart_toy</span>Robot</span>' : ''}</td>
          <td><a href="#" data-look="${esc(p.login)}">${who(p)}</a>${p.draco ? `<br><span class="muted small">${esc(p.draco)}</span>` : ''}</td>
          <td class="num"><b>${p.level}</b></td><td>${bar(p)}</td>
          <td>${p.since ? esc(dateTime(p.since)) : '—'}</td><td>${p.updated && p.updated !== p.since ? esc(dateTime(p.updated)) : '—'}</td>
          <td><button class="btn small" type="button" data-robot="${p.robot ? 0 : 1}" data-account="${p.account}" data-login="${esc(p.login)}"><span class="ms">${p.robot ? 'person' : 'smart_toy'}</span>${p.robot ? 'Joueur' : 'Robot'}</button></td></tr>`).join('')).join('')}</tbody></table></div>`
        : '<p class="muted" style="margin:0">Aucun métier monté par un joueur pour l\'instant.</p>'}</section>
      <section class="card"><h3>Trace des montées</h3><p class="sub">Une ligne par métier appris et par niveau gagné entre deux relevés (plusieurs niveaux d'un coup : expérience donnée par un administrateur, ou longue série entre deux sauvegardes). 90 derniers jours.</p>
        ${log.length ? `<div class="table-wrap" style="margin:0"><table class="data"><thead><tr><th>Quand</th><th>Personnage</th><th>Compte (pseudo)</th><th>Métier</th><th>Niveau</th></tr></thead><tbody>${log.map(l => `<tr>
          <td>${esc(dateTime(l.at))}</td><td>${esc(l.name)}${l.robot ? ' <span class="tag mute"><span class="ms">smart_toy</span>Robot</span>' : ''}</td><td>${who(l)}</td><td>${esc(l.jobName)}</td>
          <td>${l.first ? `niveau ${l.to} <span class="muted">(déjà là au premier relevé)</span>` : l.from ? `${l.from} → <b>${l.to}</b>` : `appris${l.to > 1 ? `, niveau <b>${l.to}</b>` : ''}`}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted" style="margin:0">Rien pour l\'instant : la trace se remplit à chaque niveau gagné.</p>'}</section>`;
    main.addEventListener('click', async e => {
      const chip = e.target.closest('[data-robots]'), look = e.target.closest('[data-look]'), mark = e.target.closest('[data-robot]');
      if (chip) { jobsWithRobots = chip.dataset.robots === '1'; viewJobs().catch(x => toast(x.message, true)); return; }
      if (look) { e.preventDefault(); go('moderation', look.dataset.look); return; }
      if (!mark) return;
      const robot = mark.dataset.robot === '1';
      if (!confirm(robot ? `Marquer le compte ${mark.dataset.login} comme robot ? Ses métiers ne seront plus comptés.` : `Remettre le compte ${mark.dataset.login} parmi les joueurs ?`)) return;
      try { await api('/api/admin/jobs/robot', {account: Number(mark.dataset.account), robot}); toast(robot ? 'Compte marqué comme robot.' : 'Compte remis parmi les joueurs.'); await viewJobs(true); } catch (x) { toast(x.message, true); }
    });
    if (quiet) scrollTo(0, y);
  }

  // ---------- Vies ----------
  // Règle des 3 vies (jeu : DracoLives.java) : personnages supprimés à leur dernière vie, gardés en copie ; « Restaurer »
  // demande au jeu de faire revenir l'un d'eux (dans la minute, avec 1 vie). Aussi : les vies perdues et qui est en danger.
  async function viewLives(quiet) {
    const y = scrollY;
    const d = await api('/api/admin/lives');
    if (state.view !== 'lives') return;
    const main = freshView();
    const tile = (label, value, sub) => `<div class="tile"><span class="t-label">${esc(label)}</span><span class="t-value">${esc(value)}</span>${sub ? `<span class="t-sub">${esc(sub)}</span>` : ''}</div>`;
    const who = p => `${esc(p.login)}${p.pseudo ? ` <span class="muted">(${esc(p.pseudo)})</span>` : ''}`;
    const week = d.now - 7 * 86400000, waiting = d.graveyard.filter(g => !g.restoredAt);
    const restoreCell = g => g.restoredAt ? `<span class="tag on"><span class="ms">undo</span>Restauré le ${esc(dateTime(g.restoredAt))}</span>${g.note ? ` <span class="muted small">${esc(g.note)}</span>` : ''}`
      : g.asked ? `<span class="tag"><span class="ms">hourglass_top</span>Restauration demandée</span> <span class="muted small">${esc(g.note || '')}</span>`
      : `${g.note ? `<span class="muted small">${esc(g.note)}</span><br>` : ''}<button class="btn small" type="button" data-restore="${g.id}" data-name="${esc(g.name)}"><span class="ms">undo</span>Restaurer</button>`;
    const rule = d.max === null ? ['inconnue', "le jeu ne l'a pas encore indiquée"] : d.max > 0 ? [`${d.max} vies`, d.only.length ? `en essai : seulement le(s) compte(s) ${d.only.join(', ')}` : `par personnage ; exemptés : les robots et ${fmt(d.protected)} compte(s) protégé(s)`] : ['arrêtée', 'DRACO_LIVES à 0 dans le .env du jeu'];
    main.innerHTML = `<div class="head"><h2>Vies</h2></div>
      <div class="tiles">${[
        tile('Règle', rule[0], rule[1]),
        tile('Personnages supprimés', fmt(waiting.length), `${fmt(d.graveyard.length - waiting.length)} restauré(s)`),
        tile('Vies perdues (7 jours)', fmt(d.deaths.filter(x => x.at >= week).length), `${fmt(d.deaths.length)} sur 90 jours`),
        tile('À une vie de la fin', fmt(d.atRisk.filter(r => r.left <= 1).length), `${fmt(d.atRisk.length)} personnage(s) ont perdu des vies`),
      ].join('')}</div>
      <div class="note"><span class="ms">favorite</span> Chaque combat perdu (monstres, donjons, agressions, percepteurs, prismes, abandon ; jamais les défis) coûte une vie, qui ne revient pas. À la dernière, le personnage est supprimé du jeu, mais sa copie complète (personnage et objets) est gardée : « Restaurer » le fait revenir sur son compte dans la minute, avec 1 vie. Ne perdent jamais de vie : les comptes marqués « robot » (onglet Métiers) et les comptes protégés (réglages lives_exempt et lives_exempt_masters : ${fmt(d.protected)} compte(s) de jeu${d.protectedMasters ? `, dont tous ceux de ${fmt(d.protectedMasters)} compte(s) Draco` : ''}).</div>
      <section class="card"><h3>Personnages supprimés</h3><p class="sub">Le plus récent en premier. Si son nom a été repris entre-temps, la restauration demande un autre nom.</p>
        ${d.graveyard.length ? `<div class="table-wrap" style="max-height:none;margin:0"><table class="data"><thead><tr><th>Supprimé le</th><th>Personnage</th><th>Compte (pseudo)</th><th>Dernier combat</th><th></th></tr></thead><tbody>${d.graveyard.map(g => `<tr>
          <td>${esc(dateTime(g.diedAt))}</td><td><b>${esc(g.name)}</b> <span class="muted">${esc(g.className)} ${g.level}</span></td>
          <td><a href="#" data-look="${esc(g.login)}">${who(g)}</a>${g.draco ? `<br><span class="muted small">${esc(g.draco)}</span>` : ''}</td>
          <td style="white-space:normal">${esc(g.cause)}</td><td>${restoreCell(g)}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted" style="margin:0">Aucun personnage supprimé.</p>'}</section>
      <section class="card"><h3>En danger</h3><p class="sub">Personnages encore en jeu qui ont perdu au moins une vie.</p>
        ${d.atRisk.length ? `<div class="table-wrap" style="margin:0"><table class="data"><thead><tr><th>Personnage</th><th>Compte (pseudo)</th><th class="num">Vies</th><th>Dernière vie perdue</th></tr></thead><tbody>${d.atRisk.map(r => `<tr>
          <td>${esc(r.name)} <span class="muted">${esc(r.className)} ${r.level}</span>${r.online ? ' <span class="tag on"><span class="ms">circle</span>En ligne</span>' : ''}</td>
          <td>${who(r)}</td><td class="num"><b>${r.left}</b>${d.max ? ` / ${d.max}` : ''}</td><td>${esc(dateTime(r.lastAt))}</td></tr>`).join('')}</tbody></table></div>`
        : "<p class=\"muted\" style=\"margin:0\">Personne n'a encore perdu de vie.</p>"}</section>
      <section class="card"><h3>Vies perdues</h3><p class="sub">Une ligne par combat perdu, 90 derniers jours.</p>
        ${d.deaths.length ? `<div class="table-wrap" style="margin:0"><table class="data"><thead><tr><th>Quand</th><th>Personnage</th><th>Compte (pseudo)</th><th>Combat</th><th class="num">Reste</th></tr></thead><tbody>${d.deaths.map(x => `<tr>
          <td>${esc(dateTime(x.at))}</td><td>${esc(x.name)} <span class="muted">${x.level}</span></td><td>${who(x)}</td>
          <td style="white-space:normal">${esc(x.cause)}</td><td class="num">${x.left ? `<b>${x.left}</b>` : '<span class="amount-minus">supprimé</span>'}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted" style="margin:0">Aucune vie perdue ces 90 derniers jours.</p>'}</section>`;
    main.addEventListener('click', async e => {
      const look = e.target.closest('[data-look]'), b = e.target.closest('[data-restore]');
      if (look) { e.preventDefault(); go('moderation', look.dataset.look); return; }
      if (!b) return;
      const g = d.graveyard.find(x => x.id === Number(b.dataset.restore));
      let name = '';
      if (/déjà pris/.test(g?.note || '')) {
        name = (prompt(`Le nom ${b.dataset.name} est pris. Nouveau nom (3 à 20 lettres et tirets) :`, '') || '').trim();
        if (!name) return;
      } else if (!confirm(`Restaurer ${b.dataset.name} ? Il revient sur son compte dans la minute, avec 1 vie.`)) return;
      try { await api('/api/admin/lives/restore', {id: Number(b.dataset.restore), name}); toast('Restauration demandée : le jeu la fait dans la minute.'); await viewLives(true); } catch (x) { toast(x.message, true); }
    });
    if (quiet) scrollTo(0, y);
  }

  // ---------- Journal ----------
  const KINDS = {ogrines: ['diamond', 'Ogrines'], kamas: ['paid', 'Kamas'], boutique: ['storefront', 'Boutique'], votes: ['how_to_vote', 'Votes'], loterie: ['casino', 'Loterie'], codes: ['redeem', 'Codes cadeaux'], admin: ['shield', 'Back-office']};
  async function viewJournal(quiet, query = '') {
    const main = freshView();
    main.innerHTML = `<div class="head"><h2>Journal</h2></div>
      <section class="card"><form class="filters" id="j-form">
        <select name="kind" aria-label="Type"><option value="">Tout</option>${Object.entries(KINDS).map(([k, [, l]]) => `<option value="${k}">${l}</option>`).join('')}</select>
        <input type="search" name="q" placeholder="Compte ou pseudo" value="${esc(query)}" autocomplete="off">
        <select name="days" aria-label="Période"><option value="1">24 heures</option><option value="7" selected>7 jours</option><option value="30">30 jours</option></select>
        <button class="btn primary" type="submit"><span class="ms">filter_alt</span>Afficher</button></form>
        <div id="j-list" style="margin-top:12px"></div></section>`;
    const form = $('#j-form');
    async function load() {
      const p = new URLSearchParams({kind: form.kind.value, q: form.q.value.trim(), days: form.days.value});
      const list = $('#j-list');
      list.innerHTML = '<p class="muted">Chargement…</p>';
      const r = await api(`/api/admin/journal?${p}`);
      list.innerHTML = r.items.length ? `<div class="table-wrap" style="max-height:none;margin:0"><table class="data"><thead><tr><th>Quand</th><th>Type</th><th>Compte</th><th class="num">Montant</th><th>Détail</th></tr></thead><tbody>${r.items.map(i => `<tr>
        <td>${esc(dateTime(i.at))}</td><td><span class="kind"><span class="ms" aria-hidden="true">${KINDS[i.kind][0]}</span>${KINDS[i.kind][1]}</span></td>
        <td>${i.who ? esc(i.who.login) + (i.who.pseudo ? ` <span class="muted">(${esc(i.who.pseudo)})</span>` : '') : i.by ? esc(i.by) : '—'}</td>
        <td class="num ${i.amount > 0 ? 'amount-plus' : i.amount < 0 ? 'amount-minus' : ''}">${i.amount === null ? '' : (i.amount > 0 ? '+' : '') + fmt(i.amount)}</td>
        <td style="white-space:normal">${esc(i.text || '')}${i.by && i.who ? ` <span class="muted">par ${esc(i.by)}</span>` : ''}${i.ip ? ` <span class="muted">(${esc(i.ip)})</span>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted" style="margin:0">Rien sur cette période.</p>';
    }
    form.addEventListener('submit', e => { e.preventDefault(); load().catch(x => toast(x.message, true)); });
    await load();
  }

  // ---------- start ----------
  api('/api/admin/me').then(r => showShell(r.admin), () => showLogin());
})();
