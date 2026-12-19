// 四季小遊戲。每個遊戲的介面都一樣：
//   game(stage, data, rng, solved, done)
//   stage  : 遊戲區（會填滿標題與文字之間的所有空間）
//   data   : 春／秋／冬 = 句子組 [{ text, photos:[url…] }]；夏 = 照片網址陣列
//   rng    : 可重現的亂數（同一分頁重新整理時版面不變）
//   solved : 是否已過關（直接顯示過關後的樣子）
//   done   : 過關時呼叫

export function shuffle(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function el(tag, cls, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (parent) parent.append(e);
  return e;
}

// 遊戲區本身大小一變就重新排版（不只視窗縮放：字型載入、手機網址列收合、文字出現都會觸發）
function onResize(fn, box) {
  let t, w = box.clientWidth, h = box.clientHeight;
  new ResizeObserver(() => {
    if (box.clientWidth === w && box.clientHeight === h) return;
    w = box.clientWidth; h = box.clientHeight;
    clearTimeout(t); t = setTimeout(fn, 80);
  }).observe(box);
}

// ───────── 文字排版：不讓最後一行只剩一兩個字 ─────────
// balance(el)：一段文字需要折成好幾行時，把行寬縮到「行數不變的最窄寬度」，各行就會差不多長
//              （CSS text-wrap: balance 的 JS 版，舊版 Safari 也有效；置中的文字會維持置中）
// fitLines(el)：只照原文換行（white-space: pre）的段落，最長的一行放不下時把整段字縮小到剛好放得下
const tracked = new Map();
// 依標點把句子切成片語，每個片語是一個 inline-block：只會在標點後面換行，不會把一個詞拆成兩半
//（片語比一整行還長時，max-width: 100% 讓它在片語內折行）
const PHRASE = /[^，、。！？；：…—）」』,.!?;:]+[，、。！？；：…—）」』,.!?;:]*\s*|[，、。！？；：…—）」』,.!?;:]+\s*/g;
function splitPhrases(el) {
  if (el.dataset.phr || el.children.length) return;
  const text = el.textContent;
  el.dataset.phr = '1';
  el.textContent = '';
  text.split('\n').forEach((line, i) => {
    if (i) el.append('\n');
    for (const p of line.match(PHRASE) || []) {
      const s = document.createElement('span');
      s.className = 'phr';
      s.textContent = p;
      el.append(s);
    }
  });
}
export function balance(el) {
  if (!el) return;
  tracked.set(el, 'balance');
  splitPhrases(el);
  el.style.maxWidth = '';
  if (!el.isConnected || !el.textContent.trim() || !el.offsetWidth) return;
  // 量測時暫停過渡動畫（有些元素是 transition: all，max-width 會慢慢變，量到的會是舊值）
  const tr = el.style.transition;
  el.style.transition = 'none';
  // 用 offsetWidth/offsetHeight（不受縮放動畫影響）
  const full = el.offsetWidth;
  const h0 = el.offsetHeight;
  let lo = full * 0.25, hi = full;
  for (let i = 0; i < 14 && hi - lo > 1; i++) {
    const mid = (lo + hi) / 2;
    el.style.maxWidth = mid + 'px';
    if (el.offsetHeight > h0) lo = mid; else hi = mid;
  }
  el.style.maxWidth = Math.ceil(hi) + 1 + 'px';
  void el.offsetHeight;
  el.style.transition = tr;
  if (getComputedStyle(el).textAlign === 'center') { el.style.marginLeft = 'auto'; el.style.marginRight = 'auto'; }
}
export function fitLines(el, min = 11) {
  if (!el) return;
  tracked.set(el, 'fit');
  const tr = el.style.transition;
  el.style.transition = 'none';
  el.style.fontSize = '';
  if (el.isConnected && el.clientWidth) {
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 1 && size > min) {
      size -= 0.5;
      el.style.fontSize = size + 'px';
    }
  }
  void el.offsetHeight;
  el.style.transition = tr;
}
// 視窗大小改變、字型載入完成時重新排一次（不在畫面上的元素自動移除）
function relayoutText() {
  for (const [el, kind] of tracked) {
    if (!el.isConnected) { tracked.delete(el); continue; }
    kind === 'fit' ? fitLines(el) : balance(el);
  }
}
let relayoutTimer;
addEventListener('resize', () => { clearTimeout(relayoutTimer); relayoutTimer = setTimeout(relayoutText, 120); });
document.fonts?.ready.then(relayoutText);
// 網路字型（霞鶩文楷）可能在 ready 之後才開始下載，下載完字變寬，要再排一次
document.fonts?.addEventListener?.('loadingdone', relayoutText);

