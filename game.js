'use strict';
// ================== 基础 ==================
const cv = document.getElementById('c'), ctx = cv.getContext('2d');
let VW = 0, VH = 0;
function resize() { VW = cv.width = innerWidth; VH = cv.height = innerHeight; }
resize(); addEventListener('resize', resize);

const MW = 2400, MH = 2400;
const TC = ['#3fa9ff', '#ff5252'], TC2 = ['#1b4f80', '#7a1f1f'], TN = ['蓝方', '红方'];
const FOUNT = [{ x: 110, y: 2290 }, { x: 2290, y: 110 }];
const FR = 190;          // 泉水半径
const SHOP_R = 350;      // 商店范围
const NEX = [{ x: 320, y: 2080 }, { x: 2080, y: 320 }];
const LANE = {
  top: [NEX[0], { x: 220, y: 1880 }, { x: 220, y: 220 }, { x: 1880, y: 220 }, NEX[1]],
  mid: [NEX[0], { x: 1200, y: 1200 }, NEX[1]],
  bot: [NEX[0], { x: 520, y: 2180 }, { x: 2180, y: 2180 }, { x: 2180, y: 520 }, NEX[1]]
};
const PATHS = [{}, {}];
for (const l in LANE) { PATHS[0][l] = LANE[l]; PATHS[1][l] = LANE[l].slice().reverse(); }

let time = 0, units = [], heroes = [], projs = [], fx = [], texts = [], feed = [];
let gameOver = null, nextWave = 3, wave = 0, uid = 0, paused = false, showHelp = true, marker = null;
const score = [0, 0];
const mouse = { x: 0, y: 0 }, cam = { x: 0, y: 0 };

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

function mk(o) {
  o.id = uid++; o.dead = false; o.atkT = 0; o.shield = 0; o.shieldT = 0;
  o.heroAggro = -99; o.target = null; o.retargetT = 0; o.face = 0;
  units.push(o); return o;
}

// ================== 防御塔 / 水晶 ==================
const FLIP = { top: 'bot', mid: 'mid', bot: 'top' };
[['top', 0, 220, 1600], ['top', 1, 220, 1050], ['mid', 0, 650, 1750], ['mid', 1, 900, 1500], ['bot', 0, 800, 2180], ['bot', 1, 1350, 2180]]
  .forEach(([lane, tier, x, y]) => {
    const base = { kind: 'tower', tier, r: 28, hp: 2600, maxHp: 2600, atk: 155, atkCd: 1.2, range: 330, speed: 0 };
    mk(Object.assign({}, base, { team: 0, lane, x, y }));
    mk(Object.assign({}, base, { team: 1, lane: FLIP[lane], x: MW - x, y: MH - y }));
  });
for (const t of [0, 1]) mk({ kind: 'nexus', team: t, x: NEX[t].x, y: NEX[t].y, r: 46, hp: 4500, maxHp: 4500, atk: 190, atkCd: 1, range: 300, speed: 0 });

// ================== 英雄 ==================
const CD = { Q: 6, W: 14, E: 12, R: 45 };
function mkHero(name, team, lane, melee, isPlayer) {
  const f = FOUNT[team];
  const h = mk({
    kind: 'hero', name, team, lane, melee, isPlayer: !!isPlayer, x: f.x, y: f.y, r: 20,
    hp: 640, maxHp: 640, atk: melee ? 58 : 50, atkCd: melee ? 0.9 : 0.85, range: melee ? 70 : 190,
    speed: isPlayer ? 210 : 195, level: 1, xp: 0, gold: 400, kills: 0, deaths: 0, sp: 0,
    respawnT: 0, cd: { Q: 0, W: 0, E: 0, R: 0 }, wp: 1, boots: 0, recallT: 0,
    retreat: false, moveTo: null, attackTarget: null
  });
  heroes.push(h); return h;
}
const player = mkHero('你', 0, 'mid', false, true);
mkHero('剑圣', 0, 'top', true);
mkHero('射手', 0, 'bot', false);
mkHero('暗影', 1, 'mid', false);
mkHero('狂战', 1, 'top', true);
mkHero('猎手', 1, 'bot', false);

// ================== 商店 ==================
const SHOP = [
  { name: '长剑', cost: 300, desc: '+15 攻击', f: h => h.atk += 15 },
  { name: '红水晶', cost: 300, desc: '+180 生命', f: h => { h.maxHp += 180; h.hp += 180; } },
  { name: '疾行靴', cost: 250, desc: '+30 移速 (最多2双)', f: h => { h.speed += 30; h.boots++; }, max: 2 },
  { name: '法典', cost: 350, desc: '+35 技能强度', f: h => h.sp += 35 }
];
function canShop(h) { return h.dead || dist(h, FOUNT[h.team]) < SHOP_R; }
function buy(h, i) {
  const it = SHOP[i];
  if (!it || h.gold < it.cost) return false;
  if (it.max && h.boots >= it.max) return false;
  h.gold -= it.cost; it.f(h); return true;
}
function aiShop(h) { let n = 0; while (h.gold >= 300 && n++ < 12) buy(h, Math.floor(Math.random() * 4)); }

