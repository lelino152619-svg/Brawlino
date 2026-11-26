const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');
const MAPS = require('./maps');

// ---------- Personnages (auto-chargés depuis /characters) ----------
const CHARS = {};
for (const f of fs.readdirSync(path.join(__dirname, 'characters'))) {
  if (!f.endsWith('.js')) continue;
  const c = require('./characters/' + f);
  CHARS[c.id] = c;
}
const publicChar = (c) => ({
  id: c.id, name: c.name, hp: c.hp, size: c.size, color: c.color, sprite: c.sprite,
  sounds: c.sounds, ultCost: c.ultCost,
  abilities: Object.fromEntries(Object.entries(c.abilities).map(([k, a]) =>
    [k, { name: a.name, cooldown: a.cooldown || 0, desc: a.desc || '' }])),
});

// ---------- HTTP ----------
const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/api/characters', (_, r) => r.json(Object.values(CHARS).map(publicChar)));
app.get('/api/maps', (_, r) => r.json(Object.keys(MAPS)));
app.get('/health', (_, r) => r.send('ok'));   // utile pour un ping anti-veille
const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 16384 });

// ---------- Salons ----------
const rooms = new Map();
let nextId = 1;
const newCode = () => { let c; do { c = Math.random().toString(36).slice(2, 6).toUpperCase(); } while (rooms.has(c)); return c; };
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
const bcast = (r, o) => r.members.forEach((m) => send(m.ws, o));
const clean = (s) => String(s || '').replace(/[<>&"']/g, '').trim().slice(0, 16) || 'Joueur';

function roomInfo(r) {
  return {
    t: 'room', code: r.code, host: r.host, state: r.state, settings: r.settings,
    members: [...r.members.values()].map((m) => ({ id: m.id, name: m.name, char: m.char })),
  };
}

function validMap(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.platforms)) return null;
  const num = (v) => typeof v === 'number' && isFinite(v);
  if (!num(m.w) || !num(m.h) || m.w < 400 || m.h < 400 || m.w > 5000 || m.h > 3000) return null;
  if (m.platforms.length < 1 || m.platforms.length > 60) return null;
  const platforms = [];
  for (const p of m.platforms) {
    if (![p.x, p.y, p.w, p.h].every(num) || p.w <= 0) return null;
    platforms.push({ x: p.x, y: p.y, w: p.w, h: Math.max(4, p.h) });
  }
  return { w: m.w, h: m.h, platforms };
}
function resolveMap(s) {
  if (s.custom) {
    try { const m = validMap(typeof s.custom === 'string' ? JSON.parse(s.custom) : s.custom); if (m) return m; } catch {}
  }
  return MAPS[s.map] || MAPS.arena;
}

// ---------- Moteur ----------
const GRAV = 1800, JUMP = 720, BASE_SPEED = 300, DT = 1 / 60;

function startGame(room) {
  const map = resolveMap(room.settings);
  const g = {
    room, map, players: [], timers: [], ev: [], now: 0, tick: 0, over: false,
    solo: room.members.size < 2,
    event(e) { g.ev.push(e); },
    after(ms, fn) { g.timers.push({ at: g.now + ms, fn }); },
    others: (p) => g.players.filter((o) => o !== p && o.alive),
    sfx(p, id) { g.event({ k: 'sfx', id, char: p.def.id, x: p.x + p.w / 2 }); },
    playAnim(p, name, ms) { p.anim = { name, until: g.now + ms }; },
    setScale(p, s) {
      const cx = p.x + p.w / 2, bottom = p.y + p.h;
      p.scale = s; p.w = p.def.size.w * s; p.h = p.def.size.h * s;
      p.x = cx - p.w / 2; p.y = bottom - p.h;
    },
    hurt(att, vic, dmg, kb) {
      if (!vic.alive) return;
      const sec = vic.def.abilities.secondary;
      const d = dmg * att.dmgOut * vic.dmgIn * (vic.guarding ? (sec.damageMul || 1) : 1);
      vic.hp -= d;
      if (kb) { vic.vx = kb.x; vic.vy = kb.y; vic.onGround = false; }
      if (!att.ultActive) att.ult = Math.min(att.def.ultCost, att.ult + (att.def.ultGainOnHit || 8));
      g.event({ k: 'hit', x: vic.x + vic.w / 2, y: vic.y, d: Math.round(d) });
      g.sfx(vic, 'hurt');
      if (vic.hp <= 0) { vic.hp = 0; vic.alive = false; g.event({ k: 'ko', name: vic.name, by: att.name }); }
    },
  };

  const plats = [...map.platforms].sort(() => Math.random() - 0.5);
  let i = 0;
  for (const m of room.members.values()) {
    const def = CHARS[m.char] || CHARS.barman;
    const pl = plats[i++ % plats.length];
    const p = {
      id: m.id, name: m.name, def, alive: true, hp: def.hp, maxHp: def.hp, ult: 0,
      scale: 1, w: def.size.w, h: def.size.h, x: 0, y: 0, vx: 0, vy: 0, face: 1,
      onGround: false, speedMul: 1, dmgIn: 1, dmgOut: 1, stunUntil: 0, cd: {}, pend: {},
      input: { l: 0, r: 0, j: 0, sec: 0, ax: 0, ay: 0 }, anim: null, guarding: false,
      dash: null, slam: false, ultActive: false,
    };
    p.x = pl.x + 20 + Math.random() * Math.max(1, pl.w - 80);
    p.y = pl.y - p.h;
    m.player = p;
    g.players.push(p);
  }
  room.game = g; room.state = 'playing';
  bcast(room, roomInfo(room));
  bcast(room, { t: 'start', map, chars: [...new Set(g.players.map((p) => p.def.id))] });
}