// 在某個元素中心噴出小圖示
export function burst(target, chars, n = 12) {
  const r = target.getBoundingClientRect();
  for (let k = 0; k < n; k++) {
    const s = el('span', 'burst', document.body);
    s.textContent = chars[k % chars.length];
    s.style.left = r.left + r.width / 2 + 'px';
    s.style.top = r.top + r.height / 2 + 'px';
    const a = Math.random() * Math.PI * 2, d = 50 + Math.random() * 110;
    s.style.setProperty('--dx', Math.cos(a) * d + 'px');
    s.style.setProperty('--dy', Math.sin(a) * d + 'px');
    s.style.setProperty('--r2', (Math.random() * 360 - 180) + 'deg');
    s.addEventListener('animationend', () => s.remove());
  }
}

// 讀出照片的長寬比（寬 / 高）
const ratioOf = (u) => new Promise((r) => {
  const i = new Image();
  i.onload = () => r(i.naturalWidth && i.naturalHeight ? i.naturalWidth / i.naturalHeight : 4 / 3);
  i.onerror = () => r(4 / 3);
  i.src = u;
});
function permutations(a) {
  if (a.length <= 1) return [a];
  return a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
}
// 依照片原本的比例排版、完全不裁切：試過所有「順序 × 分行」組合，挑在限定寬高內照片顯示面積最大的
function collage(items, W, maxH, gap = 4) {
  let best = null;
  for (const order of permutations(items)) {
    const n = order.length;
    for (let mask = 0; mask < 1 << (n - 1); mask++) {
      const rows = [[order[0]]];
      for (let k = 1; k < n; k++) (mask & (1 << (k - 1)) ? rows.push([order[k]]) : rows[rows.length - 1].push(order[k]));
      // 每一行剛好撐滿寬度時的高度
      const hs = rows.map((r) => (W - gap * (r.length - 1)) / r.reduce((t, x) => t + x.a, 0));
      const total = hs.reduce((t, h) => t + h, 0) + gap * (rows.length - 1);
      const sc = Math.min(1, maxH / total);
      const area = rows.reduce((t, r, ri) => t + r.reduce((u, x) => u + x.a * (hs[ri] * sc) ** 2, 0), 0);
      // 面積差不多時，偏好行數少、而且不要只有細細一條的排法
      const score = area * (1 - 0.04 * rows.length) * Math.min(1, Math.min(...hs) * sc / 70);
      if (!best || score > best.score) best = { score, rows: rows.map((r, ri) => ({ h: hs[ri] * sc, items: r })) };
    }
  }
  return best.rows;
}

// 回憶卡：同一組的多張照片（依原比例拼貼，不裁切）＋一句話。點一下關閉後 resolve。
let cardQueue = Promise.resolve();
export function showCard({ photos = [], text, label, theme }) {
  cardQueue = cardQueue.then(async () => {
    const pics = photos.slice(0, 4);
    const ratios = await Promise.all(pics.map(ratioOf));
    return new Promise((resolve) => {
      const pop = el('div', `pair-pop t-${theme}`, document.body);
      pop.innerHTML = `<div class="pop-card"><div class="pop-imgs"></div>
        <small class="pop-count"></small><p class="pop-text"></p><small class="pop-tap">點一下繼續 ›</small></div>`;
      const card = pop.querySelector('.pop-card'), box = pop.querySelector('.pop-imgs');
      if (pics.length) {
        // 卡片寬度：照片偏橫就給寬一點；照片區最高佔畫面 58%，留空間給文字
        const wide = ratios.some((a) => a > 1.1);
        const cw = Math.min(innerWidth * 0.92, wide ? 560 : 420);
        card.style.width = cw + 'px';
        const W = cw - 24, maxH = innerHeight * 0.58;
        for (const row of collage(pics.map((u, k) => ({ u, a: ratios[k] })), W, maxH)) {
          const r = el('div', 'pop-row', box);
          for (const it of row.items) {
            const img = el('img', '', r);
            img.src = it.u;
            img.alt = '';
            img.style.height = Math.floor(row.h) + 'px';
            img.style.width = Math.floor(row.h * it.a) + 'px';
          }
        }
      } else box.remove();
      pop.querySelector('.pop-count').textContent = label;
      pop.querySelector('.pop-text').textContent = text || '';
      if (!text) pop.querySelector('.pop-text').remove();
      else balance(pop.querySelector('.pop-text'));
      // 螢幕很矮（手機橫向）時整張卡可能比畫面高：照片等比例縮小到放得下，文字不動
      const room = innerHeight - 32;
      const over = card.offsetHeight - room;
      const imgs = [...box.querySelectorAll('img')];
      if (over > 0 && imgs.length && box.isConnected) {
        const imgH = box.offsetHeight;
        const k = Math.max(0.25, (imgH - over) / imgH);
        for (const im of imgs) {
          im.style.height = Math.floor(parseFloat(im.style.height) * k) + 'px';
          im.style.width = Math.floor(parseFloat(im.style.width) * k) + 'px';
        }
      }
      requestAnimationFrame(() => requestAnimationFrame(() => pop.classList.add('show')));
      pop.addEventListener('click', () => {
        pop.classList.remove('show');
        setTimeout(() => { pop.remove(); resolve(); }, 350);
      }, { once: true });
    });
  });
  return cardQueue;
}

