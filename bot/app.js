// Bot Draco — page de contrôle. L'état des bots arrive en direct (Server-Sent Events, /api/events) ; les commandes
// partent vers /api/bots/<compte>/<commande>. Les cartes sont dessinées en SVG à partir des cases que le serveur du
// bot décode des scripts du jeu (/api/map/<id>).
const $ = (sel, root = document) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmt = n => (n === null || n === undefined || Number.isNaN(n) ? '–' : Math.round(Number(n)).toLocaleString('fr-FR'));
const clock = t => new Date(t).toLocaleTimeString('fr-FR', {hour12: false});
const CLASS_NAMES = {1: 'Féca', 2: 'Osamodas', 3: 'Enutrof', 4: 'Sram', 5: 'Xélor', 6: 'Ecaflip', 7: 'Eniripsa', 8: 'Iop', 9: 'Crâ', 10: 'Sadida', 11: 'Sacrieur', 12: 'Pandawa'};
const CLASS_KEYS = ['feca', 'osamodas', 'enutrof', 'sram', 'xelor', 'ecaflip', 'eniripsa', 'iop', 'cra', 'sadida', 'sacrieur', 'pandawa'];
const STATUS = {connexion: 'Connexion', chasse: 'Chasse', trajet: 'En route', combat: 'Combat', repos: 'Repos', vente: 'Vente HDV', pause: 'En pause', 'arrêté': 'Arrêté', erreur: 'Erreur', recolte: 'Récolte', fabrication: 'Fabrication', attente: 'En attente', poste: 'Poste', donjon: 'Donjon', banque: 'Banque'};
const statusClass = s => 'st-' + ({'arrêté': 'arrete', 'récolte': 'recolte'}[s] || String(s || 'connexion').toLowerCase().replace(/[^a-z0-9_-]/g, ''));
const TABS = [['direct', 'live_tv', 'Direct'], ['carte', 'map', 'Carte'], ['monde', 'public', 'Monde'], ['equipe', 'groups', 'Équipe'], ['combat', 'swords', 'Combat'], ['atelier', 'handyman', 'Atelier'], ['metiers', 'construction', 'Métiers'], ['inventaire', 'backpack', 'Sac'], ['stuffs', 'checkroom', 'Stuffs'], ['equiper', 'shield_person', 'S\'équiper'], ['journal', 'receipt_long', 'Journal'], ['bilan', 'monitoring', 'Bilan'], ['reglages', 'tune', 'Réglages']];

// Client PC (the real Draco client in Ruffle): on this PC, /mirror/view.html; on the site's page (draco-retro.com/bot/,
// phone-shim.js) bot/mirror.html, once the Bot Draco app of the PC says it carries it through the relay (/api/info).
let CAN_MIRROR = !window.__DRACO_PHONE_RELAY;
const mirrorSrc = key => (window.__DRACO_PHONE_RELAY ? 'mirror.html' : '/mirror/view.html') + '?bot=' + encodeURIComponent(key);
const initialLiveMode = () => {
  try { const saved = localStorage.getItem('dbot-live-mode'); if (saved === 'schema' || saved === 'client') return saved; } catch {}
  // Through the site the client downloads its game files (tens of MB): on a phone, Tactique until asked.
  return !window.__DRACO_PHONE_RELAY || matchMedia('(min-width: 900px)').matches ? 'client' : 'schema';
};
const store = {info: null, bots: new Map(), selected: null, tab: 'direct', liveMode: initialLiveMode(), mirrorState: {status: 'loading', text: '', bot: ''}, sseConnected: true, sseEverConnected: false, sseLastMsg: 0, maps: new Map(), around: new Map(), gfx: {}, icons: {}, types: {}, accounts: null, history: null, drawn: {}, invFilter: 'all', invQuery: '', invSort: 'value', invLimit: 80, routeExpanded: false, jobBotKey: null, logFilter: 'all', logQuery: '', logGroup: true, stuffDraft: {}, stuffSlot: 6, stuffSets: null};
const itemIcon = template => (store.icons[template] ? `../img/items/${store.icons[template]}.webp` : '');
const kamas = n => `${fmt(n)} k`;

// --- Helpers ----------------------------------------------------------------------------------------------------------
async function api(path, {method = 'GET', body} = {}) {
  const res = await fetch(path, {method, credentials: 'same-origin', headers: body !== undefined ? {'Content-Type': 'application/json'} : {}, body: body !== undefined ? JSON.stringify(body) : undefined});
  let data = null;
  try { data = await res.json(); } catch {}
  if (res.status === 401 && path !== '/api/login') { showLogin(); throw Error('connexion requise'); }
  if (!res.ok) throw Error(data?.error || `erreur ${res.status}`);
  return data;
}
function toast(text, bad = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 5000);
}
function classOf(gfx, s = null) {
  const me = s?.fight?.fighters?.find(x => x.me);
  const rawClass = Number(s?.classId) || Number(me?.classId) || 0;
  const rawSex = s?.sex === 0 || s?.sex === 1 ? s.sex : (me?.sex === 0 || me?.sex === 1 ? me.sex : null);
  const g = Number(gfx) || 0;
  const gClass = g >= 10 && g <= 129 ? Math.floor(g / 10) : 0;
  const cls = rawClass >= 1 && rawClass <= 12 ? rawClass : (gClass >= 1 && gClass <= 12 ? gClass : null);
  if (!cls) return [null, 0];
  // StarLoco funeral/tombstone gfx uses *3 (e.g. 113, 93, 13): only *1 is female.
  const sex = rawSex !== null ? rawSex : (g >= 10 && g <= 129 && g % 10 === 1 ? 1 : 0);
  return [cls, sex];
}
const classIcon = (classId, sex = 0) => (classId >= 1 && classId <= 12 ? `../assets/class-${classId}_${sex ? 1 : 0}.png` : '');
const monsterImg = template => (store.gfx[template] ? `../img/monsters/${store.gfx[template]}.webp` : '');
const lifePct = (life, max) => (max > 0 ? Math.max(0, Math.min(100, (life / max) * 100)) : 0);
const hpClass = (life, max) => { const p = lifePct(life, max); return p > 55 ? 'hp-high' : p > 25 ? 'hp-mid' : 'hp-low'; };
const current = () => store.bots.get(store.selected);
/** The character's name: the state's, else the start line of its log ("En jeu avec …"), else the account. */
function nameOf(b) {
  const s = b?.state || {};
  if (typeof s.character === 'string' && s.character) return s.character;
  if (typeof b?.meta?.character === 'string' && b.meta.character) return b.meta.character;
  const line = [...(b?.logs || [])].reverse().find(l => /^En jeu avec /.test(l.text));
  return (line && /^En jeu avec (\S+)/.exec(line.text)?.[1]) || b?.meta?.account || 'Bot';
}
/** Character sheet (stats, spells, gear): "sheet", or "character" for a bot started before 2026-11-11 12:00. */
const sheetOf = s => s?.sheet || (s?.character && typeof s.character === 'object' ? s.character : null);
function duration(ms) {
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
function fmtFightDuration(ms, compact = false) {
  const sec = Math.max(0, Math.floor((ms || 0) / 1000));
  if (sec < 60) return `${sec} s`;
  const totalMin = Math.floor(sec / 60), s = sec % 60;
  if (totalMin < 60) return compact ? `${totalMin} min` : (s ? `${totalMin} min ${String(s).padStart(2, '0')} s` : `${totalMin} min`);
  const h = Math.floor(totalMin / 60), m = totalMin % 60;
  return `${h} h ${String(m).padStart(2, '0')}`;
}
function collapseRepeats(lines) {
  const out = [];
  for (const l of lines || []) {
    const text = String(l ?? '').trim();
    if (!text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.text === text) prev.count++;
    else out.push({text, count: 1});
  }
  return out;
}
/** Fight telemetry (duration, turn pace, opponents, summon count, loop detection) — works both with fight.startedAt and already-running bots. */
function fightInfo(b) {
  const s = b?.state, f = s?.fight;
  if (!f) return null;
  const botNow = f.now && Number.isFinite(f.skew) ? Date.now() - f.skew : (f.now || Date.now());
  let startedAt = Number.isFinite(f.startedAt) ? f.startedAt : null;
  let approx = false;
  const evMap = new Map();
  for (const e of b.liveEvents ? b.liveEvents.values() : []) evMap.set(e.id ?? `${e.kind}:${e.t}`, e);
  for (const e of s.events || []) evMap.set(e.id ?? `${e.kind}:${e.t}`, e);
  const evs = [...evMap.values()].sort((a, c) => (a.id || 0) - (c.id || 0) || (a.t || 0) - (c.t || 0));
  let combatEv = null;
  for (let i = evs.length - 1; i >= 0; i--) {
    const e = evs[i];
    if (e.kind === 'victoire' || e.kind === 'defaite') break;
    if (e.kind === 'combat' && e.t) { combatEv = e; break; }
  }
  if (!startedAt && combatEv?.t) startedAt = combatEv.t;
  const logs = b.logs || [];
  let challenge = null;
  for (let i = logs.length - 1; i >= 0; i--) {
    const txt = logs[i]?.text || '';
    if (/^(Victoire|Défaite)/.test(txt)) break;
    if (!challenge && /^\s*Défi\s+/.test(txt)) {
      const m = /^\s*Défi\s+([^(:]+)(?:\s*\(([^)]+)\))?/.exec(txt);
      if (m) challenge = `${m[1].trim()}${m[2] ? ` (${m[2].trim()})` : ''}`;
    }
    if (!startedAt && /^(Le combat commence|J'attaque )/.test(txt) && logs[i].time) startedAt = logs[i].time;
  }
  if (!startedAt && logs.length && /^\s+/.test(logs[0]?.text || '') && logs[0]?.time) {
    startedAt = logs[0].time;
    approx = true;
  }
  if (!startedAt) {
    startedAt = b.fightSeenAt || botNow;
    approx = true;
  }
  const elapsedMs = Math.max(0, botNow - startedAt);
  const elapsedMin = elapsedMs / 60000;
  const mine = f.myTeam;
  const fighters = f.fighters || [];
  const enemies = fighters.filter(x => x.team !== mine);
  const aliveEnemies = enemies.filter(x => !x.dead);
  const deadEnemies = enemies.filter(x => x.dead);
  const aliveSummons = aliveEnemies.filter(x => x.summon);
  const aliveBase = aliveEnemies.filter(x => !x.summon);
  const primary = [...(aliveBase.length ? aliveBase : aliveEnemies)].sort((a, c) => (c.maxLife || 0) - (a.maxLife || 0) || (c.threat || 0) - (a.threat || 0))[0] || null;
  const primaryPct = primary?.maxLife ? Math.round(lifePct(primary.life, primary.maxLife)) : null;
  const feedGrouped = collapseRepeats(f.feed || []);
  const tailRepeat = feedGrouped[feedGrouped.length - 1];
  let repeatCount = tailRepeat && tailRepeat.count >= 5 ? tailRepeat.count : 0;
  let repeatText = repeatCount ? tailRepeat.text : null;
  if (logs.length) {
    const lastLogText = (logs[logs.length - 1]?.text || '').trim();
    if (lastLogText && / sur /.test(lastLogText)) {
      let cnt = 0;
      for (let i = logs.length - 1; i >= 0; i--) {
        if ((logs[i]?.text || '').trim() === lastLogText) cnt++;
        else break;
      }
      if (cnt >= 5 && cnt >= repeatCount) { repeatCount = cnt; repeatText = lastLogText; }
    }
  }
  const loop = repeatCount >= 5 ? {text: repeatText, count: repeatCount} : null;
  const turn = Number(f.turn) || 0;
  let severity = 'normal';
  if (elapsedMin >= 10 || turn >= 30 || (elapsedMin >= 5 && loop && loop.count >= 8)) severity = 'stalled';
  else if (elapsedMin >= 5 || turn >= 15 || (turn >= 8 && loop)) severity = 'long';
  const secPerTurn = turn >= 2 && elapsedMs > 0 ? Math.round(elapsedMs / 1000 / turn) : null;
  const durText = `${approx ? '≥ ' : ''}${fmtFightDuration(elapsedMs)}`;
  const durCompact = `${approx ? '≥' : ''}${fmtFightDuration(elapsedMs, true)}`;
  const othersCount = Math.max(0, aliveEnemies.length - 1);
  const foeLabel = primary ? `${primary.name}${othersCount ? ` (+${othersCount})` : ''}` : `${aliveEnemies.length} ennemi(s)`;
  const turnOf = fighters.find(x => x.id === f.current);
  const levelByTpl = new Map();
  for (const m of combatEv?.monsters || []) {
    if (m.template && m.level && !levelByTpl.has(m.template)) levelByTpl.set(m.template, m.level);
  }
  return {
    f, startedAt, approx, elapsedMs, elapsedMin, durText, durCompact, turn, severity, secPerTurn,
    aliveEnemies, deadEnemies, aliveSummons, aliveBase, primary, primaryPct, foeLabel,
    loop, challenge, turnOf, feedGrouped, levelByTpl,
  };
}
function fightAlertBanner(fi, {showAction = true} = {}) {
  if (!fi || fi.severity === 'normal') return '';
  const isStalled = fi.severity === 'stalled';
  const title = isStalled
    ? `Combat très long — Tour ${fi.turn} · ${fi.durText}`
    : `Combat long — Tour ${fi.turn} · ${fi.durText}`;
  const parts = [];
  if (fi.primary) parts.push(`${fi.primary.name} (${fmt(fi.primary.life)} / ${fmt(fi.primary.maxLife)} PV, ${fi.primaryPct} %)`);
  parts.push(`${fi.aliveEnemies.length} ennemi${fi.aliveEnemies.length > 1 ? 's' : ''} vivant${fi.aliveEnemies.length > 1 ? 's' : ''}${fi.aliveSummons.length ? ` (dont ${fi.aliveSummons.length} invoc.)` : ''}`);
  if (fi.deadEnemies.length) parts.push(`${fi.deadEnemies.length} vaincu${fi.deadEnemies.length > 1 ? 's' : ''}`);
  if (fi.secPerTurn) parts.push(`~${fi.secPerTurn} s/tour`);
  const extras = [];
  if (fi.loop) extras.push(`<span class="fight-alert-tag"><span class="ms">repeat</span>${esc(fi.loop.text)} ×${fi.loop.count}</span>`);
  if (fi.challenge) extras.push(`<span class="fight-alert-tag"><span class="ms">emoji_events</span>Défi ${esc(fi.challenge)}</span>`);
  const goTab = store.tab === 'combat' ? ['journal', 'Voir le journal'] : ['combat', 'Voir le combat'];
  return `<div class="fight-alert is-${fi.severity}" role="status">
    <span class="ms fight-alert-ico">${isStalled ? 'warning' : 'schedule'}</span>
    <div class="fight-alert-body">
      <div class="fight-alert-title">${esc(title)}</div>
      <div class="fight-alert-sub">${esc(parts.join(' · '))}</div>
      ${extras.length ? `<div class="fight-alert-tags">${extras.join('')}</div>` : ''}
    </div>
    ${showAction ? `<button type="button" class="btn small fight-alert-go" data-tab-go="${goTab[0]}">${goTab[1]}<span class="ms">arrow_forward</span></button>` : ''}
  </div>`;
}

// --- Start ------------------------------------------------------------------------------------------------------------
let bootRetryTimer = null, bootRetryDelay = 1500;
function showBootOffline(show) {
  let box = $('#boot-offline');
  if (!show) { box?.remove(); return; }
  if (!box) {
    box = document.createElement('div');
    box.id = 'boot-offline';
    box.className = 'login';
    box.innerHTML = `<div class="panel" role="status" aria-live="polite">
      <img src="../assets/favicon.ico" alt="">
      <h1>Bot Draco</h1>
      <p class="muted" style="margin:0">Impossible de joindre le serveur du bot. Nouvelle tentative automatique en cours…</p>
      <button class="btn primary" type="button" id="boot-retry-btn" style="justify-content:center"><span class="ms">refresh</span>Réessayer maintenant</button>
    </div>`;
    document.body.append(box);
    $('#boot-retry-btn')?.addEventListener('click', () => { clearTimeout(bootRetryTimer); bootRetryDelay = 1500; boot(); });
  }
}
async function boot() {
  clearTimeout(bootRetryTimer);
  try {
    const r = await fetch('/api/info', {credentials: 'same-origin', cache: 'no-store'});
    if (!r.ok) throw Error(`HTTP ${r.status}`);
    store.info = await r.json();
    CAN_MIRROR = !window.__DRACO_PHONE_RELAY || !!store.info?.mirrorRelay;
    bootRetryDelay = 1500;
    showBootOffline(false);
  } catch {
    showBootOffline(true);
    bootRetryTimer = setTimeout(() => boot(), bootRetryDelay);
    bootRetryDelay = Math.min(8000, Math.round(bootRetryDelay * 1.5));
    return;
  }
  if (!store.info.authorized) return showLogin();
  showApp();
}
function showLogin() {
  $('#app').hidden = true;
  $('#login').hidden = false;
  setTimeout(() => $('#login-password').focus(), 50);
}
async function signIn(body) {
  const err = $('#login-error');
  err.hidden = true;
  try {
    await api('/api/login', {method: 'POST', body});
    store.info = await fetch('/api/info', {credentials: 'same-origin'}).then(r => r.json());
    CAN_MIRROR = !window.__DRACO_PHONE_RELAY || !!store.info?.mirrorRelay;
    showApp();
  } catch (x) { err.textContent = x.message; err.hidden = false; }
}
$('#login-form').addEventListener('submit', e => { e.preventDefault(); signIn({password: $('#login-password').value}); });
$('#login-draco').addEventListener('submit', e => { e.preventDefault(); signIn({email: $('#login-email').value, password: $('#login-draco-password').value}); });
async function showApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#btn-accounts').hidden = $('#btn-phone').hidden = !store.info.local;
  if (store.info.extension) $('#btn-accounts').hidden = true; // launcher extension: game accounts are managed on the site
  $('#btn-logout').hidden = store.info.local;
  // This PC can add the game accounts of a Draco account; a phone signed in with one shows whose they are.
  $('#btn-draco').hidden = !(store.info.local || store.info.master);
  $('#btn-draco-label').textContent = store.info.master ? store.info.master.email : 'Compte Draco';
  [store.gfx, store.icons, store.types] = await Promise.all([
    api('/api/monster-gfx').catch(() => ({})),
    fetch('../assets/item-icons.json').then(r => r.json()).catch(() => ({})),
    api('/api/item-types').catch(() => ({})),
  ]);
  connect();
  render();
}
$('#btn-logout').addEventListener('click', async () => { await api('/api/logout', {method: 'POST', body: {}}).catch(() => {}); location.reload(); });
$('#conn-retry')?.addEventListener('click', () => { sseRetryDelay = 1500; connect(); });

function updateConnBanner() {
  const el = $('#conn-banner');
  if (!el) return;
  // On the phone relay, phone-shim.js renders its own .relay-offline banner.
  el.hidden = !!window.__DRACO_PHONE_RELAY || store.sseConnected || (!store.sseEverConnected && !sseInitialGraceElapsed);
}

let source, sseReconnectTimer = null, sseGraceTimer = null, sseInitialGraceElapsed = false, sseRetryDelay = 1500;
function markSseAlive() {
  store.sseLastMsg = Date.now();
}
function scheduleSseReconnect() {
  if (sseReconnectTimer) return;
  sseReconnectTimer = setTimeout(() => {
    sseReconnectTimer = null;
    if (!store.sseConnected || !source || source.readyState === 2) connect();
  }, sseRetryDelay);
  sseRetryDelay = Math.min(10000, Math.round(sseRetryDelay * 1.5));
}
function pingLiveClientAlive() {
  const iframe = $('#live-client');
  if (iframe?.contentWindow) {
    try { iframe.contentWindow.postMessage({type: 'check-alive'}, location.origin); } catch {}
  }
}
function connect() {
  clearTimeout(sseReconnectTimer);
  sseReconnectTimer = null;
  clearTimeout(sseGraceTimer);
  source?.close();
  source = new EventSource('/api/events');
  markSseAlive();
  if (!store.sseEverConnected && !sseInitialGraceElapsed) {
    sseGraceTimer = setTimeout(() => {
      sseInitialGraceElapsed = true;
      if (!store.sseEverConnected) {
        store.sseConnected = false;
        updateConnBanner();
        updateMirrorBadge(current());
      }
    }, 3500);
  }
  source.onerror = () => {
    const closed = source?.readyState === 2;
    if (store.sseConnected) {
      store.sseConnected = false;
      updateConnBanner();
      updateMirrorBadge(current());
    }
    if (closed) scheduleSseReconnect();
  };
  source.addEventListener('ping', () => {
    markSseAlive();
  });
  source.addEventListener('hello', e => {
    markSseAlive();
    clearTimeout(sseGraceTimer);
    sseRetryDelay = 1500;
    const {bots} = JSON.parse(e.data);
    const wasDisconnected = store.sseEverConnected && !store.sseConnected;
    store.sseEverConnected = true;
    store.sseConnected = true;
    updateConnBanner();
    const prevBots = store.bots;
    store.bots = new Map(bots.map(b => {
      const old = prevBots.get(b.key);
      if (b.state?.fight?.now) b.state.fight.skew = Date.now() - b.state.fight.now;
      const fightSeenAt = b.state?.fight ? (old?.fightSeenAt || b.state.fight.now || Date.now()) : null;
      return [b.key, {meta: b, state: b.state, logs: b.logs || [], inventory: b.inventory, xp: old?.xp || [], liveEvents: old?.liveEvents, fightSeenAt}];
    }));
    if (!store.selected || !store.bots.has(store.selected)) store.selected = bots.find(b => b.running)?.key || bots[0]?.key || null;
    render();
    if (wasDisconnected) pingLiveClientAlive();
  });
  source.addEventListener('bot', e => {
    markSseAlive();
    const m = JSON.parse(e.data);
    const b = store.bots.get(m.key) || {meta: m, state: null, logs: [], inventory: null, xp: []};
    const added = !store.bots.has(m.key);
    b.meta = m;
    store.bots.set(m.key, b);
    if (added && (!store.selected || store.pendingSelect === m.key)) { store.selected = m.key; store.pendingSelect = null; render(); return; }
    schedule();
  });
  source.addEventListener('state', e => {
    markSseAlive();
    const {key, state} = JSON.parse(e.data);
    const b = store.bots.get(key);
    if (!b) return;
    b.state = state;
    if (state.fight?.now) state.fight.skew = Date.now() - state.fight.now; // phone and PC clocks may differ
    if (state.fight) { if (!b.fightSeenAt) b.fightSeenAt = state.fight.now || Date.now(); } else b.fightSeenAt = null;
    const xp = state.summary?.xp;
    if (xp !== undefined && (!b.xp.length || b.xp[b.xp.length - 1].xp !== xp)) { b.xp.push({t: Date.now(), xp}); if (b.xp.length > 400) b.xp.shift(); }
    schedule();
  });
  source.addEventListener('log', e => {
    markSseAlive();
    const {key, line} = JSON.parse(e.data);
    const b = store.bots.get(key);
    if (!b) return;
    b.logs.push(line);
    if (b.logs.length > 500) b.logs.shift();
    if (key === store.selected && store.tab === 'journal') appendLog(line);
  });
  source.addEventListener('alert', e => { markSseAlive(); showAlert(JSON.parse(e.data)); });
  source.addEventListener('inventory', e => {
    markSseAlive();
    const {key, inventory} = JSON.parse(e.data);
    const b = store.bots.get(key);
    if (!b) return;
    b.inventory = inventory;
    if (key === store.selected && store.tab === 'inventaire') updateInventory(b);
  });
  source.addEventListener('removed', e => {
    markSseAlive();
    const {key} = JSON.parse(e.data);
    store.bots.delete(key);
    if (store.selected === key) store.selected = store.bots.keys().next().value || null;
    render();
  });
  source.addEventListener('history', () => { markSseAlive(); store.history = null; if (store.tab === 'bilan') loadHistory(); });
}

// Live fight duration refresh so long/stalled timers keep ticking even between server state pushes.
setInterval(() => {
  if (document.hidden || !store.bots.size) return;
  for (const b of store.bots.values()) {
    if (b.meta.running && b.state?.fight) { schedule(); return; }
  }
}, 5000);

// Wake-up & stale-stream watchdog: recover immediately after laptop sleep, tab switch, or silent TCP drop.
if (!window.__DRACO_PHONE_RELAY) {
  setInterval(() => {
    if (!source || !store.info?.authorized) return;
    if (store.sseConnected && store.sseLastMsg && Date.now() - store.sseLastMsg > 45_000) {
      store.sseConnected = false;
      updateConnBanner();
      updateMirrorBadge(current());
      connect();
    }
  }, 15_000);
}
function wakeConnections() {
  if (!store.info) { boot(); return; }
  if (!store.info.authorized) return;
  const stale = store.sseLastMsg && Date.now() - store.sseLastMsg > 35_000;
  if (!store.sseConnected || !source || source.readyState === 2 || (!window.__DRACO_PHONE_RELAY && stale)) {
    sseRetryDelay = 1500;
    connect();
  }
  pingLiveClientAlive();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wakeConnections(); });
window.addEventListener('online', () => wakeConnections());

// --- Alerts (chosen on each device: this PC, a phone…) -----------------------------------------------------------------
const ALERT_KINDS = [['defaite', 'Défaite'], ['niveau', 'Niveau (son et notification tous les 10)'], ['vente', 'Objet vendu'], ['probleme', 'Problème (déconnexion, erreur)'], ['arret', 'Fin de session'], ['hdv', 'Mise en vente à l\'HDV']];
function alertPrefs() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('dbot-alerts') || '{}'); } catch {}
  return {events: {defaite: true, niveau: true, vente: true, probleme: true, arret: true, hdv: true, ...(saved.events || {})}, sound: !!saved.sound, desktop: !!saved.desktop};
}
function saveAlertPrefs(prefs) { try { localStorage.setItem('dbot-alerts', JSON.stringify(prefs)); } catch {} }
let audio = null;
function beep(bad) {
  try {
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = bad ? 330 : 660;
    g.gain.value = 0.08;
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + (bad ? 0.4 : 0.15));
  } catch {}
}
function showAlert(a) {
  const prefs = alertPrefs();
  if (!prefs.events[a.kind]) return;
  const who = typeof a.character === 'string' ? a.character : nameOf(store.bots.get(a.key));
  const text = `${who} : ${a.text}`, bad = a.kind === 'defaite' || a.kind === 'probleme';
  toast(text, bad);
  if (a.kind === 'niveau' && a.level % 10 !== 0) return; // a toast for every level, more only every 10
  if (prefs.sound) beep(bad);
  if (bad && navigator.vibrate) { try { navigator.vibrate([200, 100, 200]); } catch {} }
  if (prefs.desktop && 'Notification' in window && Notification.permission === 'granted' && document.hidden) { try { new Notification('Bot Draco', {body: text}); } catch {} }
}

let frame = 0;
function schedule() {
  if (frame) return;
  frame = requestAnimationFrame(() => { frame = 0; renderList(); updateDetail(); });
}

// --- Bot list ---------------------------------------------------------------------------------------------------------
function botStatus(b) {
  if (!b.meta.running) return b.meta.error ? 'erreur' : 'arrêté';
  return b.state?.status || 'connexion';
}
function renderList() {
  const el = $('#bots');
  const bots = [...store.bots.values()];
  const runningCount = bots.filter(b => b.meta.running).length;
  const fightMap = new Map(bots.map(b => [b.meta.key, b.meta.running && b.state?.fight ? fightInfo(b) : null]));
  const combatCount = [...fightMap.values()].filter(Boolean).length;
  const longCount = [...fightMap.values()].filter(fi => fi && fi.severity !== 'normal').length;
  const fleetPill = $('#fleet-pill');
  if (fleetPill) {
    fleetPill.hidden = !bots.length;
    if (bots.length) {
      const parts = [`${runningCount} actif${runningCount > 1 ? 's' : ''}`];
      if (combatCount) parts.push(`${combatCount} combat${combatCount > 1 ? 's' : ''}`);
      if (longCount) parts.push(`${longCount} long${longCount > 1 ? 's' : ''}`);
      fleetPill.className = `fleet-pill${longCount ? ' has-warn' : combatCount ? ' has-combat' : runningCount ? ' is-online' : ''}`;
      fleetPill.innerHTML = `<span class="fleet-dot"></span>${esc(parts.join(' · '))}`;
    }
  }
  const titlePills = [
    combatCount ? `<span class="bots-fight-pill" title="${combatCount} bot${combatCount > 1 ? 's' : ''} en combat"><span class="ms">swords</span>${combatCount}</span>` : '',
    longCount ? `<span class="bots-warn-pill" title="Combat(s) long(s) ou ralenti(s)"><span class="ms">warning</span>${longCount} long${longCount > 1 ? 's' : ''}</span>` : '',
  ].filter(Boolean).join('');
  el.innerHTML = `<div class="bots-title"><h2>Bots <span class="bots-count">${runningCount}/${bots.length}</span></h2>${titlePills ? `<div class="bots-title-pills">${titlePills}</div>` : ''}</div>` + bots.map(b => {
    const s = b.state || {}, st = botStatus(b), [cls, sex] = classOf(s.gfx, s);
    const fi = fightMap.get(b.meta.key);
    const meta2 = [
      s.map ? `[${s.map.x},${s.map.y}]` : '',
      s.maxLife ? `${fmt(s.life)}/${fmt(s.maxLife)} PV` : '',
      s.team?.heroes?.length ? `+${s.team.heroes.length} héros` : '',
      !s.map && !s.maxLife && s.level ? `Niv. ${s.level}` : '',
    ].filter(Boolean).join(' · ');
    const cardCls = `bot-card${b.meta.key === store.selected ? ' selected' : ''}${fi && fi.severity !== 'normal' ? ` fight-${fi.severity}` : ''}`;
    const fightLine = fi ? `<div class="bot-fight-line is-${fi.severity}" title="${esc(`${fi.f.started ? `Tour ${fi.turn}` : 'Placement'} · ${fi.durText} · ${fi.foeLabel}`)}">
      <span class="ms">${fi.severity === 'stalled' ? 'warning' : fi.severity === 'long' ? 'schedule' : 'swords'}</span>
      <b>${fi.f.started ? `T${fi.turn}` : 'Plac.'} · ${esc(fi.durCompact)}</b>
      <span>${esc(fi.foeLabel)}</span>
    </div>` : '';
    return `<button type="button" class="${cardCls}" data-key="${esc(b.meta.key)}" aria-pressed="${b.meta.key === store.selected}">
      <div class="avatar">${cls ? `<img src="${classIcon(cls, sex)}" alt="">` : '<span class="ms">smart_toy</span>'}${s.level ? `<span class="av-lvl" title="Niveau ${s.level}">${s.level}</span>` : ''}</div>
      <div style="min-width:0">
        <div class="name"><b>${esc(nameOf(b))}</b><span class="pill ${statusClass(st)}">${STATUS[st] || st}</span></div>
        <div class="line2">${meta2}</div>
        ${fightLine}
        <div class="bar"><i class="${hpClass(s.life, s.maxLife)}" style="width:${lifePct(s.life, s.maxLife)}%"></i></div>
      </div>
    </button>`;
  }).join('');
}
$('#bots').addEventListener('click', e => {
  const card = e.target.closest('.bot-card');
  if (!card || card.dataset.key === store.selected) return;
  store.selected = card.dataset.key;
  store.invLimit = 80;
  store.routeExpanded = false;
  render();
});

// --- Detail -----------------------------------------------------------------------------------------------------------
function render() { renderList(); renderDetail(); }

function ensureDetailShell() {
  const el = $('#detail');
  if (!el || $('#hero')) return;
  const isClient = CAN_MIRROR && store.liveMode !== 'schema';
  el.innerHTML = `<div class="panel empty" id="detail-empty" hidden><span class="ms">smart_toy</span><h2>Aucun bot lancé</h2>
      <p>Lance un bot sur un de tes comptes : il cherche des monstres à sa mesure, se bat et se déplace tout seul de carte en carte.</p>
      <button class="btn primary" data-action="new"><span class="ms">add</span>Nouveau bot</button></div>
    <section class="panel hero" id="hero" hidden></section>
    <nav class="panel tabs" id="tabs" role="tablist" aria-label="Sections du bot" hidden>${TABS.map(([id, icon, label]) => `<button data-tab="${id}" role="tab" aria-selected="${store.tab === id}" class="${store.tab === id ? 'on' : ''}"><span class="ms">${icon}</span>${label}<span class="badge" data-badge="${id}" hidden></span></button>`).join('')}</nav>
    <div class="tab grid-2 live" id="live-panel" hidden>
      <div class="panel mapbox live-box" id="live-box">
        <div class="maphead">
          <div class="maphead-title">
            <span class="live-bot-pill" id="live-bot-pill"></span>
            <b id="live-title">Direct</b>
            <span class="muted" id="live-sub"></span>
            <span class="mirror-badge" id="live-mirror-badge" role="status" aria-live="polite"${isClient ? '' : ' hidden'}></span>
          </div>
          <div class="maphead-actions">
            ${CAN_MIRROR ? `<div class="chips live-modes" id="live-modes" role="group" aria-label="Mode d'affichage">
              <button class="chip${isClient ? ' on' : ''}" type="button" data-live-mode="client" aria-pressed="${isClient}" title="Affichage complet du client PC Draco 1.41.9"><span class="ms">desktop_windows</span><span>Client PC</span></button>
              <button class="chip${!isClient ? ' on' : ''}" type="button" data-live-mode="schema" aria-pressed="${!isClient}" title="Schéma tactique des cases et intentions"><span class="ms">grid_4x4</span><span>Tactique</span></button>
            </div>
            <button class="btn icon small live-reload-btn" id="live-reload-btn" type="button" data-action="reload-mirror" title="Recharger le Client PC (R)" aria-label="Recharger le Client PC"${isClient ? '' : ' hidden'}>
              <span class="ms">refresh</span>
            </button>` : ''}
            <button class="btn icon small live-fs-btn" id="live-fs-btn" type="button" data-action="toggle-fullscreen" title="Plein écran (F)" aria-label="Plein écran">
              <span class="ms">fullscreen</span>
            </button>
          </div>
        </div>
        <div id="live-client-wrap" class="live-client-wrap"${isClient ? '' : ' hidden'}></div>
        <div id="live-svg" class="live-svg"${isClient ? ' hidden' : ''} title="Double-cliquez pour basculer le plein écran"></div>
        <div class="live-caption" id="live-caption"></div>
      </div>
      <div class="tab">
        <div class="panel card"><h3>Ce qu'il pense</h3><div id="live-think" class="think"></div></div>
        <div class="panel card"><h3>En direct <span class="muted" id="feed-meta"></span></h3><div id="live-feed" class="feed2"></div></div>
      </div>
    </div>
    <div id="tab" hidden></div>`;
  $('#live-modes')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-live-mode]');
    if (!btn || btn.dataset.liveMode === store.liveMode) return;
    store.liveMode = btn.dataset.liveMode;
    try { localStorage.setItem('dbot-live-mode', store.liveMode); } catch {}
    renderTab();
    updateDetail();
  });
}

function updateMirrorBadge(b) {
  const el = $('#live-mirror-badge');
  if (!el) return;
  const isClient = CAN_MIRROR && store.liveMode !== 'schema';
  el.hidden = !isClient;
  if (!isClient) return;
  let cls = 'is-loading', label = 'Chargement…', tip = '';
  const ms = store.mirrorState || {};
  if (!store.sseConnected) {
    cls = 'is-error'; label = 'Reconnexion…'; tip = 'Flux du serveur interrompu, reconnexion automatique en cours';
  } else if (ms.status === 'error') {
    cls = 'is-error'; label = 'Indisponible'; tip = ms.text || 'Erreur du Client PC';
  } else if (b && !b.meta.running && !b.state?.map) {
    cls = 'is-waiting'; label = 'Bot arrêté'; tip = 'Lance le bot pour voir sa carte en direct';
  } else if (ms.status === 'waiting') {
    cls = 'is-waiting'; label = b?.meta.running ? 'Connexion…' : 'En attente'; tip = ms.text || '';
  } else if (ms.status === 'ready') {
    cls = 'is-live'; label = 'En direct'; tip = b ? `Client PC connecté sur ${nameOf(b)}` : 'Client PC en direct';
  } else {
    cls = 'is-loading'; label = ms.text && /Changement|Reconnexion/i.test(ms.text) ? 'Bascule…' : 'Chargement…'; tip = ms.text || 'Chargement du client Draco 1.41.9…';
  }
  const sig = `${cls}|${label}|${tip}`;
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  el.className = `mirror-badge ${cls}`;
  el.textContent = label;
  el.title = tip;
}

function reloadLiveClient() {
  if (!CAN_MIRROR) return;
  const b = current(), wrap = $('#live-client-wrap');
  if (!b || !wrap) return;
  const btn = $('#live-reload-btn');
  if (btn) {
    btn.classList.remove('spinning');
    void btn.offsetWidth;
    btn.classList.add('spinning');
    setTimeout(() => btn.classList.remove('spinning'), 700);
  }
  store.mirrorCanSwitch = false;
  store.mirrorState = {status: 'loading', text: 'Rechargement du client…', bot: b.meta.key};
  updateMirrorBadge(b);
  const old = $('#live-client');
  if (old) old.remove();
  syncLiveClient(b);
}

function syncLiveClient(b) {
  if (!CAN_MIRROR || store.liveMode === 'schema' || !b) return;
  const wrap = $('#live-client-wrap');
  if (!wrap) return;
  let iframe = $('#live-client');
  const botKey = b.meta.key;
  const frameTitle = `Client PC Draco 1.41.9 — ${nameOf(b)}`;
  if (!iframe) {
    store.mirrorCanSwitch = false;
    store.mirrorState = {status: 'loading', text: 'Chargement du client Draco 1.41.9…', bot: botKey};
    updateMirrorBadge(b);
    iframe = document.createElement('iframe');
    iframe.id = 'live-client';
    iframe.className = 'live-client';
    iframe.title = frameTitle;
    iframe.src = mirrorSrc(botKey);
    iframe.dataset.bot = botKey;
    iframe.allow = 'autoplay';
    wrap.appendChild(iframe);
  } else if (iframe.dataset.bot !== botKey) {
    iframe.dataset.bot = botKey;
    iframe.title = frameTitle;
    store.mirrorState = {status: 'loading', text: 'Changement de bot…', bot: botKey};
    updateMirrorBadge(b);
    if (store.mirrorCanSwitch) {
      try { iframe.contentWindow?.postMessage({type: 'switch-bot', bot: botKey}, location.origin); } catch {}
    } else {
      iframe.src = mirrorSrc(botKey);
    }
  }
}

function renderDetail() {
  ensureDetailShell();
  store.drawn = {};
  const b = current();
  const has = !!b;
  $('#detail-empty').hidden = has;
  $('#hero').hidden = !has;
  $('#tabs').hidden = !has;
  if (!has) {
    $('#live-panel').hidden = true;
    $('#tab').hidden = true;
    return;
  }
  $('#tabs').querySelectorAll('button').forEach(x => {
    const on = x.dataset.tab === store.tab;
    x.classList.toggle('on', on);
    x.setAttribute('aria-selected', String(on));
  });
  $('#tabs .on')?.scrollIntoView?.({block: 'nearest', inline: 'nearest'}); // the tab bar scrolls on a phone
  renderTab();
  updateDetail();
}

