import { normalize, tryUnlock, importKey, decryptJSON, decryptToURL, b64e, b64d } from './crypto.js';
import { memory, puzzle, leaves, fog, burst, shuffle, showCard, balance, fitLines } from './games.js';
import { sky, fireworks } from './fx.js';

const $ = (s) => document.querySelector(s);
const STORE = 'wsb-state-v1';

// 場景配置：pos = [欄, 列]。四季直向排列，冬天往右進入黑夜後橫向排列。
const SCENES = [
  { id: 'spring', emoji: '🌸', title: '春', pos: [0, 0], game: memory, tip: '翻開卡片，找出成對的風景', fx: ['🌸', '🌸', '💮'] },
  { id: 'summer', emoji: '☀️', title: '夏', pos: [0, 1], game: puzzle, tip: '把散落的碎片拖回框裡（也可以點碎片再點格子）', fx: ['✨', '·', '✨'], up: true },
  { id: 'autumn', emoji: '🍂', title: '秋', pos: [0, 2], game: leaves, tip: '用手指掃開落葉，找出藏在底下的照片', fx: ['🍂', '🍁'] },
  { id: 'winter', emoji: '❄️', title: '冬', pos: [0, 3], game: fog, tip: '大樓裡有幾扇窗起霧了，用手指把霧擦掉看看', fx: ['❄️', '❅', '❆'] },
  { id: 'night', emoji: '🌙', title: '黑夜', pos: [1, 3] },
  { id: 'day', emoji: '🌅', title: '白天', pos: [2, 3] },
  { id: 'sunset', emoji: '🌇', title: '夕陽', pos: [3, 3] },
];
const NEXT = ['下一季 ↓', '下一季 ↓', '下一季 ↓', '走進夜晚 →', '天亮了 →', '黃昏 →', ''];
const CORNER = 3; // 冬：直向與橫向的轉角
// 黃昏的四季浮水印：每季挑幾張照片加上該季顏色的相框，全部拖回對應的季節就會解開隱藏的話
const TINT_PER_SEASON = 3;
// 由左到右、由上到下：春 夏 ／ 秋 冬（位置寫在 CSS：手機是四個圓圈，電腦是把畫面切成四等分）
const ZONES = [
  { s: 'spring', g: '🌸', w: '春' },
  { s: 'summer', g: '☀️', w: '夏' },
  { s: 'autumn', g: '🍁', w: '秋' },
  { s: 'winter', g: '❄️', w: '冬' },
];

let meta, content, state, stopSky, stopScene = null, busy = false, albumKey = null;
const pics = {};
const bgURL = {}; // 場景背景照片（目前只有 sunset）
const sceneEls = [];
const rendered = new Set();

const show = (s) => $(s).classList.remove('hidden');
const hide = (s) => $(s).classList.add('hidden');
const save = () => { try { sessionStorage.setItem(STORE, JSON.stringify(state)); } catch { /* 無痕模式等情況，忽略 */ } };
const loadState = () => { try { return JSON.parse(sessionStorage.getItem(STORE)); } catch { return null; } };
const clearState = () => { try { sessionStorage.removeItem(STORE); } catch { /* 忽略 */ } };

function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const newState = (raw, at = 0) => ({
  k: b64e(raw), seed: (Math.random() * 2 ** 32) >>> 0, cur: at, reached: at,
  solved: [0, 1, 2, 3].map((i) => i < at),
});

function fatal(msg) {
  show('#loading');
  hide('#spinner');
  $('#loadText').textContent = msg;
}

async function main() {
  stopSky = sky($('#sky'));
  if (!window.crypto || !crypto.subtle) return fatal('這個瀏覽器打不開禮物 🥲 請用 Chrome 或 Safari 開啟');
  try {
    meta = await (await fetch('data/m.json', { cache: 'no-cache' })).json();
  } catch {
    return fatal('禮物還在路上，請稍後再試 🙏');
  }

  const qs = new URLSearchParams(location.search);
  const preview = qs.get('preview');
  if (preview) {
    const raw = await tryUnlock(meta, preview);
    if (raw) {
      // 從頭演練：?preview=暗號&demo=10 → 清掉進度，倒數 10 秒後進入密碼鎖（demo=0 直接到密碼鎖）
      // 網址上的暗號會先拿掉，之後的流程就跟對方打開時一模一樣
      if (qs.has('demo')) {
        clearState();
        const sec = Math.max(0, parseInt(qs.get('demo'), 10) || 0);
        history.replaceState(null, '', location.pathname);
        if (sec) countdown(Date.now() + sec * 1000);
        else gate(false);
        return;
      }
      const at = Math.max(0, SCENES.findIndex((s) => s.id === qs.get('at')));
      state = newState(raw, at);
      save();
      return open(raw, '👀 預覽模式：開始');
    }
  }

  const saved = loadState();
  if (saved && saved.k) {
    state = saved;
    return open(b64d(saved.k), '繼續旅程 ✨');
  }

  const unlockAt = Date.parse(meta.unlockAt);
  if (Date.now() < unlockAt) countdown(unlockAt);
  else gate(false);
}

