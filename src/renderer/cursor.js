/*
 * MaximWorld Browser — кастомный курсор-снежинка.
 *
 * Спрайт легко заменить: измените MW_CURSOR_CONFIG.sprite (символ) или
 * CSS-переменную --mw-cursor-sprite в cursor.css. Для спрайта-картинки
 * замените содержимое .mw-cursor-flake::before на background-image.
 * Эффект работает в интерфейсе оболочки и внутренних страницах; на внешних
 * сайтах main-процесс подставляет снежинку через CSS-курсор (см. main.js).
 */
'use strict';

const MW_CURSOR_CONFIG = {
  sprite: '❄',
  trail: true,
  burst: true,
  colors: ['143,224,255', '255,255,255', '184,164,255', '255,158,196', '255,209,102']
};

(() => {
  function bootCursor() {
    const el = document.getElementById('mw-cursor');
    const trail = document.getElementById('mw-cursor-trail');
    if (!el || !trail) return;
    const finePointer = window.matchMedia('(pointer: fine)').matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!finePointer || reduced) return;

    document.documentElement.classList.add('has-mw-cursor');
    document.documentElement.style.setProperty('--mw-cursor-sprite', JSON.stringify(MW_CURSOR_CONFIG.sprite));

    const ctx = trail.getContext('2d');
    const root = document.documentElement;
    let w = 0, h = 0, dpr = 1;
    const target = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const pos = { x: target.x, y: target.y };
    let visible = false, lastMove = 0;
    const trailPoints = [];
    const bursts = [];
    const palette = MW_CURSOR_CONFIG.colors;

    function resize() {
      w = window.innerWidth; h = window.innerHeight;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      trail.width = Math.round(w * dpr);
      trail.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function setVisible(value) {
      visible = value;
      el.classList.toggle('visible', value);
    }

    function spawnBurst(x, y) {
      const count = 18;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.35;
        const speed = 1.5 + Math.random() * 4.2;
        const life = 0.45 + Math.random() * 0.55;
        bursts.push({
          x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.5,
          life, maxLife: life, size: 1.2 + Math.random() * 2.6, rot: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 0.35, color: palette[Math.floor(Math.random() * palette.length)],
          flake: i % 3 === 0
        });
      }
    }

    function drawBurstShape(p, alpha) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = `rgb(${p.color})`;
      ctx.fillStyle = `rgb(${p.color})`;
      ctx.shadowColor = `rgba(${p.color}, .9)`;
      ctx.shadowBlur = 10;
      if (p.flake) {
        ctx.lineWidth = 1.1;
        ctx.lineCap = 'round';
        const r = p.size * 2.1;
        for (let i = 0; i < 3; i++) {
          ctx.rotate(Math.PI / 3);
          ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.stroke();
        }
      } else {
        ctx.beginPath(); ctx.arc(0, 0, p.size * 0.75, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    let lastTs = performance.now();
    function frame(ts) {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      pos.x += (target.x - pos.x) * 0.24;
      pos.y += (target.y - pos.y) * 0.24;
      el.style.transform = `translate3d(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px, 0)`;

      if (MW_CURSOR_CONFIG.trail && visible && ts - lastMove > 10) {
        if (!trailPoints.length || Math.hypot(pos.x - trailPoints[trailPoints.length - 1].x, pos.y - trailPoints[trailPoints.length - 1].y) > 1.4) {
          trailPoints.push({ x: pos.x, y: pos.y, life: 0.55, maxLife: 0.55, size: 1.2 + Math.random() * 1.6, color: palette[Math.floor(Math.random() * 3)], flake: Math.random() < 0.24, rot: Math.random() * Math.PI });
          lastMove = ts;
        }
      }
      if (trailPoints.length > 46) trailPoints.splice(0, trailPoints.length - 46);

      ctx.clearRect(0, 0, w, h);
      for (let i = trailPoints.length - 1; i >= 0; i--) {
        const p = trailPoints[i];
        p.life -= dt;
        if (p.life <= 0) { trailPoints.splice(i, 1); continue; }
        const k = p.life / p.maxLife;
        const alpha = k * k * 0.7;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot + (1 - k) * 2.4);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = `rgb(${p.color})`;
        ctx.shadowColor = `rgba(${p.color}, .8)`;
        ctx.shadowBlur = 8;
        if (p.flake) {
          ctx.strokeStyle = `rgb(${p.color})`;
          ctx.lineWidth = 0.9;
          const r = p.size * 1.9 * (0.6 + k * 0.6);
          for (let a = 0; a < 3; a++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.stroke(); }
        } else {
          ctx.beginPath(); ctx.arc(0, 0, p.size * (0.5 + k * 0.65), 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
      if (MW_CURSOR_CONFIG.burst) {
        for (let i = bursts.length - 1; i >= 0; i--) {
          const p = bursts[i];
          p.life -= dt;
          if (p.life <= 0) { bursts.splice(i, 1); continue; }
          p.x += p.vx; p.y += p.vy;
          p.vy += 0.055; p.vx *= 0.978; p.vy *= 0.982;
          p.rot += p.vr;
          drawBurstShape(p, Math.max(0, p.life / p.maxLife));
        }
      }
      requestAnimationFrame(frame);
    }

    function isTextTarget(node) {
      return node && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' || node.isContentEditable === true);
    }

    document.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      target.x = event.clientX; target.y = event.clientY;
      if (!visible) setVisible(true);
      const interactive = event.target && event.target.closest && event.target.closest('button, a, [role="button"], .rail-btn, .rail-link, .tab, .omni-item, .theme-option, .select, .home-tile, .ai-chip, .vpn-location, .switch');
      el.classList.toggle('hover', Boolean(interactive));
      el.classList.toggle('text', isTextTarget(event.target));
    }, { passive: true });

    document.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch') return;
      el.classList.add('down');
      if (MW_CURSOR_CONFIG.burst) spawnBurst(event.clientX, event.clientY);
    });
    window.addEventListener('pointerup', () => el.classList.remove('down'));
    document.addEventListener('mouseleave', () => setVisible(false));
    document.addEventListener('mouseenter', () => setVisible(true));
    window.addEventListener('blur', () => setVisible(false));
    window.addEventListener('resize', resize);

    resize();
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootCursor);
  else bootCursor();
})();
