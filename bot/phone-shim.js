// Bot Draco on the phone, from the Draco site (site/public/bot/, built by tools/bot-extension.mjs): the very page of the
// bot app (app.js), whose requests to its own server (/api/…) and live stream (EventSource /api/events) are carried
// by the site relay to the Bot Draco extension running on the player's PC (site/lib/bot-relay.mjs, relay.mjs).
// Signed in with the Draco account of the site (same token as the other pages: localStorage "draco.master").
(() => {
  window.__DRACO_PHONE_RELAY = true;
  const KEY = 'draco.master';
  const getToken = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const setToken = v => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch {} };
  const nativeFetch = window.fetch.bind(window);
  let base = null;
  async function apiBase() {
    if (base !== null) return base;
    try { base = String((await (await nativeFetch('../config.json', {cache: 'no-store'})).json()).apiUrl || '').replace(/\/$/, ''); } catch { base = ''; }
    return base;
  }
  async function site(route, body = {}, signal) {
    const res = await nativeFetch((await apiBase()) + route, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({token: getToken(), ...body}), signal});
    let data = null;
    try { data = await res.json(); } catch {}
    if (res.status === 401 && route !== '/api/master/login') { setToken(null); location.reload(); }
    if (!res.ok) throw Object.assign(Error(data?.message || `erreur ${res.status}`), {status: res.status});
    return data;
  }
  const reply = (status, body) => new Response(JSON.stringify(body ?? {}), {status, headers: {'content-type': 'application/json'}});

  // --- Requests of app.js --------------------------------------------------------------------------------------------
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.startsWith('/api/')) return nativeFetch(input, init);
    const method = (init.method || 'GET').toUpperCase();
    let body;
    try { body = init.body ? JSON.parse(init.body) : undefined; } catch {}
    if (url === '/api/login') {
      try { const r = await site('/api/master/login', {email: body?.email, password: body?.password}); setToken(r.token); return reply(200, {ok: true}); }
      catch (e) { return reply(401, {error: e.message}); }
    }
    if (url === '/api/logout') { await site('/api/master/logout').catch(() => {}); setToken(null); return reply(200, {ok: true}); }
    if (!getToken()) return url === '/api/info' ? reply(200, {authorized: false}) : reply(401, {error: 'connexion requise'});
    try {
      const r = await site('/api/bot/relay/call', {method, path: url, ...(body !== undefined ? {body} : {})});
      return reply(r.status, r.body);
    } catch (e) {
      if (e.status === 503) offline(e.message);
      // PC off: the page still opens (banner + retries) instead of the sign-in screen
      if (url === '/api/info' && (e.status === 503 || e.status === 504)) return reply(200, {authorized: true, local: false, admin: true, master: null, addresses: [], offline: true});
      return reply(e.status || 502, {error: e.message});
    }
  };

  // --- Live stream: long polling of the site instead of Server-Sent Events -------------------------------------------
  let activeSource = null;
  class RelayEventSource {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    constructor() {
      this.listeners = new Map();
      this.closed = false;
      this.readyState = RelayEventSource.CONNECTING;
      this._sleepResolve = null;
      this._sleepTimer = null;
      activeSource = this;
      this.run();
    }
    addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
    emit(type, data) { for (const fn of this.listeners.get(type) || []) { try { fn({type, data}); } catch (e) { console.error(e); } } }
    close() {
      this.closed = true;
      this.readyState = RelayEventSource.CLOSED;
      this.abort?.abort();
      this._wakeSleep();
      if (activeSource === this) activeSource = null;
    }
    _wakeSleep() {
      if (this._sleepTimer) { clearTimeout(this._sleepTimer); this._sleepTimer = null; }
      if (this._sleepResolve) { const r = this._sleepResolve; this._sleepResolve = null; r(); }
    }
    wake() {
      if (this.closed) return;
      this._wakeSleep();
      // Abort a hung long-poll after device sleep so the loop immediately re-syncs
      try { this.abort?.abort(); } catch {}
    }
    _sleep(ms) {
      return new Promise(res => {
        this._sleepResolve = res;
        this._sleepTimer = setTimeout(() => { this._sleepTimer = null; this._sleepResolve = null; res(); }, ms);
      });
    }
    async hello() {
      const r = await site('/api/bot/relay/call', {method: 'GET', path: '/api/hello'});
      if (r.status !== 200) throw Object.assign(Error(r.body?.error || 'le PC ne répond pas'), {status: r.status});
      this.readyState = RelayEventSource.OPEN;
      this.emit('hello', JSON.stringify(r.body));
    }
    async run() {
      let seq = null, failures = 0, wasOffline = false;
      while (!this.closed) {
        try {
          this.abort = new AbortController();
          if (seq === null) {
            this.readyState = RelayEventSource.CONNECTING;
            seq = (await site('/api/bot/relay/events', {since: -1}, this.abort.signal)).seq; // where the stream stands now
            await this.hello();
            online();
            wasOffline = false;
          }
          const r = await site('/api/bot/relay/events', {since: seq}, this.abort.signal);
          failures = 0;
          if (r.online === false) {
            wasOffline = true;
            this.readyState = RelayEventSource.CONNECTING;
            offline();
            this.onerror?.(new Event('error'));
          } else {
            online();
            if (wasOffline) { wasOffline = false; seq = null; continue; }
            this.readyState = RelayEventSource.OPEN;
          }
          if (r.reset) { seq = null; continue; }
          for (const e of r.events || []) {
            if (e.type === 'mirror') mirrorEvent(e.data); // packets of the Client PC: for its frame, not for app.js
            else this.emit(e.type, e.data);
          }
          this.emit('ping', '{}');
          seq = r.seq;
        } catch (e) {
          if (this.closed) return;
          if (e.name === 'AbortError') { seq = null; continue; }
          this.readyState = RelayEventSource.CONNECTING;
          if (e.status === 503 || e.status === 504) { wasOffline = true; offline(e.message); }
          this.onerror?.(e);
          seq = null;
          await this._sleep(Math.min(15000, 1500 * 2 ** Math.min(failures++, 3)));
        }
      }
    }
  }
  window.EventSource = RelayEventSource;

  // --- Client PC (bot/mirror.html, in a frame of this page) ------------------------------------------------------------
  // The frame runs the Draco client itself; its game connection is a virtual socket of the Bot Draco app on the PC
  // (mirror.mjs relayOpen…), reached through this page's relay: its requests go out here, and the packets the app sends
  // on its own come back as 'mirror' events of the stream above, handed to the frame by connection (cid).
  const mirrorHandlers = new Map(); // cid → fn(event)
  const mirrorEarly = []; // events that came before the frame knew its connection (its open answer still on the way)
  function mirrorEvent(data) {
    let e;
    try { e = JSON.parse(data); } catch { return; }
    const fn = mirrorHandlers.get(e?.cid);
    if (fn) { try { fn(e); } catch (err) { console.error(err); } return; }
    const now = Date.now();
    mirrorEarly.push({e, at: now});
    while (mirrorEarly.length && (mirrorEarly.length > 400 || now - mirrorEarly[0].at > 20000)) mirrorEarly.shift();
  }
  window.__dracoMirrorRelay = {
    /** POST <path> on the Bot Draco app of the PC; → {status, body} (throws with .status when the site or the PC fails). */
    call: (path, body) => site('/api/bot/relay/call', {method: 'POST', path, body}),
    on(cid, fn) {
      mirrorHandlers.set(cid, fn);
      for (let i = 0; i < mirrorEarly.length;) {
        if (mirrorEarly[i].e.cid === cid) { const {e} = mirrorEarly.splice(i, 1)[0]; try { fn(e); } catch (err) { console.error(err); } }
        else i++;
      }
    },
    off(cid) { mirrorHandlers.delete(cid); },
    get online() { return !banner || banner.hidden; },
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && activeSource) activeSource.wake();
  });
  window.addEventListener('online', () => {
    if (activeSource) activeSource.wake();
  });

  // --- "Your PC is not reachable" banner ------------------------------------------------------------------------------
  let banner = null;
  function offline(text) {
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'relay-offline';
      banner.setAttribute('role', 'status');
      banner.setAttribute('aria-live', 'polite');
      banner.innerHTML = '<span class="ms">cloud_off</span><span class="t"></span><button class="btn" type="button">Réessayer</button>';
      banner.querySelector('button').onclick = () => {
        if (activeSource) activeSource.wake();
        else location.reload();
      };
      document.body.prepend(banner);
    }
    banner.querySelector('.t').textContent = text || 'Ton PC n\'est pas joignable : ouvre le launcher Draco sur ton PC et lance le Bot Draco (onglet Extensions).';
    banner.hidden = false;
  }
  function online() { if (banner) banner.hidden = true; }
  document.addEventListener('DOMContentLoaded', async () => {
    if (!getToken()) return;
    try { const s = await site('/api/bot/relay/status'); if (!s.online) offline(); } catch {}
  });
})();