// ================== 规则辅助 ==================
function targetable(t) {
  if (!t || t.dead) return false;
  if (t.kind === 'tower' && t.tier === 0)
    return !units.some(o => o.kind === 'tower' && o.team === t.team && o.lane === t.lane && o.tier === 1 && !o.dead);
  if (t.kind === 'nexus')
    return units.some(o => o.kind === 'tower' && o.team === t.team && o.tier === 0 && o.dead);
  return true;
}
function nearestEnemy(u, rad, filter) {
  let best = null, bd = rad;
  for (const o of units) {
    if (o.team === u.team || !targetable(o)) continue;
    if (filter && !filter(o)) continue;
    const d = dist(u, o) - o.r;
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}
function enemyTowerNear(x, y, team, pad) {
  return units.find(o => (o.kind === 'tower' || o.kind === 'nexus') && o.team !== team && !o.dead &&
    Math.hypot(o.x - x, o.y - y) < o.range + o.r + (pad || 0));
}
function tanked(tw, team) {
  return units.some(o => o.kind === 'minion' && o.team === team && !o.dead && dist(o, tw) < tw.range + tw.r);
}
function inRange(u, t) { return dist(u, t) <= u.range + u.r + t.r; }

function moveToward(u, x, y, dt, stop) {
  stop = stop || 0;
  const dx = x - u.x, dy = y - u.y, d = Math.hypot(dx, dy);
  if (d <= stop + 0.5) return true;
  const s = Math.min(u.speed * dt, d - stop);
  u.x += dx / d * s; u.y += dy / d * s; u.face = Math.atan2(dy, dx);
  return d - s <= stop + 0.5;
}
function attackOrChase(u, t, dt) {
  if (inRange(u, t)) {
    u.face = Math.atan2(t.y - u.y, t.x - u.x);
    if (u.atkT <= 0) { u.atkT = u.atkCd; doAttack(u, t); }
  } else moveToward(u, t.x, t.y, dt);
}
function doAttack(u, t) {
  if (u.range > 100) {
    const big = u.kind === 'tower' || u.kind === 'nexus';
    projs.push({ x: u.x, y: u.y - (big ? 40 : 0), t, src: u, dmg: u.atk, spd: big ? 700 : 850, col: TC[u.team], size: big ? 7 : 4 });
  } else {
    damage(u, t, u.atk);
    fx.push({ type: 'slash', x: t.x, y: t.y, t: 0.15, max: 0.15, a: u.face });
  }
}
function addText(x, y, s, col, size) { texts.push({ x, y, s, col, t: 1, size: size || 16 }); }
function addFeed(s, col) { feed.push({ s, col, t: time }); if (feed.length > 6) feed.shift(); }

// ================== 伤害 / 击杀 / 经验 ==================
const REW = { minion: [22, 35], hero: [300, 180], tower: [200, 120], nexus: [0, 0] };
function damage(src, t, amt) {
  if (gameOver || !targetable(t)) return;
  if (t.shield > 0) { const a = Math.min(t.shield, amt); t.shield -= a; amt -= a; }
  t.hp -= amt;
  if (t.kind === 'hero') t.recallT = 0;
  if (src && src.kind === 'hero' && t.kind === 'hero') src.heroAggro = time;
  if (src && amt >= 1 && (src === player || t === player || (t.kind === 'hero' && src.kind === 'hero')))
    addText(t.x + (Math.random() - 0.5) * 24, t.y - t.r - 12, Math.round(amt), src === player ? '#ffe14d' : (t === player ? '#ff6b6b' : '#ddd'));
  if (t.hp <= 0) kill(src, t);
}
function kill(src, t) {
  t.dead = true; t.hp = 0; t.shield = 0;
  let [g, xp] = REW[t.kind];
  if (t.kind === 'minion' && t.ranged) g = 16;
  if (t.kind === 'hero') { g += t.level * 20; xp += t.level * 30; }
  if (src && src.kind === 'hero') {
    src.gold += g;
    if (src === player && g > 0) addText(t.x, t.y - 30, '+' + g + ' 金', '#ffd700', 14);
  }
  if (t.kind === 'tower') {
    for (const h of heroes) if (h.team !== t.team) h.gold += 100;
    addFeed(`${TN[1 - t.team]} 摧毁了一座防御塔`, TC[1 - t.team]);
  }
  for (const h of heroes) if (h.team !== t.team && !h.dead && dist(h, t) < 800) gainXp(h, xp);
  if (t.kind === 'hero') {
    t.deaths++; t.respawnT = 5 + t.level * 1.5; score[1 - t.team]++;
    let killer = '?';
    if (src) killer = src.kind === 'hero' ? src.name : ({ minion: '小兵', tower: '防御塔', nexus: '水晶' }[src.kind] || '?');
    if (src && src.kind === 'hero') src.kills++;
    addFeed(`${killer} 击杀了 ${t.name}`, TC[1 - t.team]);
    t.target = t.attackTarget = t.moveTo = null;
  }
  if (t.kind === 'nexus') gameOver = t.team === 1 ? 'win' : 'lose';
  fx.push({ type: 'boom', x: t.x, y: t.y, r: t.r * 2.2, t: 0.45, max: 0.45, col: TC[t.team] });
}
function needXp(l) { return 120 + l * 90; }
function gainXp(h, x) {
  if (h.level >= 15) return;
  h.xp += x;
  while (h.level < 15 && h.xp >= needXp(h.level)) {
    h.xp -= needXp(h.level); h.level++;
    h.maxHp += 90; h.hp += 90; h.atk += 5;
    fx.push({ type: 'ring', x: h.x, y: h.y, r: 60, t: 0.6, max: 0.6, col: '#ffd700', follow: h });
    if (h === player) addText(h.x, h.y - 50, '等级提升! Lv.' + h.level, '#ffd700', 20);
  }
}

// ================== 技能 ==================
function cast(h, k, tx, ty) {
  if (h.dead || h.cd[k] > 0 || gameOver) return false;
  if (k === 'R' && h.level < 3) return false;
  const ang = Math.atan2(ty - h.y, tx - h.x);
  if (k === 'Q') {
    projs.push({
      skill: true, x: h.x, y: h.y, vx: Math.cos(ang) * 900, vy: Math.sin(ang) * 900, src: h,
      dmg: 70 + 25 * h.level + 0.5 * h.atk + h.sp, rad: 16, range: 750, dist: 0,
      col: h.team ? '#ff9a3c' : '#7df9ff', size: 11
    });
  } else if (k === 'W') {
    const heal = 80 + 25 * h.level + h.sp;
    h.hp = Math.min(h.maxHp, h.hp + heal);
    h.shield = 60 + 20 * h.level; h.shieldT = 3;
    fx.push({ type: 'ring', x: h.x, y: h.y, r: 70, t: 0.5, max: 0.5, col: '#5dff7a', follow: h });
    if (h === player) addText(h.x, h.y - 40, '+' + Math.round(heal), '#5dff7a', 18);
  } else if (k === 'E') {
    const d = Math.min(280, Math.hypot(tx - h.x, ty - h.y));
    fx.push({ type: 'blink', x: h.x, y: h.y, r: 30, t: 0.4, max: 0.4, col: TC[h.team] });
    h.x = clamp(h.x + Math.cos(ang) * d, 20, MW - 20);
    h.y = clamp(h.y + Math.sin(ang) * d, 20, MH - 20);
    fx.push({ type: 'blink', x: h.x, y: h.y, r: 30, t: 0.4, max: 0.4, col: '#fff' });
    h.moveTo = null;
  } else if (k === 'R') {
    const d = Math.min(800, Math.hypot(tx - h.x, ty - h.y));
    fx.push({
      type: 'meteor', x: h.x + Math.cos(ang) * d, y: h.y + Math.sin(ang) * d, r: 180, t: 0.8, max: 0.8,
      src: h, dmg: 200 + 60 * h.level + 1.5 * h.sp, col: h.team ? '#ff7043' : '#64b5ff'
    });
  }
  h.cd[k] = CD[k]; h.recallT = 0;
  return true;
}

// ================== 兵线 ==================
function spawnWave() {
  wave++;
  const sc = 1 + wave * 0.05;
  for (const team of [0, 1]) for (const lane of ['top', 'mid', 'bot']) {
    const p = PATHS[team][lane];
    const ang = Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x);
    for (let i = 0; i < 5; i++) {
      const ranged = i >= 3, off = 70 - i * 26;
      mk({
        kind: 'minion', team, lane, ranged,
        x: p[0].x + Math.cos(ang) * off + (Math.random() - 0.5) * 16,
        y: p[0].y + Math.sin(ang) * off + (Math.random() - 0.5) * 16,
        r: ranged ? 11 : 12, hp: (ranged ? 280 : 420) * sc, maxHp: (ranged ? 280 : 420) * sc,
        atk: (ranged ? 22 : 13) * sc, atkCd: ranged ? 1.4 : 1, range: ranged ? 160 : 30, speed: 115, wp: 1
      });
    }
  }
}