function renderTab() {
  const el = $('#tab'), live = $('#live-panel');
  if (!el || !live) return;
  store.drawn = {};
  if (store.tab === 'direct') {
    const isClient = CAN_MIRROR && store.liveMode !== 'schema';
    live.hidden = false;
    el.hidden = true;
    $('#live-client-wrap').hidden = !isClient;
    $('#live-svg').hidden = isClient;
    const reloadBtn = $('#live-reload-btn');
    if (reloadBtn) reloadBtn.hidden = !isClient;
    $('#live-modes')?.querySelectorAll('[data-live-mode]').forEach(btn => {
      const on = btn.dataset.liveMode === (isClient ? 'client' : 'schema');
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    if (isClient) syncLiveClient(current());
    else {
      const oldFrame = $('#live-client');
      if (oldFrame) {
        oldFrame.src = 'about:blank';
        oldFrame.remove();
        store.mirrorCanSwitch = false;
        store.mirrorState = null;
      }
    }
    updateMirrorBadge(current());
    updateFullscreenBtn();
    return;
  }
  live.hidden = true;
  el.hidden = false;
  if (store.tab === 'carte') {
    el.innerHTML = `<div class="tab grid-2">
      <div class="panel mapbox"><div class="maphead"><b id="map-title">Carte</b><span class="muted" id="map-sub"></span></div><div id="map-svg"></div>
        <div class="legend" id="map-legend"><span><i style="background:var(--gold)"></i>le bot</span><span><i style="background:var(--bad)"></i>groupe attaquable</span><span><i style="background:#77706a"></i>groupe ignoré</span><span><i style="background:rgba(230,176,74,.55)"></i>changement de carte</span><span><i style="background:#5a4026"></i>objet (arbre, minerai…)</span><span><i style="background:var(--obstacle)"></i>obstacle</span></div></div>
      <div class="tab">
        <div class="panel card"><h3>Groupes sur la carte <span class="muted" id="groups-meta"></span></h3><div class="groups" id="groups"></div></div>
        <div class="panel card"><h3>Trajet <span class="muted" id="route-meta"></span></h3><div class="route" id="route"></div>
          <svg class="world" id="world" style="margin-top:12px"></svg><p class="hint" id="world-hint">Touche une carte pour y envoyer le bot. Toute la carte du jeu et la zone de farm : onglet <a href="#" data-tab-go="monde">Monde</a>.</p></div>
      </div></div>`;
    $('#route').addEventListener('click', e => {
      if (!e.target.closest('[data-route-toggle]')) return;
      store.routeExpanded = !store.routeExpanded;
      const b = current();
      if (b?.state) updateRoute(b.state);
    });
  } else if (store.tab === 'monde') {
    renderWorld(el);
  } else if (store.tab === 'atelier') {
    renderCraft(el);
  } else if (store.tab === 'equipe') {
    renderTeamTab(el);
  } else if (store.tab === 'combat') {
    el.innerHTML = `<div class="tab" id="fight-wrap"></div>`;
  } else if (store.tab === 'journal') {
    const logFilters = [['all', 'Tout'], ['combat', 'Combats'], ['error', 'Erreurs'], ['hdv', 'HDV'], ['move', 'Trajets']];
    el.innerHTML = `<div class="panel card log-panel">
      <div class="log-toolbar">
        <h3>Journal <span class="muted" id="log-count"></span></h3>
        <div class="log-controls">
          <div class="chips" id="log-filters" role="group" aria-label="Filtrer le journal">${logFilters.map(([id, label]) => `<button class="chip${store.logFilter === id ? ' on' : ''}" type="button" data-log-filter="${id}" aria-pressed="${store.logFilter === id}">${label}</button>`).join('')}</div>
          <button class="chip${store.logGroup ? ' on' : ''}" type="button" id="log-group" aria-pressed="${store.logGroup}" title="Regrouper les lignes identiques consécutives"><span class="ms">layers</span>Regrouper</button>
          <input class="log-search" id="log-search" type="search" placeholder="Rechercher…" aria-label="Rechercher dans le journal" value="${esc(store.logQuery)}">
        </div>
      </div>
      <div class="log-wrap">
        <div class="log" id="log"></div>
        <button class="btn small log-bottom" id="log-bottom" type="button" hidden><span class="ms">south</span>Bas</button>
      </div>
    </div>`;
    $('#log-filters').addEventListener('click', e => {
      const chip = e.target.closest('[data-log-filter]');
      if (!chip || chip.dataset.logFilter === store.logFilter) return;
      store.logFilter = chip.dataset.logFilter;
      $('#log-filters').querySelectorAll('.chip').forEach(c => {
        const on = c === chip;
        c.classList.toggle('on', on);
        c.setAttribute('aria-pressed', String(on));
      });
      renderLogList();
    });
    $('#log-group').addEventListener('click', e => {
      store.logGroup = !store.logGroup;
      e.currentTarget.classList.toggle('on', store.logGroup);
      e.currentTarget.setAttribute('aria-pressed', String(store.logGroup));
      renderLogList();
    });
    $('#log-search').addEventListener('input', e => {
      store.logQuery = e.target.value;
      renderLogList();
    });
    $('#log-search').addEventListener('keydown', e => {
      if (e.key === 'Escape' && store.logQuery) {
        e.preventDefault();
        e.target.value = '';
        store.logQuery = '';
        renderLogList();
      }
    });
    $('#log-bottom').addEventListener('click', () => {
      const log = $('#log');
      if (log) log.scrollTop = log.scrollHeight;
      $('#log-bottom').hidden = true;
    });
    $('#log').addEventListener('scroll', () => {
      const log = $('#log'), btn = $('#log-bottom');
      if (!log || !btn) return;
      btn.hidden = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    });
    renderLogList();
  } else if (store.tab === 'bilan') {
    el.innerHTML = `<div class="tab"><div class="panel card"><h3>Cette session</h3><div class="tiles" id="tiles"></div></div>
      <div class="panel card"><h3>Sessions précédentes</h3><div class="scroll-x" id="history"><p class="muted">Chargement…</p></div></div></div>`;
    loadHistory();
  } else if (store.tab === 'inventaire') {
    const filters = [['all', 'Tout'], ['sell', 'À vendre'], ['equip', 'Équipés'], ['heal', 'Soins'], ['keep', 'Gardés']];
    el.innerHTML = `<div class="tab grid-2">
      <div class="panel card"><h3>Sac <span class="muted" id="inv-meta"></span></h3>
        <div class="inv-toolbar">
          <div class="chips" id="inv-filters" role="group" aria-label="Filtrer le sac">${filters.map(([id, label]) => `<button type="button" class="chip${store.invFilter === id ? ' on' : ''}" data-filter="${id}" aria-pressed="${store.invFilter === id}">${label}<span class="chip-n" data-fcount="${id}"></span></button>`).join('')}</div>
          <div class="inv-controls">
            <input class="inv-search" id="inv-search" type="search" placeholder="Rechercher un objet…" aria-label="Rechercher un objet dans le sac" value="${esc(store.invQuery)}">
            <select class="inv-sort" id="inv-sort" aria-label="Trier le sac">
              <option value="value"${store.invSort === 'value' ? ' selected' : ''}>Tri : valeur</option>
              <option value="qty"${store.invSort === 'qty' ? ' selected' : ''}>Tri : quantité</option>
              <option value="name"${store.invSort === 'name' ? ' selected' : ''}>Tri : nom</option>
              <option value="level"${store.invSort === 'level' ? ' selected' : ''}>Tri : niveau</option>
            </select>
          </div>
        </div>
        <div class="items" id="items"><p class="muted items-empty">En attente de l'inventaire du bot…</p></div>
        <p class="hint">Touche un objet pour qu'il ne soit jamais vendu (ou pour le remettre en vente).</p></div>
      <div class="tab">
        <div class="panel card"><h3>Personnage <span class="muted" id="char-meta"></span></h3><div id="char"><p class="muted" style="margin:0">En attente…</p></div></div>
        <div class="panel card"><h3>Hôtel de vente <span class="muted" id="hdv-meta"></span></h3>
          <div class="row"><button type="button" class="btn primary" data-action="sell" id="sell-btn"><span class="ms">sell</span>Vendre maintenant</button></div>
          <p class="hint" id="hdv-next"></p><div class="list compact" id="listings"></div></div>
        <div class="panel card"><h3>Ventes <span class="muted" id="sales-meta"></span></h3><div class="list compact" id="sales"></div></div>
      </div></div>`;
    $('#inv-filters').addEventListener('click', e => {
      const chip = e.target.closest('[data-filter]');
      if (!chip) return;
      store.invFilter = chip.dataset.filter;
      store.invLimit = 80;
      $('#inv-filters').querySelectorAll('.chip').forEach(c => {
        const on = c === chip;
        c.classList.toggle('on', on);
        c.setAttribute('aria-pressed', String(on));
      });
      updateInventory(current());
    });
    $('#inv-search').addEventListener('input', e => {
      store.invQuery = e.target.value;
      store.invLimit = 80;
      updateInventory(current());
    });
    $('#inv-search').addEventListener('keydown', e => {
      if (e.key === 'Escape' && store.invQuery) {
        e.preventDefault();
        e.target.value = '';
        store.invQuery = '';
        store.invLimit = 80;
        updateInventory(current());
      }
    });
    $('#inv-sort').addEventListener('change', e => {
      store.invSort = e.target.value;
      store.invLimit = 80;
      updateInventory(current());
    });
    $('#items').addEventListener('click', e => {
      const moreBtn = e.target.closest('[data-inv-more]');
      if (moreBtn) {
        const step = Number(moreBtn.dataset.invMore);
        store.invLimit = step > 0 ? store.invLimit + step : 100000;
        updateInventory(current());
        return;
      }
      const eqBtn = e.target.closest('[data-equip-guid]');
      if (eqBtn) {
        e.stopPropagation();
        const guid = Number(eqBtn.dataset.equipGuid);
        const b = current();
        if (!b?.meta.running) return toast('Le bot doit tourner pour changer d\'équipement.', true);
        api(`/api/bots/${encodeURIComponent(b.meta.key)}/equip`, {method: 'POST', body: {action: 'equip', guid}})
          .then(() => toast('Équipement demandé.'))
          .catch(x => toast(x.message, true));
        return;
      }
      const card = e.target.closest('[data-template]');
      if (card) toggleKeep(Number(card.dataset.template));
    });
    $('#items').addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('button')) return;
      const card = e.target.closest('[data-template]');
      if (!card) return;
      e.preventDefault();
      toggleKeep(Number(card.dataset.template));
    });
    $('#char').addEventListener('click', e => {
      const unequipBtn = e.target.closest('[data-gear-action="unequip"]');
      const slotEl = e.target.closest('[data-gear-slot]');
      if (!slotEl) return;
      const slot = Number(slotEl.dataset.gearSlot);
      const guid = Number(slotEl.dataset.guid);
      const locked = slotEl.dataset.locked === '1';
      const b = current();
      if (!b?.meta.running) return toast('Le bot doit tourner pour changer d\'équipement.', true);
      if (unequipBtn) {
        e.stopPropagation();
        api(`/api/bots/${encodeURIComponent(b.meta.key)}/equip`, {method: 'POST', body: {action: 'unequip', guid}})
          .then(() => toast('Objet déséquipé.'))
          .catch(x => toast(x.message, true));
        return;
      }
      if (slotEl.classList.contains('on')) {
        api(`/api/bots/${encodeURIComponent(b.meta.key)}/equip`, {method: 'POST', body: {action: 'lock', slot, locked: !locked}})
          .then(() => toast(`Emplacement ${SLOT_LABELS[slot] || slot} ${!locked ? 'verrouillé' : 'déverrouillé'}.`))
          .catch(x => toast(x.message, true));
      }
    });
    updateInventory(current());
    updateCharacter(current());
  } else if (store.tab === 'metiers') {
    renderJobs(el);
  } else if (store.tab === 'stuffs') {
    renderStuffs(el);
  } else if (store.tab === 'equiper') {
    renderEquipTab(el);
  } else if (store.tab === 'reglages') {
    renderSettings(el);
  }
}

// --- Bag and auction house ----------------------------------------------------------------------------------------------
function updateInventory(b) {
  const el = $('#items');
  if (!el || !b) return;
  const inv = b.inventory;
  if (!inv) {
    $('#inv-meta').textContent = '';
    $('#inv-filters')?.querySelectorAll('[data-fcount]').forEach(n => { n.textContent = ''; });
    el.innerHTML = `<p class="muted items-empty">${b.meta.running ? 'En attente de l\'inventaire du bot…' : 'Inventaire indisponible (bot arrêté).'}</p>`;
    $('#hdv-meta').textContent = '';
    $('#listings').innerHTML = `<p class="muted" style="margin:0">${b.meta.running ? 'Aucune annonce pour l\'instant.' : 'Bot arrêté.'}</p>`;
    $('#sales-meta').textContent = '';
    $('#sales').innerHTML = `<p class="muted" style="margin:0">${b.meta.running ? 'Pas encore de vente.' : 'Aucune vente en session.'}</p>`;
    updateMarketInfo(b);
    return;
  }
  const items = inv.items || [];
  const counts = {all: items.length, sell: 0, equip: 0, heal: 0, keep: 0};
  let value = 0;
  for (const it of items) {
    if (it.sell) { counts.sell++; value += (it.unit || 0) * (it.qty || 1); }
    if (it.pos !== -1) counts.equip++;
    if (it.heal > 0) counts.heal++;
    if (it.keep) counts.keep++;
  }
  $('#inv-filters')?.querySelectorAll('[data-fcount]').forEach(n => {
    const c = counts[n.dataset.fcount] ?? 0;
    n.textContent = c ? ` ${fmt(c)}` : '';
  });
  $('#inv-meta').textContent = `${fmt(items.length)} objet(s) · ${fmt(counts.sell)} à vendre · ~${kamas(value)}`;
  const pick = {all: () => true, sell: it => it.sell, equip: it => it.pos !== -1, heal: it => it.heal > 0, keep: it => it.keep}[store.invFilter] || (() => true);
  const q = (store.invQuery || '').trim().toLowerCase();
  const sortFns = {
    value: (a, c) => (c.pos !== -1) - (a.pos !== -1) || (c.unit || 0) * (c.qty || 1) - (a.unit || 0) * (a.qty || 1),
    qty: (a, c) => (c.qty || 0) - (a.qty || 0) || (c.unit || 0) - (a.unit || 0),
    name: (a, c) => String(a.name || '').localeCompare(String(c.name || ''), 'fr'),
    level: (a, c) => (c.level || 0) - (a.level || 0) || String(a.name || '').localeCompare(String(c.name || ''), 'fr'),
  };
  const sorter = sortFns[store.invSort] || sortFns.value;
  const shown = items.filter(it => pick(it) && (!q || String(it.name || '').toLowerCase().includes(q) || String(store.types[it.type] || '').toLowerCase().includes(q))).sort(sorter);
  const EQUIPPABLE_TYPES = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 17, 18, 19, 20, 21, 22, 23, 81, 82, 114]);
  const visible = shown.slice(0, store.invLimit);
  const rest = shown.length - visible.length;
  el.innerHTML = visible.length ? visible.map((it, idx) => {
    const icon = itemIcon(it.template), tags = [];
    if (it.pos !== -1) tags.push('<span class="tag eq">équipé</span>');
    if (it.heal) tags.push(`<span class="tag heal">soin +${Math.round(it.heal)}</span>`);
    else if (it.noHeal) tags.push(`<span class="tag" title="${it.noHeal === 'serveur' ? 'Ce consommable n\'a aucun effet à l\'utilisation sur ce serveur (pour un joueur aussi) : le bot ne le mange pas.' : 'Ce personnage ne remplit pas les conditions de l\'objet (niveau, caractéristique de base) : le serveur le refuse.'}">${it.noHeal === 'serveur' ? 'sans effet ici' : 'soin refusé'}</span>`);
    if (it.linked) tags.push('<span class="tag">lié</span>');
    if (it.keep) tags.push('<span class="tag keep">gardé</span>');
    else if (it.sell) tags.push('<span class="tag sell">à vendre</span>');
    const equippable = it.pos === -1 && EQUIPPABLE_TYPES.has(Number(it.type));
    return `<div class="item${it.keep ? ' kept' : ''}" role="button" tabindex="0" data-template="${it.template}" data-guid="${it.guid}" title="${esc(`${it.name} — ${store.types[it.type] || ''} niveau ${it.level ?? '?'}`)}">
      <span class="ico">${icon ? `<img src="${icon}" alt=""${idx >= 15 ? ' loading="lazy"' : ''}>` : '<span class="ms">inventory_2</span>'}${it.qty > 1 ? `<b class="qty">${fmt(it.qty)}</b>` : ''}</span>
      <span class="iname">${esc(it.name)}</span><span class="iprice">${it.unit ? kamas(it.unit * it.qty) : ''}</span><span class="tags">${tags.join('')}${equippable ? `<button type="button" class="tag eq-btn" data-equip-guid="${it.guid}"><span class="ms" style="font-size:12px;vertical-align:-1px">checkroom</span>Équiper</button>` : ''}</span></div>`;
  }).join('') + (rest > 0 ? `<div class="items-more"><span class="muted small">Affichage de ${fmt(visible.length)} sur ${fmt(shown.length)} objet(s)</span><div class="row" style="gap:6px"><button type="button" class="btn small" data-inv-more="80"><span class="ms">expand_more</span>Afficher +${fmt(Math.min(80, rest))}</button>${rest > 80 ? `<button type="button" class="btn small" data-inv-more="0">Tout afficher (${fmt(shown.length)})</button>` : ''}</div></div>` : '')
    : `<p class="muted items-empty">${q ? `Aucun objet correspondant à « ${esc(store.invQuery.trim())} ».` : 'Rien ici.'}</p>`;
  const listings = inv.listings || [];
  $('#hdv-meta').textContent = inv.max ? `${listings.length}/${inv.max} annonces · taxe ${inv.tax} %` : '';
  $('#listings').innerHTML = listings.length ? listings.slice(-60).reverse().map(l => `<div class="item-row">${itemIcon(l.template) ? `<img src="${itemIcon(l.template)}" alt="">` : ''}<span>${esc(l.name)}${l.lot > 1 ? ` <span class="muted">×${l.lot}</span>` : ''}</span><b>${kamas(l.price)}</b></div>`).join('')
    : '<p class="muted" style="margin:0">Aucune annonce pour l\'instant.</p>';
  const sales = inv.sales || [];
  $('#sales-meta').textContent = sales.length ? `${sales.length} · ${kamas(sales.reduce((s, x) => s + x.price, 0))}` : '';
  $('#sales').innerHTML = sales.length ? sales.slice().reverse().map(s => `<div class="item-row">${itemIcon(s.template) ? `<img src="${itemIcon(s.template)}" alt="">` : ''}<span>${esc(s.name)} <span class="muted">${clock(s.time)}</span></span><b class="gold">${kamas(s.price)}</b></div>`).join('')
    : '<p class="muted" style="margin:0">Pas encore de vente.</p>';
  updateMarketInfo(b);
}
const SLOT_LABELS = {0: 'Amulette', 1: 'Arme', 2: 'Anneau', 4: 'Anneau', 3: 'Ceinture', 5: 'Bottes', 6: 'Coiffe', 7: 'Cape', 8: 'Familier', 15: 'Bouclier', 9: 'Dofus', 10: 'Dofus', 11: 'Dofus', 12: 'Dofus', 13: 'Dofus', 14: 'Dofus'};
const STAT_LABELS = {force: 'Force', intelligence: 'Intelligence', chance: 'Chance', agilite: 'Agilité', vitalite: 'Vitalité', sagesse: 'Sagesse'};
function updateCharacter(b) {
  const el = $('#char'), c = sheetOf(b?.state);
  if (!el) return;
  if (!c) {
    const emptyKey = b?.meta.running ? 'waiting' : 'stopped';
    if (el.dataset.key !== emptyKey) {
      el.dataset.key = emptyKey;
      $('#char-meta').textContent = '';
      el.innerHTML = `<p class="muted" style="margin:0">${b?.meta.running ? 'En attente de la fiche du personnage…' : 'Fiche indisponible (bot arrêté).'}</p>`;
    }
    return;
  }
  const key = JSON.stringify([c.capital, c.spellPts, c.build, c.stats, c.spells.map(s => [s.level, s.used]), c.equipment.map(e => [e.template, e.guid, e.locked])]);
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  $('#char-meta').textContent = `build ${STAT_LABELS[c.build] || c.build}${c.capital ? ` · ${c.capital} point(s) à placer` : ''}${c.spellPts ? ` · ${c.spellPts} point(s) de sort` : ''}`;
  const worn = new Map(c.equipment.map(e => [e.slot, e]));
  const slots = [6, 0, 7, 1, 2, 15, 3, 4, 5, 8];
  el.innerHTML = `<div class="gear">${slots.map(s => { const e = worn.get(s), icon = e && itemIcon(e.template);
      return `<div class="slot${e ? ' on' : ''}${e?.locked ? ' locked' : ''}" data-gear-slot="${s}" ${e ? `data-guid="${e.guid}" data-locked="${e.locked ? 1 : 0}"` : ''} title="${esc(e ? `${SLOT_LABELS[s]} : ${e.name}${e.locked ? ' (verrouillé)' : ''}` : `${SLOT_LABELS[s]} : vide`)}">
        ${icon ? `<img src="${icon}" alt="">` : `<span class="slot-lbl">${SLOT_LABELS[s]}</span>`}
        ${e ? `<button type="button" class="slot-act lock-ico ms" data-gear-action="lock" aria-label="${e.locked ? 'Déverrouiller' : 'Verrouiller'} ${SLOT_LABELS[s]}" title="${e.locked ? 'Déverrouiller' : 'Verrouiller'}">${e.locked ? 'lock' : 'lock_open'}</button>
               <button type="button" class="slot-act del-ico ms" data-gear-action="unequip" aria-label="Déséquiper ${SLOT_LABELS[s]}" title="Déséquiper">close</button>` : ''}
      </div>`; }).join('')}</div>
    <div class="caracs">${Object.entries(STAT_LABELS).map(([k, label]) => `<div class="${k === c.build ? 'main' : ''}"><span>${label}</span><b>${fmt(c.stats[k])}</b></div>`).join('')}
      <div><span>PA / PM</span><b>${c.stats.ap} / ${c.stats.mp}</b></div><div><span>Portée</span><b>+${fmt(c.stats.range)}</b></div><div><span>Dommages</span><b>+${fmt(c.stats.damage)}</b></div></div>
    <div class="spells">${c.spells.slice().sort((a, s2) => s2.used - a.used || s2.level - a.level).map(s => `<div><span>${esc(s.name)}</span><i class="lv">${'●'.repeat(s.level)}${'○'.repeat(Math.max(0, 6 - s.level))}</i>${s.used ? `<em>${s.used}×</em>` : '<em></em>'}</div>`).join('')}</div>`;
}
function updateMarketInfo(b) {
  const el = $('#hdv-next');
  if (!el) return;
  const m = b.state?.market, o = b.state?.options || {};
  if (!b.meta.running && !m?.last) {
    el.textContent = 'Lance le bot pour vendre à l\'hôtel de vente.';
  } else {
    const last = m?.last ? `Dernier passage ${clock(m.last.time)} : ${m.last.listed} lot(s), ${kamas(m.last.total)} (taxe ${kamas(m.last.taxes)}). ` : '';
    el.textContent = last + (m?.requested ? 'Vente demandée.' : o.autoSell ? `Vente automatique dans ${m?.nextSell ?? '?'} combat(s).` : 'Vente automatique désactivée (onglet Réglages).');
  }
  const btn = $('#sell-btn');
  if (btn) btn.disabled = !b.meta.running || !!m?.requested;
}
async function toggleKeep(template) {
  const b = current();
  if (!b?.meta.running || !b.state) return toast('Le bot doit tourner pour changer ce réglage.', true);
  const keep = new Set(b.state.options?.keep || []);
  const name = b.inventory?.items.find(it => it.template === template)?.name || `objet ${template}`;
  if (keep.has(template)) keep.delete(template); else keep.add(template);
  try {
    await api(`/api/bots/${encodeURIComponent(b.meta.key)}/set`, {method: 'POST', body: {options: {keep: [...keep]}}});
    toast(keep.has(template) ? `${name} : ne sera jamais vendu.` : `${name} : peut être vendu.`);
  } catch (x) { toast(x.message, true); }
}

$('#detail').addEventListener('click', e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    store.tab = tab.dataset.tab;
    $('#tabs').querySelectorAll('button').forEach(x => {
      const on = x.dataset.tab === store.tab;
      x.classList.toggle('on', on);
      x.setAttribute('aria-selected', String(on));
    });
    tab.scrollIntoView?.({block: 'nearest', inline: 'nearest'});
    renderTab();
    updateDetail();
    if (store.tab === 'equipe' || store.tab === 'combat') refreshTeam(current());
    return;
  }
  const action = e.target.closest('[data-action]')?.dataset.action;
  if (action) doAction(action, e.target.closest('[data-action]'));
});

async function doAction(action, el) {
  const b = current();
  try {
    if (action === 'toggle-fullscreen') return toggleLiveFullscreen();
    if (action === 'reload-mirror') return reloadLiveClient();
    if (action === 'new') return openNew();
    if (!b) return;
    if (action === 'relaunch') {
      store.pendingSelect = b.meta.key;
      await api('/api/bots', {method: 'POST', body: {account: b.meta.account, character: nameOf(b), options: b.meta.options}});
      return toast('Bot relancé.');
    }
    if (action === 'kill' && !confirm('Arrêter le bot tout de suite, même en plein combat ?')) return;
    if (action === 'goto-map') return sendGoto(el.dataset.target);
    await api(`/api/bots/${encodeURIComponent(b.meta.key)}/${action}`, {method: 'POST', body: {}});
    if (action === 'forget') { store.selected = null; render(); }
  } catch (x) { toast(x.message, true); }
}

/** The box that goes full screen: the live view (Direct) or the world map (Monde), whichever tab is open. */
const fsBox = () => (store.tab === 'monde' ? $('#wm-box') : store.tab === 'direct' ? $('#live-box') : null);
function isLiveFullscreen() {
  const box = fsBox();
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
  return !!(fsEl === box || box?.classList.contains('is-fullscreen'));
}

async function toggleLiveFullscreen() {
  const box = fsBox();
  if (!box) return;
  const inFs = isLiveFullscreen();
  if (inFs) {
    if (document.fullscreenElement && document.exitFullscreen) {
      try { await document.exitFullscreen(); } catch (_) {}
    } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
      try { await document.webkitExitFullscreen(); } catch (_) {}
    }
    box.classList.remove('is-fullscreen');
    document.body.classList.remove('has-live-fullscreen');
  } else {
    try {
      if (box.requestFullscreen) {
        await box.requestFullscreen();
      } else if (box.webkitRequestFullscreen) {
        await box.webkitRequestFullscreen();
      } else {
        box.classList.add('is-fullscreen');
        document.body.classList.add('has-live-fullscreen');
      }
    } catch (_) {
      box.classList.add('is-fullscreen');
      document.body.classList.add('has-live-fullscreen');
    }
  }
  updateFullscreenBtn();
}

function updateFullscreenBtn() {
  const btn = store.tab === 'monde' ? $('#wm-fs-btn') : store.tab === 'direct' ? $('#live-fs-btn') : null;
  if (!btn) return;
  const inFs = isLiveFullscreen();
  const icon = btn.querySelector('.ms');
  if (icon) icon.textContent = inFs ? 'fullscreen_exit' : 'fullscreen';
  btn.title = inFs ? 'Quitter le plein écran (Échap ou F)' : 'Plein écran (F)';
  btn.setAttribute('aria-label', btn.title);
}

document.addEventListener('fullscreenchange', () => {
  const box = fsBox();
  if (box && !document.fullscreenElement) {
    box.classList.remove('is-fullscreen');
    document.body.classList.remove('has-live-fullscreen');
  }
  updateFullscreenBtn();
});
document.addEventListener('webkitfullscreenchange', () => {
  const box = fsBox();
  if (box && !document.webkitFullscreenElement) {
    box.classList.remove('is-fullscreen');
    document.body.classList.remove('has-live-fullscreen');
  }
  updateFullscreenBtn();
});

$('#detail').addEventListener('dblclick', e => {
  if (e.target.closest('#live-svg, #live-client-wrap')) toggleLiveFullscreen();
});

window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.matches('input, textarea, select') || e.target.isContentEditable) return;
  if (document.querySelector('dialog[open]')) return;
  if ((e.key === 'f' || e.key === 'F') && (store.tab === 'direct' || store.tab === 'monde')) {
    e.preventDefault();
    toggleLiveFullscreen();
  } else if ((e.key === 'r' || e.key === 'R') && store.tab === 'direct' && CAN_MIRROR && store.liveMode !== 'schema') {
    e.preventDefault();
    reloadLiveClient();
  } else if (e.key === 'Escape' && isLiveFullscreen()) {
    toggleLiveFullscreen();
  }
});

window.addEventListener('message', e => {
  if (e.origin !== location.origin) return;
  if (e.data?.type === 'mirror-ack') {
    store.mirrorCanSwitch = true;
    const b = current(), iframe = $('#live-client');
    if (b && iframe && iframe.dataset.bot === b.meta.key) return;
    if (b && iframe) syncLiveClient(b);
  } else if (e.data?.type === 'mirror-status') {
    const b = current();
    if (e.data.bot && b && e.data.bot !== b.meta.key) return;
    store.mirrorState = {status: e.data.status || 'loading', text: e.data.text || '', bot: e.data.bot || b?.meta.key || null};
    updateMirrorBadge(b);
  } else if (e.data?.type === 'reload-mirror' && store.tab === 'direct' && CAN_MIRROR && store.liveMode !== 'schema') {
    reloadLiveClient();
  } else if (e.data?.type === 'toggle-fullscreen' || e.data?.action === 'toggle-fullscreen') {
    toggleLiveFullscreen();
  } else if (e.data?.type === 'exit-fullscreen' && isLiveFullscreen()) {
    toggleLiveFullscreen();
  }
});
async function sendGoto(target) {
  const b = current();
  if (!b || !target) return;
  try { await api(`/api/bots/${encodeURIComponent(b.meta.key)}/goto`, {method: 'POST', body: {target}}); toast(`Direction ${target}.`); }
  catch (x) { toast(x.message, true); }
}

