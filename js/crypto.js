// 解密工具：密碼答案 → PBKDF2 → 解開內容金鑰 → AES-GCM 解密信件與照片
const enc = new TextEncoder();

export const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const b64e = (u8) => btoa(String.fromCharCode(...u8));

// 必須與 build.js 的 normalize 完全一致
export function normalize(s) {
  return String(s).normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
}

// 必須與 build.js 的 NUM_TOKEN 完全一致
const NUM_TOKEN = '\u0000num-range';

// 把輸入轉成數字：支援全形數字、小數、後面加「分」，以及中文數字（九十八、一百、一百二十、八八）
export function parseNumber(s) {
  // 不能用 normalize：它會把小數點和負號當成標點刪掉
  const t = String(s).normalize('NFKC').replace(/\s+/g, '').replace(/[!！~～。.]+$/, '').replace(/分$/, '');
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (!/^[零〇一二兩三四五六七八九十百千萬万]+$/.test(t)) return null;
  const D = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const U = { 十: 10, 百: 100, 千: 1000 };
  // 沒有單位字：逐位數字（八八 → 88）
  if (![...t].some((ch) => ch in U || ch === '萬' || ch === '万')) return Number([...t].map((ch) => D[ch]).join(''));
  let total = 0, sec = 0, n = 0;
  for (const ch of t) {
    if (ch in D) n = D[ch];
    else if (ch in U) { sec += (n || 1) * U[ch]; n = 0; }
    else { total += (sec + n || 1) * 10000; sec = 0; n = 0; }
  }
  return total + sec + n;
}

const inRange = (x, r) => x != null && (r.min == null || x >= r.min) && (r.max == null || x <= r.max);

// 用答案嘗試解開內容金鑰；成功回傳 32 bytes 金鑰，失敗回傳 null
// 若有設定數字範圍且輸入是範圍內的數字，改用數字範圍的鑰匙
export async function tryUnlock(meta, answer) {
  if (meta.num && inRange(parseNumber(answer), meta.num)) {
    const raw = await unwrap(meta, NUM_TOKEN);
    if (raw) return raw;
  }
  return unwrap(meta, normalize(answer));
}

async function unwrap(meta, n) {
  if (!n) return null;
  const base = await crypto.subtle.importKey('raw', enc.encode(n), 'PBKDF2', false, ['deriveKey']);
  const kek = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64d(meta.kdf.salt), iterations: meta.kdf.iter, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  for (const w of meta.keys) {
    try {
      const raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(w.iv) }, kek, b64d(w.ct));
      return new Uint8Array(raw);
    } catch { /* 不是這把，試下一把 */ }
  }
  return null;
}

export const importKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);

export async function decryptJSON(key, meta) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(meta.iv) }, key, b64d(meta.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

// 加密檔格式：前 12 bytes 是 IV，後面是密文（含 tag）
export async function decryptToURL(key, path, mime) {
  const res = await fetch(path);
  if (!res.ok) throw new Error('fetch ' + path);
  const buf = new Uint8Array(await res.arrayBuffer());
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
  return URL.createObjectURL(new Blob([pt], { type: mime }));
}
