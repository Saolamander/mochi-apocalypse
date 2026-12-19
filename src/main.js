import { CONFIG } from './config.js';
import { CHARACTERS, INITIAL_RESIDENT_IDS } from './data/characters.js';
import { BUILDINGS, BUILDING_ORDER } from './data/buildings.js';
import { clamp, phaseAt, canAfford, spend, formatClock, isValidSave } from './logic.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');

// ---------- deterministic scatter for decoration / nodes ----------
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNodes() {
  const rand = mulberry32(20261219);
  const nodes = [];
  const clearOfBase = (x, y) => Math.hypot(x - CONFIG.base.x, y - CONFIG.base.y) > 150
    && Math.hypot(x - CONFIG.houseSlot.x, y - CONFIG.houseSlot.y) > 190;
  let id = 0;
  while (nodes.filter((n) => n.kind === 'tree').length < 26) {
    const x = 50 + rand() * (CONFIG.world.width - 100);
    const y = 60 + rand() * (CONFIG.world.height - 120);
    if (!clearOfBase(x, y)) continue;
    nodes.push({ id: id++, kind: 'tree', resource: 'wood', x, y, hp: CONFIG.nodeYield, respawnAt: 0, sway: rand() * Math.PI * 2 });
  }
  while (nodes.filter((n) => n.kind === 'rock').length < 18) {
    const x = 50 + rand() * (CONFIG.world.width - 100);
    const y = 60 + rand() * (CONFIG.world.height - 120);
    if (!clearOfBase(x, y)) continue;
    nodes.push({ id: id++, kind: 'rock', resource: 'stone', x, y, hp: CONFIG.nodeYield, respawnAt: 0, sway: rand() * Math.PI * 2 });
  }
  // A few guaranteed starter nodes near the base so the first minutes flow.
  nodes.push(
    { id: id++, kind: 'tree', resource: 'wood', x: 300, y: 610, hp: CONFIG.nodeYield, respawnAt: 0, sway: 1 },
    { id: id++, kind: 'tree', resource: 'wood', x: 625, y: 700, hp: CONFIG.nodeYield, respawnAt: 0, sway: 2 },
    { id: id++, kind: 'rock', resource: 'stone', x: 620, y: 590, hp: CONFIG.nodeYield, respawnAt: 0, sway: 3 },
    { id: id++, kind: 'rock', resource: 'stone', x: 315, y: 720, hp: CONFIG.nodeYield, respawnAt: 0, sway: 4 },
  );
  return nodes;
}

function freshState() {
  return {
    schemaVersion: CONFIG.schemaVersion,
    day: 1,
    time: CONFIG.startTimeSeconds,
    totalTime: 0,
    inventory: { wood: 0, stone: 0 },
    player: { x: CONFIG.base.x - 40, y: CONFIG.base.y + 70, dir: 1, moving: false, walkPhase: 0, swing: 0 },
    residents: INITIAL_RESIDENT_IDS.map((id, i) => ({
      id, x: CONFIG.base.x + (i === 0 ? 55 : -5), y: CONFIG.base.y + 55 + i * 18,
      dir: 1, moving: false, walkPhase: 0, swing: 0,
      activity: 'work', targetNodeId: null, gatherTimer: 0, sleeping: false,
    })),
    buildings: { campfire: false, house: false },
    nodes: makeNodes(),
    seenIntro: false,
  };
}

let state = freshState();
let paused = false; // dialogue / panel open
let floaters = [];
let toastTimer = 0;

// ---------- save / load ----------
function serialize() {
  return JSON.stringify(state);
}
function applySave(data) {
  const base = freshState();
  state = {
    ...base, ...data,
    inventory: { ...base.inventory, ...data.inventory },
    player: { ...base.player, ...data.player },
    buildings: { ...base.buildings, ...data.buildings },
    residents: data.residents.map((r) => ({ activity: 'work', targetNodeId: null, gatherTimer: 0, sleeping: false, moving: false, walkPhase: 0, swing: 0, dir: 1, ...r })),
  };
  floaters = [];
}
function save(silent = true) {
  try {
    localStorage.setItem(CONFIG.saveKey, serialize());
    const el = $('hud-save');
    el.classList.add('saved');
    setTimeout(() => el.classList.remove('saved'), 900);
    if (!silent) toast('セーブしたよ 💾');
  } catch (e) {
    if (!silent) toast('セーブできなかった…容量を確認してね');
  }
}
function load() {
  try {
    const raw = localStorage.getItem(CONFIG.saveKey);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!isValidSave(data, CONFIG.schemaVersion)) return false;
    applySave(data);
    return true;
  } catch { return false; }
}

// ---------- input ----------
const keys = new Set();
const joy = { active: false, id: null, x: 0, y: 0 };
let actionHeld = false;
let gatherCooldown = 0;

addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys.add(e.key.toLowerCase());
  if (e.key.toLowerCase() === 'b') openBuildPanel();
  if (e.key === 'Escape') { closePanel(); }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