// 已解開的照片：點一下可以再看一次回憶卡
function revisit(target, g, label, theme) {
  target.classList.add('revisit');
  target.addEventListener('click', () => showCard({ photos: g.photos, text: g.text, label, theme }));
}

// 將照片置中裁成正方形，給拼圖用
function squareCrop(url, max = 900) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = c.height = Math.min(max, s);
      c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, c.width, c.height);
      c.toBlob((b) => resolve(b ? URL.createObjectURL(b) : url), 'image/jpeg', 0.9);
    };
    img.onerror = () => resolve(url);
    img.src = url;
  });
}

// ───────────────── 🌸 春：翻牌配對 ─────────────────
export function memory(stage, groups, rng, solved, done) {
  const n = groups.length;
  const deck = shuffle([...Array(n).keys(), ...Array(n).keys()], rng);
  stage.classList.add('center');
  const grid = el('div', 'memory', stage);
  let open = [], matched = 0, lock = false;
  // 句子依配對成功的先後，照 1、2、3… 的順序出現（不綁定照片）
  const textOf = groups.map((g) => g.text);

  // 依遊戲區大小選出讓卡片最大的欄數
  function fit() {
    const W = stage.clientWidth - 4, H = stage.clientHeight - 6, gap = 8, total = deck.length;
    let best = { w: 0, cols: 4 };
    for (let cols = 2; cols <= total; cols++) {
      const rows = Math.ceil(total / cols);
      const w = Math.min((W - gap * (cols - 1)) / cols, ((H - gap * (rows - 1)) / rows) * 0.75, 170);
      if (w > best.w) best = { w, cols };
    }
    grid.style.gridTemplateColumns = `repeat(${best.cols}, ${Math.floor(best.w)}px)`;
  }
  fit();
  onResize(fit, stage);

  for (const gi of deck) {
    const c = el('button', 'card', grid);
    c.type = 'button';
    c.setAttribute('aria-label', '卡片');
    c.innerHTML = '<div class="inner"><div class="face back"></div><div class="face front"></div></div>';
    c.querySelector('.front').style.backgroundImage = `url("${groups[gi].photos[0]}")`;
    c.dataset.g = gi;
    if (solved) { c.classList.add('flipped', 'matched', 'revisit'); }
    c.addEventListener('click', () => {
      if (c.classList.contains('revisit')) {
        if (!lock) showCard({ photos: groups[gi].photos, text: textOf[gi], label: '🌸 再看一次', theme: 'spring' });
        return;
      }
      if (lock || c.classList.contains('flipped')) return;
      c.classList.add('flipped');
      open.push(c);
      if (open.length < 2) return;
      const [a, b] = open;
      open = [];
      if (a.dataset.g === b.dataset.g) {
        a.classList.add('matched');
        b.classList.add('matched');
        burst(b, ['🌸', '💮', '🌷'], 8);
        const k = ++matched, g = groups[+a.dataset.g];
        const text = textOf[+a.dataset.g] = groups[k - 1].text;
        lock = true;
        setTimeout(() => {
          showCard({ photos: g.photos, text, label: `🌸 ${k} / ${n}`, theme: 'spring' }).then(() => {
            a.classList.add('revisit');
            b.classList.add('revisit');
            lock = false;
            if (k === n) done();
          });
        }, 550);
      } else {
        lock = true;
        setTimeout(() => { a.classList.remove('flipped'); b.classList.remove('flipped'); lock = false; }, 850);
      }
    });
  }
}

