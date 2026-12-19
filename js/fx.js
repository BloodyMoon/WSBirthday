// 視覺特效：星空背景、煙火

function fitCanvas(cv, ctx) {
  const d = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth, h = cv.clientHeight;
  cv.width = Math.max(1, w * d);
  cv.height = Math.max(1, h * d);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  return [w, h];
}

// 倒數與密碼鎖背後的星空（含偶爾劃過的流星）
export function sky(cv) {
  const ctx = cv.getContext('2d');
  let w, h, stars = [], raf, shoot = null;
  function resize() {
    [w, h] = fitCanvas(cv, ctx);
    stars = Array.from({ length: Math.round((w * h) / 2600) }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      r: Math.random() * 1.3 + 0.2, p: Math.random() * 6.28, s: 0.4 + Math.random() * 1.4,
    }));
  }
  function frame(t) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#060a1c');
    g.addColorStop(1, '#1d2155');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    for (const s of stars) {
      ctx.globalAlpha = 0.3 + 0.7 * Math.abs(Math.sin(s.p + (t / 1000) * s.s));
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, 6.283);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (!shoot && Math.random() < 0.004) shoot = { x: w * (0.4 + Math.random() * 0.6), y: h * Math.random() * 0.35, l: 0 };
    if (shoot) {
      shoot.l++;
      const x = shoot.x - shoot.l * 7, y = shoot.y + shoot.l * 3.5, len = 90;
      const gr = ctx.createLinearGradient(x, y, x + len, y - len / 2);
      gr.addColorStop(0, 'rgba(255,255,255,.95)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = gr;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y - len / 2);
      ctx.stroke();
      if (shoot.l > 55) shoot = null;
    }
    raf = requestAnimationFrame(frame);
  }
  resize();
  addEventListener('resize', resize);
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); removeEventListener('resize', resize); };
}

// 黑夜場景的煙火；回傳停止函式
export function fireworks(cv) {
  const ctx = cv.getContext('2d');
  let w, h, raf, t = 0;
  const parts = [];
  const resize = () => { [w, h] = fitCanvas(cv, ctx); };
  function burst() {
    const x = w * (0.12 + Math.random() * 0.76), y = h * (0.1 + Math.random() * 0.38);
    const hue = Math.random() * 360, n = 60 + ((Math.random() * 50) | 0);
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n, s = 1.2 + Math.random() * 3.6;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, hue: hue + Math.random() * 40, r: 1.2 + Math.random() * 1.6 });
    }
  }
  function frame() {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,.2)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.vx *= 0.985; p.vy = p.vy * 0.985 + 0.035;
      p.x += p.vx; p.y += p.vy; p.life -= 0.011;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      ctx.fillStyle = `hsla(${p.hue},100%,66%,${p.life})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, 6.283);
      ctx.fill();
    }
    t++;
    if (t < 4 ? t === 1 : (t % 45 === 0 || Math.random() < 0.012)) burst();
    raf = requestAnimationFrame(frame);
  }
  resize();
  addEventListener('resize', resize);
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    removeEventListener('resize', resize);
    ctx.clearRect(0, 0, w, h);
    parts.length = 0;
  };
}
