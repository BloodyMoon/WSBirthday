#!/usr/bin/env node
// 把 private/ 裡的內容加密後輸出到 data/（只有 data/ 會上傳到 GitHub）
// 用法：node build.js
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = __dirname;
const PRIV = path.join(ROOT, 'private');
const SRC_PHOTOS = path.join(PRIV, 'photos');
const BUILT_PHOTOS = path.join(PRIV, '.build', 'photos');
// 場景背景：private/背景/夕陽.jpg（檔名決定用在哪一站，目前支援「夕陽」）
const SRC_BG = path.join(PRIV, '背景');
const BUILT_BG = path.join(PRIV, '.build', '背景');
const BG_NAMES = { '夕陽': 'sunset' };
// 暗部提亮清單：private/提亮.txt，一行一張（photos/ 底下的路徑），後面可加強度 0.1～1（預設 0.6）
const BRIGHTEN_LIST = path.join(PRIV, '提亮.txt');
const BUILT_BRIGHT = path.join(PRIV, '.build', '提亮');
function readBrightenList() {
  const m = new Map();
  if (!fs.existsSync(BRIGHTEN_LIST)) return m;
  for (const raw of fs.readFileSync(BRIGHTEN_LIST, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const mm = line.match(/^(.*?)(?:\s+(\d*\.?\d+))?$/);
    const key = mm[1].trim().replace(/\\/g, '/').replace(/^photos\//, '').toLowerCase();
    m.set(key, mm[2] ? Math.min(1, Math.max(0.1, parseFloat(mm[2]))) : 0.6);
  }
  return m;
}
const OUT = path.join(ROOT, 'data');
const ITER = 200000;
const SEASON_DIRS = { '春': 'spring', '夏': 'summer', '秋': 'autumn', '冬': 'winter' };
// HEIC/HEIF/DNG 由 tools/resize.ps1 透過 Windows 內建的影像解碼器轉成 JPG（需要電腦上有 HEIC 解碼器）
const IMG_EXT = ['.jpg', '.jpeg', '.png', '.bmp', '.gif', '.heic', '.heif', '.dng'];
const MUSIC = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };

const warnings = [];
function fail(msg) { console.error('\n✖ ' + msg + '\n'); process.exit(1); }

// 必須與 js/crypto.js 的 normalize 完全一致
const normalize = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
// 必須與 js/crypto.js 的 NUM_TOKEN 完全一致：數字落在範圍內時，用這把鑰匙解鎖（使用者打不出 \u0000，不會和文字答案撞到）
const NUM_TOKEN = '\u0000num-range';

// 解析「數字範圍」：80 以上／80～120／80-120／120 以下／80
function parseRange(s) {
  const t = String(s).normalize('NFKC').replace(/\s+/g, '').replace(/分/g, '');
  let m;
  if ((m = t.match(/^(\d+(?:\.\d+)?)(?:以上|\+)$/))) return { min: +m[1], max: null };
  if ((m = t.match(/^(\d+(?:\.\d+)?)以下$/))) return { min: null, max: +m[1] };
  if ((m = t.match(/^(\d+(?:\.\d+)?)[~～\-－至到](\d+(?:\.\d+)?)$/))) {
    const a = +m[1], b = +m[2];
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  if ((m = t.match(/^(\d+(?:\.\d+)?)$/))) return { min: +m[1], max: +m[1] };
  fail(`「數字範圍」看不懂：「${s}」。請寫成像這樣：80 以上、80～120、120 以下`);
}

// ───────── 解析 content.md ─────────
function parseMd(md) {
  md = md.replace(/^﻿/, '').replace(/<!--[\s\S]*?-->/g, '');
  const sec = {};
  let h2 = null, h3 = null;
  for (const line of md.split(/\r?\n/)) {
    let m;
    if ((m = line.match(/^##\s+(.+?)\s*$/)) && !line.startsWith('###')) { h2 = m[1]; h3 = null; continue; }
    if ((m = line.match(/^###\s+(.+?)\s*$/))) { h3 = m[1]; continue; }
    if (/^#\s/.test(line) || /^\s*>/.test(line) || !h2) continue;
    const k = h3 ? `${h2}/${h3}` : h2;
    (sec[k] = sec[k] || []).push(line);
  }
  const text = (k) => {
    if (!sec[k]) fail(`content.md 找不到「${k.replace('/', ' → ')}」這個標題，請不要更改標題文字`);
    const t = sec[k].join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!t) fail(`content.md 的「${k.replace('/', ' → ')}」是空的`);
    return t;
  };
  // 選填：標題不存在或內容是空的就回傳 null
  const optText = (k) => (sec[k] ? sec[k].join('\n').replace(/\n{3,}/g, '\n\n').trim() || null : null);
  const toList = (t) => t.split('\n').map((l) => l.match(/^\s*[-*]\s+(.*)$/)).filter(Boolean).map((m) => m[1].trim()).filter(Boolean);
  const list = (k) => toList(text(k));
  const optList = (k) => { const t = optText(k); return t ? toList(t) : []; };

  const basic = {};
  for (const item of list('基本設定')) {
    const m = item.match(/^(.+?)[:：]\s*(.*)$/);
    if (m) basic[m[1].trim()] = m[2].trim();
  }
  for (const k of ['對方稱呼', '署名', '解鎖時間', '預覽暗號']) if (!basic[k]) fail(`content.md「基本設定」缺少「${k}」`);

  const tm = basic['解鎖時間'].match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})$/);
  if (!tm) fail('解鎖時間格式要像這樣：2026-12-20 00:00');
  const p2 = (n) => String(n).padStart(2, '0');
  const unlockAt = `${tm[1]}-${p2(tm[2])}-${p2(tm[3])}T${p2(tm[4])}:${tm[5]}:00+08:00`;

  const rangeText = optText('密碼鎖/數字範圍');
  const num = rangeText ? parseRange(rangeText.split('\n')[0]) : null;
  const answers = optList('密碼鎖/可接受的答案');
  if (!num && !answers.length) fail('密碼鎖至少要設定「數字範圍」或一個「可接受的答案」（每行以「- 」開頭）');

  // 春／秋／冬的「句子組」：第 N 句 ↔ photos/季節/N/ 資料夾
  const groupLines = (k, min, max) => {
    const l = list(k);
    if (l.length < min || l.length > max) {
      fail(`「${k}」需要 ${min === max ? min : `${min}～${max}`} 句（目前 ${l.length} 句，每行以「- 」開頭）`);
    }
    return l;
  };
  const lines = {
    spring: groupLines('春・配對句子', 3, 6),
    autumn: groupLines('秋・落葉句子', 2, 5),
    winter: groupLines('冬・窗戶句子', 2, 6),
  };

  return {
    unlockAt,
    preview: basic['預覽暗號'],
    countdown: text('倒數畫面'),
    question: text('密碼鎖/題目'),
    hint: text('密碼鎖/提示'),
    answers,
    num,
    lines,
    secret: {
      name: basic['對方稱呼'],
      signature: basic['署名'],
      seasons: {
        spring: text('四季句子/春'),
        summer: text('四季句子/夏'),
        autumn: text('四季句子/秋'),
        winter: text('四季句子/冬'),
      },
      birthdayLine: text('黑夜・生日祝福'),
      letter: text('白天・完整信件'),
      finalLine: text('夕陽・最後一句話'),
      hidden: optText('夕陽・隱藏的話'),
    },
  };
}

// ───────── 加密工具 ─────────
function gcm(key, data) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
  return { iv, ct };
}
const b64 = (b) => Buffer.from(b).toString('base64');

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}

// ───────── 主流程 ─────────
const mdPath = path.join(PRIV, 'content.md');
if (!fs.existsSync(mdPath)) fail('找不到 private/content.md');
const md = fs.readFileSync(mdPath, 'utf8');
const c = parseMd(md);
// 只檢查內容，不檢查 > 開頭的說明行（說明裡本來就會提到【範例】）
if (md.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/).some((l) => !/^\s*>/.test(l) && l.includes('【範例】'))) warnings.push('content.md 裡還有標著【範例】的文字沒換掉');

// 1) 照片：縮圖 + 轉 JPEG
console.log('▸ 處理照片…');
const sources = walk(SRC_PHOTOS).filter((p) => IMG_EXT.includes(path.extname(p).toLowerCase()));
const webp = walk(SRC_PHOTOS).filter((p) => /\.webp$/i.test(p));
if (webp.length) warnings.push(`有 ${webp.length} 張 WebP 照片無法處理，請先轉成 JPG：\n    ` + webp.map((p) => path.relative(SRC_PHOTOS, p)).join('\n    '));
if (sources.length < 4) fail(`照片太少（目前 ${sources.length} 張），至少需要 4 張，建議 15 張以上`);
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'tools', 'resize.ps1'), '-In', SRC_PHOTOS, '-Out', BUILT_PHOTOS], { stdio: 'inherit' });