// ───────────────── ☀️ 夏：散落的拼圖，拖回框裡 ─────────────────
export async function puzzle(stage, photos, rng, solved, done) {
  const src = await squareCrop(photos[0]);
  stage.classList.add('pz');
  const board = el('div', 'pz-board', stage);
  board.style.setProperty('--img', `url("${src}")`);
  const pieces = [...Array(9).keys()].map((i) => {
    const e = el('div', 'pz-piece', stage);
    e.style.backgroundImage = `url("${src}")`;
    e.style.backgroundPosition = `${(i % 3) * 50}% ${Math.floor(i / 3) * 50}%`;
    return { i, el: e, placed: solved, fx: rng(), fy: rng(), rot: Math.round((rng() - 0.5) * 30) };
  });
  const order = shuffle(pieces, rng);
  let L, z = 10, sel = null, finished = solved;
  const shine = el('div', 'pz-shine', stage);
  // 拼完後，夏天資料夾裡的其他照片會像被浪打上岸一樣滑進來（最多 6 張），點一下可以放大
  const shore = photos.slice(1, 7).map((url, k) => {
    const f = el('div', 'pz-shore', stage);
    const img = el('img', '', f);
    img.src = url;
    img.alt = '';
    img.draggable = false;
    f.style.transitionDelay = (0.15 + k * 0.18).toFixed(2) + 's';
    revisit(f, { photos: [url], text: '' }, '☀️ 夏天的風景', 'summer');
    return { f, fx: rng(), fy: rng(), rot: Math.round((rng() - 0.5) * 24) };
  });

  function slotXY(i) { return [L.bx + (i % 3) * L.ps, L.by + Math.floor(i / 3) * L.ps]; }
  function put(p, x, y, rot) {
    p.el.style.left = x + 'px';
    p.el.style.top = y + 'px';
    p.el.style.rotate = rot + 'deg';
  }
  const inner = stage.parentElement;
  function layout() {
    // 手機直式：過關後的句子放在拼圖正下方（原本碎片區），不佔用遊戲區下方的空間
    const tall = innerWidth < innerHeight;
    inner.classList.toggle('pz-portrait', tall);
    const W = stage.clientWidth, H = stage.clientHeight;
    const landscape = !tall && W > H * 1.15;
    let B, bx, by, regions;
    if (landscape) {
      // 電腦：拼圖框置中，碎片散在左右兩側
      B = Math.min(H * 0.94, W * 0.44);
      bx = (W - B) / 2; by = (H - B) / 2;
      const sw = (W - B) / 2 - 12;
      regions = [{ x: 0, y: 0, w: sw, h: H }, { x: W - sw, y: 0, w: sw, h: H }];
    } else {
      // 手機：上面拼圖框，下面碎片區
      B = Math.min(W * 0.9, H * 0.54);
      bx = (W - B) / 2; by = 0;
      regions = [{ x: 0, y: B + 14, w: W, h: H - B - 14 }];
    }
    const ps = B / 3;
    L = { B, bx, by, ps };
    inner.style.setProperty('--pz-snip-top', stage.offsetTop + by + B + 18 + 'px');
    Object.assign(shine.style, { left: bx + 'px', top: by + 'px', width: B + 'px', height: B + 'px' });
    layoutShore(W, H, B, bx, by, landscape, tall);
    Object.assign(board.style, { left: bx + 'px', top: by + 'px', width: B + 'px', height: B + 'px' });
    order.forEach((p, k) => {
      p.el.style.width = p.el.style.height = ps + 'px';
      if (p.placed) { put(p, ...slotXY(p.i), 0); return; }
      const r = regions[k % regions.length];
      const x = r.x + (r.w > ps ? p.fx * (r.w - ps) : (r.w - ps) / 2);
      const y = r.y + (r.h > ps ? p.fy * (r.h - ps) : (r.h - ps) / 2);
      p.home = [x, y];
      put(p, x, y, p.rot);
    });
  }
  function layoutShore(W, H, B, bx, by, landscape, tall) {
    const m = shore.length;
    if (!m) return;
    const set = (o, x, y, sz) => Object.assign(o.f.style, { left: x + 'px', top: y + 'px', width: sz + 'px', rotate: o.rot + 'deg' });
    if (landscape) {
      // 電腦：散在拼圖框左右兩側（原本放碎片的地方）
      const sw = (W - B) / 2 - 16;
      const sz = Math.max(60, Math.min(sw * 0.62, H / Math.ceil(m / 2) * 0.8, 170));
      shore.forEach((o, k) => {
        const left = k % 2 === 0, row = Math.floor(k / 2), rowsN = Math.ceil(m / 2);
        const cx = (left ? sw / 2 : W - sw / 2) + (o.fx - 0.5) * sw * 0.3;
        const cy = ((row + 0.5) / rowsN) * H + (o.fy - 0.5) * 20;
        set(o, cx - sz / 2, cy - sz * 0.6, sz);
      });
    } else {
      // 手機：排在拼圖下方，句子的再下面一排（像沙灘上的拍立得）
      const snip = inner.querySelector('.snippet');
      const top = tall && snip ? by + B + 18 + snip.offsetHeight + 12 : by + B + 14;
      const room = H - top;
      const sz = Math.max(44, Math.min(room * 0.8, (W - 20) / (m + 0.3), 120));
      const span = Math.min(W - 20, m * sz * 1.05);
      shore.forEach((o, k) => {
        const cx = (W - span) / 2 + (k + 0.5) * (span / m);
        const cy = top + Math.max(sz * 0.6, room / 2) + (o.fy - 0.5) * 10;
        set(o, cx - sz / 2, cy - sz * 0.6, sz);
      });
    }
  }
  function celebrate() {
    shine.classList.add('go');
    stage.closest('.scene')?.querySelector('.sea')?.classList.add('surge');
    shore.forEach((o) => o.f.classList.add('in'));
  }
  function place(p) {
    p.placed = true;
    p.el.classList.add('placed');
    p.el.classList.remove('sel');
    put(p, ...slotXY(p.i), 0);
    if (pieces.every((q) => q.placed) && !finished) {
      finished = true;
      setTimeout(() => {
        board.classList.add('solved');
        burst(board, ['✨', '☀️', '🌊'], 14);
        celebrate();
      }, 350);
      setTimeout(done, 1100);
    }
  }
  function miss(p) {
    put(p, ...p.home, p.rot);
    board.classList.remove('shake');
    void board.offsetWidth;
    board.classList.add('shake');
  }
  const slotAt = (x, y) => {
    const c = Math.floor((x - L.bx) / L.ps), r = Math.floor((y - L.by) / L.ps);
    return c >= 0 && c < 3 && r >= 0 && r < 3 ? r * 3 + c : -1;
  };

  stage.addEventListener('pointerdown', (e) => {
    const pe = e.target.closest('.pz-piece');
    if (!pe || finished) return;
    const p = pieces.find((q) => q.el === pe);
    if (p.placed) return;
    e.preventDefault();
    pe.setPointerCapture(e.pointerId);
    pe.classList.add('drag');
    pe.style.zIndex = ++z;
    const sx = e.clientX, sy = e.clientY, ox = parseFloat(pe.style.left), oy = parseFloat(pe.style.top);
    let moved = false;
    const move = (ev) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
      pe.style.left = ox + dx + 'px';
      pe.style.top = oy + dy + 'px';
    };
    const up = () => {
      pe.classList.remove('drag');
      pe.removeEventListener('pointermove', move);
      pe.removeEventListener('pointerup', up);
      pe.removeEventListener('pointercancel', up);
      if (!moved) {
        // 點一下＝選取，再點框裡的格子放入
        put(p, ...p.home, p.rot);
        if (sel) sel.el.classList.remove('sel');
        sel = sel === p ? null : p;
        if (sel) pe.classList.add('sel');
        return;
      }
      const slot = slotAt(parseFloat(pe.style.left) + L.ps / 2, parseFloat(pe.style.top) + L.ps / 2);
      if (slot === p.i) place(p);
      else if (slot >= 0) miss(p);
      else { p.home = [parseFloat(pe.style.left), parseFloat(pe.style.top)]; }
    };
    pe.addEventListener('pointermove', move);
    pe.addEventListener('pointerup', up);
    pe.addEventListener('pointercancel', up);
  });
  board.addEventListener('click', (e) => {
    if (finished && board.classList.contains('solved')) {
      showCard({ photos: [photos[0]], text: '', label: '☀️ 夏天的風景', theme: 'summer' });
      return;
    }
    if (!sel || finished) return;
    const r = stage.getBoundingClientRect();
    const slot = slotAt(e.clientX - r.left, e.clientY - r.top);
    const p = sel;
    sel = null;
    p.el.classList.remove('sel');
    if (slot === p.i) place(p); else miss(p);
  });

  layout();
  onResize(layout, stage);
  if (solved) {
    board.classList.add('solved');
    shore.forEach((o) => { o.f.style.transitionDelay = '0s'; o.f.classList.add('in'); });
  }
  // 句子出現後高度才確定，手機版再排一次岸邊照片的位置
  inner.querySelector('.snippet')?.addEventListener('transitionend', () => layout(), { once: true });
}