function updateDetail() {
  const b = current();
  if (!b) { if (store.bots.size) render(); return; }
  if (!$('#hero') || $('#hero').hidden) return renderDetail();
  const fi = b.meta.running && b.state?.fight ? fightInfo(b) : null;
  updateHero(b, fi);
  const fightBadge = $('[data-badge="combat"]');
  if (fightBadge) {
    fightBadge.hidden = !fi;
    if (fi) {
      const m = Math.floor(fi.elapsedMin);
      const shortDur = m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${Math.max(1, m)}m`;
      fightBadge.innerHTML = fi.f.started
        ? (fi.severity !== 'normal' ? `T${fi.turn}<span class="badge-dur">·${shortDur}</span>` : `T${fi.turn}`)
        : '!';
      fightBadge.title = fi.f.started ? `Tour ${fi.turn} · ${fi.durText}` : `Placement · ${fi.durText}`;
      fightBadge.classList.toggle('is-long', fi.severity === 'long');
      fightBadge.classList.toggle('is-stalled', fi.severity === 'stalled');
    } else {
      fightBadge.title = '';
      fightBadge.classList.remove('is-long', 'is-stalled');
    }
  }
  if (store.tab === 'direct') updateLive(b);
  else if (store.tab === 'carte') updateMap(b);
  else if (store.tab === 'monde') updateWorld(b);
  else if (store.tab === 'atelier') updateCraft(b);
  else if (store.tab === 'metiers') updateJobs(b);
  else if (store.tab === 'equiper') updateEquipTab(b);
  else if (store.tab === 'equipe') updateTeam(b);
  else if (store.tab === 'combat') updateFight(b);
  else if (store.tab === 'inventaire') { if (b.inventory && !$('#items .item, #items p:not(.muted)')) updateInventory(b); updateMarketInfo(b); updateCharacter(b); }
  else if (store.tab === 'bilan') updateTiles(b);
  else if (store.tab === 'reglages') updateSettingsInfo(b);
}

function updateHero(b, fi = null) {
  const s = b.state || {}, st = botStatus(b), [cls, sex] = classOf(s.gfx, s), running = b.meta.running;
  fi ??= running && s.fight ? fightInfo(b) : null;
  const controls = running
    ? `${s.paused ? '<button class="btn" data-action="resume"><span class="ms">play_arrow</span>Reprendre</button>' : '<button class="btn" data-action="pause"><span class="ms">pause</span>Pause</button>'}
       <button class="btn danger" data-action="stop" ${s.stopRequested ? 'disabled' : ''}><span class="ms">stop</span>${s.stopRequested ? 'Arrêt en cours…' : 'Arrêter'}</button>`
    : `<button class="btn primary" data-action="relaunch"><span class="ms">replay</span>Relancer</button><button class="btn" data-action="forget"><span class="ms">delete</span>Retirer</button>`;
  const fightActivity = fi
    ? `${fi.f.started ? 'Combat' : 'Placement'} contre <b>${esc(fi.foeLabel)}</b> · ${fi.f.started ? `tour ${fi.turn} · ` : ''}${esc(fi.durText)}`
    : null;
  const activity = !running && b.meta.error
    ? `<span style="color:var(--bad)">${esc(b.meta.error)}</span>`
    : fightActivity || esc(s.activity || (running ? 'Démarrage…' : 'Arrêté'));
  const xp = s.xp && s.xp.high > s.xp.low ? Math.max(0, Math.min(100, (s.xp.now - s.xp.low) / (s.xp.high - s.xp.low) * 100)) : null;
  const sum = s.summary || {}, hours = sum.started ? Math.max(1 / 60, (Date.now() - sum.started) / 3600000) : 0;
  const pods = s.bag?.pods?.max ? Math.round(s.bag.pods.used / s.bag.pods.max * 100) : null;
  const kpi = (icon, label, value, sub = '', cls2 = '') => `<div class="kpi ${cls2}"><span class="ms">${icon}</span><div><b>${value}</b><span>${label}${sub ? ` · ${sub}` : ''}</span></div></div>`;
  const where = s.map ? ` · <a href="#" data-tab-go="carte">[${s.map.x},${s.map.y}]</a>` : '';
  const fightKpi = fi ? kpi(
    fi.severity === 'stalled' ? 'warning' : fi.severity === 'long' ? 'schedule' : 'swords',
    fi.f.started ? `${fi.aliveEnemies.length} ennemi${fi.aliveEnemies.length > 1 ? 's' : ''}${fi.aliveSummons.length ? ` (${fi.aliveSummons.length} invoc.)` : ''}` : 'placement',
    esc(fi.f.started ? `T${fi.turn} · ${fi.durCompact}` : `Plac. · ${fi.durCompact}`),
    fi.primary ? esc(`${fi.primary.name}${fi.primaryPct !== null ? ` ${fi.primaryPct} %` : ''}`) : '',
    fi.severity === 'stalled' ? 'warn' : fi.severity === 'long' ? 'gold' : 'kpi-combat'
  ) : '';
  const hpPctNum = s.maxLife ? Math.round(lifePct(s.life, s.maxLife)) : 0;
  const hpCls = s.maxLife ? hpClass(s.life, s.maxLife) : 'hp-high';
  $('#hero').innerHTML = `<div class="hero-main">
      <div class="avatar big">${cls ? `<img src="${classIcon(cls, sex)}" alt="">` : '<span class="ms">smart_toy</span>'}${s.level ? `<span class="av-lvl" title="Niveau ${s.level}">${s.level}</span>` : ''}</div>
      <div style="min-width:0">
        <h2>${esc(nameOf(b))} <span class="pill ${statusClass(st)}">${STATUS[st] || st}</span></h2>
        <div class="hero-sub">${s.level ? `${CLASS_NAMES[cls] || ''} niveau <b>${s.level}</b> · ` : ''}compte <b>${esc(b.meta.account)}</b>${where}</div>
        <div class="activity">${activity}</div>
      </div>
      <div class="controls">${controls}</div>
    </div>
    ${fightAlertBanner(fi, {showAction: true})}
    ${s.maxLife || xp !== null ? `<div class="hero-bars">
      ${s.maxLife ? `<div class="meter life"><span><span class="ms">favorite</span><b>${fmt(s.life)}</b> / ${fmt(s.maxLife)} PV<em class="meter-pct ${hpCls}">${hpPctNum} %</em></span><div class="bar"><i class="${hpCls}" style="width:${lifePct(s.life, s.maxLife)}%"></i></div></div>` : ''}
      ${xp !== null ? `<div class="meter xp"><span><span class="ms">star</span><b>${xp.toFixed(1).replace('.', ',')} %</b> vers le niveau ${s.level + 1}<em class="meter-pct">Niv. ${s.level + 1}</em></span><div class="bar xp"><i style="width:${xp}%"></i></div></div>` : ''}
    </div>` : ''}
    <div class="kpis">
      ${fightKpi}
      ${s.kamas !== null && s.kamas !== undefined ? kpi('payments', 'kamas', fmt(s.kamas), sum.kamas ? `+${fmt(sum.kamas)} ici` : '', 'kpi-gold') : ''}
      ${kpi('swords', 'combats gagnés', `${fmt(sum.wins || 0)} / ${fmt(sum.fights || 0)}`, sum.losses ? `${sum.losses} défaite(s)` : '', sum.losses ? 'warn' : 'kpi-combat')}
      ${sum.xp ? kpi('trending_up', 'XP par heure', fmt(sum.xp / hours), '', 'kpi-xp') : ''}
      ${s.market?.max ? kpi('sell', 'annonces HDV', fmt(s.market.listed), `sur ${fmt(s.market.max)}`, 'kpi-hdv') : ''}
      ${s.bag ? kpi('backpack', 'objets', fmt(s.bag.count), pods !== null ? `${pods} % des pods` : '', pods >= 80 ? 'warn' : 'kpi-bag') : ''}
      ${s.goal ? kpi('flag', 'objectif', esc(s.goal), '', 'gold') : ''}
    </div>`;
}
$('#detail').addEventListener('click', e => {
  const go = e.target.closest('[data-tab-go]');
  if (!go) return;
  e.preventDefault();
  $(`[data-tab="${go.dataset.tabGo}"]`)?.click();
});

// --- Live ("Direct"): the bot as if watching the game ---------------------------------------------------------------
// The scene redraws its tokens only when they change; every frame it moves them along the paths the bot reports
// (its own walk, the monster groups, the fighters), with the clock of the bot corrected for this device.
const STYLE_NAMES = {offensif: 'offensif', prudent: 'prudent', distance: 'à distance'};
let liveFrame = 0;

function liveTokens(s, f) {
  const [cls, sex] = classOf(s.gfx, s);
  if (f) {
    return f.fighters.filter(x => x.cell >= 0 && !(x.dead && f.started)).map(x => ({
      id: `f${x.id}`, img: x.me ? classIcon(cls, sex) : x.classId ? classIcon(x.classId, x.sex) : monsterImg(x.template), label: x.me ? '★' : (x.name || '?').slice(0, 1),
      cls: `lt-fighter t${x.team === f.myTeam ? 0 : 1}${f.current === x.id ? ' turn' : ''}${x.me ? ' me' : ''}`,
      cell: x.cell, moving: x.moving, hp: x.maxLife ? lifePct(x.life, x.maxLife) : null,
      title: `${x.name} — ${fmt(x.life)}/${fmt(x.maxLife)} PV, ${x.ap} PA, ${x.mp} PM${x.threat ? ` · peut faire ~${fmt(x.threat)} dégâts par tour` : ''}`,
    }));
  }
  const out = (s.groups || []).map(g => ({
    id: `g${g.id}`, img: monsterImg(g.monsters[0]), label: g.monsters.length, badge: g.monsters.length > 1 ? g.monsters.length : null,
    cls: `lt-group${g.attackable ? ' ok' : ' off'}`, cell: g.cell, moving: g.moving ? {...g.moving, ms: 260} : null,
    title: `${g.names.map((n, i) => `${n} ${g.levels[i]}`).join(', ')}${g.verdict ? ` — ${g.verdict}` : ''}`,
  }));
  out.push({id: 'me', img: classIcon(cls, sex), label: '★', cls: 'lt-me', cell: s.cell,
    moving: s.walking?.length > 1 && s.walkStart ? {cells: s.walking, start: s.walkStart, ms: s.walkMs || 170} : null, title: s.character});
  return out;
}

function tokenSvg(t) {
  const len = 2 * Math.PI * 16;
  const hpColor = t.hp > 50 ? '#6cc47a' : t.hp > 25 ? '#e6b04a' : '#e2554f';
  const ring = t.hp === null || t.hp === undefined ? '' : `
    <circle class="hp-bg" r="16"/>
    <circle class="hp" r="16" stroke="${hpColor}" stroke-dasharray="${(len * t.hp / 100).toFixed(1)} ${len.toFixed(1)}" transform="rotate(-90)"/>`;
  const face = t.img
    ? `<image href="${t.img}" x="-13" y="-13" width="26" height="26" clip-path="url(#lclip)" preserveAspectRatio="xMidYMid slice"/>`
    : `<text class="tok-label">${esc(t.label)}</text>`;
  const isTurn = t.cls.includes('turn');
  const turnDecor = isTurn ? `<circle class="turn-halo" r="21"/><g class="turn-pointer"><path class="turn-arrow" d="M0,-23 L-4,-29 L4,-29 Z"/></g>` : '';
  return `<g class="lt ${t.cls}" data-tok="${t.id}">
    <title>${esc(t.title || '')}</title>
    <ellipse class="ground-shadow" cx="0" cy="11" rx="14" ry="6.5"/>
    <circle class="halo" r="19"/>
    ${turnDecor}
    ${ring}
    <circle class="bg" r="14"/>
    <circle class="inner-highlight" r="13"/>
    ${face}
    ${t.badge ? `<g class="badge" transform="translate(12,-12)"><circle r="8"/><text>${t.badge}</text></g>` : ''}
  </g>`;
}

function tokenPos(map, t, now) {
  const m = t.moving;
  if (m?.cells?.length > 1) {
    const k = (now - m.start) / m.ms;
    if (k >= 0 && k < m.cells.length - 1) {
      const i = Math.floor(k), r = k - i;
      // Smooth cosine easing between cells for fluid, natural movement
      const ease = (1 - Math.cos(r * Math.PI)) / 2;
      const [x1, y1] = cellCenter(map.width, m.cells[i]), [x2, y2] = cellCenter(map.width, m.cells[i + 1]);
      const x = x1 + (x2 - x1) * ease;
      const y = y1 + (y2 - y1) * ease;
      // Walking step bobbing: character bounces slightly with each step
      const bob = -Math.sin(r * Math.PI) * 4.2;
      return [x, y + bob, false];
    }
  }
  const [x, y] = cellCenter(map.width, t.cell);
  // Subtle idle breathing animation for stationary tokens
  const phase = (String(t.id).charCodeAt(String(t.id).length - 1) || 0) * 1.3;
  const idleBob = Math.sin(now * 0.003 + phase) * 0.9;
  return [x, y + idleBob, true];
}

function liveTick() {
  liveFrame = 0;
  const L = store.live;
  if (!L || !L.layer.isConnected) return;
  const now = Date.now() - L.skew;
  let busy = false;
  for (const t of L.tokens) {
    const el = L.els.get(t.id);
    if (!el) continue;
    const [x, y, still] = tokenPos(L.map, t, now);
    if (!still) busy = true;
    el.setAttribute('transform', `translate(${x.toFixed(1)},${(y - 6).toFixed(1)})`);
  }
  if (busy || (store.tab === 'direct' && store.liveMode === 'schema')) liveFrame = requestAnimationFrame(liveTick);
}

/** The plan of its turn drawn on the grid: where it goes (dashed) and what it aims at. */
function planLayer(map, f) {
  const t = f?.thinking;
  if (!t || t.turn !== f.turn || !f.myTurn) return '';
  let html = '';
  const p = t.plan;
  if (p) {
    const [fx, fy] = cellCenter(map.width, p.from);
    html += `<path class="plan-cell" d="${diamond(fx, fy)}"/>`;
    for (const c of p.casts) {
      if (c.cell === p.from) continue;
      const [x, y] = cellCenter(map.width, c.cell);
      html += `<line class="plan-aim" x1="${fx}" y1="${fy - 6}" x2="${x}" y2="${y - 6}"/><circle class="plan-target" cx="${x}" cy="${y - 6}" r="17"/>`;
    }
  }
  if (t.end && t.end.cell !== p?.from) { const [x, y] = cellCenter(map.width, t.end.cell); html += `<path class="plan-end" d="${diamond(x, y)}"/>`; }
  return html;
}

async function updateLive(b) {
  const host = $('#live-svg');
  if (!host) return;
  const s = b.state;
  const f = s?.fight || null;
  const fi = b.meta.running && f ? fightInfo(b) : null;
  updateThink(b, fi);
  updateFeed(b);
  const turnOf = fi?.turnOf || f?.fighters.find(x => x.id === f.current);
  const botPill = $('#live-bot-pill');
  if (botPill) botPill.textContent = nameOf(b);
  const subEl = $('#live-sub');
  if (s?.map) {
    $('#live-title').textContent = `[${s.map.x},${s.map.y}]`;
    const subText = f
      ? (f.started
        ? `T${f.turn}${fi ? ` · ${fi.durCompact}` : ''}${turnOf ? (turnOf.me ? ' · tour du bot' : ` · tour : ${turnOf.name}`) : ''}`
        : `placement${fi ? ` · ${fi.durCompact}` : ''}`)
      : `carte ${s.map.id} · ${s.groups.length} groupe(s)`;
    if (subEl) { subEl.textContent = subText; subEl.title = subText; }
  } else {
    $('#live-title').textContent = 'Direct';
    if (subEl) { subEl.textContent = b.meta.running ? 'connexion…' : 'arrêté'; subEl.title = ''; }
  }
  const cap = $('#live-caption');
  if (cap) cap.innerHTML = f ? fightCaption(f, fi) : esc(s?.activity || '');
  updateMirrorBadge(b);
  if (CAN_MIRROR && store.liveMode !== 'schema') {
    syncLiveClient(b);
    updateFullscreenBtn();
    return;
  }
  if (!s?.map) { host.innerHTML = `<p class="muted" style="padding:40px;text-align:center">${b.meta.running ? 'En attente du bot…' : 'Bot arrêté.'}</p>`; store.drawn = {}; return; }
  const map = await getMap(s.map.id);
  const curHost = $('#live-svg');
  if (!map || current() !== b || !curHost) return;
  const key = `${map.id}:${f ? `f${f.started ? 'g' : 'p'}` : 'r'}`;
  const fresh = store.drawn[curHost.id] !== key || !curHost.querySelector('svg');
  const over = ensureSvg(curHost, map, key, cellsLayer(map, {fight: !!f, places: f && !f.started ? f.places : null}));
  const svg = curHost.querySelector('svg');
  if (fresh) {
    svg.classList.remove('enter'); void svg.getBoundingClientRect(); svg.classList.add('enter');
  }
  const planEl = svg.querySelector('.plan');
  if (planEl) planEl.innerHTML = f ? planLayer(map, f) : '';
  const trailEl = svg.querySelector('.trail');
  if (trailEl) trailEl.innerHTML = !f && s.walking?.length > 1 ? `<polyline class="path" points="${s.walking.map(c => cellCenter(map.width, c).map(v => v.toFixed(1)).join(',')).join(' ')}"/>` : '';
  const tokens = liveTokens(s, f);
  const sig = tokens.map(t => `${t.id}|${t.img}|${t.cls}|${t.badge || ''}|${t.hp === null || t.hp === undefined ? '' : Math.round(t.hp)}`).join(';');
  if (over.dataset.sig !== sig) {
    over.innerHTML = tokens.map(tokenSvg).join('');
    over.dataset.sig = sig;
  }
  const els = new Map([...over.querySelectorAll('[data-tok]')].map(el => [el.dataset.tok, el]));
  store.live = {layer: over, map, tokens, els, skew: s.now ? Date.now() - s.now : 0};
  if (!liveFrame) liveFrame = requestAnimationFrame(liveTick);
  if (f) setFx(curHost, map, f);
  if (cap) cap.innerHTML = f ? fightCaption(f, fi) : esc(s?.activity || '');
  updateFullscreenBtn();
}

function fightCaption(f, fi = null) {
  const grouped = fi?.feedGrouped || collapseRepeats(f.feed || []);
  const last = grouped[grouped.length - 1];
  const actHtml = last
    ? `${esc(last.text)}${last.count > 1 ? ` <span class="repeat-badge">×${last.count}</span>` : ''}`
    : 'Combat en cours…';
  if (!fi) return actHtml;
  const metaParts = [];
  if (fi.f.started) metaParts.push(`Tour ${fi.turn} · ${fi.durText}`);
  else metaParts.push(`Placement · ${fi.durText}`);
  metaParts.push(`${fi.aliveEnemies.length} ennemi${fi.aliveEnemies.length > 1 ? 's' : ''}${fi.aliveSummons.length ? ` (${fi.aliveSummons.length} invoc.)` : ''}`);
  if (fi.primary) metaParts.push(`${fi.primary.name} ${fmt(fi.primary.life)}/${fmt(fi.primary.maxLife)} PV`);
  return `<span class="cap-act">${actHtml}</span><span class="cap-meta is-${fi.severity}">${esc(metaParts.join(' · '))}</span>`;
}

/** "Ce qu'il pense": its plan of the turn in a fight, else what it is doing and why. */
function updateThink(b, fi = null) {
  const el = $('#live-think');
  if (!el) return;
  const s = b.state || {}, f = s.fight;
  fi ??= b.meta.running && f ? fightInfo(b) : null;
  let html = '';
  if (!b.meta.running) html = '<p class="muted" style="margin:0">Bot arrêté.</p>';
  else if (f) {
    const t = f.thinking;
    const foes = f.fighters.filter(x => x.team !== f.myTeam && !x.dead).sort((a, c) => (a.summon - c.summon) || (c.maxLife || 0) - (a.maxLife || 0) || (c.threat || 0) - (a.threat || 0));
    const durPill = fi ? `<span class="fight-dur-pill is-${fi.severity}" title="Durée du combat${fi.secPerTurn ? ` (~${fi.secPerTurn} s/tour)` : ''}"><span class="ms">${fi.severity === 'stalled' ? 'warning' : 'schedule'}</span>${esc(fi.durCompact)}</span>` : '';
    html += `<div class="think-head"><span class="pill st-combat">${f.started ? `tour ${f.turn}` : 'placement'}</span>${durPill}${t?.style ? `<span>style <b>${STYLE_NAMES[t.style] || t.style}</b></span>` : ''}${f.myTurn ? '<span class="gold">à lui de jouer</span>' : ''}</div>`;
    if (fi?.loop && fi.severity !== 'normal') {
      html += `<div class="think-warn"><span class="ms">repeat</span><span>Action répétée : <b>${esc(fi.loop.text)}</b> <span class="repeat-badge">×${fi.loop.count}</span></span></div>`;
    }
    if (t?.plan) {
      const p = t.plan;
      html += `<ol class="plan">${p.teleport ? `<li><span class="ms">bolt</span>${esc(p.teleport.spell)} vers la case ${p.teleport.cell}</li>` : p.steps ? `<li><span class="ms">directions_walk</span>se place en case ${p.from} (${p.steps} pas)</li>` : ''}
        ${p.casts.map(c => `<li><span class="ms">auto_fix_high</span><b>${esc(c.spell)}</b> → ${esc(c.target)} <span class="muted">~${fmt(c.value)}</span></li>`).join('')}</ol>
        <div class="think-line">Valeur du tour ~<b>${fmt(p.total)}</b> · ce qu'il risque là-bas ~<b>${fmt(p.threat)}</b> PV</div>`;
    } else if (t?.note) html += `<div class="think-line">${esc(t.note)}</div>`;
    if (t?.buffs?.length) html += `<div class="think-line">Boosts pesés : ${t.buffs.map(x => `${esc(x.spell)} <b class="${x.cast ? 'gold' : ''}">${x.gain > 0 ? '+' : ''}${fmt(x.gain)}</b>${x.cast ? ' (lancé)' : ''}`).join(' · ')}</div>`;
    if (t?.end) html += `<div class="think-line">Fin de tour : case ${t.end.cell}, ~<b>${fmt(t.end.threat)}</b> PV de dégâts possibles au tour des monstres</div>`;
    if (foes.length) {
      const baseFoes = foes.filter(x => !x.summon);
      const summonGroups = new Map();
      for (const x of foes.filter(x => x.summon)) {
        const k = `${x.template || ''}|${x.name}`;
        const g = summonGroups.get(k) || {sample: x, count: 0, life: 0, maxLife: 0};
        g.count++; g.life += x.life || 0; g.maxLife += x.maxLife || 0;
        summonGroups.set(k, g);
      }
      const foeChips = [
        ...baseFoes.map(x => `<span title="${esc(`${x.name} — ${fmt(x.life)} / ${fmt(x.maxLife)} PV${x.threat ? ` · ~${fmt(x.threat)} dégâts/tour` : ''}`)}">${monsterImg(x.template) ? `<img src="${monsterImg(x.template)}" alt="">` : ''}${esc(x.name)} <em class="foe-hp">${fmt(x.life)}/${fmt(x.maxLife)}</em>${x.threat ? ` <b>⚔ ${fmt(x.threat)}</b>` : ''}</span>`),
        ...[...summonGroups.values()].map(g => `<span class="is-summon" title="${esc(`${g.count}× ${g.sample.name} (${fmt(g.life)} / ${fmt(g.maxLife)} PV au total)`)}">${monsterImg(g.sample.template) ? `<img src="${monsterImg(g.sample.template)}" alt="">` : ''}${esc(g.sample.name)}${g.count > 1 ? ` <b>×${g.count}</b>` : ''} <em class="foe-hp">${fmt(g.sample.life)}/${fmt(g.sample.maxLife)}</em></span>`),
      ];
      html += `<div class="think-foes">${foeChips.join('')}</div>`;
    }
    if (!t) html += '<p class="muted" style="margin:0">Il réfléchit à son premier tour…</p>';
  } else {
    const i = s.intent;
    const line = {
      trajet: i => `<span class="ms">route</span>Il part <b>${esc(i.why || 'chasser')}</b> en [${i.x},${i.y}] : ${i.hops} changement(s) de carte${i.names?.length ? `<div class="muted">${esc(i.names.join(', '))}${i.level ? `, niveau ~${i.level}` : ''}</div>` : ''}`,
      attaque: i => `<span class="ms">target</span>Il attaque ${i.monsters.map(m => `${monsterImg(m.template) ? `<img class="mini" src="${monsterImg(m.template)}" alt="">` : ''}${esc(m.name)} ${m.level}`).join(', ')}${i.verdict ? `<div class="muted">Estimation : ${esc(i.verdict)}</div>` : ''}`,
      objectif: i => `<span class="ms">flag</span>Il se rend à l'objectif <b>${esc(i.goal || '')}</b> : encore ${i.hops} carte(s)`,
      repos: i => `<span class="ms">hotel</span>Il se repose : ${fmt(i.life)} / ${fmt(i.maxLife)} PV, jusqu'à ${fmt(i.until)} (~${Math.round(i.seconds / 60)} min)`,
      vente: () => '<span class="ms">sell</span>Il est à l\'hôtel de vente : il met son butin en vente au bon prix',
      attente: i => `<span class="ms">hourglass_top</span>${esc(i.text || 'Il attend.')}`,
      combat: () => '<span class="ms">swords</span>Un combat commence',
    }[i?.kind];
    html += `<div class="think-intent">${line ? line(i) : `<span class="ms">explore</span>${esc(s.activity || 'Il cherche des monstres à sa mesure.')}`}</div>`;
    const groups = [...(s.groups || [])].sort((a, c) => (c.attackable - a.attackable) || (a.total - c.total)).slice(0, 4);
    if (groups.length) html += `<div class="think-sub">Sur la carte :</div><div class="think-groups">${groups.map(g => `<div class="${g.attackable ? 'ok' : 'off'}">${monsterImg(g.monsters[0]) ? `<img src="${monsterImg(g.monsters[0])}" alt="">` : ''}<span>${esc(g.names.slice(0, 3).join(', '))}${g.names.length > 3 ? '…' : ''} <span class="muted">(${g.total})</span></span><em>${esc(g.verdict || (g.attackable ? 'à sa mesure' : 'ignoré'))}</em></div>`).join('')}</div>`;
  }
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}

/** The live feed: what it did, newest first (map changes in a row folded into one line). */
function updateFeed(b) {
  const el = $('#live-feed');
  if (!el) return;
  b.liveEvents ||= new Map();
  for (const e of b.state?.events || []) b.liveEvents.set(e.id, e);
  if (b.liveEvents.size > 150) for (const id of [...b.liveEvents.keys()].slice(0, b.liveEvents.size - 150)) b.liveEvents.delete(id);
  const events = [...b.liveEvents.values()].sort((a, c) => a.id - c.id);
  // Pair each combat start with its victory/defeat so past fight durations show clearly in the feed.
  const rows = [];
  let lastCombatT = null;
  for (const e of events) {
    if (e.kind === 'combat' && e.t) lastCombatT = e.t;
    const prev = rows[rows.length - 1], moving = e.kind === 'carte' || e.kind === 'trajet';
    if (!moving) {
      if ((e.kind === 'victoire' || e.kind === 'defaite') && !e.durationMs && lastCombatT && e.t > lastCombatT) {
        rows.push({...e, _durMs: e.t - lastCombatT});
        lastCombatT = null;
      } else {
        if (e.kind === 'victoire' || e.kind === 'defaite') lastCombatT = null;
        rows.push(e);
      }
      continue;
    }
    const row = prev?.kind === 'move' ? prev : (rows.push({kind: 'move', id: e.id, t: e.t, maps: [], trip: null}), rows[rows.length - 1]);
    if (e.kind === 'carte') row.maps.push(e); else row.trip = e;
    row.t = e.t;
  }
  const durTag = e => {
    const ms = e.durationMs || e._durMs;
    if (!ms || ms < 1000) return '';
    const cls = ms >= 600_000 ? ' is-stalled' : ms >= 300_000 ? ' is-long' : '';
    return ` <span class="ev-dur${cls}">${esc(fmtFightDuration(ms, ms >= 60_000))}</span>`;
  };
  const items = list => (list || []).map(it => `<span class="ev-item" title="${esc(it.name || '')}${it.qty > 1 ? ` ×${it.qty}` : ''}">${itemIcon(it.template) ? `<img src="${itemIcon(it.template)}" alt="">` : '<span class="ms">inventory_2</span>'}${it.qty > 1 ? `<b>${fmt(it.qty)}</b>` : ''}</span>`).join('');
  const mobs = list => (list || []).map(m => `<span class="ev-mob" title="${esc(m.name)} ${m.level || ''}">${monsterImg(m.template) ? `<img src="${monsterImg(m.template)}" alt="">` : esc((m.name || '?').slice(0, 1))}</span>`).join('');
  const render = e => {
    const r = {
      combat: () => ['swords', 'act', `Combat contre ${esc(e.monsters.map(m => `${m.name}${m.level ? ` ${m.level}` : ''}`).join(', '))}`, `<div class="ev-row">${mobs(e.monsters)}</div>`],
      victoire: () => ['emoji_events', 'win', `Victoire en ${e.turns} tour(s)${durTag(e)} : +${fmt(e.xp)} XP, +${fmt(e.kamas)} kamas${e.count ? `, ${fmt(e.count)} objet(s)` : ''}`, e.items?.length ? `<div class="ev-row">${items(e.items)}</div>` : ''],
      defaite: () => ['heart_broken', 'bad', `Défaite en ${e.turns} tour(s)${durTag(e)}`, ''],
      niveau: () => [e.level ? 'star' : 'auto_awesome', 'win', e.level ? `Niveau ${e.level} !` : esc(e.text || 'Passage de niveau !'), ''],
      caracs: () => ['fitness_center', '', `Caractéristiques : ${esc(e.text)}`, ''],
      sorts: () => ['auto_fix_high', '', `Sorts améliorés : ${esc(e.text)}`, ''],
      equipement: () => ['shield', '', `Équipement : ${esc(e.items.map(i => `${i.name}${i.gain ? ` (+${i.gain} %)` : ''}`).join(', '))}`, `<div class="ev-row">${items(e.items)}</div>`],
      hdv: () => ['sell', 'gold', `${fmt(e.listed)} lot(s) mis en vente pour ${kamas(e.total)}`, `<div class="ev-row">${items(e.top)}</div>`],
      vente: () => ['payments', 'win', `Vendu : ${esc(e.name)} pour ${kamas(e.price)}`, `<div class="ev-row">${items([{template: e.template, name: e.name}])}</div>`],
      soins: () => ['favorite', '', `Soins : ${e.used} consommable(s), ${fmt(e.from)} → ${fmt(e.to)} PV`, ''],
      repos: () => ['hotel', '', `Repos : ${fmt(e.life)} / ${fmt(e.maxLife)} PV`, ''],
      trajet: () => ['route', 'move', `Part ${esc(e.why || 'chasser')} en [${e.x},${e.y}] (${e.hops} carte(s))${e.names?.length ? ` : ${esc(e.names.join(', '))}` : ''}`, ''],
      move: () => {
        const m = e.maps, trip = e.trip;
        const path = m.length > 1 ? `${m.length} cartes, [${m[0].x},${m[0].y}] → [${m[m.length - 1].x},${m[m.length - 1].y}]` : m.length ? `carte [${m[0].x},${m[0].y}]` : '';
        const goal = trip ? `vers [${trip.x},${trip.y}] pour ${trip.why || 'chasser'}${trip.names?.length ? ` (${trip.names.join(', ')})` : ''}` : '';
        return ['route', 'move', `Déplacement${path ? ` : ${path}` : ''}${goal ? ` · ${esc(goal)}` : ''}`, ''];
      },
      attaque: () => ['target', 'act', `Attaque ${esc(e.monsters.map(m => `${m.name} ${m.level}`).join(', '))}${e.verdict ? ` — ${esc(e.verdict)}` : ''}`, `<div class="ev-row">${mobs(e.monsters)}</div>`],
      probleme: () => ['warning', 'bad', esc(e.text || 'Problème'), ''],
      zone: () => ['agriculture', 'move', `Zone de farm : ${esc(e.label)} (${fmt(e.maps)} carte(s), ${fmt(e.fights)} avec des monstres)`, ''],
      fabrication: () => ['handyman', e.done ? 'win' : '', e.start ? `Fabrication demandée : ${fmt(e.qty)} ${esc(e.name)}` : e.done ? `Fabrication terminée : ${fmt(e.qty)} ${esc(e.name)}` : `Atelier : ${fmt(e.qty)} ${esc(e.name)} fabriqué(s)`, `<div class="ev-row">${itemIcon(e.template) ? `<span class="ev-item"><img src="${itemIcon(e.template)}" alt=""></span>` : ''}</div>`],
      achat: () => ['shopping_cart', 'gold', `HDV : ${fmt(e.qty)} ${esc(e.name)} achetés (dépensé ${kamas(e.spent)})`, ''],
      metier: () => { // a goal asked for (a level, or a resource to gather), the resource reached, the goal ended, a job learned
        const job = esc(store.craftItems?.jobs?.[e.job] || e.name || `métier ${e.job}`);
        if (e.start) return ['school', '', e.resource ? `Objectif récolte : ${esc(e.resource)} (${job} au niveau ${e.target} d'abord)` : `Objectif métier : ${job} au niveau ${e.target}`, ''];
        if (e.resource) return ['grass', 'win', `${job} niveau ${e.level} : il ne récolte plus que ${esc(e.resource)}`, ''];
        if (e.done) return ['verified', 'win', `Objectif métier terminé : ${job}${e.level ? ` niveau ${e.level}` : ''}`, ''];
        return ['school', 'win', `Métier appris : ${job}`, ''];
      },
      stuff: () => ['checkroom', e.worn?.length === e.total ? 'win' : '', `Stuff : ${e.worn?.length || 0}/${e.total} objet(s) porté(s)${e.refused?.length ? `, refusé(s) : ${esc(e.refused.map(r => `${r.name} (${r.why})`).join(', '))}` : ''}${e.missing?.length ? `, pas dans le sac : ${esc(e.missing.map(m => m.name).join(', '))}` : ''}`, e.worn?.length ? `<div class="ev-row">${items(e.worn)}</div>` : ''],
      equipe: () => ['groups', '', e.heroes.length ? `Équipe : ${esc(e.heroes.map(h => `${h.name} ${h.level}`).join(', '))}` : 'Il combat de nouveau seul', e.heroes.length ? `<div class="ev-row">${e.heroes.map(h => `<span class="ev-mob" title="${esc(h.name)}"><img src="${classIcon(h.classId, h.sex)}" alt=""></span>`).join('')}</div>` : ''],
    }[e.kind]?.() || ['info', '', esc(e.text || e.kind), ''];
    return `<div class="ev ${r[1]}"><span class="ms ev-ico">${r[0]}</span><div class="ev-body"><div class="ev-text">${r[2]}</div>${r[3]}</div><time>${clock(e.t)}</time></div>`;
  };
  const html = rows.length ? rows.slice(-60).reverse().map(render).join('') : '<p class="muted" style="margin:0">Le fil se remplit dès que le bot agit.</p>';
  const meta = $('#feed-meta');
  if (meta) meta.textContent = rows.length ? `${rows.length} évènement(s)` : '';
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}

// --- Map --------------------------------------------------------------------------------------------------------------
const CW = 53, CH = 27;
function cellCenter(w, c) {
  const line = Math.floor(c / (2 * w - 1)), rem = c % (2 * w - 1);
  return rem < w ? [rem * CW + CW / 2, line * CH + CH / 2] : [(rem - w) * CW + CW, line * CH + CH];
}
const diamond = (x, y) => `M${x},${y - CH / 2}L${x + CW / 2},${y}L${x},${y + CH / 2}L${x - CW / 2},${y}Z`;
async function getMap(id) {
  if (store.maps.has(id)) return store.maps.get(id);
  const p = api(`/api/map/${id}`).catch(() => null);
  store.maps.set(id, p);
  const data = await p;
  store.maps.set(id, data);
  return data;
}
/** Static layer: one path per kind of cell. `fight` uses the fight walkability; `places` highlights placements. */
function cellsLayer(map, {fight = false, places = null} = {}) {
  const kinds = {void: [], wall: [], ground: [], crop: [], io: [], tp: [], special: [], place0: [], place1: []};
  const tps = new Set(map.teleports.map(t => t[0])), special = new Set(map.special);
  const p0 = new Set(places?.[0] || []), p1 = new Set(places?.[1] || []);
  for (let c = 0; c < map.cellCount; c++) {
    const walk = (fight ? map.walkFight : map.walk)[c] === '1', io = map.io[c], [x, y] = cellCenter(map.width, c);
    let kind;
    if (places && p0.has(c)) kind = 'place0';
    else if (places && p1.has(c)) kind = 'place1';
    else if (!fight && tps.has(c)) kind = 'tp';
    else if (!fight && special.has(c)) kind = 'special';
    else if (io === '2') kind = 'io';
    else if (walk && io === '1') kind = 'crop';
    else if (walk) kind = 'ground';
    else if (map.los[c] === '0') kind = 'wall';
    else kind = 'void';
    kinds[kind].push(diamond(x, y));
  }
  return Object.entries(kinds).filter(([, d]) => d.length).map(([k, d]) => `<path class="c c-${k}" d="${d.join('')}"/>`).join('');
}
function token(map, cell, cls, label, title, extra = '') {
  if (cell === null || cell === undefined || cell < 0) return '';
  const [x, y] = cellCenter(map.width, cell);
  return `<g class="${cls}" transform="translate(${x},${y - 6})">${title ? `<title>${esc(title)}</title>` : ''}${extra}${label !== undefined ? `<text y="0">${esc(label)}</text>` : ''}</g>`;
}
const SVG_DEFS = `
<defs>
  <clipPath id="lclip"><circle r="13"/></clipPath>
  <filter id="tok-shadow" x="-30%" y="-30%" width="160%" height="180%">
    <feDropShadow dx="0" dy="2.5" stdDeviation="2.2" flood-color="#000" flood-opacity="0.55"/>
  </filter>
  <filter id="glow-gold" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="3.5" result="blur"/>
    <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <filter id="glow-red" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="3.5" result="blur"/>
    <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <filter id="glow-heal" x="-50%" y="-50%" width="200%" height="200%">
    <feGaussianBlur stdDeviation="3" result="blur"/>
    <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
</defs>
`;

function ensureSvg(host, map, key, layer) {
  if (store.drawn[host.id] === key) {
    const existing = host.querySelector('.over');
    if (existing) return existing;
  }
  host.innerHTML = `<svg viewBox="${-CW / 2} ${-CH} ${map.width * CW + CW} ${map.height * CH + CH * 1.5}" preserveAspectRatio="xMidYMid meet">
    ${SVG_DEFS}
    <g class="cells">${layer}</g>
    <g class="plan"></g>
    <g class="trail"></g>
    <g class="over"></g>
    <g class="fx"></g>
  </svg>`;
  store.drawn[host.id] = key;
  return host.querySelector('.over');
}

// Fight effects (spells cast, life lost or healed), animated at the screen's pace between two state updates.
const fxHosts = new Map();
let fxFrame = 0;
function setFx(host, map, fight) {
  const layer = host?.querySelector('.fx');
  if (!layer || !fight) return;
  fxHosts.set(host.id, {layer, map, fight});
  if (!fxFrame) fxFrame = requestAnimationFrame(drawFx);
}
function drawFx() {
  fxFrame = 0;
  let alive = false;
  for (const [id, h] of fxHosts) {
    if (!h.layer.isConnected) { fxHosts.delete(id); continue; }
    const now = Date.now() - (h.fight.skew || 0);
    let html = '';
    for (const fx of h.fight.fx || []) {
      const age = now - fx.t;
      if (age < 0 || age > 2600) continue;
      alive = true;
      const side = fx.mine ? 'mine' : 'foe';

      if (fx.kind === 'cast' && age < 1400) {
        const [x1, y1] = cellCenter(h.map.width, fx.from), [x2, y2] = cellCenter(h.map.width, fx.to);
        const k = Math.min(1, age / 240);
        const o = Math.max(0, 1 - age / 1400);
        const curX = x1 + (x2 - x1) * k;
        const curY = y1 + (y2 - y1) * k - 6;

        // Beam with dynamic glowing core line
        html += `<line class="fx-cast ${side}" x1="${x1}" y1="${y1 - 6}" x2="${curX.toFixed(1)}" y2="${curY.toFixed(1)}" opacity="${o.toFixed(2)}"/>`;
        html += `<line class="fx-cast-core ${side}" x1="${x1}" y1="${y1 - 6}" x2="${curX.toFixed(1)}" y2="${curY.toFixed(1)}" opacity="${(o * 0.9).toFixed(2)}"/>`;

        // Glowing projectile head traveling towards target
        if (k < 1) {
          html += `<circle class="fx-orb ${side}" cx="${curX.toFixed(1)}" cy="${curY.toFixed(1)}" r="5" opacity="${o.toFixed(2)}"/>`;
          html += `<circle class="fx-orb-core" cx="${curX.toFixed(1)}" cy="${curY.toFixed(1)}" r="2.5" fill="#fff" opacity="${o.toFixed(2)}"/>`;
        }

        // Impact shockwaves & particle sparks when hit connects
        const hitAge = age - 240;
        if (hitAge >= 0 && hitAge < 850) {
          const hitO = Math.max(0, 1 - hitAge / 850);
          const r1 = 8 + hitAge * 0.055;
          const r2 = 12 + hitAge * 0.085;
          html += `<circle class="fx-hit ${side}" cx="${x2}" cy="${y2 - 6}" r="${r1.toFixed(1)}" opacity="${hitO.toFixed(2)}"/>`;
          html += `<circle class="fx-hit ring2 ${side}" cx="${x2}" cy="${y2 - 6}" r="${r2.toFixed(1)}" opacity="${(hitO * 0.6).toFixed(2)}"/>`;
          const dist = hitAge * 0.045;
          html += `<circle class="fx-spark ${side}" cx="${(x2 - dist).toFixed(1)}" cy="${(y2 - 6 - dist * 0.8).toFixed(1)}" r="2" opacity="${hitO.toFixed(2)}"/>`;
          html += `<circle class="fx-spark ${side}" cx="${(x2 + dist).toFixed(1)}" cy="${(y2 - 6 - dist * 0.8).toFixed(1)}" r="2" opacity="${hitO.toFixed(2)}"/>`;
          html += `<circle class="fx-spark ${side}" cx="${(x2 - dist * 0.7).toFixed(1)}" cy="${(y2 - 6 + dist * 0.6).toFixed(1)}" r="1.8" opacity="${hitO.toFixed(2)}"/>`;
          html += `<circle class="fx-spark ${side}" cx="${(x2 + dist * 0.7).toFixed(1)}" cy="${(y2 - 6 + dist * 0.6).toFixed(1)}" r="1.8" opacity="${hitO.toFixed(2)}"/>`;
        }

        // Spell name floating badge above the caster
        if (fx.spell && age < 1250) {
          const spellO = Math.max(0, 1 - age / 1250);
          const floatUp = Math.min(22, age / 40);
          const textY = y1 - 42 - floatUp;
          const sw = Math.max(76, fx.spell.length * 6.8 + 18);
          html += `<g class="fx-spell-tag ${side}" transform="translate(${x1},${textY.toFixed(1)})" opacity="${spellO.toFixed(2)}">
            <rect class="fx-spell-bg ${side}" x="${(-sw / 2).toFixed(1)}" y="-10" width="${sw.toFixed(1)}" height="20" rx="10"/>
            <text class="fx-spell ${side}" y="0">${esc(fx.spell)}</text>
          </g>`;
        }
      } else if (fx.kind === 'death' && age < 1900) {
        const [x, y] = cellCenter(h.map.width, fx.cell);
        const dO = Math.max(0, 1 - age / 1900);
        const floatY = (y - 4 - age / 32).toFixed(1);
        const scale = (1 + age / 1000).toFixed(2);
        html += `<g class="fx-death-wrap" transform="translate(${x},${floatY}) scale(${scale})" opacity="${dO.toFixed(2)}">
          <circle r="14" fill="rgba(226, 85, 79, 0.28)" filter="url(#glow-red)"/>
          <text class="fx-death" y="2">☠</text>
        </g>`;
      } else if (fx.kind === 'life') {
        const [x, y] = cellCenter(h.map.width, fx.cell);
        const lane = (h.fight.fx || []).filter(o2 => o2.kind === 'life' && o2.cell === fx.cell && o2.t < fx.t && fx.t - o2.t < 900).length;
        const isNeg = fx.value < 0;
        const popScale = age < 140 ? (0.6 + (age / 140) * 0.75) : age < 280 ? (1.35 - ((age - 140) / 140) * 0.35) : 1.0;
        const floatUp = Math.pow(Math.min(1, age / 2300), 0.72) * 42;
        const curY = (y - 20 - lane * 16 - floatUp).toFixed(1);
        const curX = (x + (lane % 2 ? 18 : -18) * Math.min(2, lane)).toFixed(1);
        const op = Math.max(0, 1 - Math.pow(age / 2400, 2)).toFixed(2);
        const symbol = isNeg ? '' : '+';
        const icon = isNeg ? (Math.abs(fx.value) > 80 ? '💥 ' : '') : '💚 ';
        html += `<g class="fx-num-wrap" transform="translate(${curX},${curY}) scale(${popScale.toFixed(2)})" opacity="${op}">
          <text class="fx-life-shadow" y="0">${icon}${symbol}${fx.value}</text>
          <text class="fx-life ${isNeg ? 'neg' : 'pos'}" y="0">${icon}${symbol}${fx.value}</text>
        </g>`;
      }
    }
    h.layer.innerHTML = html;
  }
  if (alive) fxFrame = requestAnimationFrame(drawFx);
}

async function updateMap(b) {
  const s = b.state;
  const host = $('#map-svg');
  if (!host) return;
  const worldEl = $('#world'), worldHint = $('#world-hint');
  if (!s?.map) {
    host.innerHTML = `<p class="muted" style="padding:30px;text-align:center">${b.meta.running ? 'En attente de la carte…' : 'Bot arrêté.'}</p>`;
    const gr = $('#groups');
    if (gr) gr.innerHTML = `<p class="muted" style="margin:0">${b.meta.running ? 'En attente de la carte…' : 'Aucun groupe (bot arrêté).'}</p>`;
    const rt = $('#route');
    if (rt) rt.innerHTML = `<p class="muted" style="padding:18px 10px;text-align:center;margin:0">${b.meta.running ? 'En attente de position…' : 'Lance le bot pour afficher sa position.'}</p>`;
    if (worldEl) worldEl.hidden = true;
    if (worldHint) worldHint.hidden = true;
    store.drawn = {};
    return;
  }
  if (worldEl) worldEl.hidden = false;
  if (worldHint) worldHint.hidden = false;
  const inFight = !!s.fight;
  $('#map-title').textContent = `[${s.map.x},${s.map.y}]`;
  $('#map-sub').textContent = `carte ${s.map.id}${inFight ? ' · combat en cours' : ` · ${s.groups.length} groupe(s)`}`;
  const legend = $('#map-legend');
  if (legend) {
    const mode = inFight ? 'fight' : 'roam';
    if (legend.dataset.mode !== mode) {
      legend.dataset.mode = mode;
      legend.innerHTML = inFight
        ? '<span><i style="background:var(--team0)"></i>mon équipe</span><span><i style="background:var(--team1)"></i>ennemis</span><span><i style="background:transparent;border:2px dashed var(--text)"></i>tour actif</span><span><i style="background:var(--obstacle)"></i>obstacle</span>'
        : '<span><i style="background:var(--gold)"></i>le bot</span><span><i style="background:var(--bad)"></i>groupe attaquable</span><span><i style="background:#77706a"></i>groupe ignoré</span><span><i style="background:rgba(230,176,74,.55)"></i>changement de carte</span><span><i style="background:#5a4026"></i>objet (arbre, minerai…)</span><span><i style="background:var(--obstacle)"></i>obstacle</span>';
    }
  }
  updateGroups(s);
  updateRoute(s);
  if (!host.querySelector('svg')) {
    host.innerHTML = '<p class="muted" style="padding:30px;text-align:center">Chargement de la carte…</p>';
  }
  const map = await getMap(s.map.id);
  const curHost = $('#map-svg');
  if (!map || current() !== b || !curHost) return;
  const over = ensureSvg(curHost, map, `${map.id}:${inFight ? 'f' : 'r'}`, cellsLayer(map, {fight: inFight}));
  let html = '';
  if (inFight) html = fightTokens(map, s.fight);
  else {
    if (s.walking?.length > 1) html += `<polyline class="path" points="${s.walking.map(c => cellCenter(map.width, c).map(v => v.toFixed(1)).join(',')).join(' ')}"/>`;
    for (const g of s.groups) html += token(map, g.cell, `group${g.attackable ? '' : ' off'}`, g.monsters.length, `${g.names.map((n, i) => `${n} ${g.levels[i]}`).join(', ')} (niveau total ${g.total})`, '<circle r="11"/>');
    html += token(map, s.cell, 'me', undefined, nameOf(b), '<circle class="halo" r="11"/><circle class="core" r="9"/>');
  }
  over.innerHTML = html;
  if (inFight) setFx(curHost, map, s.fight);
}