// 2) 準備輸出資料夾（整個重建，舊檔不留）
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'x'), { recursive: true });

const K = crypto.randomBytes(32);
const usedNames = new Set();
const randName = () => { let n; do { n = crypto.randomBytes(8).toString('hex') + '.bin'; } while (usedNames.has(n)); usedNames.add(n); return n; };
function writeEncrypted(buf) {
  const { iv, ct } = gcm(K, buf);
  const name = randName();
  fs.writeFileSync(path.join(OUT, 'x', name), Buffer.concat([iv, ct]));
  return name;
}

// 夏 = 照片池；春／秋／冬 = 編號資料夾（1、2、3…），每個資料夾對應同編號的句子
const photos = { summer: [], other: [] };
const byGroup = { spring: [], autumn: [], winter: [] };
const ZH = { spring: '春', autumn: '秋', winter: '冬' };
let bytes = 0;
const brighten = readBrightenList();
const brightened = [];
for (const src of sources) {
  const rel = path.relative(SRC_PHOTOS, src);
  const built = path.join(BUILT_PHOTOS, rel.replace(/\.[^.]+$/, '.jpg'));
  if (!fs.existsSync(built)) fail(`照片轉檔失敗：${rel}（HEIC 請確認電腦能用「相片」App 打開；不行的話先轉成 JPG）`);
  // 在提亮清單裡的照片：另外做一份暗部提亮的版本來用（每次重做，改強度馬上生效）
  const amount = brighten.get(rel.split(path.sep).join('/').toLowerCase());
  let use = built;
  if (amount) {
    use = path.join(BUILT_BRIGHT, rel.replace(/\.[^.]+$/, '.jpg'));
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'tools', 'brighten.ps1'), '-In', built, '-Out', use, '-Amount', String(amount)], { stdio: 'inherit' });
    brightened.push(`${rel}（${amount}）`);
    brighten.delete(rel.split(path.sep).join('/').toLowerCase());
  }
  const buf = fs.readFileSync(use);
  bytes += buf.length;
  const parts = rel.split(path.sep);
  const season = parts.length > 1 ? SEASON_DIRS[parts[0]] : null;
  const name = writeEncrypted(buf);
  if (season === 'summer') { photos.summer.push(name); continue; }
  if (season && parts.length >= 3 && /^\d+$/.test(parts[1])) {
    const k = parseInt(parts[1], 10) - 1;
    if (k >= 0 && k < c.lines[season].length) { (byGroup[season][k] = byGroup[season][k] || []).push(name); continue; }
    warnings.push(`${rel}：「${ZH[season]}」只有 ${c.lines[season].length} 句，資料夾 ${parts[1]} 用不到（照片只會出現在結尾）`);
  } else if (season) {
    warnings.push(`${rel}：沒有放進編號資料夾（例如 ${parts[0]}/1/），只會出現在結尾`);
  }
  photos.other.push(name);
}
const groups = {};
for (const s of Object.keys(byGroup)) {
  groups[s] = c.lines[s].map((t, k) => {
    const p = byGroup[s][k] || [];
    if (!p.length) fail(`photos/${ZH[s]}/${k + 1}/ 沒有照片（對應句子：「${t}」）`);
    return { t, p };
  });
}
for (const k of brighten.keys()) warnings.push(`提亮.txt 的「${k}」找不到這張照片（路徑要寫 photos/ 底下的，例如 其他/IMG_4108.dng）`);
if (photos.summer.length < 1) warnings.push('「夏」資料夾沒有照片，會從其他照片隨機挑');