// ───────── 倒數 ─────────
function countdown(target) {
  $('#cdText').textContent = meta.countdown;
  show('#countdown');
  balance($('#cdText'));
  const pad = (n) => String(n).padStart(2, '0');
  const tick = () => {
    const ms = target - Date.now();
    if (ms <= 0) {
      clearInterval(iv);
      $('#countdown').classList.add('fade-out');
      setTimeout(() => { hide('#countdown'); gate(true); }, 900);
      return;
    }
    const s = Math.floor(ms / 1000);
    $('#cdD').textContent = Math.floor(s / 86400);
    $('#cdH').textContent = pad(Math.floor((s % 86400) / 3600));
    $('#cdM').textContent = pad(Math.floor((s % 3600) / 60));
    $('#cdS').textContent = pad(s % 60);
  };
  const iv = setInterval(tick, 1000);
  tick();
}

// ───────── 密碼鎖 ─────────
function gate(fresh) {
  $('#gateQ').textContent = meta.question;
  $('#gateHint').textContent = '💡 提示：' + meta.hint;
  $('#gateMsg').textContent = fresh ? '時間到了 ✨' : '';
  show('#gate');
  balance($('#gateQ'));
  let wrong = 0;
  $('#gateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = $('#gateInput').value;
    if (!normalize(v)) return;
    $('#gateBtn').disabled = true;
    $('#gateMsg').textContent = '解鎖中…';
    const raw = await tryUnlock(meta, v);
    $('#gateBtn').disabled = false;
    if (!raw) {
      wrong++;
      $('#gateMsg').textContent = wrong >= 3 ? '再想想看～可以參考下面的提示唷' : '好像不太對，再試一次看看';
      if (wrong >= 3) { show('#gateHint'); balance($('#gateHint')); }
      const card = $('#gateCard');
      card.classList.remove('shake');
      void card.offsetWidth;
      card.classList.add('shake');
      return;
    }
    $('#gateMsg').textContent = '🔓';
    $('#gateInput').blur();
    state = newState(raw);
    save();
    setTimeout(() => { hide('#gate'); open(raw, '打開禮物 🎁'); }, 500);
  });
}

// ───────── 解密並準備旅程 ─────────
async function open(raw, label) {
  show('#loading');
  let key;
  try {
    key = await importKey(raw);
    content = await decryptJSON(key, meta);
  } catch {
    // 網站重新 build 過，舊的金鑰失效 → 從頭來
    clearState();
    location.reload();
    return;
  }

  albumKey = key;
  // 「其他」的照片只在相簿裡出現，等打開相簿才解密，一開始不載入
  const groupFiles = Object.values(content.groups).flat().flatMap((g) => g.p);
  const files = [...new Set([...content.photos.summer, ...groupFiles])];
  const urlOf = new Map();
  let n = 0;
  try {
    await Promise.all(files.map(async (f) => {
      urlOf.set(f, await decryptToURL(key, 'data/x/' + f, 'image/jpeg'));
      $('#loadText').textContent = `正在拆開禮物… ${Math.round((++n / files.length) * 100)}%`;
    }));
    if (content.music) $('#bgm').src = await decryptToURL(key, 'data/x/' + content.music.f, content.music.m);
    for (const [id, f] of Object.entries(content.bg || {})) bgURL[id] = await decryptToURL(key, 'data/x/' + f, 'image/jpeg');
  } catch {
    return fatal('網路好像不太穩，重新整理再試一次 🙏');
  }
  pickPhotos(urlOf);
  buildWorld();

  hide('#spinner');
  $('#loadText').textContent = '禮物準備好了';
  const btn = $('#startBtn');
  btn.textContent = label;
  show('#startBtn');
  btn.addEventListener('click', () => {
    hide('#loading');
    stopSky();
    hide('#sky');
    if (content.music) {
      show('#muteBtn');
      playMusic();
    }
    enterWorld();
  }, { once: true });
}