// ───────────────── 🍂 秋：落葉底下藏著好幾張照片（位置不規則散落） ─────────────────
export function leaves(stage, groups, rng, solved, done) {
  const n = groups.length;
  stage.classList.add('lv');

  // 照片大小依遊戲區調整
  function fit() {
    const W = stage.clientWidth, H = stage.clientHeight;
    const per = n <= 2 ? 0.5 : n <= 4 ? 0.4 : 0.33;
    stage.style.setProperty('--ph', Math.round(Math.min(W * per, H * per, 260)) + 'px');
    return [W, H];
  }
  const [W, H] = fit();
  const ph = parseFloat(stage.style.getPropertyValue('--ph'));

  // 不規則散落：每張照片從幾十個隨機候選點中，挑離其他照片最遠的那個（不會貼在一起，也不會固定在四個角）
  const mx = Math.min(0.45, (ph * 0.56) / W), my = Math.min(0.45, (ph * 0.64) / H);
  const spots = [];
  for (let k = 0; k < n; k++) {
    let best = null, bd = -1;
    for (let t = 0; t < 40; t++) {
      const x = mx + rng() * (1 - 2 * mx), y = my + rng() * (1 - 2 * my);
      const d = spots.length ? Math.min(...spots.map(([px, py]) => Math.hypot((x - px) * W, (y - py) * H))) : 1;
      if (d > bd) { bd = d; best = [x, y]; }
    }
    spots.push(best);
  }

  // 句子有順序：照片位置先擺好，但「是哪一組」等那張照片上的落葉「全部掃完」才決定——
  // 第 1 張掃完的就是第 1 句。掃完之前遮罩維持不變、照片不露出，同時掃好幾張也不會看到照片切換。
  let assigned = 0;
  const setGroup = (p, k) => {
    p.k = k;
    p.g = groups[k];
    p.img.src = p.g.photos[0];
    p.f.classList.add('has-photo');
  };
  const photos = groups.map((_, k) => {
    const [x, y] = spots[k];
    const f = el('div', 'lv-photo', stage);
    f.style.left = x * 100 + '%';
    f.style.top = y * 100 + '%';
    f.style.rotate = Math.round((rng() - 0.5) * 24) + 'deg';
    const img = el('img', '', f);
    img.alt = '';
    img.draggable = false;
    const veil = solved ? null : el('div', 'veil', f);
    const p = { x, y, k: null, g: null, f, img, veil, rem: 0, total: 0, found: solved };
    if (solved) { setGroup(p, k); revisit(f, p.g, '🍂 再看一次', 'autumn'); }
    return p;
  });
  const finalize = (p) => {
    setGroup(p, assigned++);
    p.found = true;
    p.veil.style.opacity = '0';
    return p.g;
  };
  onResize(fit, stage);
  if (solved) return;

  // 鋪滿整個遊戲區的落葉；中心點落在某張照片上的落葉，就屬於那張照片
  const cell = ph * 0.36;
  const cols = Math.max(4, Math.round(W / cell)), rows = Math.max(4, Math.round(H / cell));
  const layer = el('div', 'leaf-layer', stage);
  const pts = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) pts.push([(c + 0.5) / cols, (r + 0.5) / rows]);
  for (const p of photos) for (let k = 0; k < 4; k++) pts.push([p.x + (rng() - 0.5) * (ph / W) * 0.7, p.y + (rng() - 0.5) * (ph / H) * 0.7]);
  const hw = (ph / W) * 0.62, hh = (ph / H) * 0.62;
  for (const [px, py] of pts) {
    const x = px + (rng() - 0.5) * (0.6 / cols), y = py + (rng() - 0.5) * (0.6 / rows);
    const L = el('span', 'leaf', layer);
    L.textContent = rng() < 0.55 ? '🍁' : '🍂';
    L.style.left = x * 100 + '%';
    L.style.top = y * 100 + '%';
    L.style.fontSize = `calc(var(--ph) * ${(0.34 + rng() * 0.14).toFixed(3)})`;
    L.style.rotate = Math.round(rng() * 360) + 'deg';
    const owner = photos.findIndex((p) => Math.abs(x - p.x) < hw && Math.abs(y - p.y) < hh);
    L.dataset.o = owner;
    if (owner >= 0) { photos[owner].rem++; photos[owner].total++; }
  }

  let found = 0;
  function drop(L) {
    if (L.dataset.f) return;
    L.dataset.f = '1';
    L.style.setProperty('--dx', Math.round((Math.random() - 0.5) * 140) + 'px');
    L.style.setProperty('--r2', Math.round(Math.random() * 400 - 200) + 'deg');
    L.classList.add('fall');
    L.addEventListener('animationend', () => L.remove());
    const o = +L.dataset.o;
    if (o < 0) return;
    const p = photos[o];
    p.rem--;
    if (p.rem === 0 && !p.found) {
      const g = finalize(p);
      // 把這張照片上剩下的（邊緣）落葉一起吹走
      for (const other of layer.querySelectorAll(`.leaf[data-o="${o}"]:not(.fall)`)) drop(other);
      burst(p.veil.parentElement, ['🍁', '🍂', '✨'], 8);
      const k = ++found;
      setTimeout(() => {
        showCard({ photos: g.photos, text: g.text, label: `🍂 ${k} / ${n}`, theme: 'autumn' }).then(() => {
          revisit(p.f, g, '🍂 再看一次', 'autumn');
          if (k === n) done();
        });
      }, 450);
    }
  }
  let down = false;
  const hit = (e) => {
    const t = document.elementFromPoint(e.clientX, e.clientY);
    if (t && t.classList.contains('leaf')) drop(t);
  };
  // 監聽整個遊戲區（落葉層本身不擋點擊，掃開後底下的照片才點得到）
  stage.addEventListener('pointerdown', (e) => { down = true; hit(e); });
  stage.addEventListener('pointermove', (e) => { if (down) hit(e); });
  addEventListener('pointerup', () => { down = false; });
  addEventListener('pointercancel', () => { down = false; });
}