const joyEl = $('joystick'); const knob = $('joystick-knob');
function joyMove(e) {
  const rect = joyEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2; const cy = rect.top + rect.height / 2;
  let dx = e.clientX - cx; let dy = e.clientY - cy;
  const len = Math.hypot(dx, dy); const max = 42;
  if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
  joy.x = dx / max; joy.y = dy / max;
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
}
joyEl.addEventListener('pointerdown', (e) => { e.preventDefault(); joy.active = true; joy.id = e.pointerId; joyEl.setPointerCapture(e.pointerId); joyMove(e); });
joyEl.addEventListener('pointermove', (e) => { if (joy.active && e.pointerId === joy.id) { e.preventDefault(); joyMove(e); } });
const joyEnd = (e) => {
  if (e.pointerId !== joy.id) return;
  joy.active = false; joy.x = 0; joy.y = 0; knob.style.transform = '';
};
joyEl.addEventListener('pointerup', joyEnd);
joyEl.addEventListener('pointercancel', joyEnd);

const actionBtn = $('btn-action');
const pressAction = (e) => { e.preventDefault(); actionHeld = true; tryGather(); };
actionBtn.addEventListener('pointerdown', pressAction);
actionBtn.addEventListener('touchstart', pressAction, { passive: false });
actionBtn.addEventListener('click', pressAction);
['pointerup', 'pointercancel', 'pointerleave', 'touchend', 'touchcancel'].forEach((t) => actionBtn.addEventListener(t, () => { actionHeld = false; }));
document.addEventListener('touchmove', (e) => {
  // Never swallow touches on UI sheets/buttons: on some iOS WebViews a
  // preventDefault here can also eat the tap that should press the button.
  if (e.target.closest && e.target.closest('#panel, #dialogue, #menu, button')) return;
  e.preventDefault();
}, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());

function inputVector() {
  let x = joy.x; let y = joy.y;
  if (keys.has('a') || keys.has('arrowleft')) x -= 1;
  if (keys.has('d') || keys.has('arrowright')) x += 1;
  if (keys.has('w') || keys.has('arrowup')) y -= 1;
  if (keys.has('s') || keys.has('arrowdown')) y += 1;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  return { x, y };
}

// ---------- gameplay ----------
function nodeAvailable(node) { return node.hp > 0; }
function nearestNode(x, y, resource = null, maxDist = Infinity) {
  let best = null; let bestD = maxDist;
  for (const node of state.nodes) {
    if (!nodeAvailable(node)) continue;
    if (resource && node.resource !== resource) continue;
    const d = Math.hypot(node.x - x, node.y - y);
    if (d < bestD) { bestD = d; best = node; }
  }
  return best;
}
function harvest(node, byX, byY) {
  node.hp -= 1;
  state.inventory[node.resource] += 1;
  floaters.push({ x: node.x, y: node.y - 46, text: node.resource === 'wood' ? '🪵+1' : '🪨+1', t: 0 });
  if (node.hp <= 0) node.respawnAt = state.totalTime + CONFIG.nodeRespawnSeconds;
  updateHud();
}
function tryGather() {
  if (paused || gatherCooldown > 0) return;
  const node = nearestNode(state.player.x, state.player.y, null, CONFIG.gatherRange);
  if (!node) { toast('木や石に近づいて採取してね'); return; }
  gatherCooldown = CONFIG.playerGatherCooldownSeconds;
  state.player.swing = 1;
  state.player.dir = node.x >= state.player.x ? 1 : -1;
  actionBtn.firstChild.textContent = node.kind === 'tree' ? '🪓' : '⛏️';
  harvest(node, state.player.x, state.player.y);
}

function bedPosition(index) {
  // Three roofless rooms inside the communal house: Saori / Haru / Mei.
  const hx = CONFIG.houseSlot.x; const hy = CONFIG.houseSlot.y;
  return { x: hx - 118 + index * 118, y: hy - 38 };
}
function restPosition(resident) {
  const idx = INITIAL_RESIDENT_IDS.indexOf(resident.id) + 1; // bed 0 is Saori's
  if (state.buildings.house) return bedPosition(idx);
  const side = resident.id === 'haru' ? 62 : -62;
  return { x: CONFIG.campfireSlot.x + side, y: CONFIG.campfireSlot.y + 34 };
}

function moveToward(ent, tx, ty, speed, dt, stopDist = 4) {
  const dx = tx - ent.x; const dy = ty - ent.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= stopDist) { ent.moving = false; return true; }
  const step = Math.min(dist, speed * dt);
  ent.x += (dx / dist) * step; ent.y += (dy / dist) * step;
  ent.dir = dx >= 0 ? 1 : -1;
  ent.moving = true;
  ent.walkPhase += dt * 11;
  return false;
}