// 春／秋／冬：每一組（句子＋照片資料夾）的照片隨機排序，第一張就是遊戲中出現的那張
// 夏：從照片池隨機挑一張
function pickPhotos(urlOf) {
  const rng = rngFrom(state.seed);
  const all = [...urlOf.keys()];
  for (const s of ['spring', 'autumn', 'winter']) {
    pics[s] = content.groups[s].map((g) => ({ text: g.t, photos: shuffle(g.p, rng).map((f) => urlOf.get(f)) }));
  }
  const summer = content.photos.summer.length ? content.photos.summer : all;
  pics.summer = shuffle(summer, rng).map((f) => urlOf.get(f));
  const tag = new Map();
  if (content.hidden) {
    const files = {
      spring: content.groups.spring.flatMap((g) => g.p),
      summer: content.photos.summer,
      autumn: content.groups.autumn.flatMap((g) => g.p),
      winter: content.groups.winter.flatMap((g) => g.p),
    };
    for (const [s, fs] of Object.entries(files)) shuffle(fs, rng).slice(0, TINT_PER_SEASON).forEach((f) => tag.set(f, s));
  }
  pics.slides = shuffle(all, rng).map((f) => ({ url: urlOf.get(f), season: tag.get(f) || null }));
}

// ───────── 世界與場景 ─────────
function buildWorld() {
  const world = $('#world');
  world.innerHTML = '';
  SCENES.forEach((s, i) => {
    const sec = document.createElement('section');
    sec.className = `scene s-${s.id}`;
    sec.style.setProperty('--c', s.pos[0]);
    sec.style.setProperty('--r', s.pos[1]);
    world.append(sec);
    sceneEls[i] = sec;
  });
  // 上方進度軸：走過的站都可以直接點過去
  const nav = $('#progress');
  nav.innerHTML = SCENES.map((s, i) => `<button type="button" data-i="${i}" title="${s.title}" aria-label="${s.title}">${s.emoji}</button>`).join('');
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && !b.disabled) go(+b.dataset.i);
  });
}

function enterWorld() {
  const world = $('#world');
  world.classList.add('instant');
  show('#world');
  show('#progress');
  for (let i = 0; i <= state.reached; i++) renderScene(i);
  camera(state.cur);
  void world.offsetWidth;
  world.classList.remove('instant');
  activate(state.cur);
  addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); go(state.cur + 1); }
    if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go(state.cur - 1); }
  });
}

function camera(i) {
  const [c, r] = SCENES[i].pos;
  $('#world').style.transform = `translate3d(calc(${-c} * 100vw), calc(${-r} * var(--H)), 0)`;
}

const canAdvance = (i) => (i < 4 ? !!state.solved[i] : i < SCENES.length - 1);

// 可以去任何走過的站；沒走過的站只能從目前這站過關後往下一站
function go(i) {
  if (busy || i < 0 || i >= SCENES.length || i === state.cur) return;
  if (i > state.reached && !(i === state.cur + 1 && canAdvance(state.cur))) return;
  const from = state.cur;
  renderScene(i);
  state.cur = i;
  state.reached = Math.max(state.reached, i);
  save();
  busy = true;
  const [c0, r0] = SCENES[from].pos, [c1, r1] = SCENES[i].pos;
  if (c0 !== c1 && r0 !== r1) {
    // 跨越轉角（例如夕陽 → 春）：先沿原路走到冬天的轉角，再轉彎，不斜著飛
    const world = $('#world');
    const leg = matchMedia('(prefers-reduced-motion: reduce)').matches ? 300 : 650;
    world.style.transitionDuration = leg + 'ms';
    camera(CORNER);
    setTimeout(() => camera(i), leg);
    setTimeout(() => { world.style.transitionDuration = ''; busy = false; }, leg * 2 + 50);
  } else {
    camera(i);
    setTimeout(() => { busy = false; }, 950);
  }
  activate(i);
}

function activate(i) {
  sceneEls.forEach((el, k) => el.classList.toggle('active', k === i));
  [...$('#progress').children].forEach((b, k) => {
    b.classList.toggle('reached', k <= state.reached);
    b.classList.toggle('cur', k === i);
    b.disabled = k > state.reached;
  });
  if (stopScene) { stopScene(); stopScene = null; }
  const id = SCENES[i].id;
  if (id === 'night') stopScene = fireworks(sceneEls[i].querySelector('canvas'));
  if (id === 'sunset') sceneEls[i].querySelector('.scatter').classList.add('go');
}

function renderScene(i) {
  if (rendered.has(i)) return;
  rendered.add(i);
  const s = SCENES[i], el = sceneEls[i];
  if (i < 4) renderSeason(i, s, el);
  else if (s.id === 'night') renderNight(el);
  else if (s.id === 'day') renderDay(el);
  else renderSunset(el);
  renderNav(i, el);
}