// ───────────────── ❄️ 冬：幾扇起霧的窗戶（數量＝句數），每扇的霧氣後面藏一張照片 ─────────────────
function paintFog(cv, rng) {
  const ctx = cv.getContext('2d');
  const d = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.max(80, cv.clientWidth), H = Math.max(80, cv.clientHeight);
  cv.width = W * d;
  cv.height = H * d;
  ctx.scale(d, d);
  ctx.fillStyle = 'rgba(229,238,247,.96)';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 14; i++) {
    const x = rng() * W, y = rng() * H, r = 15 + rng() * 60;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(165,188,215,${(0.2 + rng() * 0.3).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(rng() * W, rng() * H, 0.8 + rng() * 2.4, 0, 6.283);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineCap = ctx.lineJoin = 'round';
  // 像有人用手指在霧上畫了一顆小愛心，從線條縫隙隱約看得到後面的照片
  const hs = Math.min(W, H) * 0.16, hx = W * (0.3 + rng() * 0.4), hy = H * (0.3 + rng() * 0.3);
  ctx.lineWidth = Math.max(2, hs * 0.14);
  ctx.beginPath();
  ctx.moveTo(hx, hy + hs * 0.9);
  ctx.bezierCurveTo(hx - hs * 1.3, hy + hs * 0.1, hx - hs * 0.6, hy - hs * 0.8, hx, hy - hs * 0.15);
  ctx.bezierCurveTo(hx + hs * 0.6, hy - hs * 0.8, hx + hs * 1.3, hy + hs * 0.1, hx, hy + hs * 0.9);
  ctx.stroke();
  ctx.lineWidth = Math.max(22, Math.min(W, H) * 0.26);
  return { ctx, W, H };
}

const PETS = ['🪴', '🐈', '🧸', '🕯️', '🎄', '🌵'];
export function fog(stage, groups, rng, solved, done) {
  const n = groups.length;
  stage.classList.add('center');
  // 一棟大樓：直式螢幕 3×4、橫式 5×3 扇窗，其中隨機 n 扇起了霧，霧後面藏著照片
  const tall = stage.clientWidth < stage.clientHeight * 1.1;
  const cols = tall ? 3 : 5, rows = tall ? 4 : 3, total = cols * rows;
  const bld = el('div', 'building', stage);
  el('div', 'roof', bld);
  const facade = el('div', 'facade', bld);
  el('div', 'door', bld);

  const GAP = 12, PAD = 16, ROOF = 26, DOOR = 0;
  function fit() {
    const W = stage.clientWidth, H = stage.clientHeight;
    const wh = Math.min(
      (H - ROOF - DOOR - PAD * 2 - GAP * (rows - 1)) / rows,
      (W - 24 - PAD * 2 - GAP * (cols - 1)) / cols / 0.8,
      200,
    );
    const ww = wh * 0.8;
    facade.style.gridTemplateColumns = `repeat(${cols}, ${Math.floor(ww)}px)`;
    facade.style.gridAutoRows = Math.floor(wh) + 'px';
  }
  fit();
  onResize(fit, stage);

  // 起霧的窗戶盡量不相鄰：隨機試很多種排法，挑「相鄰程度」最低的（上下左右相鄰扣 3 分、斜角相鄰扣 1 分）
  const penalty = (arr) => {
    let p = 0;
    for (let a = 0; a < arr.length; a++) for (let b = a + 1; b < arr.length; b++) {
      const dr = Math.abs(Math.floor(arr[a] / cols) - Math.floor(arr[b] / cols)), dc = Math.abs((arr[a] % cols) - (arr[b] % cols));
      if (dr + dc === 1) p += 3;
      else if (dr === 1 && dc === 1) p += 1;
    }
    return p;
  };
  let slots = null, bestP = Infinity;
  for (let t = 0; t < 3000 && bestP > 0; t++) {
    const cand = shuffle([...Array(total).keys()], rng).slice(0, n);
    const p = penalty(cand);
    if (p < bestP) { bestP = p; slots = cand; }
  }
  const panes = [];
  let cleared = 0;
  for (let w = 0; w < total; w++) {
    const k = slots.indexOf(w);
    if (k < 0) {
      // 一般的窗戶：亮燈、暗的、有窗簾，偶爾窗台上有小東西
      const r = rng();
      const d = el('div', 'win deco ' + (r < 0.4 ? 'lit' : r < 0.7 ? 'dark' : 'curtain'), facade);
      if (rng() < 0.3) el('span', 'pet', d).textContent = PETS[Math.floor(rng() * PETS.length)];
      continue;
    }
    panes[k] = el('div', 'win pane target', facade);
  }

  // 句子有順序：窗戶後面是哪一組（句子＋照片），等那扇窗「擦完」才決定——第 1 扇擦完的就是第 1 句。
  // 擦的過程中霧後面只有窗內燈光，擦完霧散開時照片才出現，同時擦好幾扇也不會看到照片切換。
  const states = [];
  let assigned = 0;
  const setGroup = (st, k) => {
    st.k = k;
    st.img.src = groups[k].photos[0];
    st.pane.classList.add('has-photo');
  };
  panes.forEach((pane, i) => {
    const img = el('img', '', pane);
    img.alt = '';
    img.draggable = false;
    const st = { pane, img, k: null, gone: false };
    states.push(st);
    if (solved) {
      setGroup(st, i);
      pane.classList.add('cleared');
      revisit(pane, groups[i], '❄️ 再看一次', 'winter');
      return;
    }
    const cv = el('canvas', 'fog', pane);
    const { ctx, W, H } = paintFog(cv, rng);
    let last = null, moves = 0, gone = false;
    const finalize = () => {
      setGroup(st, assigned++);
      st.gone = true;
      return groups[st.k];
    };
    const pos = (e) => {
      const r = cv.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
    };
    function check() {
      if (gone) return;
      const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let c = 0, t = 0;
      for (let i = 3; i < data.length; i += 4 * 19) { t++; if (data[i] < 60) c++; }
      if (c / t < 0.6) return;
      gone = true;
      cv.classList.add('gone');
      pane.classList.add('cleared');
      burst(pane, ['❄️', '✨', '❅'], 8);
      const g = finalize();
      const idx = ++cleared;
      setTimeout(() => {
        showCard({ photos: g.photos, text: g.text, label: `❄️ ${idx} / ${n}`, theme: 'winter' }).then(() => {
          revisit(pane, g, '❄️ 再看一次', 'winter');
          if (idx === n) done();
        });
      }, 700);
    }
    function stroke(p) {
      ctx.beginPath();
      ctx.moveTo(...(last || p));
      ctx.lineTo(...p);
      ctx.stroke();
      last = p;
      if (++moves % 6 === 0) check();
    }
    cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); last = null; stroke(pos(e)); });
    cv.addEventListener('pointermove', (e) => { if (last) stroke(pos(e)); });
    const end = () => { if (last) check(); last = null; };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
  });
}
