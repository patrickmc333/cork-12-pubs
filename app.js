import { PUBS, MUST_HAVE, RULES, VOTE_MAX, PENALTY_TEXT } from './data.js';
import { DEFAULT_GEOM, DEFAULT_LEGS } from './route.js';
import { tally, assignRules } from './assign.js';
import { makeApi, isMock, TABLES } from './api.js';

const PUB = Object.fromEntries(PUBS.map((p) => [p.id, p]));
const RULE = Object.fromEntries(RULES.map((r) => [r.id, r]));
const DEFAULT_ORDER = PUBS.map((p) => p.id);
const ME_KEY = 'cork12-me';
const ADMIN_KEY = 'cork12-admin';
const params = new URLSearchParams(location.search);

const S = { crawl_state: null, players: [], votes: [], penalties: [], suggestions: [] };
let api = null;
let me = JSON.parse(localStorage.getItem(ME_KEY) || 'null');
let adminCode = localStorage.getItem(ADMIN_KEY);
let routeDraft = null;     // admin route editor, kept across live refreshes
let preview = null;        // admin rule assignment preview
const geomCache = new Map();

// ---------- tiny DOM helper (text is always set as text, never as HTML) ----------
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}
const $ = (id) => document.getElementById(id);
let toastTimer;
function toast(msg, err = false) {
  const t = $('toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), err ? 4000 : 2200);
}
async function act(fn, ok) {
  try { const r = await fn(); if (ok) toast(ok); return r; }
  catch (e) { toast(e.message || 'Something went wrong', true); return undefined; }
}
const when = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// ---------- derived state ----------
function route() {
  const r = S.crawl_state?.route;
  const ids = Array.isArray(r) ? r.filter((id) => PUB[id]) : [];
  return ids.length ? ids : DEFAULT_ORDER;
}
const isDefaultRoute = (ids) => ids.length === DEFAULT_ORDER.length && ids.every((id, i) => id === DEFAULT_ORDER[i]);
const stopNo = () => S.crawl_state?.current_stop ?? 0;
const locked = () => !!S.crawl_state?.rules_locked;
function ruleFor(pubId) {
  if (!locked() || !S.crawl_state?.rules) return null;
  return RULE[S.crawl_state.rules[pubId]] || null;
}
function meters(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function legs(ids) {
  if (isDefaultRoute(ids)) return DEFAULT_LEGS;
  const g = geomCache.get(ids.join(','));
  if (g?.legs) return g.legs;
  return ids.slice(1).map((id, i) => Math.round(meters(PUB[ids[i]], PUB[id]) * 1.3));
}
const walkMin = (m) => Math.max(1, Math.round(m / 75));
const walkLink = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=walking`;
const myVotes = () => (me ? S.votes.filter((v) => v.player_id === me.id).map((v) => v.rule_id) : []);

// ---------- header + stop card ----------
function renderHeader() {
  const ids = route(), n = stopNo();
  const now = $('now');
  if (!S.crawl_state) { now.textContent = isMock ? 'Test mode (no server)' : 'Loading…'; return; }
  if (n <= 0) now.textContent = `Not started · meet at ${PUB[ids[0]].name}, ${PUB[ids[0]].street}`;
  else if (n > ids.length) now.textContent = 'Finished. Legends, the lot of you.';
  else now.textContent = `Now: ${n}/${ids.length} · ${PUB[ids[n - 1]].name}`;
}

function renderStopCard() {
  const card = $('stop-card');
  card.replaceChildren();
  const ids = route(), n = stopNo(), L = legs(ids);
  if (n > ids.length) {
    card.append(el('div', { class: 'pub', text: 'That is all 12. Get home safe.' }));
    return;
  }
  const idx = Math.max(0, n - 1);
  const pub = PUB[ids[idx]];
  const rule = ruleFor(pub.id);
  card.append(
    el('div', { class: 'label', text: n <= 0 ? 'First stop' : `Stop ${n} of ${ids.length}` }),
    el('div', { class: 'pub', text: pub.name }),
    el('div', { class: 'muted', text: pub.street }),
  );
  card.append(rule
    ? el('div', { class: 'rule' }, `Rule: ${rule.name}`, el('small', { text: rule.text }))
    : el('div', { class: 'rule' }, 'Rules not locked yet', el('small', { text: 'Vote in the Rules tab.' })));
  const next = n <= 0 ? null : PUB[ids[idx + 1]];
  const target = n <= 0 ? pub : next;
  const row = el('div', { class: 'row', style: 'margin-top:10px' });
  if (next) row.append(el('div', { class: 'muted', text: `Next: ${next.name} · ${L[idx]} m · ~${walkMin(L[idx])} min` }));
  row.append(el('div', { class: 'spacer' }));
  if (target) row.append(el('a', { class: 'btn small', href: walkLink(target), target: '_blank', rel: 'noopener', text: 'Walk there' }));
  card.append(row);
}

// ---------- map ----------
let map, routeLayer, pinLayer, fitted = false;
function initMap() {
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView([51.8975, -8.4725], 15);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  map.attributionControl.setPrefix(false);
  routeLayer = L.layerGroup().addTo(map);
  pinLayer = L.layerGroup().addTo(map);
}

async function geometryFor(ids) {
  if (isDefaultRoute(ids)) return { pts: DEFAULT_GEOM, exact: true };
  const key = ids.join(',');
  if (geomCache.has(key)) return geomCache.get(key);
  const straight = { pts: ids.map((id) => [PUB[id].lat, PUB[id].lng]), exact: false };
  geomCache.set(key, straight);
  try {
    const coords = ids.map((id) => `${PUB[id].lng},${PUB[id].lat}`).join(';');
    const res = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coords}?overview=full&geometries=geojson`);
    const d = await res.json();
    const r = d.routes?.[0];
    if (r) {
      const g = { pts: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]), exact: true, legs: r.legs.map((l) => Math.round(l.distance)) };
      geomCache.set(key, g);
      renderMap(); renderStopCard();
    }
  } catch { /* straight lines stay */ }
  return geomCache.get(key);
}