function ambient(box, chars, n = 14) {
  for (let k = 0; k < n; k++) {
    const p = document.createElement('i');
    p.textContent = chars[k % chars.length];
    p.style.left = Math.random() * 100 + '%';
    p.style.fontSize = 12 + Math.random() * 16 + 'px';
    p.style.animationDuration = 9 + Math.random() * 10 + 's';
    p.style.animationDelay = -Math.random() * 19 + 's';
    p.style.setProperty('--dx', Math.random() * 140 - 70 + 'px');
    box.append(p);
  }
}

function renderSeason(i, s, el) {
  el.innerHTML = `
    <div class="ambient${s.up ? ' up' : ''}"></div>
    <div class="scene-inner season-inner">
      <header class="scene-head">
        <h2><span class="emoji">${s.emoji}</span>${s.title}</h2>
        <p class="tip">${s.tip}</p>
      </header>
      <div class="stage"></div>
      <p class="snippet"></p>
    </div>`;
  ambient(el.querySelector('.ambient'), s.fx);
  if (s.id === 'summer') el.insertAdjacentHTML('afterbegin', sea());
  const snip = el.querySelector('.snippet');
  snip.textContent = content.seasons[s.id] || '';
  balance(el.querySelector('.tip'));
  balance(snip);
  const solved = !!state.solved[i];
  if (solved) snip.classList.add('show');
  let fired = solved;
  const onSolved = () => {
    if (fired) return;
    fired = true;
    state.solved[i] = true;
    save();
    snip.classList.add('show');
    setTimeout(() => el.classList.add('ready'), 900);
  };
  s.game(el.querySelector('.stage'), pics[s.id], rngFrom(state.seed + (i + 1) * 7919), solved, onSolved);
}

function renderNight(el) {
  el.innerHTML = `
    <canvas></canvas>
    ${city()}
    <div class="scene-inner">
      <div class="bday">
        <p class="cake">🎂</p>
        <h1>生日快樂</h1>
        <p class="name"></p>
        <p class="line"></p>
      </div>
    </div>`;
  el.querySelector('.name').textContent = content.name;
  el.querySelector('.line').textContent = content.birthdayLine;
  balance(el.querySelector('.line'));
}