function updateGroups(s) {
  const el = $('#groups');
  if (!el) return;
  $('#groups-meta').textContent = s.range ? `chasse niv. ${s.range.minLevel}–${s.range.maxLevel}` : '';
  if (!s.groups.length) { el.innerHTML = '<p class="muted" style="margin:0">Aucun groupe de monstres sur cette carte.</p>'; return; }
  const groups = [...s.groups].sort((a, b) => (b.attackable - a.attackable) || (a.total - b.total));
  el.innerHTML = groups.map(g => `<div class="group-row" title="${esc(g.names.map((n, i) => `${n} ${g.levels[i]}`).join(', '))}">
      <div class="mobs">${g.monsters.slice(0, 3).map(m => (monsterImg(m) ? `<img src="${monsterImg(m)}" alt="" loading="lazy">` : '')).join('')}${g.monsters.length > 3 ? `<b>+${g.monsters.length - 3}</b>` : ''}</div>
      <span class="pill ${g.attackable ? 'st-chasse' : 'st-arrete'}">${g.attackable ? 'à sa mesure' : 'ignoré'}</span>
      <div class="names">${esc(g.names.map((n, i) => `${n} ${g.levels[i]}`).join(', '))}</div>
      <div class="ginfo">niveau total ${g.total}${g.verdict ? ` · ${esc(g.verdict)}` : ''}</div>
    </div>`).join('');
}

async function updateRoute(s) {
  const el = $('#route');
  if (!el) return;
  const route = s.route || [];
  $('#route-meta').textContent = route.length ? `${route.length} changement(s) de carte` : '';
  const hopChip = (m, isLast) => `<span class="${isLast ? 'target' : ''}">${m.x !== undefined ? `[${m.x},${m.y}]` : m.id}</span>`;
  let routeHtml = '';
  if (route.length) {
    if (route.length > 12 && !store.routeExpanded) {
      const head = route.slice(0, 5).map(m => hopChip(m, false)).join('');
      const tail = route.slice(-4).map((m, i, a) => hopChip(m, i === a.length - 1)).join('');
      const hiddenCount = route.length - 9;
      routeHtml = `${head}<button type="button" class="route-more" data-route-toggle aria-expanded="false">… +${hiddenCount} étapes</button>${tail}`;
    } else {
      routeHtml = route.map((m, i) => hopChip(m, i === route.length - 1)).join('')
        + (route.length > 12 ? '<button type="button" class="route-more" data-route-toggle aria-expanded="true">Réduire</button>' : '');
    }
    if (s.target && !s.goal) {
      routeHtml += `<p class="hint" style="width:100%">Chasse visée : ${esc(s.target.names.join(', '))}${s.target.level ? ` (niveau ~${s.target.level})` : ''}</p>`;
    }
  } else {
    routeHtml = `<p class="muted" style="margin:0">${s.goal ? 'Calcul du trajet…' : 'Il chasse sur cette carte.'}</p>`;
  }
  el.innerHTML = routeHtml;
  const svg = $('#world');
  if (!svg || !s.map) return;
  const key = `${s.map.id}`;
  let data = store.around.get(key);
  if (!data) {
    data = await api(`/api/around/${s.map.id}?hops=12`).catch(() => null);
    if (!data) return;
    store.around.set(key, data);
    if (store.around.size > 40) store.around.delete(store.around.keys().next().value);
  }
  if (!$('#world') || current()?.state?.map?.id !== s.map.id) return;
  const xs = data.maps.map(m => m.x), ys = data.maps.map(m => m.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys), S = 14;
  const routeIds = new Set(route.map(m => m.id)), target = route.length ? route[route.length - 1].id : null;
  svg.setAttribute('viewBox', `-2 -2 ${(maxX - minX + 1) * S + 4} ${(maxY - minY + 1) * S + 4}`);
  svg.innerHTML = data.maps.map(m => {
    const cls = [m.mobs ? 'mobs' : 'plain', routeIds.has(m.id) ? 'route' : '', m.id === s.map.id ? 'here' : '', m.id === target ? 'target' : ''].join(' ');
    return `<rect class="${cls}" x="${(m.x - minX) * S}" y="${(m.y - minY) * S}" width="${S - 2}" height="${S - 2}" rx="2" data-map="${m.id}"><title>[${m.x},${m.y}] carte ${m.id}${m.mobs ? ' · monstres' : ''}</title></rect>`;
  }).join('');
}
document.addEventListener('click', e => {
  const rect = e.target.closest?.('#world rect');
  if (!rect) return;
  const m = rect.dataset.map, t = rect.querySelector('title')?.textContent.split(' ')[0];
  if (confirm(`Envoyer le bot en ${t} (carte ${m}) ?`)) sendGoto(m);
});

// --- World map ("Monde") ------------------------------------------------------------------------------------------------
// The "Carte du monde" window of the game client (MapExplorer + MapNavigator of loader.swf, style BrownMap), rebuilt
// from the client's own images and data (tools/worldmap-gen.py → /api/worldmap, /img/worldmap): map x,y is the
// rectangle [40x, 40x+40] × [23y, 23y+23] at zoom 100 (zoom 10 to 100, ±5 a step), background clips of 15 × 15 maps,
// the sub-area under the mouse tinted #ffff99 at 20 %, the coordinates in a tooltip, hints by category, the grid, the
// player's map in red at 50 %, the 8 arrows of the border. A sub-area picked there becomes the bot's farming zone.
const WM = {cw: 40, ch: 23, chunkW: 600, chunkH: 345, dirs: {NW: [-1, -1], N: [0, -1], NE: [1, -1], W: [-1, 0], E: [1, 0], SW: [-1, 1], S: [0, 1], SE: [1, 1]}};
const WM_LENS = '<path d="M10.95 11.05Q9.75 11.85 8.15 11.85 6.1 11.9 4.65 10.45 3.2 9 3.2 6.9 3.2 4.8 4.65 3.35 6.1 1.9 8.2 1.9 10.3 1.9 11.75 3.35 13.2 4.8 13.15 6.85 13.2 8.4 12.35 9.65L11.7 10.4Z" fill="#fff" fill-opacity=".5"/><path d="M10.95 11.05L11.7 10.4 12.35 9.65 16.65 13.95 15.25 15.35Z" fill="#fff"/><path d="M12.35 9.65Q13.2 8.4 13.15 6.85 13.2 4.8 11.75 3.35 10.3 1.9 8.2 1.9 6.1 1.9 4.65 3.35 3.2 4.8 3.2 6.9 3.2 9 4.65 10.45 6.1 11.9 8.15 11.85 9.75 11.85 10.95 11.05L11.7 10.4 12.35 9.65 16.65 13.95 15.25 15.35 10.95 11.05" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"/>';
// the icons of the window's buttons (ZoomPlus, ZoomMinous, Move, Flag, Center), white on the orange buttons
const WM_ICONS = {
  move: ['0.6 1.05 14.95 14.95', '<path d="M11.05 4.05L5.05 4.05 8.05 1.05ZM11.15 13L8.15 16 5.15 13ZM12.55 11.45L12.55 5.45 15.55 8.45ZM3.6 11.55L0.6 8.55 3.6 5.55Z" fill="#fff"/>'],
  'zoom+': ['2.7 1.4 14.45 16.6', WM_LENS + '<path d="M7 15L9 15 9 16 7 16 7 18 6 18 6 16 4 16 4 15 6 15 6 13 7 13Z" fill="#fff"/>'],
  'zoom-': ['2.7 1.4 14.45 16.6', WM_LENS + '<path d="M4 16L4 15 9 15 9 16Z" fill="#fff"/>'],
  select: ['5.15 2.25 9.85 15', '<path d="M6.2 8.15L6.5 2.75 14.5 5.95Z" fill="#fff" fill-opacity=".5"/><path d="M6.2 8.15L5.65 16.75M6.2 8.15L6.5 2.75 14.5 5.95Z" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round"/>'],
  center: ['0.6 1.05 14.95 14.95', '<path d="M11.05 1.05L8.05 4.05 5.05 1.05ZM11.15 16L5.15 16 8.15 13ZM15.55 11.45L12.55 8.45 15.55 5.45ZM0.6 11.55L0.6 5.55 3.6 8.55Z" fill="#fff"/>'],
};
const wmIcon = k => `<svg viewBox="${WM_ICONS[k][0]}" width="14" height="14" aria-hidden="true">${WM_ICONS[k][1]}</svg>`;
const WM_TOOLS = [['move', 'Déplacer la carte'], ['zoom+', 'Zoomer (touche la carte)'], ['zoom-', 'Dézoomer (touche la carte)'], ['select', 'Poser un drapeau'], ['center', 'Centrer sur le bot']];
const wmView = (() => {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('dbot-wm') || '{}'); } catch {}
  return {sua: null, zoom: Math.min(100, Math.max(10, Number(saved.zoom) || 50)), cx: null, cy: null, mode: 'move', filters: saved.filters || null, hover: null, pick: null, flag: null, tiles: new Map()};
})();
const wmSave = () => { try { localStorage.setItem('dbot-wm', JSON.stringify({zoom: wmView.zoom, filters: wmView.filters})); } catch {} };
/** The window "Carte du monde" (the toolbar of the client, then the navigator) and the farming zone panels. */
function renderWorld(el) {
  const key = current()?.meta.key || null;
  if (wmView.bot !== key) { wmView.bot = key; wmView.cx = null; wmView.pick = null; wmView.sua = null; } // another bot: on its own map
  el.innerHTML = `<div class="tab grid-2 world-tab">
    <div class="panel wm-box" id="wm-box">
      <div class="wm-window">
        <div class="wm-bar">
          <div class="wm-tools">${WM_TOOLS.map(([k, t]) => `<button type="button" class="wm-btn" data-wm="${k}" title="${t}" aria-label="${t}">${wmIcon(k)}</button>`).join('')}</div>
          <label class="wm-zoom"><span>Zoom</span><input type="range" id="wm-zoom" min="10" max="100" step="5" value="${wmView.zoom}"></label>
          <div class="wm-labels"><b id="wm-area"></b><span id="wm-subarea"></span></div>
          <div class="wm-filters"><span>Filtres</span><div class="wm-checks" id="wm-checks"></div></div>
          <div class="wm-extra">
            <select id="wm-sua" title="Carte affichée" aria-label="Carte affichée"></select>
            <button type="button" class="wm-btn" data-action="toggle-fullscreen" id="wm-fs-btn" title="Plein écran (F)" aria-label="Plein écran"><span class="ms">fullscreen</span></button>
          </div>
        </div>
        <div class="wm-nav" id="wm-nav">
          ${Object.keys(WM.dirs).map(d => `<button type="button" class="wm-dir d-${d}" data-dir="${d}" tabindex="-1" aria-label="Décaler la carte (${d})"><i class="wm-tri"></i></button>`).join('')}
          <div class="wm-view" id="wm-view">
            <div class="wm-layer" id="wm-layer">
              <div class="wm-tiles" id="wm-tiles"></div>
              <svg class="wm-svg" id="wm-svg" width="1" height="1" overflow="visible"><g id="wm-grid"></g><g id="wm-zone"></g><g id="wm-hover"></g><g id="wm-pick"></g><g id="wm-route"></g><g id="wm-bot"></g></svg>
              <div class="wm-hints" id="wm-hints"></div>
              <div class="wm-marks" id="wm-marks"></div>
            </div>
            <div class="wm-tip" id="wm-tip" hidden></div>
            <div class="wm-loading" id="wm-loading">Chargement de la carte du monde…</div>
          </div>
        </div>
      </div>
      <div class="legend"><span><i style="background:rgba(255,0,0,.5)"></i>le bot</span><span><i style="background:rgba(46,158,68,.45)"></i>zone de farm</span><span><i style="background:transparent;border:2px solid #ff6600"></i>sous-zone choisie</span><span>glisser : déplacer · molette ou pincer : zoom</span></div>
    </div>
    <div class="tab">
      <div class="panel card"><h3>Zone de farm <span class="muted" id="wmz-meta"></span></h3><div id="wmz"></div></div>
      <div class="panel card"><h3 id="wmp-title">Sous-zone</h3><div id="wmp"><p class="muted" style="margin:0">Touche une sous-zone sur la carte : « Farmer ici » y envoie le bot, qui y reste pour combattre ce qui y vit.</p></div></div>
    </div>
  </div>`;
  wireWorld();
  loadWorldmap();
  updateFullscreenBtn();
}
const wmName = id => { const n = store.wm?.subareas?.[id]?.n; return n ? n.replace(/^\/\//, '') : `sous-zone ${id}`; };
const wmArea = sa => store.wm?.areas?.[store.wm?.subareas?.[sa]?.a];
const wmSuaOf = sa => wmArea(sa)?.sua;
/** Sub-areas at x,y in the superarea shown: the client's choice first. */
const wmCell = (x, y, sua = wmView.sua) => store.wm?.cells?.[`${sua}_${x}_${y}`] || [];

let wmLoading = null;
async function loadWorldmap() {
  if (!store.wm) {
    wmLoading ||= api('/api/worldmap').then(d => { store.wm = d; return d; }).finally(() => { wmLoading = null; });
    try { await wmLoading; } catch (x) { const l = $('#wm-loading'); if (l) l.textContent = `Carte du monde indisponible : ${x.message}`; return; }
  }
  if (!$('#wm-view')) return;
  $('#wm-loading')?.remove();
  wmView.filters ||= {grid: true, 1: true, 2: true, 3: false, 4: true, 5: true, 6: true};
  const s = current()?.state;
  const botSua = s?.map ? wmSuaOf(s.map.subArea) : undefined;
  if (wmView.sua === null || !store.wm.chunks[wmView.sua]) wmView.sua = botSua ?? Number(Object.keys(store.wm.chunks)[0] ?? 0);
  const sel = $('#wm-sua');
  sel.innerHTML = Object.entries(store.wm.superareas).filter(([id]) => store.wm.chunks[id]).map(([id, n]) => `<option value="${id}" ${Number(id) === wmView.sua ? 'selected' : ''}>${esc(n)}</option>`).join('');
  $('#wm-checks').innerHTML = [['grid', 'Grille', store.wm.colors.hint.Yellow], ...Object.entries(store.wm.hintCategories).map(([id, c]) => [id, c.n, store.wm.colors.hint[c.c] || '#ccc'])]
    .map(([id, n, color]) => `<button type="button" class="wm-check${wmView.filters[id] ? ' on' : ''}" data-filter="${id}" title="${esc(n)}" style="--c:${color}"></button>`).join('');
  if (wmView.cx === null) wmCenterOnBot(true);
  wmBuild();
  updateWorld(current());
}

/** Background clips and hints of the superarea shown (the clips load when they come into view). */
function wmBuild() {
  const tiles = $('#wm-tiles'), hints = $('#wm-hints');
  if (!tiles || !store.wm) return;
  const sua = wmView.sua;
  tiles.innerHTML = (store.wm.chunks[sua] || []).map(([i, j]) => `<img class="wm-tile" alt="" draggable="false" data-src="../img/worldmap/${sua}/${i}_${j}.webp" data-i="${i}" data-j="${j}" style="left:${i * WM.chunkW}px;top:${j * WM.chunkH}px">`).join('');
  hints.innerHTML = store.wm.hints.filter(h => h.sua === sua && wmView.filters[h.c]).map(h => {
    const ic = store.wm.icons[h.g];
    if (!ic) return '';
    return `<img class="wm-hint" alt="" draggable="false" src="../img/worldmap/hints/${h.g}.webp" title="${esc(`${h.x},${h.y} (${h.n})`)}" style="left:${WM.cw * (h.x + 0.5) + ic[0]}px;top:${WM.ch * (h.y + 0.5) + ic[1]}px;width:${ic[2]}px;height:${ic[3]}px">`;
  }).join('');
  store.drawn.wmMarks = store.drawn.wmZone = null;
  wmRender();
}

function wmGeom() {
  const view = $('#wm-view');
  const W = view?.clientWidth || 0, H = view?.clientHeight || 0, s = wmView.zoom / 100;
  return {view, W, H, s, tx: W / 2 - wmView.cx * WM.cw * s, ty: H / 2 - wmView.cy * WM.ch * s};
}
/** Position, visible clips, grid and the line widths that do not scale with the zoom. */
function wmRender() {
  const g = wmGeom();
  if (!g.W || wmView.cx === null) return;
  $('#wm-layer').style.transform = `translate(${g.tx.toFixed(1)}px, ${g.ty.toFixed(1)}px) scale(${g.s})`;
  const x0 = -g.tx / g.s, x1 = (g.W - g.tx) / g.s, y0 = -g.ty / g.s, y1 = (g.H - g.ty) / g.s;
  for (const img of $('#wm-tiles').children) {
    if (img.src || !img.dataset.src) continue;
    const l = img.dataset.i * WM.chunkW, t = img.dataset.j * WM.chunkH;
    if (l < x1 + WM.chunkW && l + WM.chunkW > x0 - WM.chunkW && t < y1 + WM.chunkH && t + WM.chunkH > y0 - WM.chunkH) img.src = img.dataset.src;
  }
  // the grid of the client: one line on each border of a map, over the background, under the rest
  const grid = $('#wm-grid');
  if (wmView.filters?.grid) {
    const w = 1 / g.s, xa = Math.floor(x0 / WM.cw), xb = Math.ceil(x1 / WM.cw), ya = Math.floor(y0 / WM.ch), yb = Math.ceil(y1 / WM.ch);
    let d = '';
    for (let k = xa; k <= xb; k++) d += `M${k * WM.cw} ${y0.toFixed(0)}V${y1.toFixed(0)}`;
    for (let k = ya; k <= yb; k++) d += `M${x0.toFixed(0)} ${k * WM.ch}H${x1.toFixed(0)}`;
    grid.innerHTML = `<path d="${d}" stroke="${store.wm.colors.grid}" stroke-width="${w}" fill="none" shape-rendering="crispEdges"/>`;
  } else grid.innerHTML = '';
  $('#wm-svg').style.setProperty('--w', String(1 / g.s));
  $('#wm-zoom').value = wmView.zoom;
}

function wmSetZoom(zoom, at) {
  zoom = Math.min(100, Math.max(10, Math.round(zoom / 5) * 5));
  if (zoom === wmView.zoom) return;
  if (at) { // keep the point under the finger / mouse where it is
    const g = wmGeom(), px = (at.x - g.tx) / (WM.cw * g.s), py = (at.y - g.ty) / (WM.ch * g.s), s2 = zoom / 100;
    wmView.cx = px - (at.x - g.W / 2) / (WM.cw * s2);
    wmView.cy = py - (at.y - g.H / 2) / (WM.ch * s2);
  }
  wmView.zoom = zoom;
  wmSave();
  wmRender();
}
function wmCenter(x, y) { wmView.cx = x + 0.5; wmView.cy = y + 0.5; wmRender(); }
function wmCenterOnBot(quiet) {
  const s = current()?.state;
  if (s?.map && store.wm) {
    const sua = wmSuaOf(s.map.subArea);
    if (sua !== undefined && sua !== wmView.sua && store.wm.chunks[sua]) { wmView.sua = sua; const sel = $('#wm-sua'); if (sel) sel.value = sua; wmBuild(); }
    return wmCenter(s.map.x, s.map.y);
  }
  if (!quiet) toast('Position du bot inconnue pour l\'instant.', true);
  if (wmView.cx === null) { // middle of the map shown
    const ch = store.wm?.chunks[wmView.sua] || [[0, 0]];
    wmView.cx = (Math.min(...ch.map(c => c[0])) + Math.max(...ch.map(c => c[0])) + 1) / 2 * 15;
    wmView.cy = (Math.min(...ch.map(c => c[1])) + Math.max(...ch.map(c => c[1])) + 1) / 2 * 15;
    wmRender();
  }
}
/** Map coordinates under a point of the view. */
function wmAt(px, py) {
  const g = wmGeom();
  return {x: Math.floor((px - g.tx) / (WM.cw * g.s)), y: Math.floor((py - g.ty) / (WM.ch * g.s))};
}
const wmOutline = (sa, cls, style = '') => { const p = store.wm?.subareas?.[sa]?.p; return p ? `<path class="${cls}" d="${p}" fill-rule="evenodd"${style}/>` : ''; };

/** Mouse over the map: the sub-area tinted, its area and name in the labels of the window, the coordinates. */
function wmHover(p) {
  const tip = $('#wm-tip');
  if (!p) {
    wmView.hover = null;
    $('#wm-hover').innerHTML = '';
    $('#wm-area').textContent = $('#wm-subarea').textContent = '';
    if (tip) tip.hidden = true;
    return;
  }
  const {x, y} = wmAt(p.x, p.y);
  if (wmView.hover && wmView.hover.x === x && wmView.hover.y === y) return;
  const sa = wmCell(x, y)[0];
  wmView.hover = {x, y, sa};
  const g = wmGeom();
  tip.textContent = `${x}, ${y}`;
  tip.style.left = `${g.tx + (x + 0.5) * WM.cw * g.s}px`;
  tip.style.top = `${g.ty + y * WM.ch * g.s - 6}px`;
  tip.hidden = false;
  if (sa === undefined) { $('#wm-hover').innerHTML = ''; $('#wm-area').textContent = $('#wm-subarea').textContent = ''; return; }
  const name = store.wm.subareas[sa]?.n || '';
  $('#wm-area').textContent = `Zone : ${wmArea(sa)?.n || '?'}`;
  $('#wm-subarea').textContent = name.startsWith('//') ? '' : name; // "//…": a name the client does not show
  $('#wm-hover').innerHTML = wmOutline(sa, 'wm-over', ` fill="${store.wm.colors.subarea}"`);
}

function wmPick(x, y, sa) {
  const list = wmCell(x, y);
  wmView.pick = {x, y, sa: sa ?? list[0], list, sua: wmView.sua};
  $('#wm-pick').innerHTML = wmView.pick.sa !== undefined ? wmOutline(wmView.pick.sa, 'wm-picked') : '';
  wmPickPanel(current());
}

function wireWorld() {
  const view = $('#wm-view'), nav = $('#wm-nav');
  const pointers = new Map();
  let drag = null;
  const local = e => { const r = view.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; };
  view.addEventListener('pointerdown', e => {
    if (e.button > 0 || !store.wm) return;
    view.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; drag = {pinch: Math.hypot(a.x - b.x, a.y - b.y), zoom: wmView.zoom, moved: true}; return; }
    drag = {start: local(e), cx: wmView.cx, cy: wmView.cy, moved: false};
  });
  view.addEventListener('pointermove', e => {
    const p = local(e);
    if (!drag) { if (e.pointerType === 'mouse') wmHover(p); return; }
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (drag.pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      wmSetZoom(drag.zoom * Math.hypot(a.x - b.x, a.y - b.y) / drag.pinch, {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2});
      return;
    }
    if (drag.pinch) return;
    const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (wmView.mode !== 'move' && !drag.moved && e.pointerType === 'mouse') return; // the other tools act on a click
    drag.moved = true;
    view.classList.add('dragging');
    const s = wmView.zoom / 100;
    wmView.cx = drag.cx - dx / (WM.cw * s);
    wmView.cy = drag.cy - dy / (WM.ch * s);
    wmRender();
    wmHover(null);
  });
  const end = e => {
    pointers.delete(e.pointerId);
    if (!drag) return;
    const was = drag;
    if (pointers.size) { if (was.pinch) drag = {start: [...pointers.values()][0], cx: wmView.cx, cy: wmView.cy, moved: true}; return; }
    drag = null;
    view.classList.remove('dragging');
    if (was.moved || e.type === 'pointercancel') return;
    const p = local(e), {x, y} = wmAt(p.x, p.y);
    if (wmView.mode === 'zoom+' || wmView.mode === 'zoom-') return wmSetZoom(wmView.zoom + (wmView.mode === 'zoom+' ? 5 : -5), p);
    if (wmView.mode === 'select') { wmView.flag = {x, y, sua: wmView.sua}; store.drawn.wmMarks = null; updateWorld(current()); }
    wmPick(x, y);
    if (e.pointerType !== 'mouse') { wmView.hover = null; wmHover(p); }
  };
  view.addEventListener('pointerup', end);
  view.addEventListener('pointercancel', end);
  view.addEventListener('pointerleave', e => { if (!drag && e.pointerType === 'mouse') wmHover(null); });
  view.addEventListener('wheel', e => { e.preventDefault(); wmSetZoom(wmView.zoom + (e.deltaY < 0 ? 5 : -5), local(e)); }, {passive: false});
  // the border of the navigator: 8 zones that move the map by one map, their arrow turns orange
  nav.addEventListener('click', e => {
    const d = e.target.closest('[data-dir]')?.dataset.dir;
    if (!d || wmView.cx === null) return;
    wmView.cx += WM.dirs[d][0]; wmView.cy += WM.dirs[d][1];
    wmRender();
  });
  $('#wm-box').addEventListener('click', e => {
    const tool = e.target.closest('[data-wm]')?.dataset.wm;
    if (tool === 'center') return wmCenterOnBot();
    if (tool) {
      wmView.mode = tool;
      $('#wm-box').querySelectorAll('[data-wm]').forEach(b => b.classList.toggle('on', b.dataset.wm === tool));
      view.dataset.mode = tool;
      return;
    }
    const f = e.target.closest('[data-filter]')?.dataset.filter;
    if (f) {
      wmView.filters[f] = !wmView.filters[f];
      e.target.closest('[data-filter]').classList.toggle('on', wmView.filters[f]);
      wmSave();
      if (f === 'grid') wmRender(); else wmBuild();
    }
  });
  $('#wm-zoom').addEventListener('input', e => wmSetZoom(Number(e.target.value)));
  $('#wm-sua').addEventListener('change', e => {
    wmView.sua = Number(e.target.value);
    wmView.cx = null; wmView.pick = null; $('#wm-pick').innerHTML = '';
    wmBuild();
    const s = current()?.state;
    if (s?.map && wmSuaOf(s.map.subArea) === wmView.sua) wmCenter(s.map.x, s.map.y); else { wmView.cx = null; wmCenterOnBot(true); }
    wmPickPanel(current());
  });
  $('#wmp').addEventListener('click', e => wmPanelAction(e));
  $('#wmz').addEventListener('click', e => wmPanelAction(e));
  view.dataset.mode = wmView.mode;
  $('#wm-box').querySelectorAll('[data-wm]').forEach(b => b.classList.toggle('on', b.dataset.wm === wmView.mode));
  new ResizeObserver(() => wmRender()).observe(view);
}

/** Bot, route, destination, flag and farming zone over the map (redrawn when they change). */
function updateWorld(b) {
  if (!$('#wm-view') || !store.wm || !b) return;
  const s = b.state || {}, o = s.options || {}, sua = wmView.sua;
  const zone = o.zoneSubAreas || [];
  const zoneKey = `${sua}|${zone.join(',')}`;
  if (store.drawn.wmZone !== zoneKey) {
    store.drawn.wmZone = zoneKey;
    const set = new Set(zone), rects = [];
    if (set.size) for (const [key, list] of Object.entries(store.wm.cells)) {
      const [ks, x, y] = key.split('_').map(Number);
      if (ks === sua && list.some(id => set.has(id))) rects.push(`<rect x="${x * WM.cw}" y="${y * WM.ch}" width="${WM.cw}" height="${WM.ch}"/>`);
    }
    $('#wm-zone').innerHTML = rects.length ? `<g class="wm-zone-cells">${rects.join('')}</g>${zone.map(id => wmOutline(id, 'wm-zone-line')).join('')}` : '';
  }
  const here = s.map && wmSuaOf(s.map.subArea) === sua ? s.map : null;
  const route = (s.route || []).filter(m => m.x !== undefined);
  const flag = wmView.flag?.sua === sua ? wmView.flag : null;
  const marksKey = JSON.stringify([sua, here && [here.x, here.y], route.map(m => [m.x, m.y]), flag && [flag.x, flag.y]]);
  if (store.drawn.wmMarks !== marksKey) {
    store.drawn.wmMarks = marksKey;
    const c = m => `${(m.x + 0.5) * WM.cw},${(m.y + 0.5) * WM.ch}`;
    $('#wm-route').innerHTML = here && route.length ? `<polyline class="wm-route" points="${[here, ...route].map(c).join(' ')}"/>${route.map(m => `<circle class="wm-step" cx="${(m.x + 0.5) * WM.cw}" cy="${(m.y + 0.5) * WM.ch}" r="3"/>`).join('')}` : '';
    // UI_MapExplorerSelectRectangle: the player's map, red at 50 %
    $('#wm-bot').innerHTML = here ? `<rect class="wm-here" x="${here.x * WM.cw}" y="${here.y * WM.ch}" width="${WM.cw}" height="${WM.ch}" fill="${store.wm.colors.here}" fill-opacity=".5"><title>${esc(`${nameOf(b)} [${here.x},${here.y}]`)}</title></rect>` : '';
    const f = store.wm.flag, flagImg = (m, color, title) => f ? `<img class="wm-flag" alt="" draggable="false" src="../img/worldmap/ui/flag-${color}.webp" title="${esc(title)}" style="left:${(m.x + 0.5) * WM.cw + f[0]}px;top:${(m.y + 0.5) * WM.ch + f[1]}px;width:${f[2]}px;height:${f[3]}px">` : '';
    const dest = route[route.length - 1];
    $('#wm-marks').innerHTML = (dest ? flagImg(dest, 'red', `Destination du bot [${dest.x},${dest.y}]`) : '') + (flag ? flagImg(flag, 'blue', `Drapeau [${flag.x},${flag.y}]`) : '');
  }
  wmZonePanel(b);
  if (wmView.pick) wmPickPanel(b);
}

/** Monsters of sub-areas: "Bouftou 4-12" rows, against the bot's level. */
function wmMobs(ids, level) {
  const mobs = new Map();
  for (const sa of ids) for (const [id, min, max, aggro] of store.wm.stats?.[sa]?.mobs || []) {
    const r = mobs.get(id) || [id, min, max, aggro];
    r[1] = Math.min(r[1], min); r[2] = Math.max(r[2], max);
    mobs.set(id, r);
  }
  const list = [...mobs.values()].sort((a, c) => a[1] - c[1]);
  if (!list.length) return '<p class="muted" style="margin:0">Aucun monstre à combattre ici.</p>';
  const cls = (min, max) => !level ? '' : min > level + 10 ? 'hard' : max > level + 10 ? 'mixed' : 'ok';
  return `<div class="wm-mobs">${list.map(([id, min, max, aggro]) => `<div class="wm-mob ${cls(min, max)}" title="${esc(store.wm.monsters[id] || '')}${aggro ? ' — agressif' : ''}">
      ${monsterImg(id) ? `<img src="${monsterImg(id)}" alt="" loading="lazy">` : '<span class="ms">pets</span>'}<span>${esc(store.wm.monsters[id] || `#${id}`)}</span><b>${min === max ? min : `${min}-${max}`}</b>${aggro ? '<i class="ms" title="agressif">bolt</i>' : ''}</div>`).join('')}</div>`;
}
function wmLevels(ids) {
  let min = Infinity, max = 0, maps = 0, fights = 0;
  for (const sa of ids) {
    const st = store.wm.stats?.[sa];
    if (!st) continue;
    maps += st.m; fights += st.f;
    for (const m of st.mobs) { min = Math.min(min, m[1]); max = Math.max(max, m[2]); }
  }
  return {min: max ? min : null, max: max || null, maps, fights};
}
function wmVerdict(lv, level) {
  if (!level || lv.max === null) return '';
  if (lv.min > level + 10) return `<p class="wm-warn bad">Monstres trop forts pour lui (niveau ${level}) : il n'attaque que les groupes dont le plus fort ne dépasse pas le niveau ${level + 10}, et s'il pense gagner.</p>`;
  if (lv.max > level + 10) return `<p class="wm-warn">Une partie des monstres est trop forte pour lui (niveau ${level}) : il choisira les groupes à sa mesure.</p>`;
  return '';
}

function wmZonePanel(b) {
  const el = $('#wmz');
  if (!el) return;
  const s = b.state || {}, o = s.options || {}, running = b.meta.running;
  const subs = o.zoneSubAreas || [], z = s.zone;
  const supported = o.zoneSubAreas !== undefined; // bots started before the world map do not know this option
  let html;
  if (!running) html = '<p class="muted" style="margin:0">Le bot est arrêté : relance-le pour changer sa zone de farm.</p>';
  else if (!supported) html = `<p class="wm-warn">Ce bot a été lancé avant la carte du monde : arrête-le puis relance-le pour pouvoir lui donner une zone de farm.</p>`;
  else if (subs.length) {
    const lv = wmLevels(subs);
    const where = z?.unreachable ? `<p class="wm-warn bad">Aucun chemin à pied depuis [${z.unreachable.x},${z.unreachable.y}] : il faut un zaap, un bateau ou un PNJ. Envoie-le plus près ou choisis une autre zone.</p>`
      : z?.inside ? `<p class="wm-state ok"><span class="ms">agriculture</span>Il farme dans la zone.</p>`
      : `<p class="wm-state"><span class="ms">route</span>Il s'y rend${(s.route || []).length ? ` : encore ${s.route.length} carte(s)` : ''}.</p>`;
    html = `<div class="chips wm-zone-chips">${subs.map(id => `<button type="button" class="chip on" data-wmz-remove="${id}" title="Retirer de la zone">${esc(wmName(id))} ×</button>`).join('')}</div>
      ${where}
      <p class="muted small" style="margin:6px 0">${fmt(lv.maps)} carte(s), ${fmt(lv.fights)} avec des monstres${lv.max ? ` · niveaux ${lv.min} à ${lv.max}` : ''}${s.level ? ` · lui : niveau ${s.level}` : ''}</p>
      ${wmVerdict(lv, s.level)}
      ${wmMobs(subs, s.level)}
      <div class="row" style="margin-top:10px"><button class="btn" type="button" data-wmz="show"><span class="ms">center_focus_strong</span>Voir sur la carte</button><button class="btn danger" type="button" data-wmz="clear"><span class="ms">close</span>Retirer la zone</button></div>`;
  } else if (o.zoneCenter) html = `<p style="margin:0">Il reste autour de <b>${esc(o.zoneCenter)}</b> (rayon ${o.zoneRadius ?? 3} cartes, onglet Réglages).</p><p class="hint">Choisis une sous-zone sur la carte puis « Farmer ici » pour le remplacer.</p>`;
  else html = '<p class="muted" style="margin:0">Aucune : il chasse partout, sur les cartes de son niveau. Touche une sous-zone sur la carte puis « Farmer ici ».</p>';
  const meta = $('#wmz-meta');
  if (meta) meta.textContent = subs.length ? `${subs.length} sous-zone(s)` : '';
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}

function wmPickPanel(b) {
  const el = $('#wmp');
  if (!el || !store.wm) return;
  const p = wmView.pick;
  if (!p) return;
  const s = b?.state || {}, o = s.options || {}, running = !!b?.meta.running, supported = o.zoneSubAreas !== undefined;
  const subs = o.zoneSubAreas || [], sa = p.sa;
  const title = sa !== undefined ? wmName(sa) : 'Hors des zones connues';
  $('#wmp-title').textContent = title;
  let html = `<p class="muted small" style="margin:0 0 8px">[${p.x},${p.y}]${sa !== undefined ? ` · ${esc(wmArea(sa)?.n || '')}` : ''}</p>`;
  if (p.list.length > 1) html += `<div class="chips wm-alt">${p.list.map(id => `<button type="button" class="chip${id === sa ? ' on' : ''}" data-wmp-sa="${id}">${esc(wmName(id))}</button>`).join('')}</div>`;
  if (sa !== undefined) {
    const lv = wmLevels([sa]), st = store.wm.stats?.[sa];
    html += st ? `<p class="muted small" style="margin:6px 0">${fmt(st.m)} carte(s), ${fmt(st.f)} avec des monstres${lv.max ? ` · niveaux ${lv.min} à ${lv.max}` : ''}</p>` : '<p class="wm-warn">Aucune carte de cette sous-zone sur le serveur : le bot ne peut pas y aller.</p>';
    if (st) html += wmVerdict(lv, s.level) + wmMobs([sa], s.level);
    const inZone = subs.includes(sa), can = running && supported && !!st;
    html += `<div class="row" style="margin-top:10px">
      <button class="btn primary" type="button" data-wmp="farm" ${can && !(inZone && subs.length === 1) ? '' : 'disabled'}><span class="ms">agriculture</span>Farmer ici</button>
      ${subs.length && !inZone ? `<button class="btn" type="button" data-wmp="add" ${can ? '' : 'disabled'}><span class="ms">add</span>Ajouter à la zone</button>` : ''}
      ${inZone ? `<button class="btn" type="button" data-wmp="remove" ${running ? '' : 'disabled'}><span class="ms">remove</span>Retirer de la zone</button>` : ''}
    </div>`;
  }
  html += `<div class="row" style="margin-top:8px"><button class="btn" type="button" data-wmp="goto" ${running ? '' : 'disabled'}><span class="ms">near_me</span>Y aller [${p.x},${p.y}]</button></div>`;
  if (running && !supported) html += '<p class="hint">Relance le bot pour pouvoir lui donner une zone de farm.</p>';
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}

async function wmSetZone(subs) {
  const b = current();
  if (!b?.meta.running) return toast('Le bot doit tourner pour changer sa zone de farm.', true);
  subs = [...new Set(subs)];
  const label = subs.map(wmName).join(', ').slice(0, 200);
  try {
    await api(`/api/bots/${encodeURIComponent(b.meta.key)}/set`, {method: 'POST', body: {options: {zoneSubAreas: subs, zoneLabel: subs.length ? label : null, zoneCenter: null}}});
    toast(subs.length ? `Zone de farm : ${label}.` : 'Zone de farm retirée : il chasse partout.');
  } catch (x) { toast(x.message, true); }
}
function wmPanelAction(e) {
  const t = e.target.closest('button');
  if (!t) return;
  const b = current(), subs = b?.state?.options?.zoneSubAreas || [], p = wmView.pick;
  if (t.dataset.wmpSa !== undefined) return wmPick(p.x, p.y, Number(t.dataset.wmpSa));
  if (t.dataset.wmzRemove !== undefined) return wmSetZone(subs.filter(id => id !== Number(t.dataset.wmzRemove)));
  const a = t.dataset.wmp || t.dataset.wmz;
  if (a === 'farm') return wmSetZone([p.sa]);
  if (a === 'add') return wmSetZone([...subs, p.sa]);
  if (a === 'remove') return wmSetZone(subs.filter(id => id !== p.sa));
  if (a === 'clear') return wmSetZone([]);
  if (a === 'goto') return sendGoto(`${p.x},${p.y}`);
  if (a === 'show') { // the middle of the zone's maps in the superarea shown
    const set = new Set(subs), pts = Object.entries(store.wm.cells).filter(([, l]) => l.some(id => set.has(id))).map(([k]) => k.split('_').map(Number));
    if (!pts.length) return;
    const sua = pts[0][0];
    if (sua !== wmView.sua) { wmView.sua = sua; $('#wm-sua').value = sua; wmBuild(); }
    const own = pts.filter(q => q[0] === sua);
    wmCenter(Math.round(own.reduce((n, q) => n + q[1], 0) / own.length), Math.round(own.reduce((n, q) => n + q[2], 0) / own.length));
  }
}

// --- Fight ------------------------------------------------------------------------------------------------------------
function fightTokens(map, f) {
  let html = '';
  for (const x of f.fighters) {
    if (x.cell < 0 || (x.dead && f.started)) continue;
    const pct = lifePct(x.life, x.maxLife), r = 14, len = 2 * Math.PI * r;
    const hp = x.maxLife ? `<circle class="hp" r="${r}" stroke="${pct > 50 ? '#6cc47a' : pct > 25 ? '#e6b04a' : '#e2554f'}" stroke-dasharray="${(len * pct / 100).toFixed(1)} ${len.toFixed(1)}" transform="rotate(-90)"/>` : '';
    const label = x.me ? '★' : (x.name || '?').slice(0, 1);
    html += token(map, x.cell, `token t${x.team}${x.dead ? ' dead' : ''}${f.current === x.id ? ' turn' : ''}`, label, `${x.name} — ${fmt(x.life)}/${fmt(x.maxLife)} PV, ${x.ap} PA, ${x.mp} PM`, `${f.current === x.id ? '<circle class="ring" r="18"/>' : ''}${hp}<circle class="core" r="10"/>`);
  }
  return html;
}
async function updateFight(b) {
  const wrap = $('#fight-wrap');
  if (!wrap) return;
  const s = b.state, f = s?.fight;
  if (!f) {
    if (store.drawn.fightWrap !== 'none') {
      const last = [...b.logs].reverse().find(l => /^(Victoire|Défaite)/.test(l.text));
      wrap.innerHTML = `<div class="panel nofight"><span class="ms">swords</span>Pas de combat en cours.${last ? `<p>Dernier combat (${clock(last.time)}) : ${esc(last.text)}</p>` : ''}</div>`;
      store.drawn = {fightWrap: 'none'};
    }
    return;
  }
  if (store.drawn.fightWrap !== 'fight') {
    wrap.innerHTML = `<div class="grid-2">
      <div class="panel mapbox"><div class="maphead"><b>Combat</b><span class="muted" id="fight-sub"></span></div><div id="fight-svg"></div>
        <div class="legend"><span><i style="background:var(--team0)"></i>équipe du bot</span><span><i style="background:var(--team1)"></i>ennemis</span><span>anneau : points de vie</span></div></div>
      <div class="tab"><div class="panel card"><h3>Combattants <span class="muted" id="fighters-meta"></span></h3><div class="fighters" id="fighters"></div></div>
        <div class="panel card"><h3>Actions <span class="muted" id="fight-feed-meta"></span></h3><div class="feed" id="feed"></div></div></div></div>`;
    store.drawn = {fightWrap: 'fight'};
  }
  const fi = fightInfo(b);
  const map = s.map && await getMap(s.map.id);
  const curHost = $('#fight-svg');
  if (!map || current() !== b || !curHost) return;
  const placing = !f.started && f.places;
  const turnOf = fi?.turnOf || f.fighters.find(x => x.id === f.current);
  const STYLE = {offensif: 'offensif', prudent: 'prudent', distance: 'à distance'};
  const turnText = turnOf ? (turnOf.me ? ' · au tour du bot' : ` · au tour de ${turnOf.name}`) : '';
  $('#fight-sub').textContent = placing
    ? `placement${fi ? ` · ${fi.durText}` : ''}`
    : `tour ${f.turn}${fi ? ` · ${fi.durText}` : ''}${turnText}${f.style ? ` · style ${STYLE[f.style] || f.style}` : ''}`;
  const over = ensureSvg(curHost, map, `${map.id}:fight:${placing ? 'p' : 'g'}`, cellsLayer(map, {fight: true, places: placing ? f.places : null}));
  over.innerHTML = fightTokens(map, f);
  setFx(curHost, map, f);
  const mine = f.myTeam;
  const aliveFighters = [...f.fighters].filter(x => !x.dead).sort((a, c) => (a.team === mine ? 0 : 1) - (c.team === mine ? 0 : 1) || (a.summon - c.summon) || (c.maxLife || 0) - (a.maxLife || 0));
  const deadFighters = [...f.fighters].filter(x => x.dead);
  const fMeta = $('#fighters-meta');
  if (fMeta) fMeta.textContent = `${aliveFighters.length} vivant${aliveFighters.length > 1 ? 's' : ''}${deadFighters.length ? ` · ${deadFighters.length} vaincu${deadFighters.length > 1 ? 's' : ''}` : ''}`;
  const renderFighter = x => {
    const [cls, sex] = x.me ? classOf(s.gfx, s) : [null, 0];
    const img = x.me ? classIcon(cls, sex) : x.classId ? classIcon(x.classId, x.sex) : monsterImg(x.template);
    const showSummonTag = x.summon && !/\(invocation\)/i.test(x.name || '');
    const lvl = x.level || (!x.me && !x.classId && !x.summon ? fi?.levelByTpl?.get(x.template) : null);
    const hpText = x.maxLife ? `${fmt(x.life)} / ${fmt(x.maxLife)}` : fmt(x.life);
    const hpTitle = x.maxLife ? `${fmt(x.life)} / ${fmt(x.maxLife)} PV (${Math.round(lifePct(x.life, x.maxLife))} %)` : 'points de vie';
    const isTurn = f.current === x.id && !x.dead;
    const teamIdx = x.team === mine ? 0 : 1;
    return `<div class="fighter fteam-${teamIdx}${isTurn ? ' turn' : ''}${x.dead ? ' dead' : ''}">
      ${img ? `<img src="${img}" alt="">` : '<span class="avatar" style="width:38px;height:38px"><span class="ms">person</span></span>'}
      <div style="min-width:0"><div class="fname team-${teamIdx}"><span>${x.me ? '★ ' : ''}${esc(x.name)}${lvl ? ` <span class="muted">niv. ${lvl}</span>` : ''}${showSummonTag ? ' <span class="muted">(invocation)</span>' : ''}</span>${isTurn ? '<span class="turn-tag">Tour</span>' : ''}</div>
        <div class="bar"><i class="${hpClass(x.life, x.maxLife)}" style="width:${lifePct(x.life, x.maxLife)}%"></i></div></div>
      <div class="pts">${x.dead ? '<span class="pt-dead">vaincu</span>' : `${x.threat ? `<span class="threat" title="dégâts qu'il peut faire en un tour (ses sorts, ses PA)">⚔ ${fmt(x.threat)}</span>` : ''}<span class="pt-hp" title="${esc(hpTitle)}">${hpText}</span><span class="pt-ap" title="points d'action">${x.ap} PA</span><span class="pt-mp" title="points de mouvement">${x.mp} PM</span>`}</div>
    </div>`;
  };
  let deadHtml = '';
  if (deadFighters.length) {
    const deadCounts = new Map();
    for (const d of deadFighters) deadCounts.set(d.name || `#${d.id}`, (deadCounts.get(d.name || `#${d.id}`) || 0) + 1);
    const summaryList = [...deadCounts.entries()].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n)).join(', ');
    const wasOpen = $('#fighters .dead-fighters')?.open;
    deadHtml = `<details class="dead-fighters"${wasOpen ? ' open' : ''}><summary><span class="ms">skull</span><b>${deadFighters.length} vaincu${deadFighters.length > 1 ? 's' : ''}</b> <span class="muted">${esc(summaryList)}</span><span class="ms dead-chev">expand_more</span></summary><div class="dead-fighters-list">${deadFighters.map(renderFighter).join('')}</div></details>`;
  }
  $('#fighters').innerHTML = aliveFighters.map(renderFighter).join('') + deadHtml;
  const groupedFeed = (fi?.feedGrouped || collapseRepeats(f.feed || [])).slice().reverse();
  const ffMeta = $('#fight-feed-meta');
  if (ffMeta) ffMeta.textContent = f.feed?.length ? `${f.feed.length} action${f.feed.length > 1 ? 's' : ''}` : '';
  $('#feed').innerHTML = groupedFeed.length
    ? groupedFeed.map(g => `<div${g.count > 1 ? ' class="is-repeat"' : ''}><span>${esc(g.text)}</span>${g.count > 1 ? `<span class="repeat-badge">×${g.count}</span>` : ''}</div>`).join('')
    : '<p class="muted" style="margin:0">Placement…</p>';
}