function advance(u, p, dt, careful) {
  while (u.wp < p.length - 1 && dist(u, p[u.wp + 1]) < dist(p[u.wp], p[u.wp + 1])) u.wp++;
  const w = p[Math.min(u.wp, p.length - 1)];
  if (careful) {
    const ang = Math.atan2(w.y - u.y, w.x - u.x);
    const tw = enemyTowerNear(u.x + Math.cos(ang) * 60, u.y + Math.sin(ang) * 60, u.team, 30);
    if (tw && !tanked(tw, u.team)) return;
  }
  if (moveToward(u, w.x, w.y, dt) && u.wp < p.length - 1) u.wp++;
}

// ================== AI ==================
function minionAI(m, dt) {
  let t = m.target;
  if (!targetable(t) || dist(m, t) > 450) t = null;
  if (!t || m.retargetT <= 0) {
    m.retargetT = 0.5;
    const agg = nearestEnemy(m, 300, o => o.kind === 'hero' && time - o.heroAggro < 1.5);
    t = agg || nearestEnemy(m, 280, o => o.kind !== 'hero') || nearestEnemy(m, 220, o => o.kind === 'hero') || (targetable(t) ? t : null);
  }
  m.target = t;
  if (t) attackOrChase(m, t, dt); else advance(m, PATHS[m.team][m.lane], dt, false);
}

function towerAI(t, dt) {
  const R = t.range + t.r;
  let tg = t.target;
  if (!targetable(tg) || dist(t, tg) > R + tg.r) tg = null;
  for (const h of heroes) {
    if (h.team !== t.team && !h.dead && time - h.heroAggro < 2 && dist(t, h) < R + h.r) { tg = h; break; }
  }
  if (!tg) tg = nearestEnemy(t, R, o => o.kind === 'minion') || nearestEnemy(t, R, o => o.kind === 'hero');
  t.target = tg;
  if (tg && t.atkT <= 0) { t.atkT = t.atkCd; doAttack(t, tg); }
}

function heroAI(h, dt) {
  const f = FOUNT[h.team];
  if (h.hp < h.maxHp * 0.28) h.retreat = true;
  const eh = nearestEnemy(h, 600, o => o.kind === 'hero');
  if (h.retreat) {
    if (dist(h, f) < FR && h.hp >= h.maxHp * 0.95) { h.retreat = false; h.wp = 1; aiShop(h); }
    else {
      if (eh && dist(h, eh) < 320 && h.cd.E <= 0) cast(h, 'E', f.x, f.y);
      if (eh && h.cd.W <= 0) cast(h, 'W', h.x, h.y);
      moveToward(h, f.x, f.y, dt); return;
    }
  }
  if (dist(h, f) < SHOP_R) aiShop(h);
  // 站在无兵抗塔的敌塔下 -> 后撤
  const cur = enemyTowerNear(h.x, h.y, h.team, 10);
  if (cur && !tanked(cur, h.team)) { moveToward(h, f.x, f.y, dt); return; }

  if (eh) {
    if (h.cd.Q <= 0 && dist(h, eh) < 700) cast(h, 'Q', eh.x + (Math.random() - 0.5) * 50, eh.y + (Math.random() - 0.5) * 50);
    if (h.level >= 3 && h.cd.R <= 0 && eh.hp < eh.maxHp * 0.6 && dist(h, eh) < 750) cast(h, 'R', eh.x, eh.y);
    if (h.hp < h.maxHp * 0.5 && h.cd.W <= 0) cast(h, 'W', h.x, h.y);
    const tw = enemyTowerNear(eh.x, eh.y, h.team, 40);
    const brave = h.hp / h.maxHp > (eh.hp / eh.maxHp) * 0.8;
    if (brave && (!tw || (tanked(tw, h.team) && eh.hp < eh.maxHp * 0.3))) { attackOrChase(h, eh, dt); return; }
  }
  const t = nearestEnemy(h, 420);
  if (t) {
    const tw = (t.kind === 'tower' || t.kind === 'nexus') ? t : enemyTowerNear(t.x, t.y, h.team, 20);
    if (!tw || tanked(tw, h.team)) { attackOrChase(h, t, dt); return; }
  }
  advance(h, PATHS[h.team][h.lane], dt, true);
}

