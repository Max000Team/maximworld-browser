/* MaximWorld Browser — домашняя страница, часы, плитки, меню, сервисы и мини-игра */
'use strict';

const HOME_FACTS = [
  'Самый первый новогодний фейерверк в России официально устроили в 1700 году по указу Петра I.',
  'Главный Дед Мороз страны официально живёт в Великом Устюге — его резиденция открылась в 1998 году.',
  'Снежинка состоит из кристаллов льда и почти всегда имеет шесть лучей. Двух одинаковых в природе не нашли.',
  'Традиция украшать ёлку пришла в Россию из Германии и стала массовой в XIX веке.',
  'Оливье и мандарины — негласные символы новогоднего стола. Рецепт салата появился в конце XIX века.',
  'С Новым годом первыми встречают жители тихоокеанских островов, а последними — Гавайи.',
  'В Великом Устюге у Деда Мороза есть собственный почтовый ящик: письма можно отправить круглый год.',
  'Новогодние гирлянды начали массово использовать в конце XIX века — задолго до светодиодов.'
];

const TILE_COLORS = ['#5aa9ff', '#7b61ff', '#2aabee', '#ff7aa8', '#5ee6a8', '#ffb347', '#ff5f6d', '#38bdf8', '#c084fc', '#f472b6'];

/* ------------------------------- Левая панель быстрых закладок ------------------------------- */

function renderRailQuick() {
  const wrap = $('#rail-quick');
  if (!wrap || !S.settings) return;
  wrap.innerHTML = S.settings.quickLinks.map((ql) => `<button class="rail-link" type="button" data-url="${esc(ql.url)}" data-tip="${esc(ql.title)}" style="--ql-color:${esc(ql.color)}" aria-label="${esc(ql.title)}">${esc(ql.icon || (ql.title || '?').charAt(0))}</button>`).join('');
}

/* ------------------------------- Часы и обратный отсчёт ------------------------------- */

function clockParts(now = new Date()) {
  const time = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const date = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { tz = ''; }
  return { time, date, tz };
}

function dayOfYear(now = new Date()) {
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.floor((now - start) / 86400000);
}

function tickClock() {
  const c = clockParts();
  const clock = $('#home-clock');
  if (clock) clock.textContent = c.time;
  const date = $('#home-date');
  if (date) date.textContent = c.date.charAt(0).toUpperCase() + c.date.slice(1);
  const tz = $('#home-tz');
  if (tz) tz.textContent = c.tz ? `Ваш часовой пояс: ${c.tz}` : '';
  const ny = daysToNewYear();
  const daysEl = $('#ny-days');
  if (daysEl) daysEl.textContent = String(ny.days);
  const unitEl = $('#ny-unit');
  if (unitEl) unitEl.textContent = pluralDays(ny.days);
  const yearEl = $('#ny-year');
  if (yearEl) yearEl.textContent = `до 1 января ${ny.year} года`;
  const bar = $('#ny-progress-bar');
  if (bar) bar.style.width = `${ny.progress.toFixed(1)}%`;
  const cap = $('#ny-caption');
  if (cap) {
    let text;
    if (ny.days <= 1) text = 'Новый год уже на пороге! Загадывайте желание.';
    else if (ny.days <= 7) text = 'Совсем скоро! Самое время доделать дела и загадать желание.';
    else if (ny.days <= 31) text = 'Праздник всё ближе — составьте список подарков и планов.';
    else if (ny.days <= 120) text = 'Новый год не за горами: впереди ещё много поводов для радости.';
    else text = 'Год только начинается — впереди много поводов для чудес.';
    cap.textContent = text;
  }
}

function startClock() {
  if (S.clockTimer) clearInterval(S.clockTimer);
  tickClock();
  S.clockTimer = setInterval(tickClock, 1000);
}

function greetingLine() {
  const hour = new Date().getHours();
  const hello = hour >= 5 && hour < 12 ? 'Доброе утро' : hour >= 12 && hour < 17 ? 'Добрый день' : hour >= 17 && hour < 23 ? 'Добрый вечер' : 'Доброй ночи';
  if (S.tabsState.incognito) return `${hello}! Вы в режиме инкогнито — история и диалоги с Алисой не сохраняются.`;
  const ny = daysToNewYear();
  const tail = ny.days <= 7 ? 'Праздник уже совсем близко.' : 'Пусть снегопад принесёт вдохновение.';
  if (S.auth && S.auth.account && S.auth.account.profile) {
    const name = String(S.auth.account.profile.name || '').trim().split(/\s+/)[0];
    return `${hello}${name ? `, ${name}` : ''}! ${tail}`;
  }
  return `${hello}! ${tail}`;
}

