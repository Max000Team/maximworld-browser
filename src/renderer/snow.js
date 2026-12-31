/* MaximWorld Browser — лёгкий снегопад на фоне окна (canvas, без внешних библиотек) */
(function () {
  'use strict';

  const canvas = document.getElementById('snow-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const LEVELS = { low: 0.55, medium: 1, high: 1.65 };
  let width = 0;
  let height = 0;
  let dpr = 1;
  let flakes = [];
  let level = 'medium';
  let lightTheme = false;
  let rafId = null;
  let resizeTimer = null;

  function targetCount() {
    const base = Math.min(165, Math.max(34, (width * height) / 15500));
    return Math.max(16, Math.round(base * (LEVELS[level] || 1)));
  }

  function createFlake(initial) {
    const layer = Math.random();
    return {
      x: Math.random() * width,
      y: initial ? Math.random() * height : -12,
      r: 0.7 + layer * 2.5,
      speed: 0.22 + layer * 0.85,
      drift: (Math.random() - 0.5) * 0.25,
      sway: Math.random() * Math.PI * 2,
      swaySpeed: 0.004 + Math.random() * 0.012,
      swayAmp: 0.18 + Math.random() * 0.42,
      alpha: 0.28 + layer * 0.62,
      sparkle: Math.random() < 0.16
    };
  }

  function initFlakes() {
    flakes = [];
    const count = targetCount();
    for (let i = 0; i < count; i++) flakes.push(createFlake(true));
  }

  function drawFlake(f) {
    const color = lightTheme
      ? `rgba(86, 140, 208, ${(f.alpha * 0.72).toFixed(3)})`
      : `rgba(238, 248, 255, ${f.alpha.toFixed(3)})`;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fill();
    if (f.sparkle && f.r > 1.75) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(f.x - f.r * 2.1, f.y);
      ctx.lineTo(f.x + f.r * 2.1, f.y);
      ctx.moveTo(f.x, f.y - f.r * 2.1);
      ctx.lineTo(f.x, f.y + f.r * 2.1);
      ctx.stroke();
    }
  }

  function drawStatic() {
    ctx.clearRect(0, 0, width, height);
    for (const f of flakes) drawFlake(f);
  }

  function tick() {
    ctx.clearRect(0, 0, width, height);
    for (const f of flakes) {
      f.sway += f.swaySpeed;
      f.y += f.speed;
      f.x += f.drift + Math.sin(f.sway) * f.swayAmp * 0.16;
      if (f.y > height + 12) {
        f.y = -12;
        f.x = Math.random() * width;
      }
      if (f.x < -14) f.x = width + 12;
      if (f.x > width + 14) f.x = -12;
      drawFlake(f);
    }
    rafId = requestAnimationFrame(tick);
  }

  function start() {
    if (reduceMotion) { drawStatic(); return; }
    if (rafId === null) rafId = requestAnimationFrame(tick);
  }

  function stop() {
    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initFlakes();
    if (reduceMotion) drawStatic();
  }

  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 120);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else start();
  });

  window.MWSnow = {
    setIntensity(value) {
      level = LEVELS[value] ? value : 'medium';
      initFlakes();
      if (reduceMotion) drawStatic();
    },
    setTheme(isLight) {
      lightTheme = Boolean(isLight);
      if (reduceMotion) drawStatic();
    },
    refresh() { resize(); }
  };

  resize();
  start();
})();