async function renderMap() {
  if (!map) return;
  const ids = route(), n = stopNo();
  const g = await geometryFor(ids);
  routeLayer.clearLayers(); pinLayer.clearLayers();
  L.polyline(g.pts, { color: '#f2a93b', weight: 9, opacity: 0.25 }).addTo(routeLayer);
  L.polyline(g.pts, { color: '#f2a93b', weight: 4, opacity: 0.95, dashArray: g.exact ? null : '6 8' }).addTo(routeLayer);
  ids.forEach((id, i) => {
    const p = PUB[id], k = i + 1;
    const cls = k === n ? 'pin here' : k < n ? 'pin done' : 'pin';
    const size = k === n ? 38 : 30;
    const icon = L.divIcon({ className: '', html: `<div class="${cls}">${k}</div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
    const rule = ruleFor(id);
    const pop = el('div', {},
      el('div', { class: 'pop-title', text: `${k}. ${p.name}` }),
      el('div', { class: 'muted', text: p.street }),
      el('div', { class: 'pop-rule', text: rule ? `${rule.name}: ${rule.text}` : 'Rule: not locked yet' }),
      el('a', { href: walkLink(p), target: '_blank', rel: 'noopener', text: 'Walk here →' }));
    L.marker([p.lat, p.lng], { icon, zIndexOffset: k === n ? 1000 : 0 }).bindPopup(pop).addTo(pinLayer);
  });
  if (!fitted) {
    map.fitBounds(L.latLngBounds(ids.map((id) => [PUB[id].lat, PUB[id].lng])), { paddingTopLeft: [30, 30], paddingBottomRight: [30, 190] });
    fitted = true;
  }
}

// ---------- join ----------
function openSheet(build) {
  const sh = $('sheet');
  const inner = el('div', { class: 'inner' });
  build(inner, () => (sh.hidden = true));
  sh.replaceChildren(inner);
  sh.hidden = false;
  sh.onclick = (e) => { if (e.target === sh) sh.hidden = true; };
}

function setMe(p) {
  me = p ? { id: p.id, name: p.name } : null;
  if (me) localStorage.setItem(ME_KEY, JSON.stringify(me)); else localStorage.removeItem(ME_KEY);
  renderAll();
}

function openJoin() {
  openSheet((box, close) => {
    const input = el('input', { maxlength: 30, placeholder: 'Name or nickname', autocomplete: 'off' });
    const go = async () => {
      const name = input.value.trim();
      if (!name) return input.focus();
      const p = await act(() => api.join(name));
      if (p) { setMe(p); close(); toast(`You're in, ${p.name}`); }
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    box.append(
      el('h2', { text: 'What do we call you?' }),
      el('p', { class: 'muted', text: 'So you can vote on the rules and get penalties pinned on you.' }),
      input,
      el('div', { class: 'row', style: 'margin-top:10px' }, el('button', { class: 'btn primary', onclick: go, text: 'Join' }), el('div', { class: 'spacer' }), el('button', { class: 'btn', onclick: close, text: 'Later' })),
    );
    if (S.players.length) {
      box.append(el('h3', { text: 'Already joined? Tap your name' }),
        el('div', { class: 'people' }, S.players.map((p) => el('button', { text: p.name, onclick: () => { setMe(p); close(); } }))));
    }
    setTimeout(() => input.focus(), 50);
  });
}

// ---------- rules ----------
function renderRules() {
  const box = $('rules');
  box.replaceChildren();
  const ids = route();
  if (locked()) {
    box.append(el('h2', { text: "Tonight's rules" }), el('p', { class: 'muted', text: PENALTY_TEXT }));
    const list = el('div', { class: 'list' });
    ids.forEach((id, i) => {
      const r = ruleFor(id), k = i + 1, n = stopNo();
      list.append(el('div', { class: 'item' + (k === n ? ' here' : '') },
        el('div', { class: 'num' + (k < n ? ' done' : k === n ? ' here' : ''), text: k }),
        el('div', { class: 'body' },
          el('div', { class: 'title', text: PUB[id].name }),
          el('div', { class: 'sub', text: PUB[id].street }),
          el('div', { class: 'rl', text: r ? `${r.name}: ${r.text}` : 'No rule set' }))));
    });
    box.append(list);
    return;
  }

  const mine = myVotes();
  const counts = Object.fromEntries(tally(S.votes).map((t) => [t.id, t.n]));
  const voters = new Set(S.votes.map((v) => v.player_id)).size;
  box.append(
    el('h2', { text: 'Vote on the rules' }),
    el('p', { class: 'muted', text: `Pick up to ${VOTE_MAX}. The top ${ids.length - 2} win and get dealt out to the pubs when voting locks. Pub 1 is always the jumper check, the last pub has no rules. ${voters} ${voters === 1 ? 'person has' : 'people have'} voted.` }),
  );
  if (!me) {
    box.append(el('button', { class: 'btn primary big', onclick: openJoin, text: 'Join to vote' }));
  } else {
    box.append(el('p', { text: `${me.name}: ${mine.length}/${VOTE_MAX} votes used`, class: 'rl' }));
  }
  const list = el('div', { class: 'list', style: 'margin-top:10px' });
  for (const r of RULES.filter((x) => !x.fixed)) {
    const on = mine.includes(r.id);
    list.append(el('button', {
      class: 'vote row' + (on ? ' on' : ''),
      disabled: !me || (!on && mine.length >= VOTE_MAX),
      onclick: () => act(() => (on ? api.unvote(me.id, r.id) : api.vote(me.id, r.id))).then(refreshVotes),
    },
      el('div', { class: 'tick', text: on ? '✓' : '' }),
      el('div', { class: 'body' },
        el('div', { class: 'title' }, r.name, r.easy ? el('span', { class: 'badge', text: 'easy drunk' }) : null),
        el('div', { class: 'sub', text: r.text })),
      el('div', { class: 'count', text: counts[r.id] || '' })));
  }
  box.append(list, el('h3', { text: 'Fixed' }),
    el('div', { class: 'list' }, RULES.filter((x) => x.fixed).map((r) => el('div', { class: 'item' },
      el('div', { class: 'body' }, el('div', { class: 'title', text: `${r.fixed === 'first' ? 'Pub 1' : 'Last pub'}: ${r.name}` }), el('div', { class: 'sub', text: r.text }))))));
}
async function refreshVotes() { S.votes = await api.load('votes'); renderRules(); renderAdmin(); }

// ---------- penalties ----------
function penaltyCounts() {
  const c = Object.fromEntries(S.players.map((p) => [p.name, 0]));
  for (const p of S.penalties) if (!p.undone) c[p.person] = (c[p.person] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
function stopLabel(k) {
  const ids = route();
  if (k <= 0) return 'before the start';
  if (k > ids.length) return 'after the end';
  return `${k}. ${PUB[ids[k - 1]]?.name || '?'}`;
}
function confirmPenalty(name) {
  const k = stopNo();
  openSheet((box, close) => {
    box.append(
      el('h2', { text: `Penalty for ${name}?` }),
      el('p', { class: 'muted', text: `At ${stopLabel(k)}. ${PENALTY_TEXT}` }),
      el('div', { class: 'row' },
        el('button', { class: 'btn primary', onclick: async () => { close(); await act(() => api.penalty(name, k), `Penalty logged for ${name}`); await refresh('penalties'); }, text: 'Yes, penalty' }),
        el('div', { class: 'spacer' }),
        el('button', { class: 'btn', onclick: close, text: 'Cancel' })));
  });
}
function renderPenalties() {
  const box = $('penalties');
  box.replaceChildren();
  box.append(el('h2', { text: 'Who broke the rule?' }), el('p', { class: 'muted', text: `${PENALTY_TEXT} Tap a name to log it.` }));
  if (!S.players.length) box.append(el('p', { class: 'muted', text: 'Nobody has joined yet.' }));
  box.append(el('div', { class: 'people' }, S.players.map((p) => el('button', { text: p.name, onclick: () => confirmPenalty(p.name) }))));
  if (!me) box.append(el('p', {}, el('button', { class: 'btn', onclick: openJoin, text: 'Join the crawl' })));

  box.append(el('h3', { text: 'Leaderboard of shame' }));
  box.append(el('div', { class: 'list board' }, penaltyCounts().map(([name, n], i) => el('div', { class: 'item' },
    el('div', { class: 'num' + (i === 0 && n > 0 ? ' here' : ''), text: i + 1 }),
    el('div', { class: 'body title', text: name }),
    el('div', { class: 'score', text: n })))));

  box.append(el('h3', { text: 'Latest' }));
  const recent = S.penalties.slice(0, 40);
  if (!recent.length) box.append(el('p', { class: 'muted', text: 'Clean sheet so far.' }));
  box.append(el('div', { class: 'list log' }, recent.map((p) => el('div', { class: 'item' + (p.undone ? ' undone' : '') },
    el('div', { class: 'body' }, el('b', { text: p.person }), ` · ${stopLabel(p.stop)} · ${when(p.created_at)}`),
    el('button', { class: 'btn small', onclick: () => act(() => api.setUndone(p.id, !p.undone), p.undone ? 'Penalty back on' : 'Penalty undone').then(() => refresh('penalties')), text: p.undone ? 'Redo' : 'Undo' })))));
}

// ---------- ideas ----------
function buildIdeasForm() {
  const box = $('ideas');
  const ta = el('textarea', { rows: 3, maxlength: 280, placeholder: 'Swap a pub, skip one, a new rule, where to eat…' });
  const send = async () => {
    const body = ta.value.trim();
    if (!body) return ta.focus();
    const ok = await act(() => api.suggest(me?.name || null, body), 'Sent');
    if (ok !== undefined) { ta.value = ''; refresh('suggestions'); }
  };
  box.append(
    el('h2', { text: 'Suggest a change' }),
    el('p', { class: 'muted', text: 'Paddy reads these and changes the route if it makes sense.' }),
    ta,
    el('div', { class: 'row', style: 'margin:10px 0 4px' }, el('div', { class: 'spacer' }), el('button', { class: 'btn primary', onclick: send, text: 'Send' })),
    el('div', { id: 'ideas-list', class: 'list' }));
}
function renderIdeas() {
  const list = $('ideas-list');
  list.replaceChildren(...S.suggestions.map((s) => el('div', { class: 'item' },
    el('div', { class: 'body' }, el('div', { text: s.body }), el('div', { class: 'sub', text: `${s.author || 'Someone'} · ${when(s.created_at)}` })))));
  if (!S.suggestions.length) list.append(el('p', { class: 'muted', text: 'No ideas yet.' }));
}

// ---------- admin ----------
const admin = (fn, args = {}) => api.admin(fn, { p_code: adminCode, ...args });
function renderAdmin() {
  const box = $('admin');
  if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // don't wipe what they're typing
  $('tab-admin').hidden = !(adminCode || params.has('admin'));
  box.replaceChildren();
  if (!adminCode) {
    const input = el('input', { type: 'password', placeholder: 'Code word', autocomplete: 'off' });
    const go = async () => {
      const code = input.value.trim();
      if (!code) return;
      const ok = await act(() => api.admin('admin_check', { p_code: code }));
      if (ok !== undefined) { adminCode = code; localStorage.setItem(ADMIN_KEY, code); toast('Admin unlocked'); renderAdmin(); }
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    box.append(el('h2', { text: 'Organiser' }), input, el('p', {}, el('button', { class: 'btn primary', onclick: go, text: 'Unlock' })));
    return;
  }
  const ids = route(), n = stopNo();

  // where we are
  box.append(el('div', { class: 'card' },
    el('h2', { text: 'Where are we?' }),
    el('div', { class: 'rl', text: n <= 0 ? 'Not started' : n > ids.length ? 'Finished' : `Stop ${n}: ${PUB[ids[n - 1]].name}` }),
    el('div', { class: 'row', style: 'margin-top:10px' },
      el('button', { class: 'btn', disabled: n <= 0, onclick: () => act(() => admin('admin_set_stop', { p_stop: n - 1 })).then(() => refresh('crawl_state')), text: '◀ Back' }),
      el('div', { class: 'spacer' }),
      el('button', { class: 'btn primary', disabled: n > ids.length, onclick: () => act(() => admin('admin_set_stop', { p_stop: n + 1 })).then(() => refresh('crawl_state')), text: n <= 0 ? 'Start: stop 1 ▶' : n === ids.length ? 'Finish ▶' : 'Next pub ▶' }))));

  // rules
  const rules = el('div', { class: 'card' }, el('h2', { text: 'Rules' }));
  const t = tally(S.votes);
  const voters = new Set(S.votes.map((v) => v.player_id)).size;
  if (locked()) {
    rules.append(el('p', { class: 'muted', text: 'Locked. Everyone sees the rules per pub.' }),
      el('button', { class: 'btn danger', onclick: () => { if (confirm('Reopen voting? The current rules disappear until you lock again.')) act(() => admin('admin_unlock_rules'), 'Voting reopened').then(() => refresh('crawl_state')); }, text: 'Reopen voting' }));
  } else {
    rules.append(el('p', { class: 'muted', text: `Voting open · ${voters} voted · ${t.length} rules with votes` }),
      el('div', { class: 'sub', text: t.slice(0, 12).map((x) => `${RULE[x.id].name} ${x.n}`).join(' · ') || 'No votes yet' }));
    if (!preview) rules.append(el('p', {}, el('button', { class: 'btn primary', onclick: () => { preview = assignRules(ids, S.votes); renderAdmin(); }, text: 'Deal out the rules' })));
    else {
      rules.append(el('div', { class: 'list', style: 'margin:10px 0' }, ids.map((id, i) => el('div', { class: 'item' },
        el('div', { class: 'num', text: i + 1 }),
        el('div', { class: 'body' }, el('div', { class: 'title', text: PUB[id].name }), el('div', { class: 'rl', text: RULE[preview[id]]?.name || '-' }))))),
      el('div', { class: 'row' },
        el('button', { class: 'btn', onclick: () => { preview = assignRules(ids, S.votes); renderAdmin(); }, text: 'Shuffle again' }),
        el('div', { class: 'spacer' }),
        el('button', { class: 'btn primary', onclick: async () => { const r = await act(() => admin('admin_lock_rules', { p_rules: preview }), 'Rules locked'); if (r !== undefined) { preview = null; refresh('crawl_state'); } }, text: 'Lock these' })));
    }
  }
  box.append(rules);

  // route editor
  if (!routeDraft) routeDraft = { order: [...new Set([...ids, ...DEFAULT_ORDER])], on: new Set(ids) };
  const move = (i, d) => { const o = routeDraft.order; const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; renderAdmin(); };
  const routeCard = el('div', { class: 'card' }, el('h2', { text: 'Route' }),
    el('p', { class: 'muted', text: 'Untick to skip a pub, arrows to reorder, then Save. Changing it after the rules are locked leaves new pubs without a rule.' }));
  routeCard.append(el('div', { class: 'list' }, routeDraft.order.map((id, i) => el('div', { class: 'item', style: 'align-items:center' },
    el('input', { type: 'checkbox', style: 'width:22px;height:22px', checked: routeDraft.on.has(id), onchange: (e) => { e.target.checked ? routeDraft.on.add(id) : routeDraft.on.delete(id); } }),
    el('div', { class: 'body' }, el('div', { class: 'title' }, PUB[id].name, MUST_HAVE.has(id) ? el('span', { class: 'badge', text: 'must' }) : null), el('div', { class: 'sub', text: PUB[id].street })),
    el('button', { class: 'btn small', onclick: () => move(i, -1), text: '↑' }),
    el('button', { class: 'btn small', onclick: () => move(i, 1), text: '↓' })))));
  routeCard.append(el('div', { class: 'row', style: 'margin-top:10px' },
    el('button', { class: 'btn', onclick: () => { routeDraft = { order: [...DEFAULT_ORDER], on: new Set(DEFAULT_ORDER) }; renderAdmin(); }, text: 'Reset' }),
    el('div', { class: 'spacer' }),
    el('button', { class: 'btn primary', onclick: async () => {
      const next = routeDraft.order.filter((id) => routeDraft.on.has(id));
      if (next.length < 2) return toast('Keep at least 2 pubs', true);
      const r = await act(() => admin('admin_set_route', { p_route: next }), 'Route saved');
      if (r !== undefined) { routeDraft = null; fitted = false; refresh('crawl_state'); }
    }, text: 'Save route' })));
  box.append(routeCard);

  // players
  box.append(el('div', { class: 'card' }, el('h2', { text: `People (${S.players.length})` }),
    el('div', { class: 'list' }, S.players.map((p) => el('div', { class: 'item', style: 'align-items:center' },
      el('div', { class: 'body title', text: p.name }),
      el('button', { class: 'btn small danger', onclick: () => { if (confirm(`Remove ${p.name}? Their votes go too; their penalties stay.`)) act(() => admin('admin_delete_player', { p_id: p.id }), 'Removed').then(() => { refresh('players'); refresh('votes'); }); }, text: 'Remove' }))))));

  box.append(el('div', { class: 'card' }, el('h2', { text: 'Share' }),
    el('div', { class: 'sub', text: location.origin + location.pathname }),
    el('p', {}, el('button', { class: 'btn', onclick: () => navigator.clipboard?.writeText(location.origin + location.pathname).then(() => toast('Link copied')), text: 'Copy link' })),
    el('button', { class: 'btn small', onclick: () => { adminCode = null; localStorage.removeItem(ADMIN_KEY); renderAdmin(); }, text: 'Lock admin on this phone' })));
}

// ---------- data ----------
async function refresh(table) {
  try {
    S[table] = await api.load(table);
    if (table === 'players' && me && !S.players.some((p) => p.id === me.id)) setMe(null);
  } catch (e) { console.warn(table, e); }
  renderAll();
}
function renderAll() {
  renderHeader(); renderStopCard(); renderMap(); renderRules(); renderPenalties(); renderIdeas(); renderAdmin();
}

// ---------- tabs ----------
function show(view) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'map') setTimeout(() => map?.invalidateSize(), 0);
  if (view !== 'admin') preview = null;
}
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => { show(b.dataset.view); if (b.dataset.view === 'admin') renderAdmin(); }));

// ---------- boot ----------
(async function boot() {
  initMap();
  buildIdeasForm();
  renderAll();
  try {
    api = await makeApi();
  } catch (e) {
    toast('Could not load. The map still works.', true);
    return;
  }
  const loading = setTimeout(() => toast("Can't reach the server. The map still works.", true), 10000);
  await Promise.all(TABLES.map((t) => api.load(t).then((d) => { S[t] = d; }).catch((e) => console.warn(t, e))));
  clearTimeout(loading);
  if (me && !S.players.some((p) => p.id === me.id)) setMe(null);
  renderAll();
  api.subscribe((t) => refresh(t));
  setInterval(() => TABLES.forEach((t) => refresh(t)), 30000);
  if (params.has('admin')) show('admin');
  else if (!me) openJoin();
})();