// 3) 場景背景（可選）：解析度放大一點，電腦全螢幕才不會糊
const bg = {};
const bgSources = walk(SRC_BG).filter((p) => IMG_EXT.includes(path.extname(p).toLowerCase()));
if (bgSources.length) {
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'tools', 'resize.ps1'), '-In', SRC_BG, '-Out', BUILT_BG, '-Max', '2400'], { stdio: 'inherit' });
  for (const src of bgSources) {
    const base = path.basename(src, path.extname(src));
    const id = BG_NAMES[base];
    if (!id) { warnings.push(`背景/${path.basename(src)}：檔名要叫「${Object.keys(BG_NAMES).join('、')}」才會被用到`); continue; }
    const built = path.join(BUILT_BG, path.relative(SRC_BG, src).replace(/\.[^.]+$/, '.jpg'));
    if (!fs.existsSync(built)) fail(`背景轉檔失敗：${path.basename(src)}`);
    const buf = fs.readFileSync(built);
    bytes += buf.length;
    bg[id] = writeEncrypted(buf);
  }
}

// 4) 音樂（可選）
let music = null;
const mf = fs.existsSync(PRIV) ? fs.readdirSync(PRIV).find((f) => /^music\./i.test(f) && MUSIC[path.extname(f).toLowerCase()]) : null;
if (mf) {
  const buf = fs.readFileSync(path.join(PRIV, mf));
  bytes += buf.length;
  music = { f: writeEncrypted(buf), m: MUSIC[path.extname(mf).toLowerCase()] };
}