const KEYS = ['primary', 'skill1', 'skill2', 'skill3', 'ult'];

function stepGame(g) {
  g.now += DT * 1000; g.tick++;
  for (let i = g.timers.length - 1; i >= 0; i--) {
    if (g.now >= g.timers[i].at) { const t = g.timers.splice(i, 1)[0]; t.fn(); }
  }
  for (const p of g.players) {
    if (!p.alive) continue;
    const def = p.def, inp = p.input, ab = def.abilities;
    const stunned = g.now < p.stunUntil;

    p.face = inp.ax >= p.x + p.w / 2 ? 1 : -1;
    p.guarding = !!(inp.sec && ab.secondary && !stunned && !p.dash && !p.slam);

    // capacités (appui = front montant envoyé par le client)
    if (!stunned && !p.dash && !p.guarding) {
      for (const k of KEYS) {
        if (!p.pend[k]) continue;
        const a = ab[k];
        if (!a || (a.cooldown && g.now < (p.cd[k] || 0))) continue;
        if (a.canUse && !a.canUse(g, p)) continue;
        if (k === 'ult' && (p.ult < def.ultCost || p.ultActive)) continue;
        if (a.cooldown) p.cd[k] = g.now + a.cooldown;
        if (k === 'ult') p.ult = 0;
        else if (k.startsWith('skill') && !p.ultActive) p.ult = Math.min(def.ultCost, p.ult + (def.ultGainOnSkill || 10));
        a.use(g, p, { x: inp.ax, y: inp.ay });
      }
    }
    p.pend = {};

    // mouvement
    const prevBottom = p.y + p.h;
    if (p.dash) {
      const d = p.dash; d.t += DT;
      p.x += d.vx * DT; p.y += d.vy * DT;
      for (const o of g.others(p)) {
        if (!d.hit.has(o.id) && p.x < o.x + o.w && p.x + p.w > o.x && p.y < o.y + o.h && p.y + p.h > o.y) {
          d.hit.add(o.id);
          g.hurt(p, o, d.damage, { x: Math.sign(d.vx || 1) * 350, y: -200 });
        }
      }
      if (d.t >= d.dur) { p.vx = d.vx * 0.2; p.vy = d.vy * 0.2; p.dash = null; }
    } else {
      let dir = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
      if (stunned || p.guarding || p.slam) dir = 0;
      const spd = BASE_SPEED * def.speed * p.speedMul;
      p.vx += (dir * spd - p.vx) * Math.min(1, DT * (p.onGround ? 12 : 6));
      if (inp.j && p.onGround && !stunned && !p.guarding) { p.vy = -JUMP; p.onGround = false; }
      p.vy = p.slam ? 1500 : p.vy + GRAV * DT;
      p.x += p.vx * DT; p.y += p.vy * DT;
    }
    p.x = Math.max(0, Math.min(g.map.w - p.w, p.x));

    // collisions plateformes (atterrissage par le dessus)
    const was = p.onGround; p.onGround = false;
    if (p.vy >= 0 && !p.dash) {
      for (const pl of g.map.platforms) {
        if (p.x + p.w > pl.x && p.x < pl.x + pl.w && prevBottom <= pl.y + 2 && p.y + p.h >= pl.y) {
          p.y = pl.y - p.h; p.vy = 0; p.onGround = true; break;
        }
      }
    }
    if (p.onGround && !was && def.onLand) def.onLand(g, p);
    if (p.y > g.map.h + 300) { p.alive = false; p.hp = 0; g.event({ k: 'ko', name: p.name, by: null }); }
  }

  // fin de partie
  if (!g.solo && !g.over) {
    const alive = g.players.filter((p) => p.alive);
    if (alive.length <= 1) {
      g.over = true;
      bcast(g.room, { t: 'end', winner: alive[0] ? alive[0].name : null });
      setTimeout(() => {
        g.room.state = 'lobby'; g.room.game = null;
        bcast(g.room, roomInfo(g.room));
      }, 5000);
    }
  }
}