// --- Crafting (Atelier tab) -----------------------------------------------------------------------------------------------
// Pick an item: the plan of the game data (job and job level, ingredients, what the bag holds, auction house within a
// budget, monsters that drop the rest, /api/craft/plan), then the bot does it (order "craft", lib/crafting.mjs).
const HOW = {sac: ['inventory_2', 'dans le sac'], acheter: ['shopping_cart', 'à acheter'], droper: ['swords', 'à droper'], fabriquer: ['handyman', 'à fabriquer'], introuvable: ['help', 'introuvable']};
const JOB_STATUS = {ok: 'ok', 'à apprendre': 'à apprendre (.metier)', 'à monter': 'à monter (automatique)', bloqué: 'refusé par le serveur', inconnu: '?'};
// The way up of a job too low for the recipe (craft.mjs trainingPlan), as the bot will do it: what the bag gives, the
// whole crafts the budget buys at the auction house, and what is hunted for (monsters, fights, hours) — said before the
// launch, so that a budget never looks like it pays for more than it does.
const hoursText = h => (h >= 48 ? `${fmt(Math.round(h))} h (${fmt(Math.round(h / 24))} jours de farm sans arrêt)` : h >= 1.5 ? `${String(Math.round(h * 10) / 10).replace('.', ',')} h` : `${Math.max(1, Math.round(h * 60))} min`);
const HOW_STEP = {sac: 'sac', hdv: 'HDV', farm: 'farm', sous: 'sous-recette d\'un autre métier', 'prérequis': 'autre métier à monter d\'abord'};
function trainLine(j) {
  const t = j.train;
  if (!t) return '';
  const steps = t.steps.map(s => `${s.from}→${s.to} : ${fmt(s.crafts)} × ${esc(s.name)} (${HOW_STEP[s.how] || s.how}${s.cost ? `, ${kamas(s.cost)}` : ''})`).join(' · ');
  const hunts = (t.hunts || []).map(h => `${h.drops.map(d => `${fmt(d.units)} ${esc(d.name)} (${d.rate} %)`).join(' + ')} sur ${esc(h.name)} niv. ${h.min}${h.max > h.min ? `-${h.max}` : ''}`).join(' ; ');
  const rows = [];
  if (t.fromBag) rows.push(`<li><span class="ms">inventory_2</span><b>${fmt(t.fromBag)}</b> avec ce que le sac contient déjà.</li>`);
  if (t.bought) rows.push(`<li><span class="ms">shopping_cart</span><b>${fmt(t.bought)}</b> achetées à l'HDV pour <b>${kamas(t.cost)}</b> — seulement des fabrications complètes (tous les ingrédients ou rien), fabriquées aussitôt.</li>`);
  if (t.farmed) rows.push(`<li class="farm"><span class="ms">swords</span><b>${fmt(t.farmed)}</b> en farm, sans dépenser : environ <b>${fmt(t.fights)} combats, ${hoursText(t.hours)}</b>.${hunts ? ` <span class="muted">${hunts}.</span>` : ''}</li>`);
  const stuck = t.ok ? '' : `<p class="cr-train bad"><span class="ms">block</span>Elle se bloque au niveau ${t.stuck} : ensuite, aucune recette de ${esc(j.name)} n'est à sa portée (rien de complet à l'HDV dans le budget, et les ressources tombent de monstres trop forts ou hors d'atteinte pour lui).</p>`;
  const all = t.allHdv ? `<p class="muted small">Tout acheter à l'HDV coûterait environ ${kamas(t.allHdv.cost)} aux prix les plus bas d'aujourd'hui${t.allHdv.ok ? '' : ' (pour la partie qui a un prix)'} — le stock en vente ne suffit pas.</p>` : '';
  return `<div class="cr-train"><p><span class="ms">trending_up</span><b>Montée de ${esc(j.name)} ${j.level || 1} → ${j.levelNeeded} : environ ${fmt(t.crafts)} fabrications.</b></p>
    <ul class="cr-ways">${rows.join('')}</ul>${stuck}${t.shopsWay ? `<p class="cr-train"><span class="ms">storefront</span><b>Avec une limite d'environ ${kamas(t.shopsWay.cost)}</b> pour les produits que vendent les PNJ (sel, huile, poudre… de 1 à 10 kamas l'un), la filière normale du métier s'ouvre : niveau ${t.shopsWay.ok ? j.levelNeeded : t.shopsWay.stuck} en environ <b>${hoursText(t.shopsWay.hours)}</b> de chasse au lieu de ${hoursText(t.hours)}${t.ok ? '' : ` pour le seul niveau ${t.stuck}`}.</p>` : ''}
    ${steps ? `<p class="muted small">Dans l'ordre : ${steps}.</p>` : ''}${all}</div>`;
}
/** What the launch button and the notice above it say: the truth of the plan (impossible, blocked, hunting hours). */
function planVerdict(pl) {
  const trains = pl.jobs.map(j => j.train).filter(Boolean);
  const farmed = trains.reduce((a, t) => a + (t.farmed || 0), 0), hours = trains.reduce((a, t) => a + (t.hours || 0), 0), fights = trains.reduce((a, t) => a + (t.fights || 0), 0);
  const stuck = pl.jobs.find(j => j.train && !j.train.ok);
  if (pl.unobtainable.length) return {block: true, label: 'Fabrication impossible pour l\'instant', note: `<div class="notice bad"><b>Impossible à terminer pour l'instant.</b> ${esc(pl.unobtainable.join(', '))} : ni à l'HDV dans ton budget, ni en drop sur des monstres à sa portée. Le bot ne dépenserait rien et s'arrêterait aussitôt.</div>`};
  if (stuck) return {block: true, label: 'Montée de métier impossible pour l\'instant', note: `<div class="notice bad"><b>La montée de ${esc(stuck.name)} se bloque au niveau ${stuck.train.stuck}.</b> Le bot ne commence pas une montée qu'il ne peut pas finir : rien ne serait acheté.</div>`};
  if (farmed) return {label: `Lancer : achats puis farm (≈ ${hoursText(hours)})`, note: `<div class="notice"><b>Ton budget ne paie pas toute la montée de métier.</b> Il sert à aller plus vite : le bot achète ce qu'il peut compléter, puis <b>farme le reste gratuitement</b> (${fmt(farmed)} fabrications, environ ${fmt(fights)} combats, ${hoursText(hours)}) et fabrique série après série. Il ne s'arrête pas quand le budget est épuisé.</div>`};
  return {label: 'Lancer la fabrication', note: ''};
}
function renderCraft(el) {
  const s = current()?.state || {};
  const mode = store.craftMode || 'item';
  el.innerHTML = `<div class="tab grid-2">
    <div class="panel card"><h3>Fabriquer <span class="muted" id="cr-meta"></span></h3>
      <div class="cr-mode-tabs chips">
        <button type="button" class="chip ${mode === 'item' ? 'on' : ''}" data-cr-mode="item"><span class="ms">build</span>Objet unique</button>
        <button type="button" class="chip ${mode === 'set' ? 'on' : ''}" data-cr-mode="set"><span class="ms">shield</span>Panoplie</button>
      </div>
      <form id="cr-form" class="form-grid cr-form">
        <div id="cr-item-fields" class="form-grid cr-form" style="${mode === 'item' ? 'display:contents;' : 'display:none;'}">
          <label class="field cr-item"><span>Objet</span><input type="text" id="cr-item" list="cr-items" placeholder="nom de l'objet à fabriquer" autocomplete="off" value="${esc(store.craftPick?.name || '')}"></label>
          <label class="field"><span>Quantité</span><input type="number" id="cr-qty" min="1" max="1000" step="1" value="${store.craftPick?.qty || 1}"></label>
        </div>
        <div id="cr-set-fields" class="form-grid cr-form" style="${mode === 'set' ? 'display:contents;' : 'display:none;'}">
          <label class="field cr-item"><span>Panoplie</span><input type="text" id="cr-set" list="cr-sets" placeholder="nom de la panoplie" autocomplete="off" value="${esc(store.craftSetPick?.name || '')}"></label>
          <div id="cr-set-box" class="cr-item" style="grid-column: 1 / -1;"></div>
        </div>
        <label class="field"><span>Budget HDV (kamas)</span><input type="number" id="cr-budget" min="0" step="1000" value="${store.craftBudget ?? (store.craftPick?.budget ?? Math.min(100000, s.kamas || 100000))}"></label>
        <div class="row"><button class="btn" type="submit"><span class="ms">calculate</span>Calculer le plan</button></div>
      </form>
      <datalist id="cr-items"></datalist>
      <datalist id="cr-sets"></datalist>
      <div id="cr-plan"><p class="hint">Choisis un objet ou une panoplie : le plan détaille les métiers nécessaires, ce que le sac contient déjà, ce que le bot achète à l'hôtel de vente (dans ton budget) et quels monstres lâchent le reste. Puis « Lancer » : il fait tout, étape par étape.</p></div></div>
    <div class="tab">
      <div class="panel card"><h3>En cours <span class="muted" id="cr-run-meta"></span></h3><div id="cr-run"></div></div>
      <div class="panel card"><h3>Ses métiers</h3><div id="cr-jobs"></div></div>
    </div></div>`;
  loadCraftItems();
  loadCraftSets();
  el.querySelectorAll('[data-cr-mode]').forEach(btn => btn.addEventListener('click', () => {
    store.craftMode = btn.dataset.crMode;
    el.querySelectorAll('[data-cr-mode]').forEach(b => b.classList.toggle('on', b === btn));
    const ifields = $('#cr-item-fields'), sfields = $('#cr-set-fields');
    if (ifields) ifields.style.display = store.craftMode === 'item' ? 'contents' : 'none';
    if (sfields) sfields.style.display = store.craftMode === 'set' ? 'contents' : 'none';
  }));
  const setIn = $('#cr-set');
  if (setIn) {
    setIn.addEventListener('input', () => onSetSelect(setIn.value));
    setIn.addEventListener('change', () => onSetSelect(setIn.value));
  }
  if (store.craftSetPick) updateSetBox(store.craftSetPick);
  $('#cr-form').addEventListener('submit', e => { e.preventDefault(); craftPlan(); });
  $('#cr-plan').addEventListener('click', e => { if (e.target.closest('[data-cr-start]')) craftStart(); });
  $('#cr-run').addEventListener('click', e => { if (e.target.closest('[data-cr-stop]') && confirm('Arrêter la fabrication en cours ?')) craftCmd({action: 'stop'}, 'Fabrication arrêtée.'); });
  if (store.craftPlan) drawPlan(store.craftPlan);
}
async function loadCraftItems() {
  store.craftItems ||= await api('/api/craft/items').catch(x => { toast(x.message, true); return null; });
  const dl = $('#cr-items');
  if (!dl || !store.craftItems) return;
  dl.innerHTML = store.craftItems.items.map(([, name, lvl, , ok]) => `<option value="${esc(name)}">niv. ${lvl}${ok === 0 ? ' · atelier non géré sur Draco' : ''}</option>`).join('');
  const playable = store.craftItems.items.filter(x => x[4] !== 0).length;
  $('#cr-meta').textContent = `${fmt(store.craftItems.items.length)} recettes, ${fmt(playable)} faisables sur Draco`;
  updateCraft(current());
}
async function loadCraftSets() {
  store.craftSets ||= await api('/api/craft/sets').catch(x => { toast(x.message, true); return null; });
  const dl = $('#cr-sets');
  if (!dl || !store.craftSets) return;
  dl.innerHTML = store.craftSets.sets.map(s => `<option value="${esc(s.name)}">niv. ${s.level} · ${s.craftable}/${s.count} fabricables</option>`).join('');
}
function onSetSelect(v) {
  v = (v || '').trim().toLowerCase();
  if (!v || !store.craftSets) return;
  const s = store.craftSets.sets.find(x => x.name.toLowerCase() === v) || store.craftSets.sets.find(x => x.name.toLowerCase().startsWith(v)) || store.craftSets.sets.find(x => x.name.toLowerCase().includes(v));
  if (!s) return;
  store.craftSetPick = s;
  updateSetBox(s);
}
function updateSetBox(s) {
  const box = $('#cr-set-box');
  if (!box || !s) return;
  box.innerHTML = `<div class="muted small" style="margin-bottom:4px">Pièces de la ${esc(s.name)} (niveau ${s.level}) :</div>
    <div class="cr-set-pieces">
      ${s.pieces.map(p => `<label class="cr-set-piece ${p.craftable ? '' : 'uncraftable'}">
        <input type="checkbox" data-set-piece="${p.id}" ${p.craftable ? 'checked' : ''} ${p.craftable ? '' : 'disabled'}>
        ${itemIcon(p.id) ? `<img src="${itemIcon(p.id)}" alt="">` : ''}
        <span>${esc(p.name)} <b class="muted">niv. ${p.level}</b>${p.craftable ? '' : ' <i class="bad">(pas de recette)</i>'}</span>
      </label>`).join('')}
    </div>`;
}
async function craftPlan() {
  const b = current();
  if (!b) return;
  const mode = store.craftMode || 'item';
  const budget = Math.max(0, Number($('#cr-budget')?.value) || 0);
  store.craftBudget = budget;
  if (mode === 'set') {
    if (!store.craftSets) await loadCraftSets();
    const setIn = $('#cr-set')?.value.trim();
    if (!store.craftSetPick || store.craftSetPick.name.toLowerCase() !== (setIn || '').toLowerCase()) onSetSelect(setIn);
    const s = store.craftSetPick;
    if (!s) return toast('Panoplie introuvable.', true);
    const checked = [...document.querySelectorAll('[data-set-piece]:checked')].map(cb => Number(cb.dataset.setPiece));
    if (!checked.length) return toast('Coche au moins une pièce de la panoplie.', true);
    const items = checked.map(template => ({template, qty: 1}));
    store.craftPick = {mode: 'set', setName: s.name, items, budget};
    $('#cr-plan').innerHTML = '<p class="muted">Calcul du plan de la panoplie…</p>';
    if (!store.wm) loadWorldmap().catch(() => {});
    try {
      store.craftPlan = await api(`/api/craft/plan?bot=${encodeURIComponent(b.meta.key)}`, {
        method: 'POST',
        body: {items, budget}
      });
      drawPlan(store.craftPlan);
    } catch (x) { $('#cr-plan').innerHTML = `<div class="notice bad">${esc(x.message)}</div>`; }
  } else {
    if (!store.craftItems) return;
    const v = $('#cr-item').value.trim().toLowerCase();
    const it = store.craftItems.items.find(x => x[1].toLowerCase() === v) || store.craftItems.items.find(x => x[1].toLowerCase().startsWith(v)) || store.craftItems.items.find(x => x[1].toLowerCase().includes(v));
    if (!it) return toast('Objet introuvable (ou sans recette).', true);
    store.craftPick = {mode: 'item', id: it[0], name: it[1], qty: Math.max(1, Number($('#cr-qty').value) || 1), budget};
    $('#cr-item').value = it[1];
    $('#cr-plan').innerHTML = '<p class="muted">Calcul du plan…</p>';
    if (!store.wm) loadWorldmap().catch(() => {});
    try {
      store.craftPlan = await api(`/api/craft/plan?bot=${encodeURIComponent(b.meta.key)}&item=${it[0]}&qty=${store.craftPick.qty}&budget=${budget}`);
      drawPlan(store.craftPlan);
    } catch (x) { $('#cr-plan').innerHTML = `<div class="notice bad">${esc(x.message)}</div>`; }
  }
}
const saName = id => (store.wm?.subareas?.[id]?.n || `sous-zone ${id}`).replace(/^\/\//, '');
function drawPlan(pl) {
  const el = $('#cr-plan');
  if (!el) return;
  if (pl.error) { el.innerHTML = `<div class="notice bad">${esc(pl.error)}</div>`; return; }
  const ico = t => (itemIcon(t) ? `<img src="${itemIcon(t)}" alt="" loading="lazy">` : '<span class="ms">inventory_2</span>');
  const node = (n, depth) => {
    const [icon, label] = HOW[n.how] || ['help', n.how];
    const drop = n.how === 'droper' && n.drops?.[0];
    return `<div class="cr-node how-${n.how}" style="--d:${depth}">
        <span class="ico">${ico(n.template)}</span>
        <div class="cr-txt"><b>${fmt(n.qty)} × ${esc(n.name)}</b>
          <span>${n.have ? `${fmt(n.have)} dans le sac · ` : ''}<span class="ms">${icon}</span>${label}${n.how === 'acheter' && n.hdv ? ` · ${kamas(n.hdv.unit)}/u, ${kamas(n.hdv.total)}` : ''}${drop ? ` · ${esc(drop.name)} niv. ${drop.min}-${drop.max} (${drop.rate} %${drop.ceil > 100 ? `, prospection ${drop.ceil}` : ''}) — ${esc(drop.subAreas.slice(0, 2).map(a => saName(a.id)).join(', '))}` : ''}${n.how === 'fabriquer' && n.recipe ? ` · ${esc(n.recipe.jobName)} niv. ${n.recipe.levelNeeded}` : ''}${n.why && n.how !== 'sac' ? ` · ${esc(n.why)}` : ''}</span></div>
      </div>${n.how === 'fabriquer' && n.recipe?.ingredients ? n.recipe.ingredients.map(c => node(c, depth + 1)).join('') : ''}`;
  };
  const verdict = planVerdict(pl);
  const isLot = Array.isArray(pl.items) && pl.items.length > 0;
  const title = isLot ? (store.craftPick?.setName ? `Panoplie ${esc(store.craftPick.setName)} (${pl.items.length} objets)` : `Lot de ${pl.items.length} objets`) : `${fmt(pl.qty)} × ${esc(pl.name)}`;
  const headIcon = isLot ? ico(pl.items[0]?.template) : ico(pl.template);
  const skippedHtml = (pl.skipped || []).length ? `<div class="notice" style="margin:6px 0"><b>${pl.skipped.length} objet(s) écarté(s) du lot :</b> ${pl.skipped.map(s => `${esc(s.name)} <span class="muted">(${esc(s.why)})</span>`).join(' · ')}.<br>Le bot fabrique les autres sans dépenser pour ceux-là.</div>` : '';
  const treeHtml = isLot ?
    pl.items.map(it => `<div class="cr-lot-item" style="margin-top:8px">
      <div style="font-weight:600;font-size:13px;margin-bottom:4px"><span class="ms" style="font-size:16px;vertical-align:-3px;color:var(--gold)">check_circle</span> ${fmt(it.qty)} × ${esc(it.name)}</div>
      ${node(it.tree, 0)}
    </div>`).join('') :
    node(pl.tree, 0);

  el.innerHTML = `<div class="cr-head">${headIcon}<div><b>${title}</b>
      <span>${pl.jobs.map(j => `<span class="pill ${j.status === 'ok' ? 'st-chasse' : j.status === 'à apprendre' ? 'st-pause' : 'st-erreur'}">${esc(j.name)} niv. ${j.levelNeeded} : ${JOB_STATUS[j.status] || j.status}${j.level ? ` (il est ${j.level})` : ''}</span>`).join(' ')}</span></div></div>
    <div class="cr-sum">${pl.buy.length ? `<span><span class="ms">shopping_cart</span>HDV : ${kamas(pl.cost)} sur ${kamas(pl.budget)}</span>` : ''}${pl.farm.length ? `<span><span class="ms">swords</span>${pl.farm.length} ressource(s) à droper</span>` : ''}${pl.totals?.fights ? `<span><span class="ms">schedule</span>~ ${fmt(pl.totals.fights)} combats (${hoursText(pl.totals.hours)})</span>` : ''}${pl.unobtainable.length ? `<span class="bad"><span class="ms">help</span>introuvable : ${esc(pl.unobtainable.join(', '))}</span>` : ''}</div>
    ${skippedHtml}
    <div class="cr-tree">${treeHtml}</div>
    ${pl.jobs.map(trainLine).join('')}
    ${verdict.note}
    ${!isLot && pl.tree?.recipe?.chance < 100 ? `<p class="muted small">Réussite de la fabrication : ${pl.tree.recipe.chance} % au niveau ${Math.max(pl.tree.recipe.jobLevel || 1, pl.tree.recipe.levelNeeded)} du métier (un échec perd les ingrédients : le bot recommence dans le budget${pl.reserve ? `, ${kamas(pl.reserve)} gardés pour l'objet` : ''}).</p>` : ''}
    <div class="row" style="margin-top:12px"><button class="btn primary" type="button" data-cr-start ${current()?.meta.running && !verdict.block ? '' : 'disabled'}><span class="ms">${verdict.block ? 'block' : 'play_arrow'}</span>${esc(verdict.label)}</button></div>`;
}
async function craftCmd(body, ok) {
  const b = current();
  if (!b?.meta.running) return toast('Le bot doit tourner.', true);
  try { await api(`/api/bots/${encodeURIComponent(b.meta.key)}/craft`, {method: 'POST', body}); if (ok) toast(ok); }
  catch (x) { toast(x.message, true); }
}
function craftStart() {
  const c = store.craftPick;
  if (!c) return;
  if (c.mode === 'set' || c.items) {
    craftCmd({action: 'lot', items: c.items, budget: c.budget}, `Fabrication du lot lancée (${c.setName || `${c.items.length} objets`}).`);
  } else {
    craftCmd({action: 'start', template: c.id, qty: c.qty, budget: c.budget}, `Fabrication lancée : ${c.qty} ${c.name}.`);
  }
}
function updateCraft(b) {
  if (!b) return;
  const s = b.state || {}, c = s.craft;
  const run = $('#cr-run'), jobs = $('#cr-jobs');
  if (run) {
    let html;
    if (s.craft === undefined && b.meta.running) html = '<p class="wm-warn" style="margin:0">Ce bot a été lancé avant l\'atelier : relance-le pour qu\'il fabrique.</p>';
    else if (!c) html = '<p class="muted" style="margin:0">Aucune fabrication en cours.</p>';
    else html = `<div class="cr-head">${itemIcon(c.template) ? `<img src="${itemIcon(c.template)}" alt="">` : ''}<div><b>${fmt(c.made)} / ${fmt(c.qty)} × ${esc(c.name)}</b><span>${c.done ? (c.failed ? 'arrêtée' : 'terminée') : `étape : ${esc(c.step || '')}`}</span></div></div>
      ${c.farming && !c.done ? '' : `<p class="${c.failed ? 'wm-warn bad' : 'wm-state'}">${esc(c.text || '')}</p>`}
      ${c.train && !c.done ? `<p class="muted small" style="margin:4px 0"><span class="ms">trending_up</span> Montée de ${esc(c.train.name)} : niveau ${c.train.level || c.train.from} → ${c.train.target} · ${fmt(c.train.crafted || 0)} fabrication(s) faite(s)${c.train.rate > 1 ? ` · XP métier ×${c.train.rate}` : ''}${c.train.step ? `<br>Reste environ ${fmt(c.train.step.left)} fabrications${c.train.step.bought ? ` · ${fmt(c.train.step.bought)} achetées (${kamas(c.train.step.cost)})` : ''}${c.train.step.farmed ? ` · ${fmt(c.train.step.farmed)} en farm (≈ ${fmt(c.train.step.fights)} combats, ${hoursText(c.train.step.hours)})` : ''}` : ''}</p>` : ''}
      ${c.farming && !c.done ? `<div class="cr-farm"><b><span class="ms">swords</span>Farm : ${esc(c.farming.name)}</b><span class="muted small">${esc(c.farming.dropper || '')}</span>
        ${(c.farming.needs || []).map(n => `<div class="cr-bar"><span>${esc(n.name)}</span>${n.need ? `<i><u style="width:${Math.min(100, Math.round(100 * n.have / Math.max(1, n.need)))}%"></u></i>` : ''}<b>${fmt(n.have)}${n.need ? ` / ${fmt(n.need)}` : ''}</b></div>`).join('')}</div>` : ''}
      <p class="muted small" style="margin:4px 0">Kamas dépensés à l'HDV : ${kamas(c.spent)} / ${kamas(c.budget)}${c.plan?.reserve ? ` · ${kamas(c.plan.reserve)} gardés pour l'objet lui-même` : ''}</p>
      ${!c.done ? '<div class="row"><button class="btn danger" type="button" data-cr-stop><span class="ms">stop</span>Arrêter la fabrication</button></div>' : ''}`;
    if (run.dataset.html !== html) { run.innerHTML = html; run.dataset.html = html; }
    const meta = $('#cr-run-meta');
    if (meta) meta.textContent = c && !c.done ? 'il y travaille' : '';
  }
  if (jobs) {
    const names = store.craftItems?.jobs || {};
    const pct = (lvl, xp, max, min) => (xp !== null && min !== null && max > xp && lvl < 100 ? ` <span class="muted">${Math.floor(100 * (xp - min) / Math.max(1, max - min))} %</span>` : '');
    const html = (s.jobs || []).length ? `<div class="chips">${s.jobs.map(([id, lvl, xp = null, max = null, min = null]) => `<span class="chip on">${esc(names[id] || `métier ${id}`)} ${lvl}${pct(lvl, xp, max, min)}</span>`).join('')}</div><p class="muted small" style="margin:6px 0 0">4 métiers au plus par personnage (forgemages en plus) : <b>.metier</b> en jeu pour en apprendre un.</p>` : '<p class="muted" style="margin:0">Aucun métier pour l\'instant (le bot les apprend au besoin, ou <b>.metier</b> en jeu).</p>';
    if (jobs.dataset.html !== html) { jobs.innerHTML = html; jobs.dataset.html = html; }
  }
}

// --- Stuffs (J4 & J5: Créateur de stuff & Poupée d'équipement) ------------------------------------------------
const STUFF_MAIN_SLOTS = [
  [6, 'Coiffe'], [0, 'Amulette'], [7, 'Cape'], [1, 'Arme'], [15, 'Bouclier'],
  [2, 'Anneau 1'], [4, 'Anneau 2'], [3, 'Ceinture'], [5, 'Bottes'], [8, 'Familier']
];
const STUFF_DOFUS_SLOTS = [
  [9, 'Dofus 1'], [10, 'Dofus 2'], [11, 'Dofus 3'],
  [12, 'Dofus 4'], [13, 'Dofus 5'], [14, 'Dofus 6']
];
const STAT_NAMES_FR = {
  ap: 'PA', mp: 'PM', range: 'Portée', vitalite: 'Vitalité', force: 'Force',
  intelligence: 'Intelligence', chance: 'Chance', agilite: 'Agilité', sagesse: 'Sagesse',
  damage: 'Dommages', pctDamage: '% Dommages', crit: 'Coups critiques', heal: 'Soins',
  prospection: 'Prospection', resPct: '% Résistances', resFix: 'Résistances fixes'
};
const STAT_BONUS_ID_TO_KEY = {
  111: 'ap', 128: 'mp', 117: 'range', 118: 'force', 126: 'intelligence', 123: 'chance', 119: 'agilite', 125: 'vitalite',
  112: 'damage', 138: 'pctDamage', 115: 'crit', 176: 'prospection', 178: 'heal',
  210: 'resPct', 211: 'resPct', 212: 'resPct', 213: 'resPct', 214: 'resPct',
  240: 'resFix', 241: 'resFix', 242: 'resFix', 243: 'resFix', 244: 'resFix'
};

// --- "Métiers" tab: the bot's jobs, and one job up to a level first in its work -----------------------------------------
const GATHER_JOBS = new Set([2, 24, 26, 28, 36]); // jobs that go up by gathering (lib/gather.mjs)
const jobPct = (lvl, xp, max, min) => (lvl >= 100 ? 100 : Number.isFinite(xp) && max > min ? Math.max(0, Math.min(100, (xp - min) / (max - min) * 100)) : 0);
async function renderJobs(el) {
  const b = current();
  if (store.jobBotKey !== (b?.meta.key || null)) {
    store.jobBotKey = b?.meta.key || null;
    store.jobPick = null;
    store.jobRes = null;
  }
  store.craftItems ||= await api('/api/craft/items').catch(x => { toast(x.message, true); return null; });
  store.jobPick ??= null;
  el.innerHTML = `<div class="tab grid-2">
    <div class="panel card">
      <h3>Ses métiers <span class="muted" id="jb-meta"></span></h3>
      <div id="jb-list" class="jb-list"></div>
      <div class="row" style="gap:6px;margin-top:12px;flex-wrap:wrap">
        <select id="jb-new" class="field small" style="flex:1;min-width:0"><option value="">Apprendre un autre métier…</option></select>
      </div>
      <p class="muted small" style="margin:10px 0 0">Les métiers de récolte (bûcheron, mineur, paysan, alchimiste, pêcheur) montent en récoltant ; les autres à l'atelier, avec ce que le sac contient, des fabrications complètes achetées à l'HDV (dans ta limite de kamas) puis les ressources chassées sur les monstres.</p>
    </div>
    <div class="tab">
      <div class="panel card" id="jb-goal-card">
        <h3>Objectif en cours</h3>
        <div id="jb-goal"><p class="muted">Aucun : le bot chasse et fabrique comme d'habitude.</p></div>
      </div>
      <div class="panel card">
        <h3 id="jb-title">Monter un métier en priorité</h3>
        <form id="jb-form" class="jb-form">
          <label>Métier<select id="jb-job" class="field"></select></label>
          <div class="row jb-row-fields" id="jb-res-box" hidden>
            <label style="flex:1.6;min-width:160px">Ressource à récolter<select id="jb-res" class="field"></select></label>
            <label style="flex:1;min-width:110px" id="jb-qty-box" hidden>Quantité<input id="jb-qty" class="field" type="number" min="0" step="100" placeholder="sans arrêt" title="Vide ou 0 : il récolte sans arrêt"></label>
          </div>
          <div class="row jb-row-fields">
            <label style="flex:1;min-width:110px">Niveau visé<input id="jb-target" class="field" type="number" min="2" max="100" value="100"></label>
            <label style="flex:1.4;min-width:140px" id="jb-budget-box">Kamas max à l'HDV<input id="jb-budget" class="field" type="number" min="0" step="1000" value="${Number(store.jobBudget ?? 0)}"></label>
          </div>
          <div id="jb-plan" class="jb-plan muted small">Choisis un métier pour voir l'estimation.</div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button type="submit" class="btn primary" id="jb-start"${b?.meta.running ? '' : ' disabled'}><span class="ms">rocket_launch</span>Lancer en priorité</button>
          </div>
        </form>
      </div>
    </div>
  </div>`;
  const names = store.craftItems?.jobs || {};
  const sel = $('#jb-job'), learn = $('#jb-new');
  const known = new Set((b?.state?.jobs || []).map(j => j[0]));
  const order = Object.entries(names).sort((x, y) => x[1].localeCompare(y[1], 'fr'));
  sel.innerHTML = order.map(([id, n]) => `<option value="${id}">${esc(n)}${known.has(Number(id)) ? '' : ' (à apprendre)'}${GATHER_JOBS.has(Number(id)) ? ' — récolte' : ''}</option>`).join('');
  learn.innerHTML = '<option value="">Monter un métier qu\'il n\'a pas encore…</option>' + order.filter(([id]) => !known.has(Number(id))).map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('');
  // a gathering job: one of its resources can be asked for (the job goes up to its level, then the bot gathers only that)
  const resSel = $('#jb-res'), resources = store.craftItems?.resources || [];
  const fillResources = () => {
    const job = Number(sel.value), mine = resources.filter(r => r.job === job);
    $('#jb-res-box').hidden = !mine.length;
    resSel.innerHTML = '<option value="">Aucune : seulement monter le métier</option>' + mine.map(r => `<option value="${r.item}">${esc(r.name)} — niveau ${r.level}</option>`).join('');
    if (mine.some(r => r.item === store.jobRes)) resSel.value = String(store.jobRes); else store.jobRes = null;
    syncResource();
  };
  const syncResource = () => {
    const r = resources.find(x => x.job === Number(sel.value) && x.item === Number(resSel.value)), target = $('#jb-target');
    $('#jb-qty-box').hidden = !r;
    target.disabled = !!r; // the level is the resource's
    if (r) target.value = Math.max(2, r.level);
    $('#jb-title').textContent = r ? 'Récolter une ressource en priorité' : 'Monter un métier en priorité';
  };
  const pick = id => { store.jobPick = Number(id) || null; if (store.jobPick) sel.value = String(store.jobPick); fillResources(); updateJobs(current(), true); planJobView(); };
  learn.addEventListener('change', () => { if (learn.value) pick(learn.value); learn.value = ''; });
  sel.addEventListener('change', () => pick(sel.value));
  resSel.addEventListener('change', () => { store.jobRes = Number(resSel.value) || null; syncResource(); planJobView(); });
  $('#jb-qty').addEventListener('change', planJobView);
  $('#jb-target').addEventListener('change', planJobView);
  $('#jb-budget').addEventListener('change', () => { store.jobBudget = Number($('#jb-budget').value) || 0; planJobView(); });
  $('#jb-list').addEventListener('click', e => { const row = e.target.closest('[data-job]'); if (row) pick(row.dataset.job); });
  $('#jb-form').addEventListener('submit', async e => {
    e.preventDefault();
    const bot = current();
    if (!bot?.meta.running) return toast('Lance d\'abord le bot.', true);
    const job = Number(sel.value), target = Number($('#jb-target').value) || 100, budget = Number($('#jb-budget').value) || 0;
    const res = resources.find(r => r.job === job && r.item === Number(resSel.value)), qty = res ? Math.max(0, Math.floor(Number($('#jb-qty').value) || 0)) : 0;
    try {
      await api(`/api/bots/${encodeURIComponent(bot.meta.key)}/craft`, {method: 'POST', body: res ? {action: 'job', job, target, budget, item: res.item, qty} : {action: 'job', job, target, budget}});
      toast(res ? `${res.name} : récolte ${qty ? `de ${fmt(qty)}` : 'sans arrêt'} lancée en priorité.` : `${names[job] || 'Métier'} : objectif niveau ${target} lancé en priorité.`);
    } catch (x) { toast(x.message, true); }
  });
  $('#jb-goal').addEventListener('click', async e => {
    if (!e.target.closest('[data-action="job-stop"]')) return;
    try { await api(`/api/bots/${encodeURIComponent(current().meta.key)}/craft`, {method: 'POST', body: {action: 'stop'}}); toast('Objectif métier arrêté.'); } catch (x) { toast(x.message, true); }
  });
  if (!store.jobPick) {
    const myJobs = b?.state?.jobs || [];
    store.jobPick = Number(myJobs.find(j => j[1] < 100)?.[0]) || Number(myJobs[0]?.[0]) || Number(order[0]?.[0]) || null;
  }
  if (store.jobPick) sel.value = String(store.jobPick);
  fillResources();
  updateJobs(b, true);
  planJobView();
}

/** The estimate of the chosen job up to the chosen level, from the app (lib/craft.mjs planJob, lib/gather.mjs gatherJobPlan). */
async function planJobView() {
  const b = current(), box = $('#jb-plan');
  if (!box || !b) return;
  const startBtn = $('#jb-start');
  if (startBtn) startBtn.disabled = !b.meta.running;
  const job = Number($('#jb-job').value), target = Number($('#jb-target').value) || 100, budget = Number($('#jb-budget').value) || 0;
  const gather = GATHER_JOBS.has(job), item = gather ? Number($('#jb-res')?.value) || 0 : 0, qty = item ? Math.max(0, Math.floor(Number($('#jb-qty')?.value) || 0)) : 0;
  $('#jb-budget-box').hidden = gather;
  if (!b.meta.running) { box.innerHTML = 'Le bot doit tourner pour calculer le plan (il lit son sac et ses métiers).'; return; }
  const curJob = (b.state?.jobs || []).find(j => Number(j[0]) === job);
  const curLvl = curJob ? Number(curJob[1]) || 0 : 0;
  const jobName = store.craftItems?.jobs?.[job] || `Métier ${job}`;
  if (curLvl >= target && !item) {
    store.jobAsk = null;
    if (startBtn) startBtn.disabled = true;
    box.innerHTML = `<div class="jb-line"><span class="ms">verified</span><span><b>${esc(jobName)}</b> est déjà au niveau ${curLvl}${curLvl >= 100 ? ' (maximum)' : ''}. Choisis un autre métier${gather ? ' ou une ressource à récolter' : ''}.</span></div>`;
    return;
  }
  box.innerHTML = '<div class="jb-line"><span class="ms spin">progress_activity</span><span>Calcul…</span></div>';
  const ask = `${b.meta.key}:${job}:${target}:${budget}:${item}:${qty}`;
  store.jobAsk = ask;
  let pl;
  try { pl = await api(`/api/jobs/plan?bot=${encodeURIComponent(b.meta.key)}&job=${job}&target=${target}&budget=${budget}${item ? `&item=${item}&qty=${qty}` : ''}`); }
  catch (x) { box.textContent = x.message; return; }
  if (store.jobAsk !== ask || !$('#jb-plan')) return;
  const j = pl.jobs?.[0];
  if (!j) { box.textContent = 'Pas de plan.'; return; }
  const from = j.level || 0, line = (icon, html) => `<div class="jb-line"><span class="ms">${icon}</span><span>${html}</span></div>`;
  // a resource asked for: what it brings once the job has its level, now and as the job goes on rising with it
  const r = j.resource, per = y => `<b>${fmt(y.perHour)}</b> par heure au niveau ${y.level}`;
  const resLines = r ? line('grass', `puis <b>${esc(r.name)}</b> seulement, ${r.qty ? `jusqu'à en avoir <b>${fmt(r.qty)}</b>` : 'sans arrêt'} : environ ${r.yields.map(per).join(', ')} (le métier continue de monter en la récoltant)`)
    + line('inventory_2', `jamais vendue ; elle va en banque seulement quand le sac déborde${r.have ? ` — il en a déjà ${fmt(r.have)} dans son sac` : ''}`) : '';
  if (j.status === 'ok') {
    if (startBtn) startBtn.disabled = !r || !b.meta.running;
    box.innerHTML = line('verified', `<b>${esc(j.name)}</b> est déjà au niveau ${from}.`) + resLines.replace('>puis <b>', '><b>');
    return;
  }
  let html = line('school', `<b>${esc(j.name)}</b> ${from ? `niveau ${from}` : 'à apprendre (commande .metier)'} → <b>${j.levelNeeded || target}</b>`);
  if (j.gather) {
    const g = j.gather;
    html += line('forest', `environ <b>${fmt(g.harvests)}</b> récoltes, <b>${String(g.hours).replace('.', ',')} h</b> (au taux d'XP actuel)`);
    html += line('route', g.steps.slice(0, 6).map(s => `${s.from}-${s.to} : ${esc(s.name)} (${fmt(s.harvests)})`).join(' · '));
    html += line('construction', `il lui faut l'outil du métier : <code>.metier</code> le donne`);
    html += resLines;
  } else {
    const t = j.train;
    if (t) {
      html += line('handyman', `environ <b>${fmt(t.crafts)}</b> fabrications : ${fmt(t.fromBag)} avec son sac, ${fmt(t.bought)} achetées (${fmt(t.cost)} k sur ${fmt(budget)} k), ${fmt(t.farmed)} avec des ressources chassées`);
      if (t.farmed) html += line('swords', `environ <b>${fmt(t.fights)}</b> combats, <b>${String(t.hours).replace('.', ',')} h</b> de chasse`);
      if (t.allHdv) html += line('storefront', `tout acheter coûterait ${fmt(t.allHdv.cost)} k${t.allHdv.ok ? '' : ' (et l\'HDV n\'a pas tout)'}`);
      if (!t.ok) html += line('block', `<span style="color:var(--bad)">pas au-delà du niveau ${t.stuck} pour l'instant : aucune recette suivante à sa portée</span>`);
    }
  }
  box.innerHTML = html;
}

/** Live part of the tab: levels of the jobs, and the goal under way (the bot's craft project with a job). */
function updateJobs(b, force = false) {
  const list = $('#jb-list');
  if (!list || !b) return;
  const startBtn = $('#jb-start');
  const selJob = Number($('#jb-job')?.value) || 0, selTarget = Number($('#jb-target')?.value) || 100, selRes = Number($('#jb-res')?.value) || 0;
  const selCur = (b.state?.jobs || []).find(j => Number(j[0]) === selJob)?.[1] || 0;
  if (startBtn) startBtn.disabled = !b.meta.running || (selCur >= selTarget && !selRes);
  const names = store.craftItems?.jobs || {}, jobs = b.state?.jobs || [];
  const html = jobs.length ? jobs.map(([id, lvl, xp = null, max = null, min = null]) => `<button type="button" class="jb-row${store.jobPick === id ? ' on' : ''}" data-job="${id}" aria-pressed="${store.jobPick === id}">
      <span class="ms">${GATHER_JOBS.has(id) ? 'forest' : 'handyman'}</span>
      <span class="jb-txt"><b>${esc(names[id] || `Métier ${id}`)}</b><span class="muted small">niveau ${lvl}${Number.isFinite(xp) && lvl < 100 ? ` · ${fmt(xp)} / ${fmt(max)} XP` : lvl >= 100 ? ' · niveau maximum' : ''}</span>
      <span class="bar"><i style="width:${jobPct(lvl, xp, max, min)}%;background:linear-gradient(90deg,var(--gold),var(--gold2))"></i></span></span>
      <span class="jb-lvl-wrap">${lvl >= 100 ? '<span class="jb-max">MAX</span>' : ''}<b class="jb-lvl">${lvl}</b></span></button>`).join('')
    : `<p class="muted" style="margin:0">${b.meta.running ? 'Aucun métier pour l\'instant : choisis-en un à droite, le bot l\'apprendra (commande .metier).' : 'Bot arrêté — lance-le pour lire ses métiers.'}</p>`;
  if (force || list.dataset.html !== html) { list.innerHTML = html; list.dataset.html = html; }
  const meta = $('#jb-meta');
  if (meta) meta.textContent = jobs.length ? `${jobs.length} métier(s)` : '';
  const goal = $('#jb-goal'), c = b.state?.craft;
  if (!goal) return;
  let g;
  if (c?.job) {
    const name = names[c.job.id] || `Métier ${c.job.id}`, mine = jobs.find(j => j[0] === c.job.id);
    const lvl = mine?.[1] || 0, pct = jobPct(lvl, mine?.[2], mine?.[3], mine?.[4]);
    const state = c.done ? (c.failed ? `<span style="color:var(--bad)">Arrêté : ${esc(c.failed)}</span>` : `<span style="color:var(--ok)">${esc(c.text)}</span>`) : esc(c.text || '');
    // a resource asked for: its name first, the job under it; once the job has its level the bar follows the quantity
    // asked for (full when there is none: it gathers without an end)
    const res = c.job.item ? (store.craftItems?.resources || []).find(r => r.item === c.job.item) : null, st = c.job.stock;
    const resName = c.job.item ? res?.name || `objet ${c.job.item}` : null, total = st ? (st.bag || 0) + (st.bank || 0) : 0, farming = !!c.job.item && lvl >= c.job.target;
    const bar = farming ? (c.job.qty ? Math.min(100, total / c.job.qty * 100) : 100) : Math.max(0, Math.min(100, (Math.max(0, lvl - 1) + pct / 100) / Math.max(1, c.job.target - 1) * 100));
    const hasStockLine = !!(c.job.item && st && (farming || total > 0));
    const dupState = hasStockLine && !c.done && resName && String(c.text || '').startsWith(`${resName} :`);
    g = `<div class="jb-goal">
      <div class="jb-goal-head"><span class="ms">${c.job.item ? 'grass' : c.job.gather ? 'forest' : 'handyman'}</span><b>${esc(c.job.item ? `${resName}${c.job.qty ? ` × ${fmt(c.job.qty)}` : ' sans arrêt'}` : name)}</b><span class="muted">${c.job.item ? `${esc(name)} niveau ${lvl}${farming ? '' : ` → ${c.job.target}`}` : `niveau ${lvl} → ${c.job.target}`}</span></div>
      <div class="bar"><i style="width:${bar}%;background:linear-gradient(90deg,var(--gold),var(--gold2))"></i></div>
      ${hasStockLine ? `<p class="small" style="margin:8px 0"><b>${fmt(total)}</b> ${esc(resName)} : ${fmt(st.bag || 0)} dans le sac${st.bank === null ? '' : `, ${fmt(st.bank)} en banque`}</p>` : ''}
      ${dupState ? '' : `<p class="small" style="margin:8px 0">${state}</p>`}
      ${c.job.gather ? '' : `<p class="muted small" style="margin:0 0 8px">HDV : ${fmt(c.spent)} / ${fmt(c.budget)} kamas dépensés</p>`}
      ${c.farming ? `<p class="muted small" style="margin:0 0 8px">Chasse : ${esc(c.farming.text || c.farming.name || '')}</p>` : ''}
      ${c.done ? '' : '<button type="button" class="btn small danger" data-action="job-stop"><span class="ms">stop</span>Arrêter l\'objectif</button>'}
    </div>`;
  } else g = `<p class="muted">Aucun${c && !c.done ? ` (fabrication en cours : ${esc(c.name)})` : ''} : le bot chasse et fabrique comme d'habitude.</p>`;
  if (goal.dataset.html !== g) { goal.innerHTML = g; goal.dataset.html = g; }
}

// What /api/stuffs/check says, as lines (Stuffs and S'équiper tabs): what the bot can wear of a stuff, and why not.
const stuffSlotName = slot => [...STUFF_MAIN_SLOTS, ...STUFF_DOFUS_SLOTS].find(s => s[0] === Number(slot))?.[1] || `Emplacement ${slot}`;
const stuffSlotsOf = draft => Object.fromEntries(Object.entries(draft || {}).filter(([, it]) => it?.id).map(([s, it]) => [s, it.id]));
const OP_TEXT = {'>': '>', '<': '<', '=': '=', '~': '=', '!': '≠'};
const SEX_TEXT = v => (Number(v) === 1 ? 'féminin' : 'masculin');
function conditionText(p) {
  if (p.code === 'PG') return `classe ${p.op === '!' ? 'autre que ' : ''}${CLASS_NAMES[p.n] || p.n}`;
  if (p.code === 'PS') return `personnage ${p.op === '!' ? SEX_TEXT(1 - Number(p.n)) : SEX_TEXT(p.n)}`;
  if (p.code === 'BI' || p.code === 'Pg') return p.name;
  if (p.code === 'PO') return `${p.op === '!' ? 'ne pas avoir' : 'avoir'} l'objet ${p.n}`;
  return `${p.name} ${OP_TEXT[p.op] || p.op} ${typeof p.n === 'number' ? fmt(p.n) : String(p.n ?? '')}`;
}
const haveText = (p, v) => (p.code === 'PG' ? CLASS_NAMES[v] || v : p.code === 'PS' ? SEX_TEXT(v) : fmt(v));
function stuffCheckHtml(check) {
  if (!check) return '<p class="muted small" style="margin:0">Vérification…</p>';
  if (!check.items.length) return '<p class="muted small" style="margin:0">Mets des objets sur la poupée : leurs niveaux et leurs conditions seront vérifiés pour le bot.</p>';
  if (!check.bot?.sheet) return `<p class="muted small" style="margin:0">${check.bot ? "La fiche du bot arrive dès qu'il est en jeu" : 'Choisis un bot qui tourne'} : niveaux et conditions seront vérifiés pour lui.</p>`;
  const n = {ok: 0, order: 0, no: 0, unknown: 0};
  for (const it of check.items) n[it.status]++;
  const total = check.items.length;
  const head = n.ok === total
    ? `<span class="sc-ok"><span class="ms">check_circle</span>Il peut porter ${total > 1 ? `les ${total} pièces` : 'cette pièce'} tout de suite.</span>`
    : `<span>${n.ok}/${total} pièce(s) portable(s) tout de suite</span>${n.order ? ` · <span class="sc-order">${n.order} après les autres</span>` : ''}${n.no ? ` · <span class="sc-no">${n.no} impossible(s)</span>` : ''}${n.unknown ? ` · <span class="muted">${n.unknown} à vérifier en jeu</span>` : ''}`;
  const estimate = check.bot.exact ? '' : ' <span class="muted small" title="Le bonus exact de l\'équipement porté arrive avec la mise à jour du bot">(estimation)</span>';
  const rows = check.items.filter(it => it.status !== 'ok').map(it => {
    const why = [];
    if (it.levelOk === false) why.push(`niveau ${it.level} demandé (le bot : ${check.bot.level})`);
    for (const p of it.parts) {
      if (p.ok === true) continue;
      if (p.ok === null) { why.push(`${conditionText(p)} : pas vérifiable ici`); continue; }
      const now = p.have !== null && p.have !== undefined ? ` : ${haveText(p, p.have)}` : '';
      const later = p.with !== null && p.with !== undefined && p.with !== p.have ? ` (${haveText(p, p.with)} avec le reste du stuff)` : '';
      why.push(`${conditionText(p)}${now}${later}`);
    }
    if (it.status === 'order') why.push('à mettre après les autres pièces : leurs bonus suffisent');
    const icon = {no: 'block', order: 'low_priority', unknown: 'help'}[it.status];
    return `<div class="sc-row ${it.status}"><span class="ms">${icon}</span><div><b>${esc(stuffSlotName(it.slot))} · ${esc(it.name)}</b><span>${esc(why.join(' · '))}</span></div></div>`;
  });
  return `<div class="sc-head">${head}${estimate}</div>${rows.join('')}`;
}
// Items of a stuff (template by slot) put on the bot by the bot itself: what its bag holds, the refused ones tried again last.
async function equipStuffOnBot(b, slots, name) {
  if (!b?.meta.running) return toast("Le bot doit tourner pour s'équiper.", true);
  if (!Object.keys(slots).length) return toast('Ce stuff est vide.', true);
  try {
    await api(`/api/bots/${encodeURIComponent(b.meta.key)}/equip`, {method: 'POST', body: {action: 'stuff', slots}});
    toast(`${nameOf(b)} met ${name ? `le stuff « ${name} »` : 'ce stuff'} : le résultat s'affiche dans son fil (Direct).`);
  } catch (x) { toast(x.message, true); }
}
// The Atelier with the given items as a lot (and its plan for the bot).
function stuffToAtelier(items, name) {
  if (!items.length) return toast('Rien à fabriquer.', true);
  store.craftMode = 'set';
  store.craftPick = {items, mode: 'set', name: name || 'Mon stuff personnalisé', setName: name || 'Mon stuff', budget: 100000};
  store.tab = 'atelier';
  $('#tabs').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.tab === 'atelier'));
  renderTab();
  toast(`${items.length} objet(s) envoyé(s) à l'Atelier. Calcul du plan...`);
  const b = current();
  if (b) {
    api(`/api/craft/plan?bot=${encodeURIComponent(b.meta.key)}`, {method: 'POST', body: {items, budget: 100000}})
      .then(pl => drawPlan(pl))
      .catch(x => drawPlan({error: x.message}));
  }
}