function playerUpdate(p, dt) {
  if (p.recallT > 0) {
    p.recallT -= dt;
    if (p.recallT <= 0) {
      p.recallT = 0;
      fx.push({ type: 'blink', x: p.x, y: p.y, r: 40, t: 0.5, max: 0.5, col: '#9cf' });
      p.x = FOUNT[0].x; p.y = FOUNT[0].y;
    }
    return;
  }
  if (p.attackTarget && !targetable(p.attackTarget)) p.attackTarget = null;
  if (p.attackTarget) attackOrChase(p, p.attackTarget, dt);
  else if (p.moveTo) { if (moveToward(p, p.moveTo.x, p.moveTo.y, dt)) p.moveTo = null; }
  else {
    const t = nearestEnemy(p, p.range + p.r, o => o.kind === 'minion' || o.kind === 'hero') || nearestEnemy(p, p.range + p.r);
    if (t && inRange(p, t) && p.atkT <= 0) { p.atkT = p.atkCd; p.face = Math.atan2(t.y - p.y, t.x - p.x); doAttack(p, t); }
  }
}

function respawn(h) {
  h.dead = false; h.hp = h.maxHp; h.x = FOUNT[h.team].x; h.y = FOUNT[h.team].y;
  h.wp = 1; h.retreat = false; h.target = h.attackTarget = h.moveTo = null; h.shield = 0; h.recallT = 0;
  if (!h.isPlayer) aiShop(h);
}

// ================== 碰撞 ==================
function separate() {
  const mv = units.filter(u => !u.dead && (u.kind === 'minion' || u.kind === 'hero'));
  const st = units.filter(u => !u.dead && (u.kind === 'tower' || u.kind === 'nexus'));
  for (let i = 0; i < mv.length; i++) for (let j = i + 1; j < mv.length; j++) {
    const a = mv[i], b = mv[j];
    let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    const m = a.r + b.r;
    if (d < m) {
      if (d < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d = Math.hypot(dx, dy); }
      const push = (m - d) / 2 * 0.8;
      a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push;
    }
  }
  for (const a of mv) {
    for (const s of st) {
      const dx = a.x - s.x, dy = a.y - s.y, d = Math.hypot(dx, dy), m = a.r + s.r;
      if (d < m && d > 0.01) { a.x = s.x + dx / d * m; a.y = s.y + dy / d * m; }
    }
    a.x = clamp(a.x, 15, MW - 15); a.y = clamp(a.y, 15, MH - 15);
  }
}

// ================== 主更新 ==================
function update(dt) {
  time += dt;
  nextWave -= dt;
  if (nextWave <= 0) { spawnWave(); nextWave = 30; }

  for (const u of units) {
    if (u.dead) continue;
    u.atkT -= dt; u.retargetT -= dt;
    if (u.shieldT > 0) { u.shieldT -= dt; if (u.shieldT <= 0) u.shield = 0; }
  }
  for (const h of heroes) {
    if (h.dead) { h.respawnT -= dt; if (h.respawnT <= 0) respawn(h); continue; }
    for (const k in h.cd) h.cd[k] = Math.max(0, h.cd[k] - dt);
    h.gold += 2 * dt;
    if (dist(h, FOUNT[h.team]) < FR) h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.15 * dt);
    if (dist(h, FOUNT[1 - h.team]) < FR) damage(null, h, 600 * dt);
    if (h.dead) continue;
    if (h.isPlayer) playerUpdate(h, dt); else heroAI(h, dt);
  }
  for (const u of units) {
    if (u.dead) continue;
    if (u.kind === 'minion') minionAI(u, dt);
    else if (u.kind === 'tower' || u.kind === 'nexus') towerAI(u, dt);
  }
  separate();

  for (const p of projs) {
    if (p.skill) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.dist += Math.hypot(p.vx, p.vy) * dt;
      for (const o of units) {
        if (o.team === p.src.team || !targetable(o) || (o.kind !== 'hero' && o.kind !== 'minion')) continue;
        if (Math.hypot(o.x - p.x, o.y - p.y) < p.rad + o.r) {
          damage(p.src, o, p.dmg);
          fx.push({ type: 'boom', x: p.x, y: p.y, r: 45, t: 0.3, max: 0.3, col: p.col });
          p.done = true; break;
        }
      }
      if (p.dist > p.range) p.done = true;
    } else {
      if (!targetable(p.t)) { p.done = true; continue; }
      const dx = p.t.x - p.x, dy = p.t.y - p.y, d = Math.hypot(dx, dy);
      if (d < p.spd * dt + p.t.r) { damage(p.src, p.t, p.dmg); p.done = true; }
      else { p.x += dx / d * p.spd * dt; p.y += dy / d * p.spd * dt; }
    }
  }
  projs = projs.filter(p => !p.done);

  for (const f of fx) {
    f.t -= dt;
    if (f.follow) { f.x = f.follow.x; f.y = f.follow.y; }
    if (f.type === 'meteor' && f.t <= 0 && !f.fired) {
      f.fired = true;
      for (const o of units) {
        if (o.team !== f.src.team && targetable(o) && (o.kind === 'hero' || o.kind === 'minion') &&
          Math.hypot(o.x - f.x, o.y - f.y) < f.r + o.r) damage(f.src, o, f.dmg);
      }
      fx.push({ type: 'boom', x: f.x, y: f.y, r: f.r * 1.2, t: 0.5, max: 0.5, col: f.col });
    }
  }
  fx = fx.filter(f => f.t > 0);
  for (const t of texts) { t.t -= dt; t.y -= 35 * dt; }
  texts = texts.filter(t => t.t > 0);
  if (marker) { marker.t -= dt; if (marker.t <= 0) marker = null; }
  units = units.filter(u => !(u.dead && u.kind === 'minion'));
}

// ================== 输入 ==================
function toWorld(sx, sy) { return { x: sx - VW / 2 + cam.x, y: sy - VH / 2 + cam.y }; }
function mmRect() { const s = Math.min(220, Math.max(140, VH * 0.26)); return { x: VW - s - 12, y: VH - s - 12, w: s, k: s / MW }; }

cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
cv.addEventListener('mousedown', e => {
  if (gameOver || player.dead) return;
  const mm = mmRect();
  let w;
  if (e.clientX >= mm.x && e.clientY >= mm.y && e.clientX <= mm.x + mm.w && e.clientY <= mm.y + mm.w)
    w = { x: (e.clientX - mm.x) / mm.k, y: (e.clientY - mm.y) / mm.k };
  else w = toWorld(e.clientX, e.clientY);
  player.recallT = 0;
  let hit = null;
  for (const o of units) {
    if (o.team !== 0 && targetable(o) && Math.hypot(o.x - w.x, o.y - w.y) < o.r + 14) { hit = o; break; }
  }
  if (hit) { player.attackTarget = hit; player.moveTo = null; marker = { x: hit.x, y: hit.y, t: 0.4, col: '#ff4d4d' }; }
  else { player.moveTo = w; player.attackTarget = null; marker = { x: w.x, y: w.y, t: 0.4, col: '#5dff7a' }; }
});
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (gameOver) { if (k === 'enter') location.reload(); return; }
  const w = toWorld(mouse.x, mouse.y);
  if (k.length === 1 && 'qwer'.includes(k)) cast(player, k.toUpperCase(), w.x, w.y);
  else if (k === 'b' && !player.dead) { player.recallT = 3; player.moveTo = null; player.attackTarget = null; }
  else if (k === 's') { player.moveTo = null; player.attackTarget = null; }
  else if (k.length === 1 && '1234'.includes(k) && canShop(player)) {
    const i = +k - 1;
    if (buy(player, i)) addText(player.x, player.y - 50, '购买 ' + SHOP[i].name, '#ffd700', 16);
  }
  else if (k === 'h') showHelp = !showHelp;
  else if (k === 'p') paused = !paused;
});

// ================== 场景装饰 ==================
let seed = 7;
function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
function segDist(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, l = vx * vx + vy * vy;
  const t = l ? clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / l, 0, 1) : 0;
  return Math.hypot(p.x - a.x - vx * t, p.y - a.y - vy * t);
}
const trees = [];
for (let i = 0; i < 420; i++) {
  const p = { x: rnd() * MW, y: rnd() * MH }, r = 16 + rnd() * 22;
  let ok = Math.abs(p.x - p.y) / Math.SQRT2 > 110;
  for (const l in LANE) for (let j = 0; j < LANE[l].length - 1 && ok; j++) if (segDist(p, LANE[l][j], LANE[l][j + 1]) < 95 + r) ok = false;
  for (const f of FOUNT) if (Math.hypot(p.x - f.x, p.y - f.y) < 450) ok = false;
  if (ok) trees.push({ x: p.x, y: p.y, r, s: rnd() });
}

// ================== 绘制 ==================
function circle(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }
function hpBar(x, y, w, h, u, col) {
  const tot = Math.max(u.maxHp, u.hp + u.shield);
  ctx.fillStyle = 'rgba(0,0,0,.75)'; ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = col; ctx.fillRect(x - w / 2, y, w * Math.max(0, u.hp) / tot, h);
  if (u.shield > 0) { ctx.fillStyle = '#f0f0f0'; ctx.fillRect(x - w / 2 + w * u.hp / tot, y, w * u.shield / tot, h); }
}
function poly(x, y, r, n, rot) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const a = rot + i * Math.PI * 2 / n; ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); }
  ctx.closePath();
}
function laneStroke(w, col) {
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const l in LANE) { ctx.beginPath(); LANE[l].forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p.x, p.y)); ctx.stroke(); }
}

function drawUnit(u) {
  const x = u.x, y = u.y;
  if (u.kind === 'tower') {
    if (u.dead) { ctx.fillStyle = '#3a3a3a'; circle(x, y, u.r); ctx.fill(); ctx.fillStyle = '#555'; ctx.fillRect(x - 12, y - 8, 16, 10); return; }
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(x, y + 6, u.r + 4, u.r * 0.6, 0, 0, 7); ctx.fill();
    ctx.fillStyle = TC2[u.team]; circle(x, y, u.r); ctx.fill();
    ctx.fillStyle = '#556'; ctx.fillRect(x - 13, y - 42, 26, 44);
    ctx.fillStyle = TC[u.team]; ctx.fillRect(x - 9, y - 38, 18, 36);
    const g = 0.6 + 0.4 * Math.sin(time * 4 + u.id);
    ctx.fillStyle = `rgba(255,255,255,${g})`; poly(x, y - 50, 9, 4, time); ctx.fill();
    if (!targetable(u)) { ctx.strokeStyle = 'rgba(255,215,0,.7)'; ctx.lineWidth = 2; circle(x, y - 20, 36); ctx.stroke(); }
    hpBar(x, y - 70, 64, 6, u, TC[u.team]);
  } else if (u.kind === 'nexus') {
    ctx.fillStyle = TC2[u.team]; poly(x, y, u.r, 6, 0); ctx.fill();
    ctx.strokeStyle = TC[u.team]; ctx.lineWidth = 4; ctx.stroke();
    const s = 26 + 4 * Math.sin(time * 3);
    ctx.fillStyle = TC[u.team]; poly(x, y - 10, s, 4, time * 0.8); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.8)'; poly(x, y - 10, s * 0.4, 4, -time); ctx.fill();
    if (!targetable(u)) { ctx.strokeStyle = 'rgba(255,215,0,.7)'; ctx.lineWidth = 3; circle(x, y, u.r + 10); ctx.stroke(); }
    hpBar(x, y - u.r - 22, 90, 8, u, TC[u.team]);
  } else if (u.kind === 'minion') {
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y + 4, u.r, u.r * 0.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = TC[u.team]; circle(x, y, u.r); ctx.fill();
    ctx.fillStyle = TC2[u.team]; circle(x, y, u.ranged ? 5 : 3); ctx.fill();
    if (u.hp < u.maxHp) hpBar(x, y - u.r - 8, 26, 3, u, u.team === 0 ? '#6cf' : '#f66');
  } else if (u.kind === 'hero') {
    if (u.dead) return;
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(x, y + 6, u.r + 2, u.r * 0.55, 0, 0, 7); ctx.fill();
    if (u.recallT > 0) {
      ctx.strokeStyle = '#9cf'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y, u.r + 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - u.recallT / 3)); ctx.stroke();
    }
    ctx.fillStyle = TC[u.team]; circle(x, y, u.r); ctx.fill();
    ctx.strokeStyle = u.isPlayer ? '#fff' : '#111'; ctx.lineWidth = u.isPlayer ? 3 : 2; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(u.face) * (u.r + 9), y + Math.sin(u.face) * (u.r + 9));
    ctx.lineTo(x + Math.cos(u.face + 0.4) * (u.r + 1), y + Math.sin(u.face + 0.4) * (u.r + 1));
    ctx.lineTo(x + Math.cos(u.face - 0.4) * (u.r + 1), y + Math.sin(u.face - 0.4) * (u.r + 1));
    ctx.fill();
    ctx.font = 'bold 15px Microsoft YaHei'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(u.name[0], x, y + 1);
    if (u.shield > 0) { ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2; circle(x, y, u.r + 5); ctx.stroke(); }
    const col = u.isPlayer ? '#4cff6a' : (u.team === 0 ? '#3fa9ff' : '#ff5252');
    hpBar(x + 8, y - u.r - 16, 56, 7, u, col);
    ctx.fillStyle = '#222'; ctx.fillRect(x - 38, y - u.r - 19, 16, 13);
    ctx.fillStyle = '#ffd700'; ctx.font = 'bold 10px Arial'; ctx.fillText(u.level, x - 30, y - u.r - 12);
    ctx.fillStyle = '#fff'; ctx.font = '12px Microsoft YaHei'; ctx.fillText(u.name, x, y - u.r - 28);
  }
}

