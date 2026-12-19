#!/usr/bin/env node
// 幫 CSS / JS 加上版本號（依檔案內容算出的短雜湊），內容一改網址就跟著變，瀏覽器不會再拿舊的快取。
//   - index.html 的 css/style.css、js/app.js → 加上 ?v=雜湊
//   - app.js 裡 import 的其他模組 → 透過 index.html 的 import map 對應到 ?v=雜湊 的網址（JS 原始碼不用改）
// 用法：node tools/stamp.js（node build.js 結束時也會自動執行）
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');

function stamp() {
  const hash = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex').slice(0, 10);
  const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js')).sort();
  const v = Object.fromEntries(['css/style.css', ...jsFiles.map((f) => `js/${f}`)].map((rel) => [rel, hash(rel)]));

  const htmlPath = path.join(ROOT, 'index.html');
  let html = fs.readFileSync(htmlPath, 'utf8');
  html = html.replace(/href="css\/style\.css(\?v=[^"]*)?"/, `href="css/style.css?v=${v['css/style.css']}"`);
  html = html.replace(/src="js\/app\.js(\?v=[^"]*)?"/, `src="js/app.js?v=${v['js/app.js']}"`);

  const imports = {};
  for (const f of jsFiles) if (f !== 'app.js') imports[`./js/${f}`] = `./js/${f}?v=${v[`js/${f}`]}`;
  const map = `<script type="importmap">${JSON.stringify({ imports })}</script>`;
  if (/<script type="importmap">[\s\S]*?<\/script>/.test(html)) html = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, map);
  else html = html.replace(/(\s*)(<script type="module")/, `$1${map}$1$2`);

  fs.writeFileSync(htmlPath, html);
  return v;
}

module.exports = stamp;
if (require.main === module) {
  const v = stamp();
  console.log('✔ 已更新 index.html 的版本號：');
  for (const [f, h] of Object.entries(v)) console.log(`  ${f}?v=${h}`);
}
