/* MaximWorld Browser — промо-сайт: снег, параллакс, галерея, темы, кастомный курсор */
(function () {
  'use strict';

  const CONFIG = {
    // Замените на свой GitHub-репозиторий перед публикацией (см. site/README.md).
    repo: 'https://github.com/Max000Team/maximworld-browser'
  };

  const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FINE_POINTER = window.matchMedia && window.matchMedia('(pointer: fine)').matches;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ------------------------------- Ссылки из конфига ------------------------------- */
  function applyRepoLinks() {
    const repo = CONFIG.repo.replace(/\/+$/, '');
    $$('[data-repo-link]').forEach((a) => { a.href = repo; });
    $$('[data-download-link]').forEach((a) => { a.href = `${repo}/releases/latest`; });
    $$('[data-releases-link]').forEach((a) => { a.href = `${repo}/releases`; });
    $$('[data-readme-link]').forEach((a) => { a.href = `${repo}#readme`; });
    $$('[data-issues-link]').forEach((a) => { a.href = `${repo}/issues`; });
    $$('[data-license-link]').forEach((a) => { a.href = `${repo}/blob/main/LICENSE`; });
  }

  /* ------------------------------- Шапка ------------------------------- */
  function initHeader() {
    const header = $('#site-header');
    if (!header) return;
    const update = () => header.classList.toggle('scrolled', window.scrollY > 24);
    update();
    window.addEventListener('scroll', update, { passive: true });
  }

  /* ------------------------------- Снег на фоне ------------------------------- */
  function initSnow() {
    const canvas = $('#snow');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, dpr = 1, flakes = [], raf = null;
    const colors = ['235,247,255', '190,231,255', '255,238,200', '255,205,225'];

    function makeFlake(initial) {
      const layer = Math.random();
      return {
        x: Math.random() * w,
        y: initial ? Math.random() * h : -14,
        r: 0.8 + layer * 3.1,
        vy: 0.25 + layer * 1.05,
        drift: (Math.random() - 0.5) * 0.22,
        sway: Math.random() * Math.PI * 2,
        swaySpeed: 0.004 + Math.random() * 0.011,
        swayAmp: 0.2 + Math.random() * 0.55,
        alpha: 0.22 + layer * 0.6,
        color: colors[Math.floor(Math.random() * colors.length)],
        star: Math.random() < 0.18
      };
    }

    function resize() {
      w = window.innerWidth;
      h = window.innerHeight;
      dpr = Math.min(1.6, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(28, Math.min(150, Math.round((w * h) / 14500)));
      flakes = Array.from({ length: count }, () => makeFlake(true));
      if (REDUCED) drawStatic();
    }

    function drawFlake(f) {
      ctx.fillStyle = `rgba(${f.color},${f.alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
      if (f.star && f.r > 2) {
        ctx.strokeStyle = `rgba(${f.color},${(f.alpha * 0.8).toFixed(3)})`;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(f.x - f.r * 2.3, f.y); ctx.lineTo(f.x + f.r * 2.3, f.y);
        ctx.moveTo(f.x, f.y - f.r * 2.3); ctx.lineTo(f.x, f.y + f.r * 2.3);
        ctx.stroke();
      }
    }

    function drawStatic() {
      ctx.clearRect(0, 0, w, h);
      flakes.forEach(drawFlake);
    }

    function tick() {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.sway += f.swaySpeed;
        f.y += f.vy;
        f.x += f.drift + Math.sin(f.sway) * f.swayAmp * 0.18;
        if (f.y > h + 14) { f.y = -14; f.x = Math.random() * w; }
        if (f.x < -16) f.x = w + 12;
        if (f.x > w + 16) f.x = -12;
        drawFlake(f);
      }
      raf = requestAnimationFrame(tick);
    }

    function start() { if (!REDUCED && raf === null) raf = requestAnimationFrame(tick); }
    function stop() { if (raf !== null) { cancelAnimationFrame(raf); raf = null; } }

    let resizeTimer = null;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 140); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });
    resize();
    start();
  }

  /* ------------------------------- Появление блоков при скролле ------------------------------- */
  function initReveal() {
    const items = $$('[data-reveal]');
    if (!items.length) return;
    // В фоновой вкладке IntersectionObserver может не сработать до переключения на неё,
    // поэтому сразу показываем контент, если страница открыта не на переднем плане.
    if (REDUCED || !('IntersectionObserver' in window) || document.visibilityState === 'hidden') {
      items.forEach((el) => el.classList.add('in-view'));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
          io.unobserve(entry.target);
        }
      }
    }, { threshold: 0.12, rootMargin: '0px 0px -7% 0px' });
    items.forEach((el) => io.observe(el));
  }

  /* ------------------------------- Параллакс героя ------------------------------- */
  function initParallax() {
    const visual = $('.hero-visual');
    if (!visual || REDUCED) return;
    const shot = $('.shot-frame', visual);
    const layers = $$('[data-depth]', visual).map((el) => ({ el, depth: parseFloat(el.dataset.depth) || 0.03 }));
    let mx = 0, my = 0, scrollY = window.scrollY, active = true, queued = false;

    function apply() {
      queued = false;
      const scrollShift = Math.min(1.4, scrollY / Math.max(1, window.innerHeight));
      for (const { el, depth } of layers) {
        if (el === shot) continue;
        const tx = mx * 520 * depth;
        const ty = my * 380 * depth - scrollShift * 120 * depth;
        el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
      }
      if (shot) {
        shot.style.setProperty('--ry', `${(mx * 4.5).toFixed(2)}deg`);
        shot.style.setProperty('--rx', `${(-my * 3.2).toFixed(2)}deg`);
      }
    }
    function queue() { if (!active || queued) return; queued = true; requestAnimationFrame(apply); }

    if (FINE_POINTER) {
      visual.addEventListener('pointermove', (event) => {
        const rect = visual.getBoundingClientRect();
        mx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
        my = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
        queue();
      });
      visual.addEventListener('pointerleave', () => { mx = 0; my = 0; queue(); });
    }
    window.addEventListener('scroll', () => {
      scrollY = window.scrollY;
      if (scrollY < window.innerHeight * 1.25) queue();
    }, { passive: true });
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => { active = entries[0].isIntersecting; if (active) queue(); }, { threshold: 0.05 });
      io.observe(visual);
    }
    apply();
  }

  /* ------------------------------- Галерея и лайтбокс ------------------------------- */
  const SHOTS = [
    { id: 'home-dark', src: 'assets/screenshots/home-dark.png', title: 'Новая вкладка', desc: 'Поиск, часы, счётчик дней до Нового года и редактируемые плитки быстрых ссылок.', alt: 'Домашняя страница MaximWorld Browser в тёмной новогодней теме' },
    { id: 'ai-panel-dark', src: 'assets/screenshots/ai-panel-dark.png', title: 'Алиса Max', desc: 'AI-помощник справа: пересказ страницы, перевод, ответы и генерация текста. История диалога сохраняется локально.', alt: 'AI-панель «Алиса Max» с ответом на вопрос' },
    { id: 'services-dark', src: 'assets/screenshots/services-dark.png', title: 'Сервисы', desc: 'Заметки с автосохранением, погода от Open-Meteo и мини-игра «Снежный тир» в боковой панели.', alt: 'Боковая панель «Сервисы»: заметки, погода и мини-игра' },
    { id: 'settings-dark', src: 'assets/screenshots/settings-dark.png', title: 'Настройки', desc: 'Две зимние темы, интенсивность снегопада, поисковая система, домашняя страница и параметры AI.', alt: 'Страница настроек MaximWorld Browser' },
    { id: 'home-light', src: 'assets/screenshots/home-light.png', title: 'Светлая зимняя тема', desc: 'Морозное утро и мягкий голубой свет: та же домашняя страница, другое настроение.', alt: 'Домашняя страница в светлой зимней теме' },
    { id: 'auth-screen', src: 'assets/screenshots/auth-screen.png', title: 'Вход в аккаунт', desc: 'Google, Яндекс ID, MAX и Telegram — официальные OAuth-потоки и синхронизация закладок, истории и настроек.', alt: 'Экран входа с кнопками Google, Яндекс ID, MAX и Telegram' },
    { id: 'bookmarks-dark', src: 'assets/screenshots/bookmarks-dark.png', title: 'Закладки', desc: 'Поиск по названию и адресу, открытие в новой вкладке и удаление в один клик.', alt: 'Страница закладок MaximWorld Browser' }
  ];

  let galleryIndex = 0;
  let gallerySwitching = false;
  const thumbs = [];
  let lightboxIndex = 0;

  function preloadShots() {
    SHOTS.forEach((s) => { const img = new Image(); img.src = s.src; });
  }

  function renderThumbs() {
    const wrap = $('#gallery-thumbs');
    if (!wrap) return;
    wrap.innerHTML = SHOTS.map((s, i) => `<button class="gallery-thumb${i === 0 ? ' active' : ''}" type="button" role="tab" aria-selected="${i === 0}" aria-label="${s.title}: ${s.desc}" title="${s.title}" data-shot-index="${i}"><img src="${s.src}" alt="" loading="lazy" width="320" height="200"></button>`).join('');
    wrap.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-shot-index]');
      if (!btn) return;
      setGallery(Number(btn.dataset.shotIndex));
    });
  }

  function setGallery(index, force = false) {
    const wrap = $('#gallery-thumbs');
    if (!wrap) return;
    const next = (index + SHOTS.length) % SHOTS.length;
    if (next === galleryIndex && !force) return;
    galleryIndex = next;
    const shot = SHOTS[next];
    const stage = $('.gallery-stage');
    const img = $('#gallery-image');
    $('#gallery-title').textContent = shot.title;
    $('#gallery-desc').textContent = shot.desc;
    $$('.gallery-thumb', wrap).forEach((b, i) => {
      const active = i === next;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
      if (active && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
    });
    if (!stage || !img) return;
    if (REDUCED || gallerySwitching) {
      img.src = shot.src; img.alt = shot.alt;
      stage.classList.remove('switching');
      return;
    }
    gallerySwitching = true;
    stage.classList.add('switching');
    setTimeout(() => {
      img.src = shot.src;
      img.alt = shot.alt;
      setTimeout(() => { stage.classList.remove('switching'); gallerySwitching = false; }, 240);
    }, 160);
  }

  function openLightbox(index) {
    const box = $('#lightbox');
    if (!box) return;
    lightboxIndex = (index + SHOTS.length) % SHOTS.length;
    const shot = SHOTS[lightboxIndex];
    $('#lightbox-image').src = shot.src;
    $('#lightbox-image').alt = shot.alt;
    $('#lightbox-caption').textContent = `${shot.title} — ${shot.desc}`;
    box.hidden = false;
    document.body.classList.add('no-scroll');
    const close = $('#lightbox-close');
    if (close) close.focus({ preventScroll: true });
  }

  function closeLightbox() {
    const box = $('#lightbox');
    if (!box || box.hidden) return;
    box.hidden = true;
    document.body.classList.remove('no-scroll');
    const zoom = $('#gallery-zoom');
    if (zoom) zoom.focus({ preventScroll: true });
  }

  function initGallery() {
    renderThumbs();
    preloadShots();
    const gallery = $('.gallery');
    if (!gallery) return;
    const prev = $('#gallery-prev');
    const next = $('#gallery-next');
    const zoom = $('#gallery-zoom');
    if (prev) prev.addEventListener('click', () => setGallery(galleryIndex - 1));
    if (next) next.addEventListener('click', () => setGallery(galleryIndex + 1));
    if (zoom) zoom.addEventListener('click', () => openLightbox(galleryIndex));
    gallery.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') { event.preventDefault(); setGallery(galleryIndex - 1); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); setGallery(galleryIndex + 1); }
    });
    $$('[data-gallery-open]').forEach((link) => link.addEventListener('click', (event) => {
      event.preventDefault();
      const idx = SHOTS.findIndex((s) => s.id === link.dataset.galleryOpen);
      if (idx >= 0) setGallery(idx, true);
      const target = $('#gallery');
      if (target) target.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
    }));
    const box = $('#lightbox');
    if (box) {
      box.addEventListener('click', (event) => { if (event.target === box) closeLightbox(); });
      const close = $('#lightbox-close');
      if (close) close.addEventListener('click', closeLightbox);
    }
    document.addEventListener('keydown', (event) => {
      const lb = $('#lightbox');
      if (lb && !lb.hidden) {
        if (event.key === 'Escape') closeLightbox();
        else if (event.key === 'ArrowLeft') openLightbox(lightboxIndex - 1);
        else if (event.key === 'ArrowRight') openLightbox(lightboxIndex + 1);
      }
    });
  }

  /* ------------------------------- Переключатель тем ------------------------------- */
  const THEMES = {
    dark: { src: 'assets/screenshots/home-dark.png', alt: 'Домашняя страница в новогодней тёмной теме', caption: 'Ночное небо, тёплые огоньки гирлянды и мягкий снегопад' },
    light: { src: 'assets/screenshots/home-light.png', alt: 'Домашняя страница в светлой зимней теме', caption: 'Морозное утро, мягкий голубой свет и лёгкие снежинки' }
  };

  function initThemes() {
    const tabs = $$('.theme-tab');
    const stage = $('.theme-stage');
    const img = $('#theme-image');
    const caption = $('#theme-caption');
    if (!tabs.length || !stage || !img) return;
    let current = 'dark', busy = false;
    tabs.forEach((tab) => tab.addEventListener('click', () => {
      const key = tab.dataset.themeShot;
      if (key === current || busy || !THEMES[key]) return;
      current = key;
      tabs.forEach((t) => { const active = t === tab; t.classList.toggle('active', active); t.setAttribute('aria-selected', String(active)); });
      const data = THEMES[key];
      if (REDUCED) { img.src = data.src; img.alt = data.alt; caption.textContent = data.caption; return; }
      busy = true;
      stage.classList.add('switching');
      setTimeout(() => {
        img.src = data.src; img.alt = data.alt; caption.textContent = data.caption;
        setTimeout(() => { stage.classList.remove('switching'); busy = false; }, 240);
      }, 170);
    }));
  }

  /* ------------------------------- Кастомный курсор ------------------------------- */
  function initCursor() {
    const el = $('#cursor');
    const trail = $('#cursor-trail');
    if (!el || !trail || !FINE_POINTER || REDUCED) return;
    const ctx = trail.getContext('2d');
    const root = document.documentElement;
    root.classList.add('has-cursor');

    let w = 0, h = 0, dpr = 1;
    const target = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const pos = { x: target.x, y: target.y };
    let visible = false, lastMove = 0;
    const trailPoints = [];
    const bursts = [];
    const palette = ['143,224,255', '255,255,255', '184,164,255', '255,158,196', '255,209,102'];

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
      // Плавное движение основного курсора.
      pos.x += (target.x - pos.x) * 0.24;
      pos.y += (target.y - pos.y) * 0.24;
      el.style.transform = `translate3d(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px, 0)`;

      // Хвост-шлейф: точки добавляются по мере движения.
      const now = ts;
      if (visible && now - lastMove > 10) {
        if (!trailPoints.length || Math.hypot(pos.x - trailPoints[trailPoints.length - 1].x, pos.y - trailPoints[trailPoints.length - 1].y) > 1.4) {
          trailPoints.push({ x: pos.x, y: pos.y, life: 0.55, maxLife: 0.55, size: 1.2 + Math.random() * 1.6, color: palette[Math.floor(Math.random() * 3)], flake: Math.random() < 0.24, rot: Math.random() * Math.PI });
          lastMove = now;
        }
      }
      if (trailPoints.length > 46) trailPoints.splice(0, trailPoints.length - 46);

      ctx.clearRect(0, 0, w, h);
      // Шлейф.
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
      // Снежная вспышка от клика.
      for (let i = bursts.length - 1; i >= 0; i--) {
        const p = bursts[i];
        p.life -= dt;
        if (p.life <= 0) { bursts.splice(i, 1); continue; }
        p.x += p.vx; p.y += p.vy;
        p.vy += 0.055; p.vx *= 0.978; p.vy *= 0.982;
        p.rot += p.vr;
        drawBurstShape(p, Math.max(0, p.life / p.maxLife));
      }
      requestAnimationFrame(frame);
    }

    function isTextTarget(node) {
      return node && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' || (node.isContentEditable === true));
    }

    document.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      target.x = event.clientX; target.y = event.clientY;
      if (!visible) setVisible(true);
      const interactive = event.target.closest && event.target.closest('a, button, [role="button"], .feature-card, .gallery-zoom, .gallery-thumb, .theme-tab, .chat-demo, label');
      el.classList.toggle('hover', Boolean(interactive));
      el.classList.toggle('text', isTextTarget(event.target));
    }, { passive: true });

    document.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch') return;
      el.classList.add('down');
      spawnBurst(event.clientX, event.clientY);
    });
    window.addEventListener('pointerup', () => el.classList.remove('down'));
    document.addEventListener('mouseleave', () => setVisible(false));
    document.addEventListener('mouseenter', () => setVisible(true));
    window.addEventListener('blur', () => setVisible(false));

    window.addEventListener('resize', resize);
    resize();
    requestAnimationFrame(frame);
  }

  /* ------------------------------- Запуск ------------------------------- */
  function init() {
    applyRepoLinks();
    initHeader();
    initSnow();
    initReveal();
    initParallax();
    initGallery();
    initThemes();
    initCursor();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