function updateResident(r, dt) {
  const template = CHARACTERS[r.id];
  const phase = phaseAt(state.time, CONFIG.phases).id;
  r.swing = Math.max(0, r.swing - dt * 3.2);

  if (phase === 'evening' || phase === 'night') {
    r.activity = phase === 'night' ? 'sleep' : 'return';
    r.targetNodeId = null;
    const spot = restPosition(r);
    const arrived = moveToward(r, spot.x, spot.y, CONFIG.npcSpeed, dt, 3);
    r.sleeping = phase === 'night' && arrived;
    return;
  }
  r.sleeping = false;
  r.activity = 'work';
  let node = state.nodes.find((n) => n.id === r.targetNodeId && nodeAvailable(n));
  if (!node) {
    node = nearestNode(r.x, r.y, template.resource);
    r.targetNodeId = node ? node.id : null;
    r.gatherTimer = 0;
  }
  if (!node) { // everything depleted: wait near base, nothing is lost
    moveToward(r, CONFIG.base.x + (r.id === 'haru' ? 70 : -70), CONFIG.base.y + 60, CONFIG.npcSpeed, dt, 6);
    return;
  }
  const arrived = moveToward(r, node.x + (r.id === 'haru' ? -34 : 34), node.y + 18, CONFIG.npcSpeed, dt, 5);
  if (arrived) {
    r.dir = node.x >= r.x ? 1 : -1;
    r.gatherTimer += dt;
    if (r.gatherTimer >= CONFIG.npcGatherSeconds) {
      r.gatherTimer = 0;
      r.swing = 1;
      harvest(node, r.x, r.y);
    }
  }
}

function objectiveText() {
  if (!state.buildings.campfire) return '🎯 まずは焚き火！ 木5・石5を集めよう';
  if (!state.buildings.house) return '🎯 共同住宅を建てよう（木20・石10）';
  return '🎯 暮らしが始まった。資源を集めて、夜はゆっくり休もう';
}

function update(dt) {
  state.time += dt;
  state.totalTime += dt;
  if (state.time >= CONFIG.dayLengthSeconds) {
    state.time -= CONFIG.dayLengthSeconds;
    state.day += 1;
    toast(`${state.day}日目の朝だよ ☀️`);
    save();
  }
  for (const node of state.nodes) {
    if (node.hp <= 0 && state.totalTime >= node.respawnAt) node.hp = CONFIG.nodeYield;
  }
  gatherCooldown = Math.max(0, gatherCooldown - dt);
  if (actionHeld || keys.has('e') || keys.has(' ')) tryGather();

  const v = inputVector();
  const p = state.player;
  p.swing = Math.max(0, p.swing - dt * 3.2);
  p.moving = Math.hypot(v.x, v.y) > 0.08;
  if (p.moving) {
    p.x = clamp(p.x + v.x * CONFIG.playerSpeed * dt, 34, CONFIG.world.width - 34);
    p.y = clamp(p.y + v.y * CONFIG.playerSpeed * dt, 44, CONFIG.world.height - 30);
    if (Math.abs(v.x) > 0.05) p.dir = v.x > 0 ? 1 : -1;
    p.walkPhase += dt * 12;
  }
  for (const r of state.residents) updateResident(r, dt);
  floaters = floaters.filter((f) => (f.t += dt) < 1.15);
  updateHud();
}

// ---------- rendering ----------
let view = { w: 0, h: 0, dpr: 1 };
function resize() {
  view.dpr = Math.min(devicePixelRatio || 1, CONFIG.maxDevicePixelRatio);
  view.w = innerWidth; view.h = innerHeight;
  canvas.width = Math.round(view.w * view.dpr);
  canvas.height = Math.round(view.h * view.dpr);
}
addEventListener('resize', resize); resize();

function camera() {
  // Pulled back ~20% (Rabi/Saori feedback): see more of the world.
  const zoom = clamp(Math.min(view.w / 430, view.h / 760) * 0.92, 0.58, 1.0);
  const vw = view.w / zoom; const vh = view.h / zoom;
  return {
    zoom,
    x: clamp(state.player.x - vw / 2, 0, Math.max(0, CONFIG.world.width - vw)),
    y: clamp(state.player.y - vh / 2, 0, Math.max(0, CONFIG.world.height - vh)),
    vw, vh,
  };
}
const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
const circle = (x, y, r, fill) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); };

function drawGround(cam) {
  ctx.fillStyle = '#DFE5D3';
  ctx.fillRect(cam.x, cam.y, cam.vw, cam.vh);
  const rand = mulberry32(777);
  for (let i = 0; i < 260; i++) {
    const x = rand() * CONFIG.world.width; const y = rand() * CONFIG.world.height;
    if (x < cam.x - 30 || x > cam.x + cam.vw + 30 || y < cam.y - 30 || y > cam.y + cam.vh + 30) continue;
    ctx.fillStyle = i % 7 === 0 ? '#CBD8B8' : '#D2DCC2';
    ctx.beginPath(); ctx.ellipse(x, y, 16 + rand() * 26, 7 + rand() * 10, rand(), 0, Math.PI * 2); ctx.fill();
    if (i % 11 === 0) { circle(x + 8, y - 4, 2.6, '#E8C9D2'); circle(x + 8, y - 4, 1.1, '#F2D38A'); }
  }
  // worn earth around the base
  ctx.fillStyle = '#E3D6BC';
  ctx.beginPath(); ctx.ellipse(CONFIG.base.x, CONFIG.base.y + 26, 150, 74, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#DCCBA9';
  ctx.beginPath(); ctx.ellipse(CONFIG.base.x, CONFIG.base.y + 26, 104, 48, 0, 0, Math.PI * 2); ctx.fill();
  // world edge: soft hedge
  ctx.strokeStyle = '#A9BC96'; ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, CONFIG.world.width - 14, CONFIG.world.height - 14);
}

