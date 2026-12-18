// One small interface over the backend, so the page can run against Supabase
// or, with ?mock in the URL, an in-memory fake for local testing.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const TABLES = ['crawl_state', 'players', 'votes', 'penalties', 'suggestions'];

function friendly(error) {
  if (!error) return null;
  const msg = error.message || String(error);
  if (error.code === '23505') return 'That name is taken. If it is you, tap it in the list.';
  if (/max 10 votes/.test(msg)) return 'You have used all 10 votes. Untick one first.';
  if (/wrong code/.test(msg)) return 'Wrong code word.';
  if (/row-level security|violates/.test(msg)) return 'Voting is locked.';
  return msg;
}

async function supabaseApi() {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
  const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  const run = async (q) => {
    const { data, error } = await q;
    if (error) throw new Error(friendly(error));
    return data;
  };
  return {
    async load(table) {
      if (table === 'crawl_state') return run(sb.from('crawl_state').select('*').eq('id', 1).single());
      if (table === 'penalties') return run(sb.from('penalties').select('*').order('created_at', { ascending: false }).limit(500));
      if (table === 'suggestions') return run(sb.from('suggestions').select('*').order('created_at', { ascending: false }).limit(200));
      if (table === 'players') return run(sb.from('players').select('*').order('created_at'));
      return run(sb.from(table).select('*'));
    },
    join: (name) => run(sb.from('players').insert({ name }).select().single()),
    vote: (player_id, rule_id) => run(sb.from('votes').insert({ player_id, rule_id })),
    unvote: (player_id, rule_id) => run(sb.from('votes').delete().eq('player_id', player_id).eq('rule_id', rule_id)),
    penalty: (person, stop) => run(sb.from('penalties').insert({ person, stop })),
    setUndone: (id, undone) => run(sb.from('penalties').update({ undone }).eq('id', id)),
    suggest: (author, body) => run(sb.from('suggestions').insert({ author, body })),
    admin: (fn, args) => run(sb.rpc(fn, args)),
    subscribe(onChange) {
      let ch = sb.channel('crawl');
      for (const t of TABLES) ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => onChange(t));
      ch.subscribe();
    },
  };
}

function mockApi() {
  const KEY = 'cork12-mock-db';
  const fresh = { crawl_state: { id: 1, current_stop: 0, route: null, rules: null, rules_locked: false }, players: [], votes: [], penalties: [], suggestions: [] };
  const db = JSON.parse(localStorage.getItem(KEY) || 'null') || fresh;
  const listeners = [];
  const save = (t) => { localStorage.setItem(KEY, JSON.stringify(db)); listeners.forEach((f) => f(t)); };
  const uuid = () => crypto.randomUUID();
  const now = () => new Date().toISOString();
  const code = 'test';
  const checkCode = (c) => { if (c !== code) throw new Error('Wrong code word.'); };
  const fail = (m) => { throw new Error(m); };
  return {
    async load(t) {
      if (t === 'crawl_state') return structuredClone(db.crawl_state);
      const rows = structuredClone(db[t]);
      return t === 'penalties' || t === 'suggestions' ? rows.reverse() : rows;
    },
    async join(name) {
      if (db.players.some((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase())) fail(friendly({ code: '23505' }));
      const row = { id: uuid(), created_at: now(), name };
      db.players.push(row); save('players'); return row;
    },
    async vote(player_id, rule_id) {
      if (db.crawl_state.rules_locked) fail('Voting is locked.');
      if (db.votes.filter((v) => v.player_id === player_id).length >= 10) fail(friendly({ message: 'max 10 votes' }));
      db.votes.push({ player_id, rule_id }); save('votes');
    },
    async unvote(player_id, rule_id) {
      if (db.crawl_state.rules_locked) fail('Voting is locked.');
      db.votes = db.votes.filter((v) => !(v.player_id === player_id && v.rule_id === rule_id)); save('votes');
    },
    async penalty(person, stop) { db.penalties.push({ id: uuid(), created_at: now(), person, stop, undone: false }); save('penalties'); },
    async setUndone(id, undone) { const p = db.penalties.find((x) => x.id === id); if (p) p.undone = undone; save('penalties'); },
    async suggest(author, body) { db.suggestions.push({ id: uuid(), created_at: now(), author, body }); save('suggestions'); },
    async admin(fn, a) {
      checkCode(a.p_code);
      const s = db.crawl_state;
      if (fn === 'admin_check') return true;
      if (fn === 'admin_set_stop') s.current_stop = a.p_stop;
      if (fn === 'admin_set_route') s.route = a.p_route;
      if (fn === 'admin_lock_rules') { s.rules = a.p_rules; s.rules_locked = true; }
      if (fn === 'admin_unlock_rules') s.rules_locked = false;
      if (fn === 'admin_delete_player') { db.players = db.players.filter((p) => p.id !== a.p_id); db.votes = db.votes.filter((v) => v.player_id !== a.p_id); save('players'); save('votes'); }
      save('crawl_state'); return null;
    },
    subscribe(onChange) {
      listeners.push(onChange);
      window.addEventListener('storage', (e) => { if (e.key === KEY) { Object.assign(db, JSON.parse(e.newValue)); TABLES.forEach(onChange); } });
    },
  };
}

export const isMock = new URLSearchParams(location.search).has('mock') || SUPABASE_KEY === 'REPLACE_ME';
export async function makeApi() { return isMock ? mockApi() : supabaseApi(); }
export { TABLES };