function snapshot(g) {
  const out = {
    t: 's', ev: g.ev,
    p: g.players.map((p) => {
      const stunned = g.now < p.stunUntil;
      let anim = 'idle';
      if (!p.alive) anim = 'dead';
      else if (stunned) anim = 'stun';
      else if (p.anim && g.now < p.anim.until) anim = p.anim.name;
      else if (p.dash) anim = 'dash';
      else if (p.slam) anim = 'slam';
      else if (p.guarding) anim = 'guard';
      else if (!p.onGround) anim = 'jump';
      else if (Math.abs(p.vx) > 30) anim = 'walk';
      const cd = {};
      for (const k in p.cd) cd[k] = Math.max(0, Math.round(p.cd[k] - g.now));
      return {
        id: p.id, n: p.name, c: p.def.id, x: Math.round(p.x), y: Math.round(p.y),
        w: Math.round(p.w), h: Math.round(p.h), hp: Math.round(p.hp), mh: p.maxHp,
        u: Math.round(p.ult), f: p.face, a: anim, al: p.alive ? 1 : 0, g: p.guarding ? 1 : 0, cd,
      };
    }),
  };
  g.ev = [];
  return out;
}

let last = Date.now(), acc = 0;
setInterval(() => {
  const now = Date.now(); acc += Math.min(100, now - last); last = now;
  while (acc >= 1000 / 60) {
    acc -= 1000 / 60;
    for (const r of rooms.values()) {
      if (r.state !== 'playing' || !r.game) continue;
      stepGame(r.game);
      if (r.game.tick % 2 === 0) bcast(r, snapshot(r.game));
    }
  }
}, 8);

// ---------- Connexions ----------
wss.on('connection', (ws) => {
  const me = { id: nextId++, ws, name: 'Joueur', char: 'barman', room: null, player: null };
  send(ws, { t: 'hello', id: me.id });

  const leave = () => {
    const r = me.room; if (!r) return;
    r.members.delete(me.id);
    if (me.player) { me.player.alive = false; me.player.hp = 0; }
    me.room = null; me.player = null;
    if (!r.members.size) { rooms.delete(r.code); return; }
    if (r.host === me.id) r.host = r.members.keys().next().value;
    bcast(r, roomInfo(r));
  };
  const join = (r) => { r.members.set(me.id, me); me.room = r; me.char = 'barman'; bcast(r, roomInfo(r)); };

  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const r = me.room;
    switch (m.t) {
      case 'create': {
        if (r) leave();
        me.name = clean(m.name);
        const room = { code: newCode(), host: me.id, members: new Map(), state: 'lobby', game: null, settings: { map: 'arena', max: 8, custom: '' } };
        rooms.set(room.code, room); join(room); break;
      }
      case 'join': {
        const room = rooms.get(String(m.code || '').toUpperCase());
        if (!room) return send(ws, { t: 'err', msg: 'Salon introuvable' });
        if (room.state !== 'lobby') return send(ws, { t: 'err', msg: 'Partie déjà en cours' });
        if (room.members.size >= room.settings.max) return send(ws, { t: 'err', msg: 'Salon plein' });
        if (r) leave();
        me.name = clean(m.name); join(room); break;
      }
      case 'char':
        if (r && r.state === 'lobby' && CHARS[m.id]) { me.char = m.id; bcast(r, roomInfo(r)); } break;
      case 'settings':
        if (r && r.host === me.id && r.state === 'lobby') {
          const s = m.settings || {};
          r.settings = {
            map: MAPS[s.map] ? s.map : 'arena',
            max: Math.max(2, Math.min(12, parseInt(s.max) || 8)),
            custom: typeof s.custom === 'string' ? s.custom.slice(0, 8000) : '',
          };
          bcast(r, roomInfo(r));
        } break;
      case 'start':
        if (r && r.host === me.id && r.state === 'lobby') startGame(r); break;
      case 'in':
        if (me.player && m.i) {
          const i = m.i, inp = me.player.input;
          inp.l = +!!i.l; inp.r = +!!i.r; inp.j = +!!i.j; inp.sec = +!!i.sec;
          if (isFinite(i.ax) && isFinite(i.ay)) { inp.ax = i.ax; inp.ay = i.ay; }
          if (Array.isArray(m.press)) for (const k of m.press) if (KEYS.includes(k)) me.player.pend[k] = true;
        } break;
      case 'leave': leave(); break;
    }
  });
  ws.on('close', leave);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Arena Brawl sur http://localhost:' + PORT));