function drawNode(node, now) {
  if (node.hp <= 0) {
    if (node.kind === 'tree') { ctx.fillStyle = '#A98A68'; rr(node.x - 9, node.y - 8, 18, 12, 5); ctx.fill(); }
    else { ctx.fillStyle = '#B9C0B6'; ctx.beginPath(); ctx.ellipse(node.x, node.y, 14, 7, 0, 0, Math.PI * 2); ctx.fill(); }
    return;
  }
  ctx.fillStyle = 'rgba(90,100,70,.22)';
  ctx.beginPath(); ctx.ellipse(node.x, node.y + 6, node.kind === 'tree' ? 30 : 24, 9, 0, 0, Math.PI * 2); ctx.fill();
  if (node.kind === 'tree') {
    const sway = Math.sin(now / 900 + node.sway) * 2;
    ctx.fillStyle = '#8A6F52'; rr(node.x - 6, node.y - 34, 12, 40, 5); ctx.fill();
    circle(node.x + sway, node.y - 62, 30, '#8FA87E');
    circle(node.x - 22 + sway, node.y - 44, 21, '#7E9A6E');
    circle(node.x + 22 + sway, node.y - 44, 21, '#9DB68C');
    circle(node.x - 8 + sway, node.y - 70, 4, '#D98E7E');
    circle(node.x + 13 + sway, node.y - 52, 4, '#D98E7E');
  } else {
    ctx.fillStyle = '#9FA9A0';
    ctx.beginPath();
    ctx.moveTo(node.x - 26, node.y + 4); ctx.lineTo(node.x - 14, node.y - 22);
    ctx.lineTo(node.x + 8, node.y - 30); ctx.lineTo(node.x + 27, node.y - 8);
    ctx.lineTo(node.x + 22, node.y + 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#B4BDB2';
    ctx.beginPath();
    ctx.moveTo(node.x - 14, node.y - 22); ctx.lineTo(node.x + 8, node.y - 30);
    ctx.lineTo(node.x + 10, node.y - 8); ctx.lineTo(node.x - 8, node.y - 4); ctx.closePath(); ctx.fill();
  }
  if (node.hp < CONFIG.nodeYield) { // little remaining pips
    for (let i = 0; i < node.hp; i++) circle(node.x - (node.hp - 1) * 5 + i * 10, node.y + 16, 2.6, '#FFF3D6');
  }
}

function drawCampfire(now) {
  const { x, y } = CONFIG.campfireSlot;
  if (!state.buildings.campfire) {
    ctx.save();
    ctx.strokeStyle = 'rgba(120,105,80,.55)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(x, y + 8, 42, 20, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    ctx.font = '13px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(90,78,60,.8)';
    ctx.fillText('焚き火の場所', x, y + 42);
    return;
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    circle(x + Math.cos(a) * 30, y + 8 + Math.sin(a) * 13, 8, '#9FA9A0');
  }
  ctx.save(); ctx.translate(x, y + 8); ctx.rotate(0.5);
  ctx.fillStyle = '#8A6F52'; rr(-24, -5, 48, 10, 5); ctx.fill(); ctx.restore();
  ctx.save(); ctx.translate(x, y + 8); ctx.rotate(-0.45);
  ctx.fillStyle = '#77593F'; rr(-24, -5, 48, 10, 5); ctx.fill(); ctx.restore();
  const flick = Math.sin(now / 130) * 3 + Math.sin(now / 57) * 2;
  const flame = (w, h, color, dy) => {
    ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(x - w, y + 6 + dy);
    ctx.quadraticCurveTo(x - w * 0.7, y - h * 0.55, x + flick, y - h + dy);
    ctx.quadraticCurveTo(x + w * 0.7, y - h * 0.55, x + w, y + 6 + dy);
    ctx.quadraticCurveTo(x, y + 13 + dy, x - w, y + 6 + dy); ctx.fill();
  };
  flame(17, 46, '#E08A4E', 0); flame(11, 34, '#F2B25C', 2); flame(6, 21, '#F8DC8E', 4);
}

function drawHouse() {
  const { x, y } = CONFIG.houseSlot;
  const W = 372; const H = 196; const left = x - W / 2; const top = y - H / 2;
  if (!state.buildings.house) {
    ctx.save();
    ctx.strokeStyle = 'rgba(120,105,80,.5)'; ctx.setLineDash([8, 7]); ctx.lineWidth = 2.5;
    ctx.strokeRect(left, top, W, H); ctx.restore();
    ctx.font = '14px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(90,78,60,.8)';
    ctx.fillText('共同住宅の予定地', x, y);
    return;
  }
  // roofless rooms: wooden floor, thin walls, entrance gap at the bottom
  ctx.fillStyle = '#D3BE9F'; ctx.fillRect(left, top, W, H);
  ctx.strokeStyle = 'rgba(160,130,95,.5)'; ctx.lineWidth = 2;
  for (let i = 1; i < 8; i++) { ctx.beginPath(); ctx.moveTo(left, top + (H / 8) * i); ctx.lineTo(left + W, top + (H / 8) * i); ctx.stroke(); }
  const blankets = ['#C18A82', '#A8B596', '#8FA8A7'];
  const names = ['沙織', 'ハル', 'メイ'];
  for (let i = 0; i < 3; i++) {
    const roomX = left + (W / 3) * i;
    const bed = bedPosition(i);
    ctx.fillStyle = '#B99B76'; rr(bed.x - 34, bed.y - 52, 68, 104, 10); ctx.fill();
    ctx.fillStyle = '#FFF6E3'; rr(bed.x - 28, bed.y - 46, 56, 34, 9); ctx.fill(); // pillow end
    ctx.fillStyle = blankets[i]; rr(bed.x - 28, bed.y - 14, 56, 60, 9); ctx.fill();
    ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#7A6752';
    ctx.fillText(names[i], roomX + W / 6, top + H - 14);
    if (i > 0) { ctx.strokeStyle = '#A98A68'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(roomX, top); ctx.lineTo(roomX, top + H - 44); ctx.stroke(); }
  }
  ctx.strokeStyle = '#8A6F52'; ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(left, top + H); ctx.lineTo(left, top); ctx.lineTo(left + W, top); ctx.lineTo(left + W, top + H);
  ctx.lineTo(x + 34, top + H); ctx.moveTo(x - 34, top + H); ctx.lineTo(left, top + H);
  ctx.stroke();
}

// Mochi picture-book character: round head, short limbs, dot eyes, cheeks.
function drawCharacter(ent, template, now, opts = {}) {
  const { x, y } = ent;
  const sleeping = !!opts.sleeping;
  ctx.fillStyle = 'rgba(90,100,70,.25)';
  ctx.beginPath(); ctx.ellipse(x, y + 24, 20, 7, 0, 0, Math.PI * 2); ctx.fill();

  if (sleeping) {
    // blanket mound with just the round head peeking out
    ctx.fillStyle = template.clothes; rr(x - 24, y - 2, 48, 26, 12); ctx.fill();
    circle(x, y - 12, 19, template.skin);
    ctx.fillStyle = template.hair;
    ctx.beginPath(); ctx.arc(x, y - 15, 19, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
    if (template.hat) { ctx.fillStyle = template.hat; ctx.beginPath(); ctx.arc(x, y - 16, 19.5, Math.PI, Math.PI * 2); ctx.fill(); rr(x - 22, y - 18, 44, 6, 3); ctx.fill(); }
    ctx.strokeStyle = '#51483D'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(x + s * 7, y - 11, 3.4, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }
    circle(x - 11, y - 5, 3.6, 'rgba(232,150,140,.75)');
    circle(x + 11, y - 5, 3.6, 'rgba(232,150,140,.75)');
    ctx.font = '15px sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#6E7F8B';
    const bob = Math.sin(now / 600 + x) * 2;
    ctx.fillText('💤', x + 16, y - 26 + bob);
    drawNameTag(ent, template, y - 44);
    return;
  }

  const step = ent.moving ? Math.sin(ent.walkPhase) : 0;
  const bob = ent.moving ? Math.abs(Math.sin(ent.walkPhase)) * 2.4 : Math.sin(now / 700 + x * 0.05) * 0.8;
  const dir = ent.dir || 1;
  ctx.save(); ctx.translate(x, y - bob);

  // little feet, alternating while walking
  ctx.fillStyle = '#6B5B4C';
  rr(-13 + step * 5, 16 - Math.max(0, step) * 3, 11, 8, 4); ctx.fill();
  rr(3 - step * 5, 16 - Math.max(0, -step) * 3, 11, 8, 4); ctx.fill();
  // backpack behind the body
  if (template.backpack) { ctx.fillStyle = template.backpack; rr(-dir * 24 - 8, -14, 16, 26, 7); ctx.fill(); }
  // short round body
  ctx.fillStyle = template.clothes; rr(-19, -16, 38, 36, 15); ctx.fill();
  ctx.fillStyle = template.accent; rr(-19, 8, 38, 7, 3); ctx.fill();
  // arms; the front arm swings a tool while gathering
  const swingAngle = ent.swing > 0 ? Math.sin((1 - ent.swing) * Math.PI) * -1.5 : (ent.moving ? -step * 0.5 : 0.12);
  ctx.strokeStyle = template.clothes; ctx.lineWidth = 10; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-dir * 16, -8); ctx.lineTo(-dir * 24, 6 + (ent.moving ? step * 4 : 0)); ctx.stroke();
  const handX = dir * (22 + Math.cos(swingAngle) * 8);
  const handY = -2 + Math.sin(swingAngle) * 14 + (ent.swing > 0 ? 0 : (ent.moving ? -step * 4 : 0));
  ctx.beginPath(); ctx.moveTo(dir * 16, -8); ctx.lineTo(handX, handY); ctx.stroke();
  circle(handX, handY, 5, template.skin);
  if (ent.swing > 0 && template.toolIcon) {
    ctx.font = '19px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(template.toolIcon, handX + dir * 9, handY - 8);
  }
  // round head
  circle(0, -34, 21, template.skin);
  // hair
  ctx.fillStyle = template.hair;
  if (template.hairStyle === 'bob') {
    ctx.beginPath(); ctx.arc(0, -36, 21.5, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    rr(-22, -38, 7, 20, 3.5); ctx.fill(); rr(15, -38, 7, 20, 3.5); ctx.fill();
  } else {
    ctx.beginPath(); ctx.arc(0, -38, 21, Math.PI, Math.PI * 2); ctx.fill();
  }
  if (template.hat) {
    ctx.fillStyle = template.hat;
    ctx.beginPath(); ctx.arc(0, -40, 20, Math.PI, Math.PI * 2); ctx.fill();
    rr(-24, -42, 48, 7, 3.5); ctx.fill();
  }
  // dot eyes, tiny mouth, cheeks
  circle(-7, -32, 2.4, '#51483D'); circle(7, -32, 2.4, '#51483D');
  ctx.strokeStyle = '#51483D'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(0, -27, 3.2, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
  circle(-13, -26, 4, 'rgba(232,150,140,.7)');
  circle(13, -26, 4, 'rgba(232,150,140,.7)');
  ctx.restore();
  drawNameTag(ent, template, y - 66 - bob);
}
function drawNameTag(ent, template, y) {
  ctx.font = 'bold 12.5px sans-serif'; ctx.textAlign = 'center';
  const label = `${template.roleIcon} ${template.name}`;
  const w = ctx.measureText(label).width + 14;
  ctx.fillStyle = 'rgba(255,251,240,.82)'; rr(ent.x - w / 2, y - 11, w, 19, 9); ctx.fill();
  ctx.fillStyle = '#51483D'; ctx.fillText(label, ent.x, y + 3);
}

function tintForTime() {
  const t = state.time;
  const stops = [
    [0, 'rgba(150,130,190,0.20)'], [45, 'rgba(150,130,190,0)'],
    [175, 'rgba(240,150,80,0)'], [210, 'rgba(240,140,70,0.24)'],
    [240, 'rgba(38,44,78,0.52)'], [292, 'rgba(38,44,78,0.52)'], [300, 'rgba(150,130,190,0.20)'],
  ];
  const parse = (s) => s.match(/[\d.]+/g).map(Number);
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i]; const [t1, c1] = stops[i + 1];
    if (t >= t0 && t <= t1) {
      const k = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
      const a = parse(c0); const b = parse(c1);
      return `rgba(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(',')})`;
    }
  }
  return 'rgba(0,0,0,0)';
}

function render(now) {
  const cam = camera();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.fillStyle = '#B5BFA7'; ctx.fillRect(0, 0, view.w, view.h);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  drawGround(cam);
  drawHouse();
  const drawables = [
    ...state.nodes.map((n) => ({ y: n.y, draw: () => drawNode(n, now) })),
    { y: CONFIG.campfireSlot.y + 10, draw: () => drawCampfire(now) },
    ...state.residents.map((r) => ({ y: r.y, draw: () => drawCharacter(r, CHARACTERS[r.id], now, { sleeping: r.sleeping }) })),
    { y: state.player.y, draw: () => drawCharacter(state.player, CHARACTERS.player_saori, now) },
  ].sort((a, b) => a.y - b.y);
  for (const d of drawables) d.draw();

  // nearest gatherable highlight for the player
  const near = nearestNode(state.player.x, state.player.y, null, CONFIG.gatherRange);
  actionBtn.classList.toggle('ready', !!near && !paused);
  if (near) {
    actionBtn.firstChild.textContent = near.kind === 'tree' ? '🪓' : '⛏️';
    actionBtn.querySelector('span').textContent = near.kind === 'tree' ? '木を採る' : '石を採る';
  } else {
    actionBtn.querySelector('span').textContent = '採取';
  }
  if (near && !paused) {
    ctx.strokeStyle = 'rgba(255,243,214,.95)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(near.x, near.y + 8, 34, 15, 0, 0, Math.PI * 2); ctx.stroke();
  }

  ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center';
  for (const f of floaters) {
    ctx.globalAlpha = 1 - f.t / 1.15;
    ctx.fillStyle = '#FFF6E3';
    ctx.strokeStyle = 'rgba(90,78,60,.8)'; ctx.lineWidth = 3;
    const fy = f.y - f.t * 34;
    ctx.strokeText(f.text, f.x, fy); ctx.fillText(f.text, f.x, fy);
  }
  ctx.globalAlpha = 1;

  // day/night tint + warm light pools
  ctx.fillStyle = tintForTime();
  ctx.fillRect(cam.x, cam.y, cam.vw, cam.vh);
  const nightness = clamp((state.time - 225) / 25, 0, 1) * clamp((300 - state.time) / 8 + 0.2, 0, 1);
  if (nightness > 0.03) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const glow = (x, y, r, a) => {
      const g = ctx.createRadialGradient(x, y, 4, x, y, r);
      g.addColorStop(0, `rgba(255,196,110,${a * nightness})`);
      g.addColorStop(1, 'rgba(255,196,110,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    };
    glow(state.player.x, state.player.y - 16, 120, 0.34);
    if (state.buildings.campfire) glow(CONFIG.campfireSlot.x, CONFIG.campfireSlot.y - 8, 165, 0.5);
    ctx.restore();
  }
}

// ---------- HUD / dialogue / panels ----------
function updateHud() {
  const phase = phaseAt(state.time, CONFIG.phases);
  $('hud-day').textContent = `${state.day}日目`;
  $('hud-clock').textContent = `${phase.label} ${formatClock(state.time, CONFIG.dayLengthSeconds)}`;
  $('hud-wood').textContent = state.inventory.wood;
  $('hud-stone').textContent = state.inventory.stone;
  $('timebar-fill').style.width = `${(state.time / CONFIG.dayLengthSeconds) * 100}%`;
  $('objective').textContent = objectiveText();
}
function toast(msg) {
  const el = $('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}
function portraitSvg(t) {
  return `<svg viewBox="0 0 100 100" role="img" aria-label="${t.name}">
    <circle cx="50" cy="52" r="46" fill="#F3EAD3"/>
    <rect x="28" y="66" width="44" height="30" rx="14" fill="${t.clothes}"/>
    <circle cx="50" cy="44" r="27" fill="${t.skin}"/>
    <path d="M23 44 a27 27 0 0 1 54 0 l0 -6 a27 20 0 0 0 -54 0 z" fill="${t.hair}"/>
    ${t.hat ? `<path d="M25 38 a25 25 0 0 1 50 0 z" fill="${t.hat}"/><rect x="19" y="36" width="62" height="8" rx="4" fill="${t.hat}"/>` : ''}
    <circle cx="41" cy="47" r="3" fill="#51483D"/><circle cx="59" cy="47" r="3" fill="#51483D"/>
    <path d="M45 56 a6 6 0 0 0 10 0" stroke="#51483D" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    <circle cx="33" cy="54" r="5" fill="rgba(232,150,140,.75)"/><circle cx="67" cy="54" r="5" fill="rgba(232,150,140,.75)"/>
  </svg>`;
}
let dialogueQueue = [];
function syncModal() {
  const open = !$('dialogue').classList.contains('hidden')
    || !$('panel').classList.contains('hidden');
  document.body.classList.toggle('modal-open', open);
  paused = open;
  return open;
}
function showDialogue(lines) {
  dialogueQueue = [...lines];
  nextDialogue();
}
function nextDialogue() {
  const line = dialogueQueue.shift();
  if (!line) { $('dialogue').classList.add('hidden'); syncModal(); return; }
  const t = CHARACTERS[line.id];
  $('dialogue-face').innerHTML = portraitSvg(t);
  $('dialogue-name').textContent = `${t.roleIcon} ${t.name}（${t.role}）`;
  $('dialogue-text').textContent = line.text;
  $('dialogue').classList.remove('hidden');
  syncModal();
}
// Advance on pointerdown (not only click) and allow tapping anywhere on the
// sheet: click synthesis is unreliable in some iOS in-app browsers, which
// left the player stuck on the opening dialogue. Debounce so the following
// click event does not skip a line.
let lastDialogueAdvance = 0;
function advanceDialogue() {
  const now = performance.now();
  if (now - lastDialogueAdvance < 700) return;
  lastDialogueAdvance = now;
  nextDialogue();
}
$('dialogue-next').addEventListener('pointerdown', advanceDialogue);
$('dialogue-next').addEventListener('touchend', advanceDialogue, { passive: true });
$('dialogue-next').addEventListener('click', advanceDialogue);
$('dialogue').addEventListener('pointerdown', advanceDialogue);
$('dialogue').addEventListener('touchend', advanceDialogue, { passive: true });

function openPanel(title, bodyHtml) {
  $('panel-title').textContent = title;
  $('panel-body').innerHTML = bodyHtml;
  $('panel').classList.remove('hidden');
  syncModal();
}
function closePanel() {
  $('panel').classList.add('hidden');
  syncModal();
}
$('panel-close').addEventListener('click', closePanel);

function costHtml(cost) {
  return Object.entries(cost).map(([k, v]) => {
    const icon = k === 'wood' ? '🪵' : '🪨';
    const lack = state.inventory[k] < v ? ' class="lack"' : '';
    return `<span${lack}>${icon} ${state.inventory[k]}/${v}</span>`;
  }).join('　');
}
function openBuildPanel() {
  const cards = BUILDING_ORDER.map((id) => {
    const b = BUILDINGS[id];
    const built = state.buildings[id];
    const locked = b.requires && !state.buildings[b.requires];
    const afford = canAfford(state.inventory, b.cost);
    const btn = built ? '<button class="panel-btn" disabled>完成！</button>'
      : locked ? '<button class="panel-btn" disabled>焚き火が先</button>'
      : `<button class="panel-btn" data-build="${id}" ${afford ? '' : 'disabled'}>建てる</button>`;
    return `<div class="build-card"><div class="icon">${b.icon}</div>
      <div class="grow"><h3>${b.name}${b.provisionalCost ? '（仮コスト）' : ''}</h3>
      <p>${b.description}</p><p class="cost">${built ? '建設済み' : costHtml(b.cost)}</p></div>${btn}</div>`;
  }).join('');
  openPanel('🔨 建築', cards + '<p class="panel-note">資源は沙織の採取と、ハル（木）・メイ（石）のお仕事で集まるよ。</p>');
  $('panel-body').querySelectorAll('[data-build]').forEach((btn) => {
    btn.addEventListener('click', () => build(btn.dataset.build));
  });
}
function build(id) {
  const b = BUILDINGS[id];
  if (state.buildings[id] || !spend(state.inventory, b.cost)) return;
  state.buildings[id] = true;
  closePanel();
  updateHud(); save();
  toast(`${b.icon} ${b.name}が完成した！`);
  const lines = id === 'campfire'
    ? [{ id: 'haru', text: CHARACTERS.haru.lines.campfire }, { id: 'mei', text: CHARACTERS.mei.lines.campfire }]
    : [{ id: 'haru', text: CHARACTERS.haru.lines.house }, { id: 'mei', text: CHARACTERS.mei.lines.house }];
  showDialogue(lines);
}
$('btn-build').addEventListener('click', openBuildPanel);

$('btn-help').addEventListener('click', () => {
  openPanel('あそび方', `<div class="panel-note"><ul>
    <li>右下のスティック（PCは WASD / 矢印キー）で沙織を動かす。</li>
    <li>木や石に近づいて左下の「採取」（PCは E / Space）。近づくとボタンが光るよ。</li>
    <li>ハルは木、メイは石を自動で集めてくれる。夕方に帰ってきて、夜は寝るよ。</li>
    <li>まずは焚き火（木5・石5）、つぎに共同住宅（木20・石10・仮）。</li>
    <li>誰も永久には死なない世界。閉じている間は時間も進まない。</li>
    <li>進行は自動保存。セーブ画面からJSONの書き出し・読み込みもできる。</li>
  </ul></div>`);
});

$('btn-save').addEventListener('click', () => {
  openPanel('💾 セーブ', `<p class="panel-note">${state.day}日目・${phaseAt(state.time, CONFIG.phases).label}。進行はこの端末に自動保存されているよ。</p>
    <div class="panel-stack">
      <button class="panel-btn" id="save-now">今すぐセーブ</button>
      <button class="panel-btn secondary" id="save-export">JSONを書き出す（バックアップ）</button>
      <button class="panel-btn secondary" id="save-import">JSONを読み込む</button>
      <button class="panel-btn danger" id="save-reset">最初からやり直す</button>
    </div>`);
  $('save-now').addEventListener('click', () => save(false));
  $('save-export').addEventListener('click', () => {
    const blob = new Blob([serialize()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mochi-apocalypse-day${state.day}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
  $('save-import').addEventListener('click', () => $('import-file').click());
  $('save-reset').addEventListener('click', () => {
    if (!confirm('本当に最初からやり直す？ 今の進行は消えるよ。')) return;
    localStorage.removeItem(CONFIG.saveKey);
    state = freshState();
    closePanel(); updateHud(); save();
    startIntro();
  });
});
$('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!isValidSave(data, CONFIG.schemaVersion)) throw new Error('invalid');
    applySave(data);
    closePanel(); updateHud(); save();
    toast('セーブを読み込んだよ 💾');
  } catch { toast('そのファイルは読み込めなかった…'); }
});

// ---------- boot / main loop ----------
function startIntro() {
  if (state.seenIntro) return;
  state.seenIntro = true;
  showDialogue([
    { id: 'haru', text: CHARACTERS.haru.lines.intro },
    { id: 'mei', text: CHARACTERS.mei.lines.intro },
  ]);
  save();
}

const hadSave = load();
updateHud();
if (!hadSave) startIntro();
else if (!state.seenIntro) startIntro();

let last = performance.now();
let autosaveTimer = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  // Hidden page: progression fully stops; elapsed wall time is never caught up.
  if (document.hidden) return;
  // Derive pause from the visible sheets every frame, so residents can
  // never keep working behind an open dialogue/panel.
  if (!syncModal()) {
    update(dt);
    autosaveTimer += dt;
    if (autosaveTimer >= CONFIG.autosaveSeconds) { autosaveTimer = 0; save(); }
  }
  render(now);
}
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  last = performance.now();
  if (document.hidden) save();
});
addEventListener('pagehide', () => save());

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* offline cache is best-effort */ });
  });
}