/* ------------------------------- Домашняя страница ------------------------------- */

function renderHome() {
  const tiles = $('#home-tiles');
  if (tiles && S.settings) {
    const quick = S.settings.quickLinks;
    const edit = S.homeEditing;
    tiles.classList.toggle('editing', edit);
    tiles.innerHTML = quick.map((ql, i) => `<button class="home-tile" type="button" data-tile-index="${i}" title="${esc(ql.url)}">
      ${edit ? `<span class="tile-remove" data-tile-remove="${i}" role="button" aria-label="Удалить ссылку" title="Удалить">×</span>` : ''}
      <span class="tile-icon" style="--tile-color:${esc(ql.color)}">${esc(ql.icon)}</span>
      <span class="tile-title">${esc(ql.title)}</span>
    </button>`).join('') + (edit ? `<button class="home-tile tile-add" type="button" id="tile-add"><span class="tile-add-plus">+</span><span class="tile-title">Добавить</span></button>` : '');
    const editBtn = $('#btn-edit-tiles');
    if (editBtn) {
      editBtn.classList.toggle('active', edit);
      editBtn.innerHTML = edit ? `${svgIcon('i-check')}<span>Готово</span>` : `${svgIcon('i-edit')}<span>Редактировать</span>`;
    }
  }
  const greet = $('#home-greeting');
  if (greet) greet.textContent = greetingLine();
  const fact = $('#home-fact');
  if (fact) fact.textContent = HOME_FACTS[(dayOfYear() + new Date().getFullYear()) % HOME_FACTS.length];
  tickClock();
}

function initHomeEvents() {
  const form = $('#home-search-form');
  if (form) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = $('#home-search-input').value.trim();
      if (!value) { $('#home-search-input').focus(); return; }
      window.mw.tabs.navigate(value);
    });
  }
  const editBtn = $('#btn-edit-tiles');
  if (editBtn) editBtn.addEventListener('click', () => {
    S.homeEditing = !S.homeEditing;
    renderHome();
    $('#home-tiles').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  const tiles = $('#home-tiles');
  if (tiles) tiles.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-tile-remove]');
    if (remove) {
      event.stopPropagation();
      const index = Number(remove.dataset.tileRemove);
      const next = S.settings.quickLinks.filter((_, i) => i !== index);
      updateSettings({ quickLinks: next });
      showToast('Ссылка удалена', 'info');
      return;
    }
    if (event.target.closest('#tile-add')) { openTileModal(null); return; }
    const tile = event.target.closest('[data-tile-index]');
    if (!tile) return;
    const index = Number(tile.dataset.tileIndex);
    const ql = S.settings.quickLinks[index];
    if (!ql) return;
    if (S.homeEditing) openTileModal(index);
    else window.mw.tabs.create({ url: ql.url, activate: true });
  });

  document.addEventListener('click', (event) => {
    const shortcut = event.target.closest('.home-shortcut');
    if (!shortcut) return;
    const action = shortcut.dataset.open;
    if (action === 'ai') openAiPanel();
    else if (action === 'services') toggleServicesPanel(true);
    else if (action === 'incognito') window.mw.window.newWindow(true);
  });
}

/* ------------------------------- Модальные окна ------------------------------- */

let modalResolve = null;

function openModal(html, className = '') {
  const overlay = $('#modal-overlay');
  const card = $('#modal-card');
  card.className = `modal-card ${className}`.trim();
  card.innerHTML = html;
  overlay.hidden = false;
  computeLayout();
  setTimeout(() => {
    const focusable = card.querySelector('input, select, textarea, button.btn-primary, button');
    if (focusable) { try { focusable.focus(); } catch { /* ignore */ } }
  }, 30);
}

function closeModal(result = false) {
  const overlay = $('#modal-overlay');
  if (!overlay || overlay.hidden) return;
  overlay.hidden = true;
  $('#modal-card').innerHTML = '';
  if (modalResolve) { const r = modalResolve; modalResolve = null; r(result); }
  computeLayout();
}