// 夏天底部的海浪：三層波浪左右流動，浪上漂著貝殼，天上偶爾有海鷗飛過
function sea() {
  const wave = (amp) => {
    let d = 'M0,20';
    for (let x = 0; x < 400; x += 50) d += ` Q${x + 25},${20 - amp} ${x + 50},20`;
    return `<svg viewBox="0 0 400 60" preserveAspectRatio="none"><path d="${d} L400,60 L0,60 Z"/></svg>`;
  };
  const gull = '<svg viewBox="0 0 24 10"><path d="M1,8 Q6,1 12,7 Q18,1 23,8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  return `<div class="sea" aria-hidden="true">
    <div class="wave w1">${wave(10)}</div>
    <div class="wave w2">${wave(14)}</div>
    <span class="shell s1">🐚</span><span class="shell s2">🦀</span>
    <div class="wave w3">${wave(8)}</div>
  </div>
  <div class="gulls" aria-hidden="true"><span class="gull g1">${gull}</span><span class="gull g2">${gull}</span></div>`;
}

// 黑夜底部的城市剪影：遠景、近景兩層大樓，近景有亮著（部分會閃）的窗戶。依螢幕寬度產生，每次都不一樣
function city() {
  const W = Math.max(360, Math.round(innerWidth)), H = 260;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const layer = (minH, maxH, minW, maxW, fill, windows) => {
    let x = -10, out = '';
    while (x < W + 10) {
      const w = Math.round(rnd(minW, maxW)), h = Math.round(rnd(minH, maxH) * H), y = H - h;
      out += `<rect x="${x}" y="${y}" width="${w}" height="${h + 2}" fill="${fill}"/>`;
      const roof = Math.random();
      if (roof < 0.18) out += `<rect x="${x + w / 2 - 1}" y="${y - rnd(14, 34)}" width="2" height="40" fill="${fill}"/>`;
      else if (roof < 0.3) out += `<polygon points="${x},${y} ${x + w / 2},${y - rnd(8, 22)} ${x + w},${y}" fill="${fill}"/>`;
      else if (roof < 0.42) out += `<rect x="${x + w * 0.2}" y="${y - 8}" width="${w * 0.6}" height="9" fill="${fill}"/>`;
      if (windows) {
        for (let wy = y + 10; wy < H - 10; wy += 14) {
          for (let wx = x + 6; wx < x + w - 9; wx += 11) {
            const r = Math.random();
            if (r < 0.28) out += `<rect class="${r < 0.04 ? 'blink' : ''}" x="${wx}" y="${wy}" width="5" height="7" fill="${r < 0.2 ? '#ffd98a' : '#9fc4ff'}" style="animation-delay:${rnd(0, 6).toFixed(1)}s"/>`;
          }
        }
      }
      x += w + Math.round(rnd(0, 6));
    }
    return out;
  };
  return `<svg class="city" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs><linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9ad5" stop-opacity="0"/><stop offset="1" stop-color="#ffb37a" stop-opacity=".35"/></linearGradient></defs>
    <rect x="0" y="${H * 0.35}" width="${W}" height="${H * 0.65}" fill="url(#haze)"/>
    <g opacity=".85">${layer(0.4, 0.82, 26, 60, '#1c2154', false)}</g>
    <g>${layer(0.18, 0.6, 34, 86, '#080b1f', true)}</g>
  </svg>`;
}

function renderDay(el) {
  el.innerHTML = `
    <div class="sunrise"></div>
    <div class="scene-inner">
      <article class="letter">
        <p class="to"></p>
        <div class="body"></div>
        <p class="sign"></p>
      </article>
    </div>`;
  el.querySelector('.to').textContent = `給 ${content.name}：`;
  const body = el.querySelector('.body');
  for (const para of content.letter.split(/\n\s*\n/)) {
    const p = document.createElement('p');
    p.textContent = para.trim();
    body.append(p);
  }
  fitLines(body);
  el.querySelector('.sign').textContent = content.signature;
}

// 黃昏：照片一張張落下、散落在畫面上，可以拖曳
function renderSunset(el) {
  const game = !!content.hidden;
  if (bgURL.sunset) {
    el.classList.add('has-bg');
    el.style.setProperty('--bg', `url("${bgURL.sunset}")`);
  }
  el.innerHTML = `
    ${game ? `<div class="zones">${ZONES.map((z) => `<div class="zone z-${z.s}" data-s="${z.s}"><span class="g">${z.g}</span><span class="w">${z.w}</span><b class="cnt"></b></div>`).join('')}</div>` : ''}
    <div class="scatter"></div>
    <div class="ending">
      <p class="final"></p>
      <p class="sign"></p>
      <small class="drag-tip">${game ? '（照片可以拖曳喔……有顏色相框的照片，好像各有各的歸處）' : '（照片可以拖曳喔）'}</small>
      <button class="secret-btn${state.hid ? '' : ' hidden'}" type="button">💌 隱藏的話</button>
      ${!game && content.photos.other.length ? `<button class="album-btn" type="button">📷 這一年的其他片段</button>` : ''}
      <button class="again" type="button">↻ 重新踏上旅程</button>
    </div>`;
  const box = el.querySelector('.scatter');
  // 有隱藏的話時，只放要拖回四季的有色照片，避免照片太多找不到
  const tinted = pics.slides.filter((p) => p.season);
  const slides = game && tinted.length ? tinted : pics.slides;
  const N = slides.length;
  // 各季區塊的範圍（以畫面比例表示），照片一開始不會落在自己那一季的區塊裡
  const br0 = box.getBoundingClientRect();
  const zoneBox = {};
  for (const z of el.querySelectorAll('.zone')) {
    const r = z.getBoundingClientRect();
    zoneBox[z.dataset.s] = [(r.left - br0.left) / br0.width, (r.top - br0.top) / br0.height, (r.right - br0.left) / br0.width, (r.bottom - br0.top) / br0.height];
  }
  const inZone = (s, x, y) => { const b = zoneBox[s]; return b && x > b[0] && x < b[2] && y > b[1] && y < b[3]; };
  // 下方的文字卡（最後一句＋按鈕）：先填好文字量出實際範圍，照片一開始不要落在它底下（手機上會被擋住、拖不到）
  el.querySelector('.final').textContent = content.finalLine;
  el.querySelector('.sign').textContent = '— ' + content.signature;
  balance(el.querySelector('.final'));
  balance(el.querySelector('.drag-tip'));
  const er = el.querySelector('.ending').getBoundingClientRect();
  const endBox = [er.left - br0.left, er.top - br0.top, er.right - br0.left, er.bottom - br0.top];
  const Wb = br0.width || innerWidth, Hb = br0.height || innerHeight;
  const P = Math.min(Wb * 0.3, 190, Hb * 0.22); // 與 CSS .scatter --P 相同
  // 照片（含相框、旋轉的餘裕）大約佔的範圍；中心點在 (x, y)，CSS 往上偏移 0.6P
  const underEnding = (x, y) => {
    const cx = x * Wb, cy = y * Hb, pad = P * 0.15;
    const r = [cx - P / 2 - pad, cy - P * 0.6 - pad, cx + P / 2 + pad, cy + P * 0.4 + 31 + pad];
    return r[0] < endBox[2] && r[2] > endBox[0] && r[1] < endBox[3] && r[3] > endBox[1];
  };
  // 文字卡上方還放得下的最低位置（給找不到位置時用）
  const yMax = Math.max(0.2, Math.min(0.8, (endBox[1] - P * 0.4 - 40) / Hb));
  // 隨機散落但彼此盡量分開（best-candidate），依實際螢幕比例計算距離，手機直式也不會排成整齊的列
  const W = innerWidth, H = innerHeight, pts = [];
  for (let k = 0; k < N; k++) {
    let best = null, bd = -1;
    for (let t = 0; t < 60; t++) {
      const x = 0.1 + Math.random() * 0.8, y = 0.12 + Math.random() * 0.68;
      if (underEnding(x, y)) continue;
      if (game && slides[k].season && inZone(slides[k].season, x, y)) continue;
      const d = pts.length ? Math.min(...pts.map(([px, py]) => Math.hypot((x - px) * W, (y - py) * H))) : 1;
      if (d > bd) { bd = d; best = [x, y]; }
    }
    pts.push(best || [0.1 + Math.random() * 0.8, 0.12 + Math.random() * (yMax - 0.12)]);
  }
  slides.forEach(({ url, season }, k) => {
    const f = document.createElement('div');
    f.className = 'snap';
    if (game && season) { f.classList.add('tint', 'z-' + season); f.dataset.s = season; }
    f.style.left = (pts[k][0] * 100).toFixed(1) + '%';
    f.style.top = (pts[k][1] * 100).toFixed(1) + '%';
    f.style.rotate = (Math.random() * 36 - 18).toFixed(1) + 'deg';
    f.style.animationDelay = (0.5 + k * 0.22).toFixed(2) + 's';
    f.style.zIndex = k + 1;
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.draggable = false;
    f.append(img);
    box.append(f);
  });
  el.querySelector('.ending').style.animationDelay = (1.2 + N * 0.22).toFixed(2) + 's';

  let z = N + 1;
  box.addEventListener('pointerdown', (e) => {
    const f = e.target.closest('.snap');
    if (!f) return;
    e.preventDefault();
    f.setPointerCapture(e.pointerId);
    // 拖動中的照片浮到文字卡（z-index 9999）上面，拖過去也看得到
    f.style.zIndex = 10000 + ++z;
    f.classList.add('drag');
    const sx = e.clientX, sy = e.clientY;
    const [ox, oy] = (f.dataset.t || '0,0').split(',').map(Number);
    const move = (ev) => {
      const x = ox + ev.clientX - sx, y = oy + ev.clientY - sy;
      f.style.translate = `${x}px ${y}px`;
      f.dataset.t = `${x},${y}`;
    };
    const up = () => {
      f.classList.remove('drag');
      f.removeEventListener('pointermove', move);
      f.removeEventListener('pointerup', up);
      f.removeEventListener('pointercancel', up);
      if (game) dropOnZone(f);
    };
    f.addEventListener('pointermove', move);
    f.addEventListener('pointerup', up);
    f.addEventListener('pointercancel', up);
  });

  el.querySelector('.again').addEventListener('click', () => { clearState(); location.reload(); });
  el.querySelector('.album-btn')?.addEventListener('click', () => openAlbum());

  if (!game) return;
  // ── 四季浮水印小遊戲 ──
  const secretBtn = el.querySelector('.secret-btn');
  // 隱藏的話＋「其他」照片牆放在同一頁：上面是信，往下滑是這一年的其他片段
  const openSecret = () => openAlbum({ text: content.hidden });
  secretBtn.addEventListener('click', openSecret);
  const zones = [...el.querySelectorAll('.zone')];
  const need = {}, got = {};
  for (const z of ZONES) { need[z.s] = slides.filter((p) => p.season === z.s).length; got[z.s] = 0; }
  const refresh = (zone) => {
    const s = zone.dataset.s;
    zone.querySelector('.cnt').textContent = got[s] ? `${got[s]} / ${need[s]}` : '';
    zone.classList.toggle('done', got[s] >= need[s]);
  };
  zones.forEach(refresh);
  let opened = false;
  function dropOnZone(f) {
    if (f.classList.contains('placed')) return;
    const r = f.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const zone = zones.find((z) => {
      const zr = z.getBoundingClientRect();
      return cx > zr.left && cx < zr.right && cy > zr.top && cy < zr.bottom;
    });
    if (!zone) return;
    if (zone.dataset.s !== f.dataset.s) {
      zone.classList.remove('nope');
      void zone.offsetWidth;
      zone.classList.add('nope');
      return;
    }
    // 放對了：照片縮小、吸進該季的圓圈裡
    const s = zone.dataset.s, br = box.getBoundingClientRect(), zr = zone.getBoundingClientRect();
    const k = got[s]++, a = (k / Math.max(1, need[s])) * Math.PI * 2 - Math.PI / 2, d = Math.min(zr.width, zr.height) * 0.18;
    const x = zr.left + zr.width / 2 - br.left + Math.cos(a) * d, y = zr.top + zr.height / 2 - br.top + Math.sin(a) * d;
    f.classList.add('placed');
    f.style.translate = '0px 0px';
    f.dataset.t = '0,0';
    f.style.left = ((x / br.width) * 100).toFixed(2) + '%';
    f.style.top = ((y / br.height) * 100).toFixed(2) + '%';
    f.style.rotate = (Math.random() * 30 - 15).toFixed(1) + 'deg';
    refresh(zone);
    if (got[s] >= need[s]) burst(zone, [ZONES.find((z) => z.s === s).g, '✨'], 12);
    if (!opened && ZONES.every((z) => got[z.s] >= need[z.s])) {
      opened = true;
      state.hid = true;
      save();
      setTimeout(() => {
        el.classList.add('all-seasons');
        openSecret().then(() => secretBtn.classList.remove('hidden'));
      }, 900);
    }
  }
}

// ───────── 📷 相簿：「其他」資料夾的照片 ─────────
// 拍立得牆（手機 2 欄、電腦 3～4 欄），照片邊解密邊出現；點一張可以放大，左右滑或點左右兩側換張
// 傳入 text 時（四季浮水印解開後），最上面先放「隱藏的話」的信，下面接照片牆。關閉時 resolve。
const albumURLs = new Map();
function openAlbum({ text = null } = {}) {
  let resolveClosed;
  const closedP = new Promise((r) => { resolveClosed = r; });
  const files = content.photos.other;
  const box = document.createElement('div');
  box.className = 'album';
  box.innerHTML = `
    <header class="album-head">
      <h2>${text ? '💌 隱藏的話' : '📷 這一年的其他片段'}</h2>
      <button class="album-close" type="button" aria-label="關閉">✕</button>
    </header>
    ${text ? '<section class="album-letter"><small class="lbl">🔓 四季都到齊了</small><p></p></section>' : ''}
    ${text && files.length ? '<h3 class="album-sub">📷 還有，這一年的其他片段 <small>往下滑看看</small></h3>' : ''}
    <div class="album-wall"></div>`;
  const letterP = text ? box.querySelector('.album-letter p') : null;
  if (letterP) letterP.textContent = text.split('\n').map((l) => l.trim()).join('\n');
  document.body.append(box);
  // 隱藏的話不自動折行：最長的那一行放不下時，把整段字縮小到剛好放得下
  if (letterP) fitLines(letterP);
  requestAnimationFrame(() => box.classList.add('show'));
  const wall = box.querySelector('.album-wall');
  const items = files.map((f, k) => {
    const fig = document.createElement('figure');
    fig.className = 'polaroid loading';
    fig.style.setProperty('--r', ((k * 37) % 7 - 3) + 'deg');
    fig.innerHTML = '<img alt="">';
    fig.addEventListener('click', () => { if (!fig.classList.contains('loading')) lightbox(k); });
    return fig;
  });
  // 自己分欄（手機 2 欄、平板 3 欄、電腦 4 欄），不用 CSS columns：
  // iOS Safari 的多欄排版裡，有旋轉的元素可能整個畫不出來
  let colCount = 0;
  const layoutWall = () => {
    const c = innerWidth >= 1000 ? 4 : innerWidth >= 700 ? 3 : 2;
    if (c === colCount) return;
    colCount = c;
    const cols = Array.from({ length: c }, () => { const d = document.createElement('div'); d.className = 'album-col'; return d; });
    items.forEach((fig, k) => cols[k % c].append(fig));
    wall.replaceChildren(...cols);
  };
  layoutWall();
  addEventListener('resize', layoutWall);
  const fill = (k, url) => {
    const img = items[k].querySelector('img');
    img.onload = () => items[k].classList.remove('loading');
    img.src = url;
  };
  // 同時解密 4 張，依順序填進去
  let next = 0, closed = false;
  const worker = async () => {
    while (!closed && next < files.length) {
      const k = next++, f = files[k];
      try {
        if (!albumURLs.has(f)) albumURLs.set(f, await decryptToURL(albumKey, 'data/x/' + f, 'image/jpeg'));
        if (!closed) fill(k, albumURLs.get(f));
      } catch { items[k].remove(); }
    }
  };
  for (let w = 0; w < 4; w++) worker();

  const close = () => {
    closed = true;
    box.classList.remove('show');
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', layoutWall);
    setTimeout(() => { box.remove(); resolveClosed(); }, 350);
  };
  box.querySelector('.album-close').addEventListener('click', close);

  // 放大檢視
  let lb = null, cur = 0;
  const ready = () => files.map((f, k) => k).filter((k) => albumURLs.has(files[k]) && items[k].isConnected);
  function lightbox(k) {
    cur = k;
    lb = document.createElement('div');
    lb.className = 'album-lb';
    lb.innerHTML = '<img alt=""><small class="lb-count"></small><button class="album-close" type="button" aria-label="關閉">✕</button>';
    box.append(lb);
    step(0);
    requestAnimationFrame(() => lb.classList.add('show'));
    let sx = null;
    lb.addEventListener('pointerdown', (e) => { sx = e.clientX; });
    lb.addEventListener('pointerup', (e) => {
      if (e.target.closest('.album-close')) return closeLb();
      const dx = sx == null ? 0 : e.clientX - sx;
      sx = null;
      if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
      else if (e.clientX < innerWidth * 0.3) step(-1);
      else if (e.clientX > innerWidth * 0.7) step(1);
      else closeLb();
    });
  }
  function step(d) {
    const list = ready();
    let i = list.indexOf(cur);
    if (i < 0) i = 0;
    i = (i + d + list.length) % list.length;
    cur = list[i];
    lb.querySelector('img').src = albumURLs.get(files[cur]);
    lb.querySelector('.lb-count').textContent = `${i + 1} / ${list.length}`;
  }
  function closeLb() {
    if (!lb) return;
    const l = lb;
    lb = null;
    l.classList.remove('show');
    setTimeout(() => l.remove(), 300);
  }
  function onKey(e) {
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { e.preventDefault(); lb ? closeLb() : close(); }
    else if (lb && e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (lb && e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  }
  addEventListener('keydown', onKey, true);
  return closedP;
}

// 前進按鈕＋前進方向的邊緣光帶；場景加上 .ready 才會出現（返回改由上方進度軸）
function renderNav(i, el) {
  if (NEXT[i]) {
    const right = SCENES[i + 1].pos[0] > SCENES[i].pos[0];
    const goNext = () => { if (canAdvance(i)) { burst(next, ['✨'], 8); go(i + 1); } };
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'nav next';
    next.textContent = NEXT[i];
    next.addEventListener('click', goNext);
    const edge = document.createElement('button');
    edge.type = 'button';
    edge.className = 'edge ' + (right ? 'right' : 'down');
    edge.setAttribute('aria-label', NEXT[i]);
    edge.innerHTML = `<span>${right ? '›' : '⌄'}</span>`;
    edge.addEventListener('click', goNext);
    // 前進按鈕直接接在文字下方（預留位置，出現時版面不會跳動）
    el.querySelector('.scene-inner').append(next);
    el.append(edge);
  }
  if (canAdvance(i)) {
    if (SCENES[i].id === 'night' && state.reached <= i) setTimeout(() => el.classList.add('ready'), 3500);
    else el.classList.add('ready');
  }
}

// ───────── 音樂 ─────────
function playMusic() {
  const a = $('#bgm');
  a.volume = 0.6;
  a.play().then(() => setMute(false)).catch(() => setMute(true));
}
function setMute(muted) {
  $('#muteBtn').textContent = muted ? '🔇' : '♪';
  $('#muteBtn').classList.toggle('off', muted);
}
$('#muteBtn').addEventListener('click', () => {
  const a = $('#bgm');
  if (a.paused) playMusic();
  else { a.pause(); setMute(true); }
});
let resumeOnShow = false;
document.addEventListener('visibilitychange', () => {
  const a = $('#bgm');
  if (!a.src) return;
  if (document.hidden) { resumeOnShow = !a.paused; a.pause(); }
  else if (resumeOnShow) a.play().catch(() => setMute(true));
});

main();