async function renderStuffs(el) {
  store.stuffDraft ||= {};
  store.stuffSlot = store.stuffSlot ?? 6;
  store.stuffFilters ||= {stat: '', set: false, owned: false};
  const b = current();
  const botLevel = b?.state?.level || 200;
  const f = store.stuffFilters;

  el.innerHTML = `<div class="tab grid-2">
    <div class="panel card">
      <h3>Poupée d'équipement <span class="muted" id="stuff-meta"></span></h3>
      <div class="stuff-saved">
        <select id="stuff-saved-select" class="field small" title="Tes stuffs enregistrés"><option value="">Nouveau stuff</option></select>
        <input type="text" id="stuff-name" maxlength="40" placeholder="Nom du stuff" value="${esc(store.stuffName || '')}">
        <button type="button" class="btn small primary" id="stuff-save-btn" title="Enregistrer ce stuff sous ce nom"><span class="ms">save</span>Enregistrer</button>
        <button type="button" class="btn small" id="stuff-saveas-btn" title="Enregistrer comme un nouveau stuff"><span class="ms">library_add</span></button>
        <button type="button" class="btn small danger" id="stuff-delete-btn" title="Supprimer ce stuff"><span class="ms">delete</span></button>
      </div>
      <div class="row" style="gap:6px;margin:10px 0 12px;flex-wrap:wrap">
        <button type="button" class="btn small" id="stuff-copy-btn"><span class="ms">content_copy</span>Copier du bot</button>
        <button type="button" class="btn small" id="stuff-clear-btn"><span class="ms">delete_sweep</span>Vider</button>
        <select id="stuff-set-select" class="field small" style="min-width:180px;height:32px;padding:2px 8px;border-radius:8px">
          <option value="">Appliquer une panoplie...</option>
        </select>
      </div>

      <div class="stuff-doll">
        <div class="stuff-grid-main" id="stuff-grid-main"></div>
        <div class="muted small" style="margin-top:6px;font-weight:600">Dofus</div>
        <div class="stuff-grid-dofus" id="stuff-grid-dofus"></div>
      </div>

      <div class="row" style="margin-top:16px;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn primary" id="stuff-to-craft-btn"><span class="ms">handyman</span>Envoyer ce stuff à l'Atelier</button>
        <button type="button" class="btn" id="stuff-equip-bot-btn"><span class="ms">checkroom</span>Équiper sur le bot</button>
      </div>
    </div>

    <div class="tab">
      <div class="panel card">
        <h3>Statistiques du stuff <span class="muted" id="stuff-stats-meta"></span></h3>
        <div id="stuff-stats-summary" class="stuff-stats-box"></div>
      </div>
      <div class="panel card">
        <h3>Peut-il le porter ?</h3>
        <div id="stuff-check" class="stuff-check"></div>
      </div>
      <div class="panel card">
        <h3 id="stuff-picker-title">Choisir un équipement</h3>
        <div class="row" style="gap:6px;margin-bottom:8px">
          <input type="text" id="stuff-picker-search" placeholder="Rechercher par nom..." style="flex:1;min-width:0">
          <input type="number" id="stuff-picker-level" placeholder="Niv max" value="${botLevel}" min="1" max="200" style="width:75px" title="Niveau maximum">
        </div>
        <div class="stuff-filters">
          <select id="stuff-picker-stat" class="field small" title="Seulement les objets qui donnent cette caractéristique, les meilleurs d'abord">
            <option value="">Toutes les caractéristiques</option>
            ${Object.entries(STAT_NAMES_FR).map(([k, name]) => `<option value="${k}"${f.stat === k ? ' selected' : ''}>${name}</option>`).join('')}
          </select>
          <label class="check small"><input type="checkbox" id="stuff-picker-set"${f.set ? ' checked' : ''}><span>Panoplies</span></label>
          <label class="check small" title="Ce que le bot a dans son sac, ou dans sa banque si elle est connue"><input type="checkbox" id="stuff-picker-owned"${f.owned && b ? ' checked' : ''}${b ? '' : ' disabled'}><span>Que le bot possède</span></label>
        </div>
        <div id="stuff-picker-list" class="stuff-picker-list">
          <p class="muted">Chargement des équipements...</p>
        </div>
      </div>
    </div>
  </div>`;

  if (!store.stuffSets) {
    try {
      const data = await api('/api/craft/sets');
      store.stuffSets = data.sets || [];
    } catch {}
  }
  const setSel = $('#stuff-set-select');
  if (setSel && store.stuffSets) {
    setSel.innerHTML = '<option value="">Appliquer une panoplie...</option>' +
      store.stuffSets.map(s => `<option value="${s.id}">${esc(s.name)} (niv. ${s.level} · ${s.count} pièces)</option>`).join('');
  }

  // --- named stuffs
  const savedSel = $('#stuff-saved-select');
  function drawSaved() {
    const list = store.stuffList || [];
    if (store.stuffId && !list.some(s => s.id === store.stuffId)) store.stuffId = null;
    savedSel.innerHTML = `<option value="">${list.length ? `Nouveau stuff (${list.length} enregistré${list.length > 1 ? 's' : ''})` : 'Nouveau stuff'}</option>` +
      list.map(s => `<option value="${s.id}"${s.id === store.stuffId ? ' selected' : ''}>${esc(s.name)} (${Object.keys(s.slots).length} pièce${Object.keys(s.slots).length > 1 ? 's' : ''})</option>`).join('');
    $('#stuff-delete-btn').disabled = !store.stuffId;
  }
  async function loadSaved() {
    try { store.stuffList = (await api('/api/stuffs')).stuffs || []; } catch (x) { toast(x.message, true); store.stuffList ||= []; }
    drawSaved();
  }
  async function save(asNew) {
    const name = $('#stuff-name').value.trim();
    if (!name) { $('#stuff-name').focus(); return toast('Donne un nom au stuff.', true); }
    const slots = stuffSlotsOf(store.stuffDraft);
    if (!Object.keys(slots).length) return toast('Mets au moins un objet sur la poupée.', true);
    try {
      const r = await api('/api/stuffs', {method: 'POST', body: {id: asNew ? undefined : store.stuffId || undefined, name, slots}});
      store.stuffId = r.stuff.id;
      store.stuffName = r.stuff.name;
      await loadSaved();
      toast(`Stuff « ${r.stuff.name} » enregistré.`);
    } catch (x) { toast(x.message, true); }
  }

  function drawDoll() {
    const mainEl = $('#stuff-grid-main'), dofusEl = $('#stuff-grid-dofus');
    if (!mainEl || !dofusEl) return;
    const status = new Map((store.stuffCheck?.items || []).map(it => [it.slot, it.status]));
    const renderCard = ([slot, label]) => {
      const it = store.stuffDraft[slot];
      const active = store.stuffSlot === slot;
      const icon = it ? itemIcon(it.id) : '';
      const st = it ? status.get(slot) : null;
      return `<div class="stuff-slot-card${it ? ' on' : ''}${active ? ' active' : ''}${st === 'no' || st === 'order' ? ` ${st}` : ''}" data-stuff-slot="${slot}" title="${esc(it ? `${label} : ${it.name} (niv. ${it.level})` : `${label} : vide (clique pour choisir)`)}">
        ${it ? `<span class="s-lvl">N.${it.level}</span><span class="s-del" data-stuff-del="${slot}" title="Retirer">×</span>` : ''}
        ${icon ? `<img src="${icon}" alt="">` : `<span class="s-lbl${it ? ' named' : ''}">${esc(it ? it.name : label)}</span>`}
      </div>`;
    };
    mainEl.innerHTML = STUFF_MAIN_SLOTS.map(renderCard).join('');
    dofusEl.innerHTML = STUFF_DOFUS_SLOTS.map(renderCard).join('');
    const count = Object.keys(store.stuffDraft).length;
    $('#stuff-meta').textContent = `${count} / 16 pièce(s)`;
  }

  function drawStats() {
    const sumEl = $('#stuff-stats-summary');
    if (!sumEl) return;
    const totals = {};
    const setCounts = new Map();
    for (const it of Object.values(store.stuffDraft)) {
      if (!it) continue;
      for (const [k, v] of Object.entries(it.stats || {})) totals[k] = (totals[k] || 0) + v;
      if (it.set > 0) setCounts.set(it.set, (setCounts.get(it.set) || 0) + 1);
    }
    const activeSets = [];
    if (store.stuffSets) {
      for (const [setId, cnt] of setCounts) {
        if (cnt < 2) continue;
        const setDef = store.stuffSets.find(s => s.id === setId);
        if (!setDef) continue;
        const bonusGroup = setDef.bonus?.[cnt - 2] || [];
        const bonusTexts = [];
        for (const [statId, val] of bonusGroup) {
          const key = STAT_BONUS_ID_TO_KEY[statId];
          if (key) {
            totals[key] = (totals[key] || 0) + val;
            bonusTexts.push(`+${val} ${STAT_NAMES_FR[key] || key}`);
          }
        }
        activeSets.push({name: setDef.name, count: cnt, total: setDef.count, bonuses: bonusTexts.join(', ')});
      }
    }

    const badgesHtml = activeSets.length ? `<div class="stuff-set-badges">${activeSets.map(s => `<span class="stuff-set-badge" title="${esc(s.bonuses)}"><span class="ms" style="font-size:14px">auto_awesome</span><b>${esc(s.name)}</b> (${s.count}/${s.total}) : ${esc(s.bonuses)}</span>`).join('')}</div>` : '';

    const mainCaracs = ['ap', 'mp', 'range', 'vitalite', 'force', 'intelligence', 'chance', 'agilite', 'sagesse', 'damage', 'pctDamage', 'crit', 'heal', 'prospection'];
    const tilesHtml = `<div class="stuff-stats-grid">${mainCaracs.map(k => {
      const v = totals[k] || 0;
      const isGold = ['ap', 'mp', 'range'].includes(k);
      return `<div class="stuff-stat-tile${isGold ? ' gold' : ''}"><span>${STAT_NAMES_FR[k] || k}</span><b>${v > 0 ? `+${fmt(v)}` : v < 0 ? fmt(v) : '0'}</b></div>`;
    }).join('')}</div>`;

    sumEl.innerHTML = badgesHtml + tilesHtml;
  }

  // what the selected bot can wear of the draft (levels, conditions), shortly after each change
  let checkTimer = null, checkSeq = 0;
  function scheduleCheck() {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(async () => {
      const seq = ++checkSeq, slots = stuffSlotsOf(store.stuffDraft), bot = current();
      let r;
      try { r = await api('/api/stuffs/check', {method: 'POST', body: {bot: bot?.meta.key || '', slots}}); } catch (x) { r = null; if (seq === checkSeq && $('#stuff-check')) $('#stuff-check').innerHTML = `<p class="muted bad small" style="margin:0">${esc(x.message)}</p>`; return; }
      if (seq !== checkSeq || !$('#stuff-check')) return;
      store.stuffCheck = r;
      $('#stuff-check').innerHTML = stuffCheckHtml(r);
      drawDoll();
    }, 250);
  }
  function changed() {
    drawDoll();
    drawStats();
    scheduleCheck();
  }

  let pickerTimer = null;
  let currentPickerItems = [];
  async function loadPicker() {
    const listEl = $('#stuff-picker-list');
    const titleEl = $('#stuff-picker-title');
    if (!listEl) return;
    const slot = store.stuffSlot;
    if (titleEl) titleEl.textContent = `Choisir : ${stuffSlotName(slot)}`;
    const search = $('#stuff-picker-search')?.value.trim() || '';
    const maxLvl = Number($('#stuff-picker-level')?.value) || 200;
    const bot = current();
    const params = new URLSearchParams({slot, maxLevel: maxLvl, q: search});
    if (f.stat) params.set('stat', f.stat);
    if (f.set) params.set('set', '1');
    if (f.owned && bot) params.set('owned', bot.meta.key);
    listEl.innerHTML = '<p class="muted">Recherche en cours...</p>';
    try {
      const data = await api(`/api/stuffs/slot?${params}`);
      currentPickerItems = data.items || [];
      if (!currentPickerItems.length) {
        listEl.innerHTML = `<p class="muted">${f.owned ? "Le bot n'a aucun objet de cet emplacement qui passe ces filtres (sac, et banque si elle est connue)." : 'Aucun objet trouvé pour cet emplacement.'}</p>`;
        return;
      }
      listEl.innerHTML = (data.total > currentPickerItems.length ? `<p class="muted small" style="margin:0 0 4px">${fmt(currentPickerItems.length)} premiers sur ${fmt(data.total)} : affine la recherche.</p>` : '') + currentPickerItems.map(it => {
        const icon = itemIcon(it.id);
        const statsSummary = Object.entries(it.stats || {}).filter(([, v]) => v !== 0).slice(0, 4).map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${STAT_NAMES_FR[k] || k}`).join(' · ');
        return `<button type="button" class="stuff-picker-item" data-picker-id="${it.id}" title="${esc(it.conditions ? `Conditions : ${it.conditions}` : '')}">
          ${icon ? `<img src="${icon}" alt="" loading="lazy">` : '<span class="ms">inventory_2</span>'}
          <div class="p-txt">
            <b>${esc(it.name)} <span class="muted small">niv. ${it.level}</span></b>
            <span>${esc(it.typeName || '')}${it.setName ? ` · <span class="p-set">${esc(it.setName)}</span>` : ''}${statsSummary ? ` · <span class="p-stats">${esc(statsSummary)}</span>` : ''}</span>
          </div>
          ${f.stat && it.stats?.[f.stat] ? `<span class="p-val">+${fmt(it.stats[f.stat])}</span>` : ''}
        </button>`;
      }).join('');
    } catch (e) {
      listEl.innerHTML = `<p class="muted bad">Erreur : ${esc(e.message)}</p>`;
    }
  }

  el.addEventListener('click', e => {
    const delBtn = e.target.closest('[data-stuff-del]');
    if (delBtn) {
      const s = Number(delBtn.dataset.stuffDel);
      delete store.stuffDraft[s];
      changed();
      return;
    }
    const card = e.target.closest('[data-stuff-slot]');
    if (card) {
      const s = Number(card.dataset.stuffSlot);
      store.stuffSlot = s;
      drawDoll();
      loadPicker();
      return;
    }
    const pickerItem = e.target.closest('[data-picker-id]');
    if (pickerItem) {
      const id = Number(pickerItem.dataset.pickerId);
      const it = currentPickerItems.find(x => x.id === id);
      if (it) {
        store.stuffDraft[store.stuffSlot] = it;
        changed();
        const allSlots = [...STUFF_MAIN_SLOTS, ...STUFF_DOFUS_SLOTS].map(s => s[0]);
        const nextEmpty = allSlots.find(s => !store.stuffDraft[s]);
        if (nextEmpty !== undefined && nextEmpty !== store.stuffSlot) {
          store.stuffSlot = nextEmpty;
          drawDoll();
          loadPicker();
        }
      }
      return;
    }
  });

  savedSel.addEventListener('change', () => {
    const s = (store.stuffList || []).find(x => x.id === savedSel.value);
    if (!s) { store.stuffId = null; drawSaved(); return; }
    store.stuffId = s.id;
    store.stuffName = s.name;
    $('#stuff-name').value = s.name;
    store.stuffDraft = Object.fromEntries(Object.entries(s.items).map(([slot, it]) => [slot, it]));
    drawSaved();
    changed();
    toast(`Stuff « ${s.name} » chargé.`);
  });
  $('#stuff-name').addEventListener('input', e => { store.stuffName = e.target.value; });
  $('#stuff-save-btn').addEventListener('click', () => save(false));
  $('#stuff-saveas-btn').addEventListener('click', () => save(true));
  $('#stuff-delete-btn').addEventListener('click', async () => {
    const s = (store.stuffList || []).find(x => x.id === store.stuffId);
    if (!s || !confirm(`Supprimer le stuff « ${s.name} » ?`)) return;
    try {
      await api(`/api/stuffs/${s.id}`, {method: 'DELETE'});
      store.stuffId = null;
      await loadSaved();
      toast(`Stuff « ${s.name} » supprimé (la poupée garde ses objets).`);
    } catch (x) { toast(x.message, true); }
  });

  setSel?.addEventListener('change', () => {
    const setId = Number(setSel.value);
    if (!setId || !store.stuffSets) return;
    const setDef = store.stuffSets.find(s => s.id === setId);
    if (!setDef) return;
    for (const p of setDef.pieces) {
      let slot = null;
      if (p.type === 1) slot = 0;
      else if ([2, 3, 4, 5, 6, 7, 8, 19, 20, 21, 22, 114].includes(p.type)) slot = 1;
      else if (p.type === 9) slot = !store.stuffDraft[2] ? 2 : 4;
      else if (p.type === 10) slot = 3;
      else if (p.type === 11) slot = 5;
      else if (p.type === 16) slot = 6;
      else if (p.type === 17 || p.type === 81) slot = 7;
      else if (p.type === 18) slot = 8;
      else if (p.type === 82) slot = 15;
      else if (p.type === 23) {
        const emptyDofus = [9, 10, 11, 12, 13, 14].find(s => !store.stuffDraft[s]);
        slot = emptyDofus ?? 9;
      }
      if (slot !== null) {
        store.stuffDraft[slot] = {id: p.id, name: p.name, level: p.level, type: p.type, stats: p.stats, set: setId, setName: setDef.name};
      }
    }
    toast(`${/^Panoplie /i.test(setDef.name) ? setDef.name : `Panoplie ${setDef.name}`} appliquée (${setDef.pieces.length} pièces).`);
    changed();
    setSel.value = '';
  });

  // what the bot wears now, with the full details of each item (its sheet only names them)
  $('#stuff-copy-btn')?.addEventListener('click', async () => {
    const b = current();
    const sheet = sheetOf(b?.state);
    if (!sheet?.equipment?.length) return toast('Aucun équipement actuellement sur ce bot.', true);
    let details = new Map();
    try { details = new Map(((await api(`/api/stuffs/items?ids=${sheet.equipment.map(e => e.template).join(',')}`)).items || []).map(it => [it.id, it])); } catch (x) { toast(x.message, true); }
    store.stuffDraft = {};
    for (const e of sheet.equipment) store.stuffDraft[e.slot] = details.get(e.template) || {id: e.template, name: e.name, level: 0, stats: {}, set: -1};
    store.stuffId = null;
    drawSaved();
    toast(`Équipement de ${nameOf(b)} copié (${sheet.equipment.length} objets).`);
    changed();
  });

  $('#stuff-clear-btn')?.addEventListener('click', () => {
    store.stuffDraft = {};
    changed();
    toast('Poupée vidée.');
  });

  $('#stuff-picker-search')?.addEventListener('input', () => {
    clearTimeout(pickerTimer);
    pickerTimer = setTimeout(loadPicker, 300);
  });
  $('#stuff-picker-level')?.addEventListener('change', () => loadPicker());
  $('#stuff-picker-stat')?.addEventListener('change', e => { f.stat = e.target.value; loadPicker(); });
  $('#stuff-picker-set')?.addEventListener('change', e => { f.set = e.target.checked; loadPicker(); });
  $('#stuff-picker-owned')?.addEventListener('change', e => { f.owned = e.target.checked; loadPicker(); });

  $('#stuff-to-craft-btn')?.addEventListener('click', () => {
    const items = Object.values(store.stuffDraft).map(it => ({template: it.id, qty: 1}));
    if (!items.length) return toast('Ajoute au moins un objet sur la poupée.', true);
    stuffToAtelier(items, $('#stuff-name')?.value.trim());
  });

  $('#stuff-equip-bot-btn')?.addEventListener('click', () => equipStuffOnBot(current(), stuffSlotsOf(store.stuffDraft), $('#stuff-name')?.value.trim()));

  changed();
  loadPicker();
  loadSaved();
}

// --- S'équiper tab: what the bot wears, its stuffs and where each piece is (worn, bag, bank), one click to put one on ---
const WHERE_TEXT = {worn: 'porté', bag: 'dans le sac', bank: 'en banque : à sortir de la banque', missing: 'à fabriquer ou acheter'};
function stuffHoldings(b) {
  const worn = new Map(), bag = new Map(), bank = new Map();
  for (const e of sheetOf(b?.state)?.equipment || []) worn.set(e.slot, e.template);
  for (const it of b?.inventory?.items || []) if (it.pos === -1) bag.set(it.template, (bag.get(it.template) || 0) + it.qty);
  for (const [t, q] of b?.inventory?.bank?.items || []) bank.set(t, q);
  return {worn, bag, bank};
}
function pieceWhere(h, slot, template) {
  if (h.worn.get(Number(slot)) === template || [...h.worn.values()].includes(template)) return 'worn';
  if (h.bag.has(template)) return 'bag';
  if (h.bank.has(template)) return 'bank';
  return 'missing';
}
async function renderEquipTab(el) {
  el.innerHTML = `<div class="tab grid-2">
    <div class="panel card">
      <h3>Ce qu'il porte <span class="muted" id="eq-meta"></span></h3>
      <div class="stuff-doll">
        <div class="stuff-grid-main" id="eq-grid-main"></div>
        <div class="muted small" style="margin-top:6px;font-weight:600">Dofus</div>
        <div class="stuff-grid-dofus" id="eq-grid-dofus"></div>
      </div>
      <p class="muted small" style="margin:8px 0 0">Cadenas : l'équipement automatique ne touche plus à cet emplacement (clique pour verrouiller ou déverrouiller). Mettre un stuff verrouille ses emplacements.</p>
    </div>
    <div class="panel card">
      <h3>Mes stuffs <span class="muted" id="eq-count"></span></h3>
      <div id="eq-stuffs" class="eq-stuffs"><p class="muted">Chargement…</p></div>
    </div>
  </div>`;
  el.addEventListener('click', async e => {
    const b = current();
    const lockEl = e.target.closest('[data-eq-lock]');
    if (lockEl && b?.meta.running) {
      const slot = Number(lockEl.dataset.eqLock), locked = lockEl.dataset.locked === '1';
      api(`/api/bots/${encodeURIComponent(b.meta.key)}/equip`, {method: 'POST', body: {action: 'lock', slot, locked: !locked}})
        .then(() => toast(`Emplacement ${stuffSlotName(slot)} ${!locked ? 'verrouillé' : 'déverrouillé'}.`))
        .catch(x => toast(x.message, true));
      return;
    }
    const btn = e.target.closest('[data-eq-apply],[data-eq-craft],[data-eq-edit]');
    const s = btn && (store.stuffList || []).find(x => x.id === (btn.dataset.eqApply || btn.dataset.eqCraft || btn.dataset.eqEdit));
    if (!s) return;
    if (btn.dataset.eqApply) return equipStuffOnBot(b, s.slots, s.name);
    if (btn.dataset.eqCraft) {
      const h = stuffHoldings(b);
      const items = Object.entries(s.slots).filter(([slot, t]) => pieceWhere(h, slot, t) === 'missing').map(([, t]) => ({template: t, qty: 1}));
      return stuffToAtelier(items, s.name);
    }
    if (btn.dataset.eqEdit) {
      store.stuffDraft = Object.fromEntries(Object.entries(s.items));
      store.stuffId = s.id;
      store.stuffName = s.name;
      store.tab = 'stuffs';
      $('#tabs').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.tab === 'stuffs'));
      renderTab();
    }
  });
  try { store.stuffList = (await api('/api/stuffs')).stuffs || []; }
  catch (x) { if ($('#eq-stuffs')) $('#eq-stuffs').innerHTML = `<p class="muted bad">${esc(x.message)}</p>`; return; }
  store.equipSig = null;
  updateEquipTab(current(), true);
}
function updateEquipTab(b, force = false) {
  if (!$('#eq-stuffs')) return;
  const sheet = sheetOf(b?.state);
  // redrawn when what it wears changes, or its bag / bank gets or loses a piece of one of the stuffs (not after every loot)
  const relevant = new Set((store.stuffList || []).flatMap(s => Object.values(s.slots)));
  const held = [...(b?.inventory?.items || []).filter(it => it.pos === -1).map(it => it.template), ...(b?.inventory?.bank?.items || []).map(([t]) => `b${t}`)]
    .filter(t => relevant.has(typeof t === 'number' ? t : Number(t.slice(1)))).sort();
  const sig = JSON.stringify([b?.meta.key, b?.meta.running, !!sheet, sheet?.equipment?.map(e => [e.slot, e.template, e.locked]), held, b?.state?.level, (store.stuffList || []).map(s => s.id + s.updated)]);
  if (!force && sig === store.equipSig) return;
  store.equipSig = sig;
  // the doll: what it wears now
  const worn = new Map((sheet?.equipment || []).map(e => [e.slot, e]));
  const card = ([slot, label]) => {
    const e = worn.get(slot), icon = e ? itemIcon(e.template) : '';
    return `<div class="stuff-slot-card${e ? ' on' : ''}" data-eq-lock="${slot}" data-locked="${e?.locked ? 1 : 0}" title="${esc(e ? `${label} : ${e.name}${e.locked ? ' (verrouillé)' : ''}` : `${label} : vide`)}">
      ${icon ? `<img src="${icon}" alt="">` : `<span class="s-lbl${e ? ' named' : ''}">${esc(e ? e.name : label)}</span>`}${e?.locked ? '<span class="ms s-lock">lock</span>' : ''}
    </div>`;
  };
  $('#eq-grid-main').innerHTML = STUFF_MAIN_SLOTS.map(card).join('');
  $('#eq-grid-dofus').innerHTML = STUFF_DOFUS_SLOTS.map(card).join('');
  $('#eq-meta').textContent = !b ? '' : !b.meta.running ? 'bot arrêté' : sheet ? `${worn.size} / 16 pièce(s)` : 'fiche en attente';
  // the stuffs, with where each piece is
  const list = store.stuffList || [], h = stuffHoldings(b);
  $('#eq-count').textContent = list.length ? `${list.length}` : '';
  if (!list.length) { $('#eq-stuffs').innerHTML = '<p class="muted" style="margin:0">Aucun stuff enregistré : compose-en un dans l\'onglet Stuffs puis « Enregistrer ».</p>'; return; }
  $('#eq-stuffs').innerHTML = list.map(s => {
    const pieces = Object.entries(s.slots).map(([slot, t]) => ({slot: Number(slot), template: t, item: s.items[slot], where: pieceWhere(h, slot, t)}));
    const n = {worn: 0, bag: 0, bank: 0, missing: 0};
    for (const p of pieces) n[p.where]++;
    const sum = [n.worn && `${n.worn} porté(s)`, n.bag && `${n.bag} dans le sac`, n.bank && `${n.bank} en banque`, n.missing && `${n.missing} à obtenir`].filter(Boolean).join(' · ');
    return `<div class="eq-stuff">
      <div class="eq-head"><b>${esc(s.name)}</b><span class="muted small">${pieces.length} pièce(s)</span></div>
      <div class="eq-icons">${pieces.map(p => `<span class="eq-piece ${p.where}" title="${esc(`${stuffSlotName(p.slot)} : ${p.item?.name || `objet ${p.template}`} (${WHERE_TEXT[p.where]})`)}">${itemIcon(p.template) ? `<img src="${itemIcon(p.template)}" alt="">` : '<span class="ms">inventory_2</span>'}</span>`).join('')}</div>
      <div class="eq-sum">${sum}</div>
      <div class="stuff-check" id="eq-check-${s.id}"></div>
      <div class="eq-actions">
        <button type="button" class="btn small primary" data-eq-apply="${s.id}"${!b?.meta.running || n.worn === pieces.length || !n.bag ? ' disabled' : ''} title="${!b?.meta.running ? 'Le bot doit tourner' : n.worn === pieces.length ? 'Il porte déjà tout ce stuff' : !n.bag ? "Aucune pièce de ce stuff dans son sac" : 'Il met les pièces de son sac'}"><span class="ms">shield_person</span>Équiper</button>
        ${n.missing ? `<button type="button" class="btn small" data-eq-craft="${s.id}"><span class="ms">handyman</span>Fabriquer ce qui manque</button>` : ''}
        <button type="button" class="btn small" data-eq-edit="${s.id}"><span class="ms">edit</span>Modifier</button>
      </div>
    </div>`;
  }).join('');
  // what it can wear of each stuff (levels, conditions)
  for (const s of list) {
    api('/api/stuffs/check', {method: 'POST', body: {bot: b?.meta.key || '', slots: s.slots}})
      .then(r => { const box = $(`#eq-check-${s.id}`); if (box) box.innerHTML = stuffCheckHtml(r); })
      .catch(() => {});
  }
}

// --- Hero team (Équipe tab): the game's hero mode (DracoHeroes) run from the app -----------------------------------------
// Characters of the bot's OTHER game accounts (same Draco account) join each of its fights and the server's AI plays their
// turns; the bot reads and changes its team through the "Mes héros" window of the Draco client (ZDH…, draco-bot.mjs).
const heroCard = (c, extra = '') => `<div class="hero-chip" title="${esc(`${c.name} — ${CLASS_NAMES[c.classId] || ''} niveau ${c.level}${c.account ? ` · compte ${c.account}` : ''}`)}">
    <img src="${classIcon(c.classId, c.sex)}" alt=""><div><b>${esc(c.name)}</b><span>${CLASS_NAMES[c.classId] || ''} ${c.level}${c.account ? ` · ${esc(c.account)}` : ''}</span></div>${extra}</div>`;

function renderTeamTab(el) {
  el.innerHTML = `<div class="tab">
    <div class="panel card">
      <h3>Équipe actuelle <span class="muted" id="team-meta"></span></h3>
      <div id="team"></div>
    </div>
    <div class="panel card" id="team-builder-card">
      <h3>Composer l'équipe complète <span class="muted" id="builder-meta"></span></h3>
      <div id="team-builder"><p class="muted">Chargement de la composition…</p></div>
    </div>
  </div>`;
  $('#team').addEventListener('click', teamAction);
  $('#team').addEventListener('change', teamToggle);
  $('#team').addEventListener('submit', teamCreate);
  $('#team-builder').addEventListener('click', teamBuilderAction);
  $('#team-builder').addEventListener('change', teamBuilderChange);
}

function updateTeam(b) {
  const el = $('#team');
  if (!el || !b) return;
  const s = b.state || {}, t = s.team, o = s.options || {}, running = b.meta.running;
  let html;
  if (!running) html = '<p class="muted" style="margin:0">Le bot est arrêté : relance-le pour gérer son équipe de héros.</p>';
  else if (t === undefined) html = '<p class="wm-warn" style="margin:0">Ce bot a été lancé avant le mode héros : arrête-le puis relance-le pour lui donner une équipe.</p>';
  else if (!t) html = '<p class="muted" style="margin:0">Lecture de son équipe en jeu…</p>';
  else {
    const full = t.heroes.length >= t.max;
    const others = [...store.bots.values()].filter(x => x !== b && x.meta.running && x.state?.id && !t.heroes.some(h => h.id === x.state.id));
    const HUNT_MODES = [
      ['moyen', 'Moyen (recommandé) : moyenne de l\'équipe, tout le monde progresse'],
      ['faible', 'Prudent : niveau du héros le plus faible pour qu\'il survive'],
      ['chef', 'Chef seul : niveau du chef (les héros faibles risquent de mourir)']
    ];
    html = `<p class="hint" style="margin-top:0">Mode héros : jusqu'à ${t.max} personnages de ses <b>autres</b> comptes combattent avec lui. L'IA joue leurs tours et ils ne meurent pas sur la carte.</p>
      <div class="hero-team">${heroCard({...t.leader, name: nameOf(b), account: ''}, '<em class="lead">chef</em>')}${t.heroes.map(h => heroCard(h, `<button class="btn icon small" type="button" data-hero-remove="${h.id}" title="Retirer de l'équipe" aria-label="Retirer ${esc(h.name)}"><span class="ms">close</span></button>`)).join('')}</div>
      ${t.queued ? `<p class="wm-warn">${t.queued} changement(s) en attente de la fin du combat.</p>` : ''}
      <div class="form-grid" style="margin:14px 0 6px">
        <label class="field"><span>Niveau des monstres chassés en équipe</span>
          <select data-hero-opt-select="teamHunt">
            ${HUNT_MODES.map(([val, lbl]) => `<option value="${val}" ${(o.teamHunt || 'moyen') === val ? 'selected' : ''}>${lbl}</option>`).join('')}
          </select>
        </label>
      </div>
      <p class="hint" style="margin:0 0 10px">En ce moment : chasse au niveau <b>${t.huntLevel || s.level || 1}</b>${t.heroes.length ? ` (équipe de ${t.heroes.length + 1} persos)` : ''}.${t.heroDeaths ? ` <span class="bad">Héros tombés en combat : ${t.heroDeaths}</span>.` : ''}</p>
      ${t.heroes.length ? `<div class="form-grid" style="margin:8px 0 4px">
        <label class="check"><input type="checkbox" data-hero-opt="heroLoot" ${o.heroLoot !== false ? 'checked' : ''}><span>Il ramasse le butin et les kamas de ses héros (et vend tout à l'HDV)</span></label>
        <label class="check"><input type="checkbox" data-hero-opt="heroHeal" ${o.heroHeal !== false ? 'checked' : ''}><span>Ses héros sont soignés après chaque combat</span></label></div>` : ''}
      ${others.length ? `<div class="list compact" style="margin-top:10px">${others.map(x => `<div class="item-row"><span>${esc(nameOf(x))} <span class="muted">joue avec son propre bot (compte ${esc(x.meta.account)})</span></span><button class="btn small" type="button" data-hero-bot="${esc(x.meta.key)}" ${full ? 'disabled' : ''}><span class="ms">group_add</span>En faire un héros</button></div>`).join('')}</div>` : ''}
      ${t.accounts.length ? `<details class="more" data-hero-details style="margin-top:10px"><summary>Créer un nouveau héros sur un compte</summary>
        <form class="hero-create form-grid">
          <label class="field"><span>Compte de jeu</span><select name="account">${t.accounts.map(a => `<option value="${a.id}">${esc(a.name)} (${a.characters} perso.)</option>`).join('')}</select></label>
          <label class="field"><span>Nom</span><input type="text" name="name" placeholder="3 à 20 lettres" maxlength="20" required></label>
          <label class="field"><span>Classe</span><select name="classe">${CLASS_KEYS.map((k, i) => `<option value="${k}">${CLASS_NAMES[i + 1]}</option>`).join('')}</select></label>
          <label class="field"><span>Sexe</span><select name="sex"><option value="0">Masculin</option><option value="1">Féminin</option></select></label>
          <div class="row"><button class="btn primary" type="submit"><span class="ms">person_add</span>Créer et ajouter</button></div>
        </form></details>` : `<p class="hint" style="margin-top:10px">Pour créer un héros, il faut un autre compte de jeu sur le même compte Draco que celui du bot : crée-en sur le site ou dans le launcher (« comptes en 1 clic »), puis relis l'équipe.</p>`}
      <div class="row" style="margin-top:10px"><button class="btn small" type="button" data-hero-refresh title="Relit l'équipe, les personnages disponibles et les comptes de jeu (hors combat)"><span class="ms">refresh</span>Relire l'équipe en jeu</button>${t.heroes.length ? `<button class="btn danger" type="button" data-hero-clear><span class="ms">group_remove</span>Le faire combattre seul</button>` : ''}</div>`;
  }
  const meta = $('#team-meta');
  if (meta) meta.textContent = t ? `${t.heroes.length}/${t.max} héros` : '';
  if (el.dataset.html !== html) {
    const form = el.querySelector('.hero-create'), open = !!el.querySelector('[data-hero-details]')?.open;
    const values = form ? Object.fromEntries([...form.elements].filter(x => x.name).map(x => [x.name, x.value])) : null;
    el.innerHTML = html;
    el.dataset.html = html;
    const details = el.querySelector('[data-hero-details]'), form2 = el.querySelector('.hero-create');
    if (details && open) details.open = true;
    if (form2 && values) for (const [k, v] of Object.entries(values)) if (form2.elements[k] && [...(form2.elements[k].options || [{value: v}])].some(op => op.value === v)) form2.elements[k].value = v;
  }
  updateTeamBuilder(b);
}

function updateTeamBuilder(b) {
  const el = $('#team-builder');
  if (!el || !b) return;
  const s = b.state || {}, t = s.team, running = b.meta.running;
  if (!running || !t) {
    el.innerHTML = '<p class="muted" style="margin:0">Lance le bot pour composer et valider son équipe.</p>';
    return;
  }
  const allPool = [];
  const inTeam = new Set(t.heroes.map(h => h.id));
  for (const h of t.heroes) allPool.push({...h, selected: true});
  for (const c of t.candidates) if (!inTeam.has(c.id)) allPool.push({...c, selected: false});
  allPool.sort((a, c) => (a.account || '').localeCompare(c.account || '') || c.level - a.level);

  const byAccount = new Map();
  for (const p of allPool) {
    const acc = p.account || 'Autre';
    if (!byAccount.has(acc)) byAccount.set(acc, []);
    byAccount.get(acc).push(p);
  }

  let html = `<p class="hint" style="margin-top:0">Coche les personnages de tes autres comptes que tu souhaites dans l'équipe (1 max par compte, jusqu'à ${t.max} héros au total) puis clique sur <b>Appliquer l'équipe complète</b> pour que le bot les ajoute et parte farmer avec eux.</p>`;
  html += `<div class="team-accounts-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin:12px 0">`;
  for (const [acc, chars] of byAccount) {
    html += `<div class="panel" style="padding:10px;border-radius:10px;background:var(--panel-2);border:1px solid var(--line)">
      <b style="font-size:13px;display:block;margin-bottom:6px"><span class="ms" style="font-size:16px;vertical-align:-3px;color:var(--gold)">account_circle</span> Compte ${esc(acc)}</b>
      <div style="display:grid;gap:6px">
        <label class="check" style="font-size:12.5px"><input type="radio" name="builder-acc-${esc(acc)}" data-builder-acc="${esc(acc)}" value="0" ${chars.every(c => !c.selected) ? 'checked' : ''}><span><i class="muted">Aucun héros sur ce compte</i></span></label>
        ${chars.map(c => `
          <label class="check" style="font-size:12.5px;display:flex;align-items:center;gap:6px">
            <input type="radio" name="builder-acc-${esc(acc)}" data-builder-acc="${esc(acc)}" value="${c.id}" ${c.selected ? 'checked' : ''}>
            <img src="${classIcon(c.classId, c.sex)}" alt="" style="width:20px;height:20px;border-radius:4px">
            <span><b>${esc(c.name)}</b> (${CLASS_NAMES[c.classId] || ''} niv. ${c.level})</span>
          </label>
        `).join('')}
      </div>
    </div>`;
  }
  html += `</div>`;

  html += `<div class="row" style="margin-top:14px;gap:8px">
    <button class="btn primary" type="button" data-builder-apply><span class="ms">group_add</span>Appliquer l'équipe complète</button>
    <button class="btn" type="button" data-builder-max title="Sélectionne automatiquement le plus haut niveau de chaque compte"><span class="ms">auto_fix_high</span>Équipe max (hauts niveaux)</button>
    <button class="btn danger" type="button" data-builder-none><span class="ms">clear_all</span>Tout décocher</button>
  </div>`;

  const bMeta = $('#builder-meta');
  if (bMeta) bMeta.textContent = `${byAccount.size} compte(s) disponible(s)`;
  if (el.dataset.html !== html) {
    el.innerHTML = html;
    el.dataset.html = html;
  }
}

function teamBuilderChange(e) {
  // Radio change within an account group
}

async function teamBuilderAction(e) {
  const btn = e.target.closest('button');
  if (!btn) return;
  const b = current();
  if (!b?.meta.running) return toast('Le bot doit tourner pour modifier son équipe.', true);

  if (btn.dataset.builderApply !== undefined) {
    const selected = [];
    document.querySelectorAll('#team-builder input[type="radio"]:checked').forEach(r => {
      const val = Number(r.value);
      if (val > 0) selected.push(val);
    });
    if (selected.length > (b.state?.team?.max || 7)) {
      return toast(`Trop de héros sélectionnés (maximum ${b.state?.team?.max || 7}).`, true);
    }
    await heroApi({action: 'set', ids: selected}, `Équipe mise à jour (${selected.length} héros). Le bot farm avec eux.`);
  } else if (btn.dataset.builderMax !== undefined) {
    const byAcc = new Map();
    document.querySelectorAll('#team-builder input[type="radio"]').forEach(r => {
      const acc = r.dataset.builderAcc;
      const val = Number(r.value);
      if (val > 0) {
        if (!byAcc.has(acc)) byAcc.set(acc, []);
        byAcc.get(acc).push(r);
      }
    });
    for (const [, radios] of byAcc) {
      if (radios.length) radios[0].checked = true; // first radio in our sorted list is highest level
    }
    toast('Composition hauts niveaux sélectionnée. Clique sur « Appliquer l\'équipe complète » pour valider.');
  } else if (btn.dataset.builderNone !== undefined) {
    document.querySelectorAll('#team-builder input[type="radio"][value="0"]').forEach(r => { r.checked = true; });
    toast('Tous les héros décochés. Clique sur « Appliquer » pour confirmer.');
  }
}

/**
 * The team shown is the one the bot read in the game at its start or at its last change. Opening the tab reads it again
 * when it is over 30 s old (one ZDH packet): the game accounts made since — accounts in one click — then appear in
 * "Créer un nouveau héros". Never during a fight (the server refuses team packets there, the bot would only queue it),
 * at most once every 10 s.
 */
function refreshTeam(b, force = false) {
  const s = b?.state, team = s?.team;
  if (!b?.meta.running || !team || s.fight) return false;
  if (!force && (s.now || Date.now()) - (team.at || 0) < 30_000) return false; // both on the bot's clock
  store.teamAsked ||= {};
  if (Date.now() - (store.teamAsked[b.meta.key] || 0) < 10_000) return false;
  store.teamAsked[b.meta.key] = Date.now();
  api(`/api/bots/${encodeURIComponent(b.meta.key)}/heroes`, {method: 'POST', body: {action: 'refresh'}}).catch(() => {});
  return true;
}

async function heroApi(body, ok) {
  const b = current();
  if (!b?.meta.running) return toast('Le bot doit tourner pour changer son équipe.', true);
  try { await api(`/api/bots/${encodeURIComponent(b.meta.key)}/heroes`, {method: 'POST', body}); if (ok) toast(ok); }
  catch (x) { toast(x.message, true); }
}

function teamAction(e) {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.heroAdd) return heroApi({action: 'add', ids: [Number(t.dataset.heroAdd)]}, 'Il rejoint l\'équipe.');
  if (t.dataset.heroRemove) return heroApi({action: 'remove', id: Number(t.dataset.heroRemove)}, 'Il quitte l\'équipe.');
  if (t.dataset.heroClear !== undefined) { if (confirm('Retirer tous les héros de son équipe ?')) heroApi({action: 'clear'}, 'Il combattra seul.'); return; }
  if (t.dataset.heroRefresh !== undefined) {
    const b = current();
    if (b?.state?.fight) return toast("Il est en combat : relis l'équipe juste après (le serveur ne la donne pas pendant un combat).", true);
    return toast(refreshTeam(b, true) ? 'Équipe relue en jeu.' : 'Équipe déjà relue il y a quelques secondes.');
  }
  if (t.dataset.heroBot) heroFromBot(t.dataset.heroBot);
}

/** Another running bot of the same Draco account becomes a hero: its bot stops (after its fight), then it joins. */
async function heroFromBot(key) {
  const leader = current(), other = store.bots.get(key);
  if (!leader || !other?.state?.id) return;
  if (!confirm(`Arrêter le bot de ${nameOf(other)} (après son combat) pour qu'il rejoigne l'équipe de ${nameOf(leader)} comme héros ?`)) return;
  const id = other.state.id;
  try { await api(`/api/bots/${encodeURIComponent(key)}/stop`, {method: 'POST', body: {}}); } catch (x) { return toast(x.message, true); }
  toast(`${nameOf(other)} rejoindra l'équipe dès que son bot sera arrêté.`);
  for (let i = 0; i < 240 && store.bots.get(key)?.meta.running; i++) await new Promise(r => setTimeout(r, 2000)); // the end of its fight
  if (store.bots.get(key)?.meta.running) return toast(`${nameOf(other)} n'est pas encore arrêté : ajoute-le plus tard.`, true);
  await new Promise(r => setTimeout(r, 3000)); // the server lets its account go
  try { await api(`/api/bots/${encodeURIComponent(leader.meta.key)}/heroes`, {method: 'POST', body: {action: 'add', ids: [id]}}); toast(`${nameOf(other)} rejoint l'équipe de ${nameOf(leader)}.`); }
  catch (x) { toast(x.message, true); }
}

function teamToggle(e) {
  const opt = e.target.dataset?.heroOpt;
  const selOpt = e.target.dataset?.heroOptSelect;
  const b = current();
  if (!b?.meta.running) return;
  if (opt) {
    api(`/api/bots/${encodeURIComponent(b.meta.key)}/set`, {method: 'POST', body: {options: {[opt]: e.target.checked}}}).then(() => toast('Réglage de l\'équipe appliqué.')).catch(x => toast(x.message, true));
  } else if (selOpt) {
    api(`/api/bots/${encodeURIComponent(b.meta.key)}/set`, {method: 'POST', body: {options: {[selOpt]: e.target.value}}}).then(() => toast('Niveau de chasse de l\'équipe appliqué.')).catch(x => toast(x.message, true));
  }
}

function teamCreate(e) {
  if (!e.target.matches('.hero-create')) return;
  e.preventDefault();
  const f = e.target;
  heroApi({action: 'create', account: Number(f.elements.account.value), name: f.elements.name.value.trim(), classe: f.elements.classe.value, female: f.elements.sex.value === '1'}, 'Création du héros demandée : il rejoint l\'équipe s\'il y a de la place.');
  f.elements.name.value = '';
}

// --- Log --------------------------------------------------------------------------------------------------------------
function logClass(t) {
  if (/^(Victoire|Objectif atteint|Niveau \d+)/.test(t)) return 'win';
  if (/(Défaite|Erreur|refusé|Arrêt|fermé|introuvable|Trop|impossible)/i.test(t)) return 'bad';
  if (/^(J'attaque|Le combat commence)/.test(t)) return 'act';
  if (/^(Je pars|En route|Le passage)/.test(t)) return 'move';
  if (/^\s/.test(t)) return 'sub';
  return '';
}
function matchesLogFilter(l) {
  const t = String(l?.text || '');
  const f = store.logFilter || 'all';
  if (f === 'combat' && !/(Victoire|Défaite|J'attaque|Le combat|combat|Tour \d+|est vaincu|sur moi\.|sur .+\.$|coup critique|Échec critique|Tacle\s*:|Défi |Placement\s*:|lance |mort)/i.test(t)) return false;
  if (f === 'error' && logClass(t) !== 'bad') return false;
  if (f === 'hdv' && !/(HDV|vente|vendu|annonce|banque|kamas)/i.test(t)) return false;
  if (f === 'move' && !/(Je pars|En route|Le passage|Carte |zaap|arrivée)/i.test(t)) return false;
  const q = (store.logQuery || '').trim().toLowerCase();
  if (q && !t.toLowerCase().includes(q)) return false;
  return true;
}
function updateLogCount(shown, total, groups = null) {
  const el = $('#log-count');
  if (!el) return;
  const base = shown === total ? `${total} ligne${total > 1 ? 's' : ''}` : `${shown} / ${total}`;
  el.textContent = groups !== null && groups < shown ? `${base} (${groups} regroupées)` : base;
}
const logLine = l => `<div class="${logClass(l.text)}" data-raw="${esc(l.text)}" data-first="${l.time}" data-count="1"><time>${clock(l.time)}</time><span class="log-txt">${esc(l.text)}</span></div>`;
function groupLogRows(list) {
  const out = [];
  for (const l of list) {
    const prev = out[out.length - 1];
    if (prev && prev.text === l.text) {
      prev.lastTime = l.time;
      prev.count++;
    } else {
      out.push({text: l.text, firstTime: l.time, lastTime: l.time, count: 1});
    }
  }
  return out;
}
const groupedLogLine = g => `<div class="${logClass(g.text)}${g.count > 1 ? ' log-grouped' : ''}" data-raw="${esc(g.text)}" data-first="${g.firstTime}" data-count="${g.count}"><time>${g.count > 1 ? `${clock(g.firstTime)}→${clock(g.lastTime)}` : clock(g.firstTime)}</time><span class="log-txt">${esc(g.text)}</span>${g.count > 1 ? ` <span class="repeat-badge">×${g.count}</span>` : ''}</div>`;
function renderLogList() {
  const log = $('#log');
  if (!log) return;
  const all = current()?.logs || [];
  const filtered = all.filter(matchesLogFilter);
  if (store.logGroup) {
    const grouped = groupLogRows(filtered);
    updateLogCount(filtered.length, all.length, grouped.length);
    log.innerHTML = grouped.length ? grouped.map(groupedLogLine).join('') : '<p class="muted" style="margin:6px">Aucune ligne ne correspond au filtre.</p>';
  } else {
    updateLogCount(filtered.length, all.length);
    log.innerHTML = filtered.length ? filtered.map(logLine).join('') : '<p class="muted" style="margin:6px">Aucune ligne ne correspond au filtre.</p>';
  }
  log.scrollTop = log.scrollHeight;
  const btn = $('#log-bottom');
  if (btn) btn.hidden = true;
}
function appendLog(line) {
  const log = $('#log');
  if (!log) return;
  const all = current()?.logs || [];
  const filteredCount = all.filter(matchesLogFilter).length;
  if (!matchesLogFilter(line)) {
    updateLogCount(filteredCount, all.length, store.logGroup ? log.querySelectorAll(':scope > div').length : null);
    return;
  }
  const empty = log.querySelector(':scope > p.muted');
  if (empty) empty.remove();
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  const lastEl = store.logGroup ? log.lastElementChild : null;
  if (lastEl && lastEl.tagName === 'DIV' && lastEl.dataset.raw === line.text) {
    const count = (Number(lastEl.dataset.count) || 1) + 1;
    const firstTime = Number(lastEl.dataset.first) || line.time;
    lastEl.dataset.count = String(count);
    lastEl.classList.add('log-grouped');
    const timeEl = lastEl.querySelector('time');
    if (timeEl) timeEl.textContent = `${clock(firstTime)}→${clock(line.time)}`;
    let badge = lastEl.querySelector('.repeat-badge');
    if (!badge) { badge = document.createElement('span'); badge.className = 'repeat-badge'; lastEl.append(' ', badge); }
    badge.textContent = `×${count}`;
  } else {
    log.insertAdjacentHTML('beforeend', logLine(line));
    while (log.children.length > 500) log.firstChild.remove();
  }
  updateLogCount(filteredCount, all.length, store.logGroup ? log.querySelectorAll(':scope > div').length : null);
  if (atBottom) {
    log.scrollTop = log.scrollHeight;
    const btn = $('#log-bottom');
    if (btn) btn.hidden = true;
  } else {
    const btn = $('#log-bottom');
    if (btn) btn.hidden = false;
  }
}

// --- Summary ----------------------------------------------------------------------------------------------------------
function updateTiles(b) {
  const el = $('#tiles');
  const sum = b.state?.summary;
  if (!el || !sum) { if (el) el.innerHTML = '<p class="muted">En attente des premières données…</p>'; return; }
  const ms = (b.meta.ended || Date.now()) - sum.started, hours = Math.max(ms / 3600000, 1 / 60);
  const tile = (icon, k, v, s = '', cls = '') => `<div class="tile${cls ? ` ${cls}` : ''}"><div class="k"><span class="ms" style="font-size:17px">${icon}</span>${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const fi = b.meta.running && b.state?.fight ? fightInfo(b) : null;
  const fightTile = fi ? tile(
    fi.severity === 'stalled' ? 'warning' : fi.severity === 'long' ? 'schedule' : 'swords',
    'Combat en cours',
    esc(fi.f.started ? `T${fi.turn} · ${fi.durCompact}` : `Plac. · ${fi.durCompact}`),
    esc(`${fi.foeLabel}${fi.aliveSummons.length ? ` (${fi.aliveSummons.length} invoc.)` : ''}${fi.secPerTurn ? ` · ~${fi.secPerTurn} s/tour` : ''}`),
    fi.severity !== 'normal' ? `tile-${fi.severity}` : ''
  ) : '';
  el.innerHTML = [
    fightTile,
    tile('swords', 'Combats', fmt(sum.fights), `${fmt(sum.wins)} victoire(s), ${fmt(sum.losses)} défaite(s)`, 'tile-combat'),
    tile('trending_up', 'XP gagnée', fmt(sum.xp), `${fmt(sum.xp / hours)} / heure`, 'tile-xp'),
    tile('payments', 'Kamas gagnés', fmt(sum.kamas), `${fmt(sum.kamas / hours)} / heure`, 'tile-gold'),
    tile('inventory_2', 'Objets ramassés', fmt(sum.items), `${fmt(sum.items / hours)} / heure`, 'tile-bag'),
    tile('map', 'Cartes visitées', fmt(sum.maps), '', 'tile-map'),
    tile('sell', 'Mis en vente', fmt(sum.listed || 0), 'lot(s) à l\'hôtel de vente', 'tile-hdv'),
    tile('savings', 'Ventes HDV', kamas(sum.sold || 0), `${fmt((sum.sold || 0) / hours)} / heure`, 'tile-gold'),
    tile('schedule', 'Durée', duration(ms), b.meta.running ? 'en cours' : 'terminée', 'tile-time'),
  ].filter(Boolean).join('') + xpCurve(b);
}
/** XP gained during this session, as seen by this page (points collected from the live updates). */
function xpCurve(b) {
  const pts = b.xp || [];
  if (pts.length < 2) return '';
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t, x0 = pts[0].xp, x1 = pts[pts.length - 1].xp;
  if (t1 <= t0 || x1 <= x0) return '';
  const W = 600, H = 120;
  const line = pts.map(p => `${((p.t - t0) / (t1 - t0) * W).toFixed(1)},${(H - (p.xp - x0) / (x1 - x0) * (H - 8) - 4).toFixed(1)}`).join(' ');
  return `<div class="tile curve"><div class="k"><span class="ms" style="font-size:17px">show_chart</span>XP gagnée depuis l'ouverture de cette page</div>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polygon class="area" points="0,${H} ${line} ${W},${H}"/><polyline class="line" points="${line}"/></svg>
    <div class="s">+${fmt(x1 - x0)} XP en ${duration(t1 - t0)}</div></div>`;
}
async function loadHistory() {
  const el = $('#history');
  if (!el) return;
  if (!store.history) store.history = (await api('/api/history').catch(() => ({history: []}))).history.filter(h => h.fights || h.maps); // not the starts that failed
  if (!$('#history')) return;
  if (!store.history.length) { el.innerHTML = '<p class="muted" style="margin:0">Aucune session terminée pour l\'instant.</p>'; return; }
  el.innerHTML = `<table class="history"><thead><tr><th>Fin</th><th>Personnage</th><th>Niveau</th><th class="n">Combats</th><th class="n">XP</th><th class="n">Kamas</th><th class="n">Objets</th><th class="n">Durée</th></tr></thead><tbody>
    ${store.history.map(h => `<tr><td>${new Date(h.ended).toLocaleString('fr-FR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'})}</td><td>${esc(h.character)}</td><td>${h.level ?? '–'}</td>
      <td class="n">${fmt(h.wins)} / ${fmt(h.fights)}</td><td class="n">${fmt(h.xp)}</td><td class="n">${fmt(h.kamas)}</td><td class="n">${fmt(h.items)}</td><td class="n">${duration(h.ended - h.started)}</td></tr>`).join('')}
  </tbody></table>`;
}

// --- Settings (built once per opening: live updates never wipe what is being typed) -------------------------------
const OPTION_FIELDS = [
  ['minLevel', 'Niveau min. des cartes de chasse', 'auto'], ['maxLevel', 'Niveau max. des cartes de chasse', 'auto'],
  ['factor', 'Facteur (niveau total des groupes)', '1.2'], ['maxMonsters', 'Monstres max. par groupe', '8'],
  ['rest', 'Se repose sous (% de vie)', '50'], ['maxFights', "S'arrête après (combats)", 'jamais'], ['maxMinutes', "S'arrête après (minutes)", 'jamais'],
];
function optionInputs(values = {}, prefix = 'opt') {
  return `<div class="form-grid">${OPTION_FIELDS.map(([key, label, ph]) => `<label class="field"><span>${label}</span><input type="number" step="any" min="0" name="${prefix}-${key}" placeholder="${ph}" value="${values[key] ?? ''}"></label>`).join('')}</div>`;
}
function readOptions(root, prefix = 'opt') {
  const out = {};
  for (const [key] of OPTION_FIELDS) { const v = root.querySelector(`[name="${prefix}-${key}"]`)?.value.trim(); out[key] = v === '' || v === undefined ? null : Number(v); }
  return out;
}
const SETTING_GROUPS = [['chasse', 'explore', 'Chasse'], ['combat', 'swords', 'Combat'], ['progression', 'trending_up', 'Progression'], ['vente', 'sell', 'Vente'], ['planning', 'schedule', 'Planning'], ['alertes', 'notifications', 'Alertes']];
function renderSettings(el) {
  const b = current(), s = b?.state || {}, o = s.options || {}, running = b?.meta.running;
  try { store.setTab ||= localStorage.getItem('dbot-settings') || 'chasse'; } catch { store.setTab ||= 'chasse'; }
  el.innerHTML = `<div class="tab settings">
    <nav class="subnav" id="set-nav">${SETTING_GROUPS.map(([id, icon, label]) => `<button type="button" class="chip${store.setTab === id ? ' on' : ''}" data-group-tab="${id}"><span class="ms">${icon}</span>${label}</button>`).join('')}</nav>
    <div class="panel card" data-group="chasse"><h3>Envoyer le bot quelque part</h3>
      <div class="row"><label class="field grow"><span>Carte (numéro) ou coordonnées</span><input type="text" id="goto" placeholder="ex. 4,-19 ou 7411" ${running ? '' : 'disabled'}></label>
        <button class="btn primary" id="goto-btn" ${running ? '' : 'disabled'}><span class="ms">near_me</span>Y aller</button>
        <button class="btn" data-action="cancel-goal" id="cancel-goal" ${running && s.goal ? '' : 'hidden'}><span class="ms">close</span>Annuler l'objectif</button></div>
      <p class="hint">Il y va en enchaînant les changements de carte, puis reprend la chasse autour. Tu peux aussi toucher une carte sur le plan, onglet Carte.</p></div>
    <div class="panel card" data-group="chasse"><h3>Réglages de chasse <span class="muted" id="range-info"></span></h3>
      <form id="opts-form">${optionInputs(o)}
        <div class="row" style="margin-top:12px"><button class="btn primary" type="submit" ${running ? '' : 'disabled'}><span class="ms">check</span>Appliquer sans relancer</button></div></form>
      <p class="hint">Vide = réglage automatique. Facteur : il n'attaque que les groupes dont la somme des niveaux est au plus son niveau × facteur. Après une défaite il le baisse de 20 %, puis le remonte après 3 victoires de suite.</p></div>
    <div class="panel card" data-group="combat"><h3>Stratégie de combat <span class="muted" id="style-info"></span></h3>
      <form id="strategy-form">
        <div class="form-grid">
          <label class="field"><span>Style</span><select name="fightStyle">${[['auto', 'Auto : à distance s\'il a la portée, offensif sinon, prudent quand sa vie baisse'], ['offensif', 'Offensif : au contact, frappe le plus possible'], ['prudent', 'Prudent : là où il prend le moins de coups'], ['distance', 'À distance : à sa portée, hors d\'atteinte si possible']].map(([v, l]) => `<option value="${v}" ${(o.fightStyle || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="field"><span>Cible prioritaire</span><select name="targetPriority">${[['auto', 'Auto : ceux qui frappent fort, puis achever'], ['dangereux', 'Le plus dangereux d\'abord'], ['faible', 'Le plus faible d\'abord (achever)'], ['proche', 'Le plus proche']].map(([v, l]) => `<option value="${v}" ${(o.targetPriority || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="field"><span>Se soigne en priorité sous (% de vie)</span><input type="number" name="healBelow" min="0" max="100" step="5" value="${o.healBelow ?? 50}"></label>
          <label class="field"><span>Joue prudent sous (% de vie)</span><input type="number" name="fleeBelow" min="0" max="100" step="5" value="${o.fleeBelow ?? 35}"></label>
        </div>
        <div class="muted" style="font-size:13px;margin:14px 0 8px;font-weight:500">Sorts qu'il peut lancer (décoche pour interdire)</div>
        <div class="spell-checks">${spellChecks(s, o)}</div>
        <div class="row" style="margin-top:12px"><button class="btn primary" type="submit" ${running ? '' : 'disabled'}><span class="ms">check</span>Appliquer</button></div>
      </form>
      <p class="hint">À chaque tour il cherche la case d'où il fait le plus de dégâts sur tout le tour (morts comprises), en visant d'abord les monstres qui frappent le plus fort. Il lance un boost quand il rapporte plus que le sort qu'il remplace. Ensuite il se place selon le style, en tenant compte de ce que chaque monstre peut lui faire (ses sorts, ses PA et PM, sa portée).</p></div>
    <div class="panel card" data-group="chasse"><h3>Chasse ciblée et arrêts</h3>
      <form id="hunt-form">
        <div class="form-grid">
          <label class="field"><span>Ne chasser que ces monstres</span><input type="text" list="monster-list" data-list="onlyMonsters" placeholder="nom du monstre puis Entrée" autocomplete="off"></label>
          <label class="field"><span>Ne jamais attaquer ces monstres</span><input type="text" list="monster-list" data-list="avoidMonsters" placeholder="nom du monstre puis Entrée" autocomplete="off"></label>
        </div>
        <div class="monster-lists"><div><div class="muted small">Chassés</div><div class="chips" id="chips-onlyMonsters"></div></div><div><div class="muted small">Évités</div><div class="chips" id="chips-avoidMonsters"></div></div></div>
        <datalist id="monster-list"></datalist>
        <div class="form-grid">
          <label class="field"><span>Rester autour de (carte ou x,y)</span><input type="text" name="zoneCenter" placeholder="partout" value="${esc(o.zoneCenter ?? '')}"></label>
          <label class="field"><span>Rayon de la zone (cartes)</span><input type="number" name="zoneRadius" min="0" max="50" step="1" value="${o.zoneRadius ?? 3}"></label>
          <label class="field"><span>S'arrêter au niveau</span><input type="number" name="stopLevel" min="1" max="200" step="1" placeholder="jamais" value="${o.stopLevel ?? ''}"></label>
          <label class="field"><span>S'arrêter à (kamas)</span><input type="number" name="stopKamas" min="1" step="1000" placeholder="jamais" value="${o.stopKamas ?? ''}"></label>
        </div>
        <div class="row" style="margin-top:12px"><button class="btn primary" type="submit" ${running ? '' : 'disabled'}><span class="ms">check</span>Appliquer</button>
          <button class="btn" type="button" id="zone-here" ${running && s.map ? '' : 'disabled'}><span class="ms">my_location</span>Zone autour de sa carte</button></div>
      </form>
      <p class="hint">Avec une liste de monstres à chasser, il ne va que sur les cartes où ils apparaissent et n'attaque que les groupes qui en ont un, quel que soit leur niveau (toujours dans la limite du facteur). La zone compte en cartes autour du centre (coordonnées).${o.zoneSubAreas?.length ? ` Zone de farm choisie sur la carte du monde : <b>${esc(o.zoneLabel || `${o.zoneSubAreas.length} sous-zone(s)`)}</b> (onglet <a href="#" data-tab-go="monde">Monde</a>) ; un centre ci-dessus la remplace.` : ' Pour farmer une sous-zone précise, choisis-la sur la carte du monde (onglet <a href="#" data-tab-go="monde">Monde</a>).'}</p></div>
    <div class="panel card" data-group="planning"><h3>Planning <span class="muted" id="plan-state"></span></h3>
      <form id="plan-form"><p class="muted" style="margin:0">Chargement…</p></form>
      <p class="hint">L'application lance ce bot au début de la plage et l'arrête à la fin (il finit son combat), avec ses derniers réglages. Une plage qui finit avant de commencer (22:00 → 06:00) passe minuit. Elle doit rester ouverte sur ce PC.</p></div>
    <div class="panel card" data-group="alertes"><h3>Alertes</h3>
      <form id="alert-form">
        <div class="form-grid">${ALERT_KINDS.map(([k, l]) => `<label class="check"><input type="checkbox" name="ev-${k}" ${alertPrefs().events[k] ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <div class="form-grid" style="margin-top:12px">
          <label class="check"><input type="checkbox" name="sound" ${alertPrefs().sound ? 'checked' : ''}><span>Son</span></label>
          <label class="check"><input type="checkbox" name="desktop" ${alertPrefs().desktop ? 'checked' : ''} ${'Notification' in window && window.isSecureContext ? '' : 'disabled'}><span>Notification du système${'Notification' in window && window.isSecureContext ? '' : ' (pas disponible ici)'}</span></label>
        </div>
      </form>
      ${store.info.local ? `<form id="webhook-form" style="margin-top:16px">
        <label class="field"><span>Notifications sur le téléphone, même page fermée : webhook Discord ou https://ntfy.sh/ton-sujet</span><input type="url" name="url" placeholder="https://discord.com/api/webhooks/… ou https://ntfy.sh/…"></label>
        <div class="form-grid" style="margin-top:10px">${ALERT_KINDS.map(([k, l]) => `<label class="check"><input type="checkbox" name="hook-${k}"><span>${l.replace(' (son et notification tous les 10)', '')}</span></label>`).join('')}
          <label class="field"><span>Niveaux : tous les</span><input type="number" name="levelStep" min="1" max="100" step="1" value="10"></label></div>
        <div class="row" style="margin-top:12px"><button class="btn primary" type="submit"><span class="ms">check</span>Enregistrer</button><button class="btn" type="button" id="webhook-test"><span class="ms">notifications</span>Tester</button></div>
      </form>` : ''}
      <p class="hint">Sur cet appareil, pendant que la page est ouverte : un message (et le son si coché) à chaque évènement choisi. ${store.info.local ? 'Le webhook part de ce PC vers Discord (salon de ton serveur Discord) ou ntfy (application ntfy sur le téléphone, abonnée au même sujet).' : 'Les notifications page fermée se règlent depuis le PC.'}</p></div>
    <div class="panel card" data-group="progression"><h3>Progression</h3>
      <form id="prog-form">
        <div class="form-grid">
          <label class="check"><input type="checkbox" name="autoBoost" ${o.autoBoost !== false ? 'checked' : ''}><span>Placer ses points de caractéristique et de sort</span></label>
          <label class="check"><input type="checkbox" name="autoEquip" ${o.autoEquip !== false ? 'checked' : ''}><span>Porter le meilleur équipement de son sac</span></label>
          <label class="check"><input type="checkbox" name="healBeforeFight" ${o.healBeforeFight !== false ? 'checked' : ''}><span>Se soigner avant chaque combat avec ses consommables</span></label>
          <label class="check"><input type="checkbox" name="gather" ${o.gather === true ? 'checked' : ''}><span>Récolter avec ses métiers de récolte (bois, minerais, céréales, plantes, poissons) ; l'outil se donne avec <code>.metier</code></span></label>
        </div>
        <div class="form-grid" style="margin-top:12px">
          <label class="field"><span>Build (où vont les points)</span><select name="build">${[['auto', 'Auto : élément de ses sorts'], ['force', 'Force'], ['intelligence', 'Intelligence'], ['chance', 'Chance'], ['agilite', 'Agilité'], ['vitalite', 'Vitalité'], ['sagesse', 'Sagesse']].map(([v, l]) => `<option value="${v}" ${(o.build || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="field"><span>Réserve de pains et potions de soin</span><input type="number" name="healReserve" min="0" step="1" value="${o.healReserve ?? 30}"></label>
        </div>
        <div class="row" style="margin-top:12px"><button class="btn primary" type="submit" ${running ? '' : 'disabled'}><span class="ms">check</span>Appliquer</button></div>
      </form>
      <p class="hint">Caractéristiques (build auto) : l'élément de ses sorts qui frappera le plus fort une fois tout le capital des niveaux à venir dépensé aux coûts de sa classe, sans s'éparpiller entre plusieurs éléments. Points de sort : sur ses sorts d'attaque de cet élément, ceux qu'il lance le plus d'abord, là où ils ajoutent le plus de dégâts par point. Équipement : l'objet qui le rend le plus fort, mesuré sur ses vrais sorts (dégâts du meilleur tour que ses PA permettent, élément, % et dommages fixes, PM, portée, vie). Il garde les objets qu'il pourra porter dans quelques niveaux s'ils le rendent plus fort.</p></div>
    <div class="panel card" data-group="vente"><h3>Hôtel de vente</h3>
      <form id="sell-form">
        <div class="form-grid">
          <label class="check"><input type="checkbox" name="autoSell" ${o.autoSell !== false ? 'checked' : ''}><span>Vente automatique</span></label>
          <label class="check"><input type="checkbox" name="keepHeal" ${o.keepHeal !== false ? 'checked' : ''}><span>Garder pains et potions de soin</span></label>
          <label class="check"><input type="checkbox" name="dropJunk" ${o.dropJunk !== false ? 'checked' : ''}><span>Sac et HDV pleins : jeter ce qui vaut le moins</span></label>
        </div>
        <div class="form-grid" style="margin-top:12px">
          <label class="field"><span>Passage à l'HDV tous les (combats)</span><input type="number" name="sellEvery" min="1" step="1" value="${o.sellEvery ?? 5}"></label>
          <label class="field"><span>Prix (% de la référence)</span><input type="number" name="sellMarkup" min="10" step="5" value="${o.sellMarkup ?? 100}"></label>
          <label class="field"><span>Prix minimum (kamas l'unité)</span><input type="number" name="sellMin" min="1" step="1" value="${o.sellMin ?? 1}"></label>
        </div>
        <div class="row" style="margin-top:12px"><button class="btn primary" type="submit" ${running ? '' : 'disabled'}><span class="ms">check</span>Appliquer</button>
          <button class="btn" type="button" data-action="sell" ${running ? '' : 'disabled'}><span class="ms">sell</span>Vendre maintenant</button></div>
      </form>
      <p class="hint">Il ouvre l'hôtel de vente Draco (.vendre) et met tout son butin en lots de 1, 10 ou 100, le plus cher d'abord. Prix : un équipement vaut à peu près son prix de base (jusqu'à ×1,5 s'il se vend plus cher, plus pour un jet parfait ou un exo PA/PM), une ressource son prix moyen plafonné selon son niveau ; un peu moins que l'offre la moins chère des autres vendeurs. Les annonces deux fois trop chères sont reprises et remises au bon prix. HDV plein (3000 annonces par compte sur l'HDV universel) : un objet qui vaut au moins le double prend la place de l'annonce la moins chère. Il ne vend jamais ce qu'il porte, les objets liés ni ceux que tu gardes (onglet Sac).</p></div>
    <div class="panel card" data-group="planning"><h3>Arrêt</h3>
      <div class="row"><button class="btn danger" data-action="stop" ${running ? '' : 'disabled'}><span class="ms">stop</span>Arrêter (après son combat)</button>
        <button class="btn danger" data-action="kill" ${running ? '' : 'disabled'}><span class="ms">power_settings_new</span>Arrêt immédiat</button></div></div>
  </div>`;
  $('#goto-btn').addEventListener('click', () => { const v = $('#goto').value.trim(); if (v) sendGoto(v); });
  $('#goto').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#goto-btn').click(); } });
  $('#opts-form').addEventListener('submit', async e => {
    e.preventDefault();
    try { await api(`/api/bots/${encodeURIComponent(b.meta.key)}/set`, {method: 'POST', body: {options: readOptions(e.target)}}); toast('Réglages appliqués.'); }
    catch (x) { toast(x.message, true); }
  });
  $('#prog-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, reserve = f.elements.healReserve.value.trim();
    const options = {autoBoost: f.elements.autoBoost.checked, autoEquip: f.elements.autoEquip.checked, healBeforeFight: f.elements.healBeforeFight.checked, gather: f.elements.gather.checked, build: f.elements.build.value, healReserve: reserve === '' ? null : Number(reserve)};
    try { await api(`/api/bots/${encodeURIComponent(b.meta.key)}/set`, {method: 'POST', body: {options}}); toast('Réglages de progression appliqués.'); }
    catch (x) { toast(x.message, true); }
  });
  $('#sell-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, num = name => { const v = f.elements[name].value.trim(); return v === '' ? null : Number(v); };
    const options = {autoSell: f.elements.autoSell.checked, keepHeal: f.elements.keepHeal.checked, dropJunk: f.elements.dropJunk.checked, sellEvery: num('sellEvery'), sellMarkup: num('sellMarkup'), sellMin: num('sellMin')};
    try { await api(`/api/bots/${encodeURIComponent(b.meta.key)}/set`, {method: 'POST', body: {options}}); toast('Réglages de vente appliqués.'); }
    catch (x) { toast(x.message, true); }
  });
  const showGroup = () => el.querySelectorAll('[data-group]').forEach(c => { c.hidden = c.dataset.group !== store.setTab; });
  showGroup();
  $('#set-nav').addEventListener('click', e => {
    const tab = e.target.closest('[data-group-tab]');
    if (!tab) return;
    store.setTab = tab.dataset.groupTab;
    try { localStorage.setItem('dbot-settings', store.setTab); } catch {}
    $('#set-nav').querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === tab));
    showGroup();
  });
  wireStrategy(b);
  wireHunt(b, o);
  loadPlan(b);
  wireAlerts();
  updateSettingsInfo(b);
}

/** Checkboxes of the spells it may cast (unchecked = forbidden), its weapon as id 0. */
function spellChecks(s, o) {
  const spells = sheetOf(s)?.spells || [];
  if (!spells.length) return '<p class="muted" style="margin:0">La liste de ses sorts arrive dès qu\'il est en jeu.</p>';
  const banned = new Set(o.bannedSpells || []), weapon = sheetOf(s)?.equipment?.find(e => e.slot === 1);
  const list = [...spells.map(sp => [sp.id, `${sp.name} ${sp.level}`]), ...(weapon ? [[0, `Arme : ${weapon.name}`]] : [])];
  return list.map(([id, label]) => `<label class="check"><input type="checkbox" data-spell="${id}" ${banned.has(id) ? '' : 'checked'}><span>${esc(label)}</span></label>`).join('');
}
function wireStrategy(b) {
  $('#strategy-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, num = name => { const v = f.elements[name].value.trim(); return v === '' ? null : Number(v); };
    const options = {fightStyle: f.elements.fightStyle.value, targetPriority: f.elements.targetPriority.value, healBelow: num('healBelow'), fleeBelow: num('fleeBelow')};
    const boxes = [...f.querySelectorAll('[data-spell]')];
    if (boxes.length) options.bannedSpells = boxes.filter(x => !x.checked).map(x => Number(x.dataset.spell));
    try { await api(`/api/bots/${encodeURIComponent(b.meta.key)}/set`, {method: 'POST', body: {options}}); toast('Stratégie appliquée.'); }
    catch (x) { toast(x.message, true); }
  });
}

/** Monsters to hunt or to avoid: name autocompletion (all the monsters of the game), chips to remove them. */
async function wireHunt(b, o) {
  const lists = {onlyMonsters: [...(o.onlyMonsters || [])], avoidMonsters: [...(o.avoidMonsters || [])]};
  if (!store.monsters) store.monsters = (await api('/api/monsters').catch(() => ({monsters: []}))).monsters;
  const byId = new Map(store.monsters.map(m => [m.id, m]));
  const label = m => `${m.name} (niv. ${m.min}${m.max !== m.min ? `-${m.max}` : ''})`;
  const dl = $('#monster-list');
  if (!dl) return;
  dl.innerHTML = store.monsters.map(m => `<option value="${esc(label(m))}"></option>`).join('');
  const draw = () => {
    for (const key of Object.keys(lists)) {
      const el = $(`#chips-${key}`);
      if (el) el.innerHTML = lists[key].length ? lists[key].map(id => `<button type="button" class="chip on" data-remove="${key}:${id}">${esc(byId.get(id)?.name || `#${id}`)} ×</button>`).join('') : '<span class="muted small">aucun</span>';
    }
  };
  draw();
  const form = $('#hunt-form');
  form.addEventListener('click', e => {
    const r = e.target.closest('[data-remove]')?.dataset.remove;
    if (!r) return;
    const [key, id] = r.split(':');
    lists[key] = lists[key].filter(x => x !== Number(id));
    draw();
  });
  for (const input of form.querySelectorAll('[data-list]')) {
    const add = () => {
      const v = input.value.trim().toLowerCase();
      if (!v) return;
      const m = store.monsters.find(x => label(x).toLowerCase() === v) || store.monsters.find(x => x.name.toLowerCase() === v) || store.monsters.find(x => x.name.toLowerCase().startsWith(v));
      if (!m) return toast('Monstre inconnu.', true);
      const key = input.dataset.list;
      if (!lists[key].includes(m.id)) lists[key].push(m.id);
      input.value = '';
      draw();
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    input.addEventListener('change', add);
  }
  $('#zone-here')?.addEventListener('click', () => { const map = current()?.state?.map; if (map) form.elements.zoneCenter.value = `${map.x},${map.y}`; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, num = name => { const v = f.elements[name].value.trim(); return v === '' ? null : Number(v); };
    const options = {...lists, zoneCenter: f.elements.zoneCenter.value.trim() || null, zoneRadius: num('zoneRadius'), stopLevel: num('stopLevel'), stopKamas: num('stopKamas')};
    if (options.zoneCenter) Object.assign(options, {zoneSubAreas: [], zoneLabel: null}); // a centre replaces the zone of the world map
    try { await api(`/api/bots/${encodeURIComponent(b.meta.key)}/set`, {method: 'POST', body: {options}}); toast('Chasse ciblée appliquée.'); }
    catch (x) { toast(x.message, true); }
  });
}

/** Days and hours when the app runs this bot by itself. */
async function loadPlan(b) {
  const form = $('#plan-form');
  if (!form) return;
  const character = nameOf(b);
  const data = await api('/api/schedules').catch(() => ({schedules: []}));
  if (!$('#plan-form')) return;
  const sc = data.schedules.find(x => x.account.toLowerCase() === b.meta.account.toLowerCase()) || {enabled: false, days: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '23:00', character};
  const DAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  form.innerHTML = `<label class="check"><input type="checkbox" name="enabled" ${sc.enabled ? 'checked' : ''}><span>Lancer et arrêter ${esc(sc.character || character)} tout seul</span></label>
    <div class="days">${DAYS.map((d, i) => `<label class="day"><input type="checkbox" name="day" value="${i + 1}" ${sc.days.includes(i + 1) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div>
    <div class="form-grid"><label class="field"><span>De</span><input type="time" name="start" value="${sc.start}"></label><label class="field"><span>À</span><input type="time" name="end" value="${sc.end}"></label></div>
    <div class="row" style="margin-top:12px"><button class="btn primary" type="submit"><span class="ms">schedule</span>Enregistrer</button></div>`;
  const state = $('#plan-state');
  if (state) state.textContent = sc.enabled ? (sc.open ? '· plage en cours' : '· en attente de la plage') + (sc.lastError ? ` · dernier lancement refusé : ${sc.lastError}` : '') : '';
  form.onsubmit = async e => {
    e.preventDefault();
    const days = [...form.querySelectorAll('[name="day"]:checked')].map(x => Number(x.value));
    try {
      await api('/api/schedules', {method: 'POST', body: {account: b.meta.account, character: sc.character || character, enabled: form.elements.enabled.checked, days, start: form.elements.start.value, end: form.elements.end.value}});
      toast(form.elements.enabled.checked ? 'Planning enregistré.' : 'Planning désactivé.');
      loadPlan(b);
    } catch (x) { toast(x.message, true); }
  };
}

function wireAlerts() {
  const form = $('#alert-form');
  form?.addEventListener('change', async e => {
    const prefs = alertPrefs();
    for (const [k] of ALERT_KINDS) prefs.events[k] = form.elements[`ev-${k}`].checked;
    prefs.sound = form.elements.sound.checked;
    prefs.desktop = form.elements.desktop.checked;
    if (prefs.desktop && 'Notification' in window && Notification.permission !== 'granted') {
      const r = await Notification.requestPermission().catch(() => 'denied');
      if (r !== 'granted') { prefs.desktop = false; form.elements.desktop.checked = false; toast('Notifications refusées par le navigateur.', true); }
    }
    if (e.target.name === 'sound' && prefs.sound) beep(false);
    saveAlertPrefs(prefs);
  });
  const hook = $('#webhook-form');
  if (!hook) return;
  api('/api/alerts').then(a => {
    hook.elements.url.value = a.url || '';
    for (const [k] of ALERT_KINDS) hook.elements[`hook-${k}`].checked = !!a.events?.[k];
    hook.elements.levelStep.value = a.levelStep || 10;
  }).catch(() => {});
  hook.addEventListener('submit', async e => {
    e.preventDefault();
    const events = Object.fromEntries(ALERT_KINDS.map(([k]) => [k, hook.elements[`hook-${k}`].checked]));
    try { await api('/api/alerts', {method: 'POST', body: {url: hook.elements.url.value.trim(), events, levelStep: Number(hook.elements.levelStep.value) || 10}}); toast('Notifications enregistrées.'); }
    catch (x) { toast(x.message, true); }
  });
  $('#webhook-test').addEventListener('click', async () => {
    try { await api('/api/alerts/test', {method: 'POST', body: {}}); toast('Notification de test envoyée.'); }
    catch (x) { toast(x.message, true); }
  });
}
function updateSettingsInfo(b) {
  const s = b.state || {};
  const style = $('#style-info');
  if (style) style.textContent = s.zone ? (s.zone.subAreas ? `zone de farm : ${s.zone.label}` : `zone : ${s.zone.label} (rayon ${s.zone.radius})`) : '';
  const info = $('#range-info');
  if (info) info.textContent = s.range ? `en ce moment : cartes de niveau ${s.range.minLevel} à ${s.range.maxLevel}, facteur ${String(s.factorNow ?? '').replace('.', ',')}` : '';
  const cancel = $('#cancel-goal');
  if (cancel) cancel.hidden = !(b.meta.running && s.goal);
}

// --- New bot ----------------------------------------------------------------------------------------------------------
async function openNew() {
  const dlg = $('#dlg-new'), body = $('#new-body');
  body.innerHTML = '<p class="muted">Chargement des comptes…</p>';
  dlg.showModal();
  let data;
  try { data = await api('/api/accounts'); } catch (x) { body.innerHTML = `<div class="notice bad">${esc(x.message)}</div>`; return; }
  store.accounts = data.accounts;
  if (!data.accounts.length) {
    body.innerHTML = `<div class="notice">Aucun compte n'est encore réservé au bot.${store.info.local ? ' Crée-en un ou ajoute un compte existant.' : ' Ajoute-en un depuis le PC (menu Comptes).'}</div>
      ${store.info.local ? '<button class="btn primary" type="button" id="new-to-accounts"><span class="ms">group_add</span>Gérer les comptes</button>' : ''}`;
    $('#new-to-accounts')?.addEventListener('click', () => { dlg.close(); openAccounts(); });
    $('#new-submit').disabled = true;
    return;
  }
  const usable = data.accounts.filter(a => !a.missing && !a.bot); // one bot per account
  if (!usable.length) {
    body.innerHTML = `<div class="notice">Chaque compte du bot a déjà un bot en cours (un bot par compte).${store.info.local ? ' Crée un autre compte pour lancer un bot de plus.' : ' Crée un autre compte depuis le PC (menu Comptes).'}</div>
      ${store.info.local ? '<button class="btn primary" type="button" id="new-to-accounts"><span class="ms">group_add</span>Gérer les comptes</button>' : ''}`;
    $('#new-to-accounts')?.addEventListener('click', () => { dlg.close(); openAccounts(); });
    $('#new-submit').disabled = true;
    return;
  }
  $('#new-submit').disabled = false;
  body.innerHTML = `<label class="field"><span>Compte</span><select id="new-account">${usable.map(a => `<option value="${esc(a.login)}">${esc(a.login)}${a.draco && !a.app ? ' · compte Draco' : ''}${a.logged ? ' (un personnage est en jeu)' : ''}</option>`).join('')}</select></label>
    <div><div class="muted" style="font-size:13px;margin-bottom:6px;font-weight:500">Personnage</div><div class="chars" id="new-chars"></div></div>
    <div id="new-create" hidden>
      <div class="form-grid"><label class="field"><span>Nom du nouveau personnage</span><input type="text" id="new-name" placeholder="3 à 20 lettres" maxlength="20"></label>
        <label class="field"><span>Sexe</span><select id="new-sex"><option value="0">Masculin</option><option value="1">Féminin</option></select></label></div>
      <div class="class-pick" style="margin-top:10px">${CLASS_KEYS.map((k, i) => `<label><input type="radio" name="new-class" value="${k}" ${k === 'iop' ? 'checked' : ''}><img src="${classIcon(i + 1)}" alt="">${CLASS_NAMES[i + 1]}</label>`).join('')}</div>
    </div>
    <label class="check"><input type="checkbox" id="new-sell" checked><span>Mettre son butin en vente à l'hôtel de vente (tous les 5 combats)</span></label>
    <details class="more" id="new-more"><summary>Réglages (facultatifs)</summary>
      <label class="field" style="margin-bottom:12px"><span>Aller d'abord à (carte ou coordonnées)</span><input type="text" id="new-goal" placeholder="ex. 4,-19"></label>
      <div id="new-opts">${optionInputs({}, 'new')}</div></details>`;
  const pick = () => {
    const acc = usable.find(a => a.login === $('#new-account').value) || usable[0];
    const chars = acc?.characters || [];
    $('#new-chars').innerHTML = chars.map((c, i) => `<label class="char${c.logged ? ' disabled' : ''}" title="${c.logged ? 'connecté en jeu' : ''}"><input type="radio" name="new-char" value="${esc(c.name)}" ${i === 0 && !c.logged ? 'checked' : ''} ${c.logged ? 'disabled' : ''}>
        <img src="${classIcon(c.classId, c.sex)}" alt=""><div style="min-width:0"><div class="cname">${esc(c.name)}</div><div class="cinfo">${CLASS_NAMES[c.classId] || ''} niv. ${c.level}${c.x !== null ? ` · [${c.x},${c.y}]` : ''}${c.logged ? ' · en jeu' : ''}</div></div></label>`).join('')
      + `<label class="char"><input type="radio" name="new-char" value="" ${chars.length ? '' : 'checked'}><div class="avatar" style="width:40px;height:40px"><span class="ms">person_add</span></div><div><div class="cname">Nouveau personnage</div><div class="cinfo">créé par le bot</div></div></label>`;
    sync();
  };
  const sync = () => {
    const name = $('input[name="new-char"]:checked')?.value ?? '';
    $('#new-create').hidden = name !== '';
    const acc = usable.find(a => a.login === $('#new-account').value);
    const preset = acc?.characters.find(c => c.name === name)?.preset || {};
    $('#new-goal').value = preset.goal || '';
    $('#new-sell').checked = preset.autoSell !== false;
    $('#new-opts').innerHTML = optionInputs(preset, 'new');
  };
  $('#new-account').addEventListener('change', pick);
  $('#new-chars').addEventListener('change', sync);
  pick();
}
$('#new-form').addEventListener('submit', async e => {
  e.preventDefault();
  const account = $('#new-account')?.value;
  if (!account) return;
  const chosen = $('input[name="new-char"]:checked')?.value ?? '';
  const create = chosen === '' ? {classe: $('input[name="new-class"]:checked')?.value, female: $('#new-sex').value === '1'} : null;
  const character = chosen || $('#new-name').value.trim();
  const acc = store.accounts?.find(a => a.login === account);
  const preset = acc?.characters.find(c => c.name === chosen)?.preset || {};
  const options = {...preset, ...readOptions($('#new-body'), 'new'), goal: $('#new-goal').value.trim() || null, autoSell: $('#new-sell').checked};
  try {
    store.pendingSelect = account.toLowerCase();
    await api('/api/bots', {method: 'POST', body: {account, character, create, options}});
    $('#dlg-new').close();
    store.tab = 'carte';
    toast(`Bot lancé sur ${character}.`);
  } catch (x) { toast(x.message, true); }
});
$('#btn-new').addEventListener('click', openNew);
document.addEventListener('click', e => { if (e.target.closest('[data-close]')) e.target.closest('dialog')?.close(); });

// --- Accounts (this PC only) -----------------------------------------------------------------------------------------
async function openAccounts() {
  const dlg = $('#dlg-accounts'), body = $('#accounts-body');
  if (!dlg.open) dlg.showModal();
  body.innerHTML = '<p class="muted">Chargement…</p>';
  const {accounts} = await api('/api/accounts').catch(x => { body.innerHTML = `<div class="notice bad">${esc(x.message)}</div>`; return {accounts: null}; });
  if (!accounts) return;
  body.innerHTML = `<p class="muted" style="margin:0">Le bot ne peut jouer que sur ces comptes. Un compte utilisé par un bot ne doit pas être ouvert en même temps dans le jeu.</p>
    <div class="list">${accounts.length ? accounts.map(a => `<div class="item"><div><b>${esc(a.login)}</b>${a.draco ? ' <span class="tag eq">compte Draco</span>' : ''} <span class="muted">${a.missing ? 'introuvable sur le serveur' : `${a.characters.length} personnage(s)${a.characters.length ? ` : ${esc(a.characters.map(c => `${c.name} ${c.level}`).join(', '))}` : ''}`}</span></div>
      ${a.app ? `<button class="btn small danger" data-remove="${esc(a.login)}"><span class="ms">remove</span>Retirer</button>` : ''}</div>`).join('') : '<p class="muted" style="margin:0">Aucun compte pour l\'instant.</p>'}</div>
    <p class="hint">Les comptes marqués « compte Draco » viennent du compte Draco connecté (bouton Compte Draco) : ils se gèrent sur le site.</p>
    <form id="acc-create" class="panel card" style="box-shadow:none"><h3>Créer un compte pour un bot</h3>
      <div class="form-grid"><label class="field"><span>Identifiant</span><input type="text" name="login" placeholder="ex. bot-chasseur" required maxlength="20"></label>
        <label class="field"><span>Pseudo</span><input type="text" name="pseudo" placeholder="ex. Chasseur" required maxlength="20"></label></div>
      <div class="row" style="margin-top:10px"><button class="btn primary" type="submit"><span class="ms">person_add</span>Créer</button></div>
      <p class="hint">Même compte que ceux du launcher (abonnement actif). Le personnage se crée ensuite dans « Nouveau bot ».</p><div id="acc-result"></div></form>
    <form id="acc-add" class="panel card" style="box-shadow:none"><h3>Ajouter un compte existant</h3>
      <div class="row"><label class="field grow"><span>Identifiant du compte</span><input type="text" name="login" required maxlength="20"></label><button class="btn" type="submit"><span class="ms">add</span>Ajouter</button></div>
      <p class="hint">Attention : le bot déconnecte quiconque joue sur ce compte. N'ajoute que des comptes à toi.</p></form>`;
  body.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirm(`Retirer ${btn.dataset.remove} des comptes du bot ? (le compte reste sur le serveur)`)) return;
    await api(`/api/accounts/${encodeURIComponent(btn.dataset.remove)}`, {method: 'DELETE', body: {}}).catch(x => toast(x.message, true));
    openAccounts();
  }));
  $('#acc-create').addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const r = await api('/api/accounts/create', {method: 'POST', body: {login: f.get('login'), pseudo: f.get('pseudo')}});
      await openAccounts();
      $('#acc-result').innerHTML = `<div class="notice" style="margin-top:10px">Compte <b>${esc(r.login)}</b> créé. Mot de passe (pour l'ouvrir dans le jeu, affiché une seule fois) : <b>${esc(r.password)}</b></div>`;
    } catch (x) { toast(x.message, true); }
  });
  $('#acc-add').addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('/api/accounts', {method: 'POST', body: {login: new FormData(e.target).get('login')}}); openAccounts(); }
    catch (x) { toast(x.message, true); }
  });
}
$('#btn-accounts').addEventListener('click', openAccounts);

// --- Draco web account -------------------------------------------------------------------------------------------------
async function openDraco() {
  const dlg = $('#dlg-draco'), body = $('#draco-body');
  if (!dlg.open) dlg.showModal();
  const master = store.info.master;
  if (master) {
    body.innerHTML = '<p class="muted">Chargement…</p>';
    const {accounts} = await api('/api/accounts').catch(() => ({accounts: []}));
    const mine = accounts.filter(a => a.draco);
    body.innerHTML = `<p style="margin:0">Connecté avec <b>${esc(master.email)}</b>.</p>
      <div class="list">${mine.length ? mine.map(a => `<div class="item"><div><b>${esc(a.login)}</b> <span class="muted">${a.missing ? 'introuvable sur le serveur' : `${a.characters.length} personnage(s)${a.characters.length ? ` : ${esc(a.characters.map(c => `${c.name} ${c.level}`).join(', '))}` : ''}`}${a.bot ? ' · bot en cours' : ''}</span></div></div>`).join('') : '<p class="muted" style="margin:0">Aucun compte de jeu n\'est lié à ce compte Draco (ça se fait sur le site, page Mon compte).</p>'}</div>
      <p class="hint">Tu peux lancer un bot sur chacun de ces comptes (bouton Nouveau bot). Attention : un compte où quelqu'un joue ne peut pas recevoir de bot, et lancer un bot sur un compte que tu utilises en jeu te déconnecterait.</p>
      <div class="row"><button class="btn danger" type="button" id="draco-out"><span class="ms">logout</span>Se déconnecter du compte Draco</button></div>`;
    $('#draco-out').addEventListener('click', async () => {
      await api('/api/logout', {method: 'POST', body: {}}).catch(() => {});
      if (!store.info.local) return location.reload();
      store.info = await fetch('/api/info', {credentials: 'same-origin'}).then(r => r.json());
      dlg.close();
      showApp();
      toast('Compte Draco déconnecté de ce PC.');
    });
    return;
  }
  body.innerHTML = `<form id="draco-form" class="login-form" style="text-align:left">
      <p class="muted" style="margin:0">Connecte ton compte Draco (site et launcher) : ses comptes de jeu s'ajoutent à ceux du bot sur ce PC${store.info.site ? `, et tu pourras piloter tes bots depuis partout sur ${esc(store.info.site.phone)}` : ''}.</p>
      <label class="field"><span>Adresse e-mail</span><input type="email" name="email" autocomplete="username" required></label>
      <label class="field"><span>Mot de passe</span><input type="password" name="password" autocomplete="current-password" required></label>
      <div class="row"><button class="btn primary" type="submit"><span class="ms">login</span>Se connecter</button></div>
      <p class="muted" id="draco-error" style="color:var(--bad);margin:0" hidden></p></form>`;
  $('#draco-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(e.target), err = $('#draco-error');
    try {
      await api('/api/login', {method: 'POST', body: {email: f.get('email'), password: f.get('password')}});
      store.info = await fetch('/api/info', {credentials: 'same-origin'}).then(r => r.json());
      showApp();
      openDraco();
      toast(`Compte Draco ${store.info.master?.email || ''} connecté.`);
    } catch (x) { err.textContent = x.message; err.hidden = false; }
  });
}
$('#btn-draco').addEventListener('click', openDraco);

// --- Phone (this PC only) --------------------------------------------------------------------------------------------
let qrLib;
const loadQr = () => (qrLib ||= new Promise((resolve, reject) => {
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
  s.onload = () => resolve(window.qrcode);
  s.onerror = () => { qrLib = null; reject(Error('QR indisponible hors ligne')); };
  document.head.append(s);
}));
async function openPhone() {
  const dlg = $('#dlg-phone'), body = $('#phone-body');
  store.info = await fetch('/api/info', {credentials: 'same-origin'}).then(r => r.json()).catch(() => store.info);
  if (store.info.extension) return openPhoneSite(dlg, body);
  const addresses = store.info.addresses || [];
  const site = store.info.site;
  const siteBlock = !site ? '' : site.email
    ? `<div class="notice"><b>Depuis partout</b> (4G, autre Wi-Fi) : ouvre <code>${esc(site.phone)}</code> et connecte-toi avec <b>${esc(site.email)}</b>.${site.online ? '' : ' <span class="muted">(liaison avec le site en cours…)</span>'}</div>
      <div class="addr"><div class="item"><div class="qr" id="qr-site"></div></div></div>
      <div class="row"><button class="btn danger" type="button" id="site-off"><span class="ms">link_off</span>Couper l'accès depuis le site</button></div>`
    : `<div class="notice">Pour piloter tes bots depuis partout sur <code>${esc(site.phone)}</code>, connecte ton compte Draco sur ce PC (bouton <b>Compte Draco</b>).</div>`;
  body.innerHTML = `${siteBlock}<div class="notice">Mot de passe à taper sur le téléphone (même Wi-Fi) : <b style="font-size:16px">${esc(store.info.password || '')}</b></div>
    <div class="addr">${addresses.length ? addresses.map((a, i) => `<div class="item"><div class="muted" style="font-size:12.5px;font-weight:600">${esc(a.kind)}</div><code>${esc(a.url)}</code><div class="qr" id="qr-${i}"></div></div>`).join('') : '<div class="notice bad">Aucune adresse réseau trouvée.</div>'}</div>
    <p class="hint" style="margin:0">Le téléphone doit être sur le même Wi-Fi que ce PC. L'adresse Tailscale marche partout si Tailscale est installé sur le téléphone.</p>
    <form id="pw-form" class="row"><label class="field grow"><span>Nouveau mot de passe</span><input type="text" name="password" minlength="6" required autocomplete="off"></label><button class="btn" type="submit">Changer</button></form>`;
  if (!dlg.open) dlg.showModal();
  $('#site-off')?.addEventListener('click', async () => {
    try { await api('/api/site-relay', {method: 'DELETE', body: {}}); toast('Accès depuis le site coupé.'); openPhone(); }
    catch (x) { toast(x.message, true); }
  });
  $('#pw-form').addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('/api/password', {method: 'POST', body: {password: new FormData(e.target).get('password')}}); toast('Mot de passe changé : les téléphones devront se reconnecter.'); openPhone(); }
    catch (x) { toast(x.message, true); }
  });
  try {
    const qrcode = await loadQr();
    addresses.forEach((a, i) => { const qr = qrcode(0, 'M'); qr.addData(a.url); qr.make(); const el = $(`#qr-${i}`); if (el) el.innerHTML = qr.createSvgTag(5, 8); });
    if (site?.email && $('#qr-site')) { const qr = qrcode(0, 'M'); qr.addData(site.phone); qr.make(); $('#qr-site').innerHTML = qr.createSvgTag(5, 8); }
  } catch { addresses.forEach((a, i) => { const el = $(`#qr-${i}`); if (el) el.remove(); }); $('#qr-site')?.remove(); }
}
/** Launcher extension: the phone goes through the Draco site, signed in with the same Draco account. */
async function openPhoneSite(dlg, body) {
  const url = store.info.extension.phone || '';
  body.innerHTML = `<p style="margin:0">Sur ton téléphone, ouvre cette page et connecte-toi avec ton compte Draco${store.info.master ? ` (<b>${esc(store.info.master.email)}</b>)` : ''} :</p>
    <div class="addr"><div class="item"><code>${esc(url)}</code><div class="qr" id="qr-site"></div></div></div>
    <p class="hint" style="margin:0">Ça marche partout (Wi-Fi ou 4G) tant que ce PC est allumé et que le Bot Draco tourne : le site Draco relaie les commandes.</p>`;
  if (!dlg.open) dlg.showModal();
  try { const qrcode = await loadQr(); const qr = qrcode(0, 'M'); qr.addData(url); qr.make(); $('#qr-site').innerHTML = qr.createSvgTag(5, 8); } catch { $('#qr-site')?.remove(); }
}
$('#btn-phone').addEventListener('click', openPhone);

boot();