function confirmAction({ title, text, confirmLabel = 'Подтвердить', cancelLabel = 'Отмена', danger = false }) {
  return new Promise((resolve) => {
    modalResolve = resolve;
    openModal(`<h2 style="margin:0 0 8px;font-family:var(--font-display);font-size:21px">${esc(title)}</h2>
      <p style="margin:0 0 16px;color:var(--text-2);font-size:13.5px;line-height:1.55">${esc(text)}</p>
      <div class="tile-modal-actions"><span class="spacer"></span>
        <button type="button" class="btn-ghost" id="modal-cancel">${esc(cancelLabel)}</button>
        <button type="button" class="btn-primary" id="modal-confirm" ${danger ? 'style="background:linear-gradient(135deg,#ff8a8a,#e5556e);color:#fff"' : ''}>${esc(confirmLabel)}</button>
      </div>`);
    $('#modal-cancel').addEventListener('click', () => closeModal(false));
    $('#modal-confirm').addEventListener('click', () => closeModal(true));
  });
}

function openTileModal(index) {
  const existing = index == null ? null : S.settings.quickLinks[index];
  const palette = Array.from(new Set([...(existing ? [existing.color] : []), ...TILE_COLORS]));
  const selectedColor = existing ? existing.color : '#5aa9ff';
  const title = existing ? existing.title : '';
  const url = existing ? existing.url : '';
  const icon = existing ? existing.icon : '';
  openModal(`<div class="tile-modal">
    <h2>${existing ? 'Изменить ссылку' : 'Новая быстрая ссылка'}</h2>
    <p>Плитка появится на домашней странице и в левой панели браузера.</p>
    <div class="tile-preview-row"><span class="tile-icon" id="tile-preview-icon" style="--tile-color:${esc(selectedColor)}">${esc(icon || (title || 'С').charAt(0).toUpperCase())}</span><span>Так плитка будет выглядеть на новой вкладке</span></div>
    <form id="tile-form">
      <div class="form-row"><label for="tile-title">Название</label><input id="tile-title" class="input" style="width:100%" maxlength="60" value="${esc(title)}" placeholder="Например, Кинопоиск" required></div>
      <div class="form-row"><label for="tile-url">Адрес</label><input id="tile-url" class="input" style="width:100%" maxlength="500" value="${esc(url)}" placeholder="https://example.com" spellcheck="false" required></div>
      <div class="form-row"><label for="tile-icon">Символ (необязательно)</label><input id="tile-icon" class="input" style="width:100%" maxlength="4" value="${esc(icon)}" placeholder="Буква или эмодзи"></div>
      <div class="form-row"><label>Цвет</label><div class="color-swatches" id="tile-colors">${palette.map((c) => `<button type="button" class="color-swatch${c === selectedColor ? ' selected' : ''}" data-color="${esc(c)}" style="background:${esc(c)}" aria-label="Цвет ${esc(c)}"></button>`).join('')}</div></div>
      <div class="tile-modal-actions">
        ${existing ? '<button type="button" class="btn-ghost btn-danger" id="tile-delete">Удалить</button>' : ''}
        <span class="spacer"></span>
        <button type="button" class="btn-ghost" id="tile-cancel">Отмена</button>
        <button type="submit" class="btn-primary">Сохранить</button>
      </div>
    </form>
  </div>`, 'tile-modal-card');

  const titleInput = $('#tile-title');
  const iconInput = $('#tile-icon');
  const preview = $('#tile-preview-icon');
  let color = selectedColor;
  const updatePreview = () => {
    preview.textContent = (iconInput.value.trim() || titleInput.value.trim().charAt(0) || 'С').toUpperCase().slice(0, 2);
    preview.style.setProperty('--tile-color', color);
  };
  titleInput.addEventListener('input', updatePreview);
  iconInput.addEventListener('input', updatePreview);
  $('#tile-colors').addEventListener('click', (event) => {
    const sw = event.target.closest('.color-swatch');
    if (!sw) return;
    color = sw.dataset.color;
    $$('.color-swatch', $('#tile-colors')).forEach((el) => el.classList.toggle('selected', el === sw));
    updatePreview();
  });
  $('#tile-cancel').addEventListener('click', () => closeModal());
  const del = $('#tile-delete');
  if (del) del.addEventListener('click', () => {
    const next = S.settings.quickLinks.filter((_, i) => i !== index);
    closeModal();
    updateSettings({ quickLinks: next });
    showToast('Ссылка удалена', 'info');
  });
  $('#tile-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const t = titleInput.value.trim();
    let u = normalizeUrlClient($('#tile-url').value.trim());
    if (!t) { titleInput.focus(); return; }
    if (!u) { $('#tile-url').focus(); return; }
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = `https://${u}`;
    if (!/^https?:\/\//i.test(u)) { showToast('Адрес должен начинаться с http:// или https://', 'error'); return; }
    const next = [...S.settings.quickLinks];
    const item = {
      id: existing ? existing.id : `ql-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      title: t.slice(0, 60), url: u, icon: iconInput.value.trim().slice(0, 4) || t.charAt(0).toUpperCase(), color
    };
    if (existing) next[index] = item; else next.push(item);
    closeModal();
    await updateSettings({ quickLinks: next });
    showToast(existing ? 'Ссылка обновлена' : 'Ссылка добавлена', 'success');
  });
}

/* ------------------------------- Меню браузера ------------------------------- */

function closeMenu() {
  const menu = $('#menu-popover');
  if (menu && !menu.hidden) { menu.hidden = true; computeLayout(); }
}

function toggleMenu() {
  const menu = $('#menu-popover');
  const willOpen = menu.hidden;
  closeMenu();
  closeAccountPopover();
  if (!willOpen) return;
  menu.hidden = false;
  computeLayout();
}

function initMenu() {
  const btn = $('#btn-menu');
  if (btn) btn.addEventListener('click', (event) => { event.stopPropagation(); toggleMenu(); });
  const menu = $('#menu-popover');
  if (menu) menu.addEventListener('click', (event) => {
    const item = event.target.closest('.pop-item');
    if (!item) return;
    const action = item.dataset.menu;
    closeMenu();
    if (action === 'new-tab') window.mw.tabs.create({});
    else if (action === 'new-window') window.mw.window.newWindow(false);
    else if (action === 'incognito') window.mw.window.newWindow(true);
    else if (action === 'internal') openInternalPage(item.dataset.value);
    else if (action === 'services') toggleServicesPanel(true);
    else if (action === 'ai') openAiPanel();
    else if (action === 'check-updates') { openInternalPage('about'); setTimeout(() => { if (typeof checkUpdates === 'function') checkUpdates(true); }, 250); }
    else if (action === 'github') openExternal((S.appInfo && S.appInfo.github) || 'https://github.com/Max000Team/maximworld-browser');
  });
  document.addEventListener('pointerdown', (event) => {
    if (!menu || menu.hidden) return;
    if (!event.target.closest('#menu-popover') && !event.target.closest('#btn-menu')) closeMenu();
  });
}

/* ------------------------------- Сервисы: заметки, погода, игра ------------------------------- */

let notesTimer = null;
let weatherLoaded = false;

function onServicesOpened() {
  const ta = $('#notes-text');
  if (ta && document.activeElement !== ta) ta.value = S.notes.text || '';
  const city = $('#weather-city');
  if (city && !city.value) city.value = S.settings.weatherCity || 'Москва';
  if (!weatherLoaded && S.settings.weatherCity) { weatherLoaded = true; loadWeather(S.settings.weatherCity); }
}

function onNotesUpdated() {
  const ta = $('#notes-text');
  if (ta && document.activeElement !== ta) ta.value = S.notes.text || '';
  const st = $('#notes-status');
  if (st && !notesTimer) st.textContent = S.notes.savedAt ? 'Сохранено' : 'Сохраняются автоматически';
}

function renderWeather(w, error) {
  const body = $('#weather-body');
  if (!body) return;
  if (error) { body.innerHTML = `<div class="weather-error">${esc(error)}</div>`; return; }
  body.innerHTML = `<div class="weather-now">
      <div class="weather-icon" aria-hidden="true">${esc(w.icon)}</div>
      <div><div class="weather-temp">${w.temperature > 0 ? '+' : ''}${w.temperature}°</div><div class="weather-desc">${esc(w.description)}</div><div class="weather-city">${esc(w.city)}${w.country ? `, ${esc(w.country)}` : ''}</div></div>
    </div>
    <div class="weather-extra">
      <span>Ощущается ${w.apparent > 0 ? '+' : ''}${w.apparent}°</span>
      <span>Днём ${w.max > 0 ? '+' : ''}${w.max}° / ночью ${w.min > 0 ? '+' : ''}${w.min}°</span>
      <span>Влажность ${w.humidity}%</span>
      <span>Ветер ${w.wind} км/ч</span>
    </div>`;
}

async function loadWeather(city) {
  const body = $('#weather-body');
  if (body) body.innerHTML = '<div class="weather-empty">Смотрю в окно… запрашиваю прогноз.</div>';
  let res;
  try { res = await window.mw.weather.get(city); } catch (err) { res = { ok: false, error: err.message }; }
  if (!res || !res.ok) { renderWeather(null, (res && res.error) || 'Не удалось получить погоду.'); return; }
  S.weather = res;
  renderWeather(res);
}

function updateDownloadBadge() {
  const active = S.downloads.filter((d) => ['progressing', 'paused'].includes(d.state)).length;
  const badge = $('#download-badge');
  if (!badge) return;
  badge.hidden = active === 0;
  badge.textContent = String(active);
}

function initServices() {
  const note = $('#notes-text');
  if (note) note.addEventListener('input', () => {
    const st = $('#notes-status');
    if (st) st.textContent = 'Сохраняю…';
    clearTimeout(notesTimer);
    notesTimer = setTimeout(async () => {
      notesTimer = null;
      try { S.notes = await window.mw.notes.save(note.value); if (st) st.textContent = 'Сохранено'; } catch { if (st) st.textContent = 'Не удалось сохранить'; }
    }, 500);
  });
  const city = $('#weather-city');
  if (city) city.value = S.settings.weatherCity || 'Москва';
  const wform = $('#weather-form');
  if (wform) wform.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = city.value.trim();
    if (!value) { city.focus(); return; }
    weatherLoaded = true;
    loadWeather(value);
    if (value !== S.settings.weatherCity) await updateSettings({ weatherCity: value });
  });
  const closeBtn = $('#btn-services-close');
  if (closeBtn) closeBtn.addEventListener('click', () => toggleServicesPanel(false));
  initGame();
}

/* ------------------------------- Мини-игра «Снежный тир» ------------------------------- */

const GAME_W = 540;
const GAME_H = 360;

function gameState() {
  if (!S.game) S.game = { running: false, score: 0, timeLeft: 30, flakes: [], lastTs: 0, raf: null, timer: null, spawnIn: 0, elapsed: 0, pops: [] };
  return S.game;
}

function drawSnowflakeShape(ctx, x, y, r, rot, color, alpha = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.4, r * 0.12);
  ctx.lineCap = 'round';
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(-r * 0.26, -r * 0.78);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(r * 0.26, -r * 0.78);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGameFrame() {
  const canvas = $('#game-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const g = gameState();
  const grad = ctx.createLinearGradient(0, 0, 0, GAME_H);
  grad.addColorStop(0, '#1b3f80');
  grad.addColorStop(0.55, '#0b1f47');
  grad.addColorStop(1, '#07132c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, GAME_W, GAME_H);
  // Далёкие звёзды.
  ctx.fillStyle = 'rgba(210,232,255,.55)';
  for (let i = 0; i < 34; i++) {
    const x = (i * 149 + 37) % GAME_W;
    const y = (i * 83 + 19) % (GAME_H - 80);
    const r = 0.6 + ((i * 7) % 5) * 0.22;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  // Луна.
  ctx.save();
  ctx.shadowColor = 'rgba(255,225,150,.8)'; ctx.shadowBlur = 30;
  ctx.fillStyle = '#ffe6a8'; ctx.beginPath(); ctx.arc(GAME_W - 70, 60, 22, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // Сугроб.
  ctx.fillStyle = 'rgba(220,240,255,.16)';
  ctx.beginPath(); ctx.moveTo(0, GAME_H); ctx.quadraticCurveTo(GAME_W * 0.25, GAME_H - 44, GAME_W * 0.55, GAME_H - 12); ctx.quadraticCurveTo(GAME_W * 0.8, GAME_H - 40, GAME_W, GAME_H - 16); ctx.lineTo(GAME_W, GAME_H); ctx.closePath(); ctx.fill();
  const flakeColors = ['#e8f7ff', '#bfe9ff', '#ffe3a8', '#ffc7dd'];
  for (const f of g.flakes) drawSnowflakeShape(ctx, f.x, f.y, f.r, f.rot, f.color || flakeColors[0], 1);
  // Вспышки от попаданий.
  for (const p of g.pops) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life / 0.35);
    ctx.fillStyle = '#ffe9a8';
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8;
      ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * (1 - p.life / 0.35) * 26, p.y + Math.sin(a) * (1 - p.life / 0.35) * 26, 2.1, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

function gameLoop(ts) {
  const g = gameState();
  if (!g.running) return;
  const dt = Math.min(0.05, (ts - (g.lastTs || ts)) / 1000);
  g.lastTs = ts;
  g.elapsed += dt;
  g.spawnIn -= dt;
  if (g.spawnIn <= 0) {
    const r = 14 + Math.random() * 13;
    g.flakes.push({
      x: 30 + Math.random() * (GAME_W - 60), y: -r - 6, r,
      vy: 62 + Math.random() * 58 + g.elapsed * 1.7,
      vx: (Math.random() - 0.5) * 44, rot: Math.random() * Math.PI, vrot: (Math.random() - 0.5) * 1.5,
      color: ['#e8f7ff', '#bfe9ff', '#ffe3a8', '#ffc7dd'][Math.floor(Math.random() * 4)]
    });
    g.spawnIn = Math.max(0.24, 0.72 - g.elapsed * 0.014);
  }
  for (const f of g.flakes) {
    f.y += f.vy * dt; f.x += Math.sin(g.elapsed * 1.3 + f.rot) * 14 * dt + f.vx * dt; f.rot += f.vrot * dt;
  }
  g.flakes = g.flakes.filter((f) => f.y < GAME_H + f.r + 12);
  for (const p of g.pops) p.life -= dt;
  g.pops = g.pops.filter((p) => p.life > 0);
  drawGameFrame();
  g.raf = requestAnimationFrame(gameLoop);
}

function gameEnd() {
  const g = gameState();
  g.running = false;
  if (g.raf) cancelAnimationFrame(g.raf);
  g.raf = null;
  if (g.timer) clearInterval(g.timer);
  g.timer = null;
  drawGameFrame();
  const overlay = $('#game-overlay');
  if (overlay) {
    overlay.classList.remove('hidden');
    overlay.innerHTML = `<b style="font-size:17px;color:#fff">Ваш результат: ${g.score}</b><span>${g.score >= 180 ? 'Снежный снайпер! Настоящий новогодний рекорд.' : g.score >= 100 ? 'Отличный результат! Попробуйте побить свой рекорд.' : 'Неплохо! Чем крупнее снежинка, тем больше очков.'}</span><button class="btn-primary" id="game-start" type="button">Играть ещё</button>`;
    const btn = $('#game-start');
    if (btn) btn.addEventListener('click', gameStart);
  }
}

function gameStart() {
  const g = gameState();
  if (g.running) return;
  g.running = true; g.score = 0; g.timeLeft = 30; g.elapsed = 0; g.spawnIn = 0; g.flakes = []; g.pops = []; g.lastTs = 0;
  const overlay = $('#game-overlay');
  if (overlay) overlay.classList.add('hidden');
  $('#game-score').textContent = '0';
  $('#game-time').textContent = '30';
  g.timer = setInterval(() => {
    g.timeLeft = Math.max(0, g.timeLeft - 1);
    const t = $('#game-time');
    if (t) t.textContent = String(g.timeLeft);
    if (g.timeLeft <= 0) gameEnd();
  }, 1000);
  drawGameFrame();
  g.raf = requestAnimationFrame(gameLoop);
}

function initGame() {
  const canvas = $('#game-canvas');
  if (!canvas) return;
  drawGameFrame();
  canvas.addEventListener('pointerdown', (event) => {
    const g = gameState();
    if (!g.running) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * GAME_W;
    const y = ((event.clientY - rect.top) / rect.height) * GAME_H;
    for (let i = g.flakes.length - 1; i >= 0; i--) {
      const f = g.flakes[i];
      const dx = x - f.x; const dy = y - f.y;
      if (dx * dx + dy * dy <= (f.r + 7) * (f.r + 7)) {
        const points = f.r >= 23 ? 20 : f.r >= 18 ? 15 : 10;
        g.score += points;
        g.pops.push({ x: f.x, y: f.y, life: 0.35 });
        g.flakes.splice(i, 1);
        $('#game-score').textContent = String(g.score);
        break;
      }
    }
  });
  const start = $('#game-start');
  if (start) start.addEventListener('click', gameStart);
}