function draw() {
  // 相机
  cam.x = VW >= MW ? MW / 2 : clamp(player.x, VW / 2, MW - VW / 2);
  cam.y = VH >= MH ? MH / 2 : clamp(player.y, VH / 2, MH - VH / 2);

  ctx.fillStyle = '#071008'; ctx.fillRect(0, 0, VW, VH);
  ctx.save();
  ctx.translate(Math.round(VW / 2 - cam.x), Math.round(VH / 2 - cam.y));
  const vx0 = cam.x - VW / 2 - 80, vy0 = cam.y - VH / 2 - 80, vx1 = cam.x + VW / 2 + 80, vy1 = cam.y + VH / 2 + 80;
  const vis = o => o.x > vx0 && o.x < vx1 && o.y > vy0 && o.y < vy1;

  ctx.fillStyle = '#1e3a22'; ctx.fillRect(0, 0, MW, MH);
  // 河道
  ctx.strokeStyle = '#1d4a66'; ctx.lineWidth = 170; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(MW, MH); ctx.stroke();
  ctx.strokeStyle = '#2a6a8f'; ctx.lineWidth = 110; ctx.stroke();
  // 道路
  laneStroke(130, '#5b4c33'); laneStroke(95, '#7a6646');
  // 基地
  for (const t of [0, 1]) {
    ctx.fillStyle = t ? 'rgba(255,80,80,.13)' : 'rgba(60,160,255,.13)';
    circle(FOUNT[t].x, FOUNT[t].y, 520); ctx.fill();
    ctx.fillStyle = t ? 'rgba(255,80,80,.25)' : 'rgba(60,160,255,.25)';
    circle(FOUNT[t].x, FOUNT[t].y, FR); ctx.fill();
    ctx.strokeStyle = TC[t]; ctx.lineWidth = 3; ctx.setLineDash([12, 8]); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 16px Microsoft YaHei'; ctx.textAlign = 'center';
    ctx.fillText(TN[t] + '泉水', FOUNT[t].x + (t ? -40 : 40), FOUNT[t].y + (t ? 40 : -40));
  }
  // 树
  for (const t of trees) {
    if (!vis(t)) continue;
    ctx.fillStyle = 'rgba(0,0,0,.3)'; circle(t.x + 4, t.y + 6, t.r); ctx.fill();
    ctx.fillStyle = t.s > 0.5 ? '#14361a' : '#183f1e'; circle(t.x, t.y, t.r); ctx.fill();
    ctx.fillStyle = '#245a2b'; circle(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.55); ctx.fill();
  }
  // 敌方塔攻击范围提示
  for (const u of units) {
    if ((u.kind === 'tower' || u.kind === 'nexus') && !u.dead && u.team === 1 && !player.dead && dist(u, player) < u.range + 260) {
      ctx.strokeStyle = 'rgba(255,60,60,.55)'; ctx.lineWidth = 2; circle(u.x, u.y, u.range + u.r); ctx.stroke();
      ctx.fillStyle = 'rgba(255,60,60,.06)'; ctx.fill();
    }
  }
  // R 技能指示
  if (!player.dead && player.level >= 3 && player.cd.R <= 0) {
    const w = toWorld(mouse.x, mouse.y);
    if (dist(w, player) < 800) { ctx.strokeStyle = 'rgba(100,180,255,.25)'; ctx.lineWidth = 1; circle(w.x, w.y, 180); ctx.stroke(); }
  }
  if (marker) {
    ctx.strokeStyle = marker.col; ctx.lineWidth = 2;
    circle(marker.x, marker.y, 6 + 14 * (marker.t / 0.4)); ctx.stroke();
  }
  // 单位
  const list = units.filter(vis).sort((a, b) => a.y - b.y);
  for (const u of list) drawUnit(u);
  // 弹道
  for (const p of projs) {
    if (!vis(p)) continue;
    if (p.skill) {
      ctx.fillStyle = p.col; ctx.globalAlpha = 0.35; circle(p.x - p.vx * 0.02, p.y - p.vy * 0.02, p.size * 0.9); ctx.fill();
      ctx.globalAlpha = 1; circle(p.x, p.y, p.size); ctx.fill();
      ctx.fillStyle = '#fff'; circle(p.x, p.y, p.size * 0.45); ctx.fill();
    } else { ctx.fillStyle = p.col; circle(p.x, p.y, p.size); ctx.fill(); ctx.fillStyle = '#fff'; circle(p.x, p.y, p.size * 0.4); ctx.fill(); }
  }
  // 特效
  for (const f of fx) {
    const k = f.t / f.max;
    if (f.type === 'slash') {
      ctx.strokeStyle = `rgba(255,255,255,${k})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(f.x, f.y, 16, f.a - 1, f.a + 1); ctx.stroke();
    } else if (f.type === 'boom') {
      ctx.globalAlpha = k * 0.7; ctx.fillStyle = f.col; circle(f.x, f.y, f.r * (1.1 - k * 0.6)); ctx.fill(); ctx.globalAlpha = 1;
    } else if (f.type === 'ring') {
      ctx.strokeStyle = f.col; ctx.globalAlpha = k; ctx.lineWidth = 4; circle(f.x, f.y, f.r * (1.2 - k * 0.7)); ctx.stroke(); ctx.globalAlpha = 1;
    } else if (f.type === 'blink') {
      ctx.globalAlpha = k * 0.6; ctx.fillStyle = f.col; circle(f.x, f.y, f.r * (1.5 - k)); ctx.fill(); ctx.globalAlpha = 1;
    } else if (f.type === 'meteor') {
      ctx.fillStyle = f.src.team ? 'rgba(255,80,40,.18)' : 'rgba(80,160,255,.18)'; circle(f.x, f.y, f.r); ctx.fill();
      ctx.strokeStyle = f.col; ctx.lineWidth = 2; ctx.stroke();
      circle(f.x, f.y, f.r * (1 - k)); ctx.stroke();
      ctx.fillStyle = f.col; circle(f.x - 200 * k, f.y - 400 * k, 22); ctx.fill();
    }
  }
  // 飘字
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const t of texts) {
    ctx.globalAlpha = Math.min(1, t.t * 2);
    ctx.font = `bold ${t.size}px Microsoft YaHei`;
    ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText(t.s, t.x, t.y);
    ctx.fillStyle = t.col; ctx.fillText(t.s, t.x, t.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  drawHUD();
}

function panel(x, y, w, h, a) { ctx.fillStyle = `rgba(10,14,22,${a || 0.82})`; ctx.fillRect(x, y, w, h); ctx.strokeStyle = '#3a4a60'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); }

function drawHUD() {
  const p = player;
  ctx.textBaseline = 'middle';
  if (p.dead) { ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(0, 0, VW, VH); }

  // 顶部比分
  panel(VW / 2 - 150, 8, 300, 46);
  ctx.textAlign = 'center'; ctx.font = 'bold 26px Arial';
  ctx.fillStyle = TC[0]; ctx.fillText(score[0], VW / 2 - 95, 31);
  ctx.fillStyle = TC[1]; ctx.fillText(score[1], VW / 2 + 95, 31);
  const mm = Math.floor(time / 60), ss = Math.floor(time % 60);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 18px Arial'; ctx.fillText(`${mm}:${ss < 10 ? '0' : ''}${ss}`, VW / 2, 25);
  ctx.font = '11px Microsoft YaHei'; ctx.fillStyle = '#aab'; ctx.fillText(`下一波兵线 ${Math.ceil(nextWave)}s`, VW / 2, 43);

  // 技能栏
  const bw = 62, gap = 10, total = 4 * bw + 3 * gap, bx = VW / 2 - total / 2, by = VH - bw - 18;
  panel(bx - 14, by - 52, total + 28, bw + 64);
  const tot = Math.max(p.maxHp, p.hp + p.shield);
  ctx.fillStyle = '#111'; ctx.fillRect(bx, by - 42, total, 18);
  ctx.fillStyle = '#3ad35a'; ctx.fillRect(bx, by - 42, total * p.hp / tot, 18);
  if (p.shield > 0) { ctx.fillStyle = '#eee'; ctx.fillRect(bx + total * p.hp / tot, by - 42, total * p.shield / tot, 18); }
  ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Arial'; ctx.textAlign = 'center';
  ctx.fillText(`${Math.ceil(p.hp)} / ${p.maxHp}`, bx + total / 2, by - 33);
  ctx.fillStyle = '#111'; ctx.fillRect(bx, by - 20, total, 6);
  ctx.fillStyle = '#b58cff'; ctx.fillRect(bx, by - 20, p.level >= 15 ? total : total * p.xp / needXp(p.level), 6);
  const SK = [['Q', '火球', '#7df9ff'], ['W', '治愈', '#5dff7a'], ['E', '闪现', '#fff38a'], ['R', '陨石', '#ff8a5c']];
  SK.forEach(([k, n, c], i) => {
    const x = bx + i * (bw + gap);
    const locked = k === 'R' && p.level < 3;
    ctx.fillStyle = '#1b2433'; ctx.fillRect(x, by, bw, bw);
    ctx.fillStyle = locked ? '#444' : c; ctx.globalAlpha = 0.85;
    circle(x + bw / 2, by + bw / 2 - 4, 17); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = '#111'; ctx.font = 'bold 13px Microsoft YaHei'; ctx.fillText(n, x + bw / 2, by + bw / 2 - 4);
    if (p.cd[k] > 0) {
      ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillRect(x, by, bw, bw * p.cd[k] / CD[k]);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px Arial'; ctx.fillText(Math.ceil(p.cd[k]), x + bw / 2, by + bw / 2);
    }
    if (locked) { ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x, by, bw, bw); ctx.fillStyle = '#ccc'; ctx.font = '11px Microsoft YaHei'; ctx.fillText('3级解锁', x + bw / 2, by + bw / 2); }
    ctx.strokeStyle = p.cd[k] > 0 || locked ? '#445' : '#9ab'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, by + 1, bw - 2, bw - 2);
    ctx.fillStyle = '#ffd700'; ctx.font = 'bold 12px Arial'; ctx.textAlign = 'left'; ctx.fillText(k, x + 4, by + 9);
    ctx.textAlign = 'center';
  });

  // 属性面板
  const sx = Math.max(10, bx - 200), sy = VH - 132;
  panel(sx, sy, 170, 120);
  ctx.textAlign = 'left'; ctx.font = '13px Microsoft YaHei'; ctx.fillStyle = '#fff';
  const lines = [
    [`等级 ${p.level}`, '#b58cff'], [`金币 ${Math.floor(p.gold)}`, '#ffd700'],
    [`击杀/死亡 ${p.kills}/${p.deaths}`, '#fff'], [`攻击 ${Math.round(p.atk)}  技能强度 ${p.sp}`, '#ddd'], [`移速 ${p.speed}`, '#ddd']
  ];
  lines.forEach(([s, c], i) => { ctx.fillStyle = c; ctx.fillText(s, sx + 10, sy + 16 + i * 22); });

  // 商店
  if (canShop(p)) {
    const w = 250, x = 10, y = VH / 2 - 90;
    panel(x, y, w, 30 + SHOP.length * 34);
    ctx.fillStyle = '#ffd700'; ctx.font = 'bold 14px Microsoft YaHei'; ctx.fillText('商店（按数字键购买）', x + 10, y + 16);
    SHOP.forEach((it, i) => {
      const ok = p.gold >= it.cost && !(it.max && p.boots >= it.max);
      ctx.fillStyle = ok ? '#fff' : '#777'; ctx.font = '13px Microsoft YaHei';
      ctx.fillText(`[${i + 1}] ${it.name}  ${it.cost}金`, x + 10, y + 42 + i * 34);
      ctx.fillStyle = ok ? '#9cf' : '#666'; ctx.font = '11px Microsoft YaHei';
      ctx.fillText(it.desc, x + 24, y + 57 + i * 34);
    });
  }

  // 小地图
  const m = mmRect();
  panel(m.x - 4, m.y - 4, m.w + 8, m.w + 8, 0.9);
  ctx.save(); ctx.translate(m.x, m.y); ctx.scale(m.k, m.k);
  ctx.fillStyle = '#1e3a22'; ctx.fillRect(0, 0, MW, MH);
  ctx.strokeStyle = '#2a6a8f'; ctx.lineWidth = 120; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(MW, MH); ctx.stroke();
  laneStroke(90, '#7a6646');
  for (const u of units) {
    if (u.dead && u.kind !== 'tower') continue;
    if (u.kind === 'tower') { ctx.fillStyle = u.dead ? '#444' : TC[u.team]; ctx.fillRect(u.x - 40, u.y - 40, 80, 80); }
    else if (u.kind === 'nexus') { ctx.fillStyle = TC[u.team]; poly(u.x, u.y, 80, 6, 0); ctx.fill(); }
    else if (u.kind === 'minion') { ctx.fillStyle = TC[u.team]; circle(u.x, u.y, 22); ctx.fill(); }
  }
  for (const h of heroes) {
    if (h.dead) continue;
    ctx.fillStyle = TC[h.team]; circle(h.x, h.y, 60); ctx.fill();
    ctx.strokeStyle = h.isPlayer ? '#fff' : '#000'; ctx.lineWidth = h.isPlayer ? 24 : 12; ctx.stroke();
  }
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 12; ctx.strokeRect(cam.x - VW / 2, cam.y - VH / 2, VW, VH);
  ctx.restore();

  // 击杀信息
  ctx.textAlign = 'right'; ctx.font = 'bold 14px Microsoft YaHei';
  let fy = 20;
  for (const f of feed) {
    if (time - f.t > 8) continue;
    const w = ctx.measureText(f.s).width + 20;
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(VW - w - 10, fy - 12, w, 24);
    ctx.fillStyle = f.col; ctx.fillText(f.s, VW - 20, fy); fy += 28;
  }

  // 帮助
  ctx.textAlign = 'left';
  if (showHelp) {
    const hl = ['操作说明（H 隐藏/显示）', '鼠标左/右键：移动，点敌人：攻击', 'Q 火球（技能弹道）  W 治愈+护盾', 'E 闪现  R 陨石（3级解锁，范围伤害）',
      'B 回城  S 停止  P 暂停', '在泉水附近按 1-4 购买装备', '点击小地图可快速移动', '目标：先推掉外塔和内塔，再推爆敌方水晶！'];
    panel(10, 10, 300, 18 + hl.length * 21);
    hl.forEach((s, i) => { ctx.fillStyle = i ? '#dde' : '#ffd700'; ctx.font = i ? '13px Microsoft YaHei' : 'bold 14px Microsoft YaHei'; ctx.fillText(s, 20, 24 + i * 21); });
  } else {
    ctx.fillStyle = '#aab'; ctx.font = '12px Microsoft YaHei'; ctx.fillText('按 H 查看操作说明', 12, 20);
  }

  ctx.textAlign = 'center';
  if (p.dead && !gameOver) {
    ctx.font = 'bold 34px Microsoft YaHei'; ctx.fillStyle = '#ff6b6b';
    ctx.fillText(`你已阵亡，${Math.ceil(p.respawnT)} 秒后复活`, VW / 2, VH / 2 - 40);
    ctx.font = '16px Microsoft YaHei'; ctx.fillStyle = '#ddd'; ctx.fillText('阵亡期间可按 1-4 购买装备', VW / 2, VH / 2);
  }
  if (paused) { ctx.font = 'bold 40px Microsoft YaHei'; ctx.fillStyle = '#fff'; ctx.fillText('已暂停（P 继续）', VW / 2, VH / 2 - 100); }
  if (gameOver) {
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, 0, VW, VH);
    ctx.font = 'bold 72px Microsoft YaHei'; ctx.fillStyle = gameOver === 'win' ? '#ffd700' : '#ff5252';
    ctx.fillText(gameOver === 'win' ? '胜 利 !' : '失 败', VW / 2, VH / 2 - 40);
    ctx.font = '20px Microsoft YaHei'; ctx.fillStyle = '#fff';
    ctx.fillText(`比分 ${score[0]} : ${score[1]}    你的战绩 ${p.kills}/${p.deaths}    用时 ${mm}分${ss}秒`, VW / 2, VH / 2 + 30);
    ctx.fillText('按 Enter 重新开始', VW / 2, VH / 2 + 70);
  }
}

// ================== 主循环 ==================
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!paused && !gameOver) update(dt);
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