// 5) 內容 JSON 加密
const secret = { ...c.secret, photos, groups, music, bg };
const main = gcm(K, Buffer.from(JSON.stringify(secret), 'utf8'));

// 6) 為每個可接受的答案（與預覽暗號、數字範圍）各包一把鑰匙
const salt = crypto.randomBytes(16);
const secrets = [...new Set([...c.answers, c.preview].map(normalize).filter(Boolean))];
if (c.num) secrets.push(NUM_TOKEN);
const keys = secrets
  .map((s) => { const kek = crypto.pbkdf2Sync(Buffer.from(s, 'utf8'), salt, ITER, 32, 'sha256'); const w = gcm(kek, K); return { iv: b64(w.iv), ct: b64(w.ct) }; })
  .sort(() => Math.random() - 0.5);

const meta = {
  v: 1,
  unlockAt: c.unlockAt,
  countdown: c.countdown,
  question: c.question,
  hint: c.hint,
  num: c.num,
  kdf: { salt: b64(salt), iter: ITER },
  keys,
  iv: b64(main.iv),
  ct: b64(main.ct),
};
fs.writeFileSync(path.join(OUT, 'm.json'), JSON.stringify(meta));

// 7) CSS / JS 加上版本號，避免瀏覽器拿到舊的快取
require('./tools/stamp.js')();

// ───────── 報告 ─────────
console.log('\n✔ 完成！已加密輸出到 data/');
const gcount = (s) => groups[s].map((g) => g.p.length).join('+');
console.log(`  照片：${sources.length} 張（春 ${gcount('spring')}／夏 ${photos.summer.length}／秋 ${gcount('autumn')}／冬 ${gcount('winter')}／其他 ${photos.other.length}）`);
console.log(`  音樂：${music ? mf : '無'}`);
console.log(`  暗部提亮：${brightened.length ? brightened.join('、') : '無'}`);
console.log(`  夕陽背景：${bg.sunset ? '有（背景/夕陽）' : '無（用預設漸層）'}`);
console.log(`  黃昏隱藏的話：${c.secret.hidden ? '有（四季浮水印小遊戲開啟）' : '無（不顯示四季浮水印）'}`);
console.log(`  總大小：約 ${(bytes / 1024 / 1024).toFixed(1)} MB`);
console.log(`  解鎖時間：${c.unlockAt}`);
if (c.num) console.log(`  數字範圍：${c.num.min ?? '−∞'} ～ ${c.num.max ?? '∞'}`);
console.log(`  其他可接受的答案：${c.answers.length} 種寫法`);
console.log(`  預覽網址後綴：?preview=${encodeURIComponent(c.preview)}   （可再加 &at=spring|summer|autumn|winter|night|day|sunset）`);
if (warnings.length) {
  console.log('\n⚠ 提醒：');
  for (const w of warnings) console.log('  - ' + w);
}
console.log('');
