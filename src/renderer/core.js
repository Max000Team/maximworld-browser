/* MaximWorld Browser — ядро интерфейса: состояние, вкладки, омнибокс, раскладка, события */
'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

/** Глобальное состояние оболочки. */
const S = {
  settings: null,
  tabsState: { tabs: [], activeId: null, incognito: false, maximized: false, rev: 0 },
  bookmarks: [],
  history: [],
  downloads: [],
  notes: { text: '', savedAt: 0 },
  aiHistory: [],
  auth: null,
  appInfo: null,
  servicesOpen: false,
  aiOpen: false,
  aiDocked: false,
  servicesDocked: false,
  omniItems: [],
  omniIndex: -1,
  omniSeq: 0,
  omniDropOpen: false,
  currentInternal: { tabId: null, key: null },
  pendingTabs: new Set(),
  homeEditing: false,
  vpn: { enabled: false, location: 'msk', status: 'disconnected', progress: 0, locations: [] },
  updates: { currentVersion: '', latestVersion: '', updateAvailable: false, changelog: { versions: [] }, lastCheck: null, checking: false, error: null },
  renderedTabs: new Set(),
  aiPending: false,
  authPendingProvider: null,
  authWaitingVisible: false,
  clockTimer: null,
  game: null
};

const INTERNAL_TITLES = {
  home: 'Новая вкладка', settings: 'Настройки', bookmarks: 'Закладки', history: 'История',
  downloads: 'Загрузки', vpn: 'VPN', about: 'О программе', auth: 'Вход в аккаунт'
};
const INTERNAL_ICONS = {
  home: 'i-home', settings: 'i-settings', bookmarks: 'i-bookmark', history: 'i-history',
  downloads: 'i-download', vpn: 'i-shield', about: 'i-about', auth: 'i-user'
};
const SEARCH_LABELS = { maximworld: 'MaximWorld Search', yandex: 'Яндекс', google: 'Google' };

/* ------------------------------- Утилиты ------------------------------- */

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function svgIcon(name, extraClass = '') {
  return `<svg class="icon ${extraClass}" aria-hidden="true"><use href="#${name}"></use></svg>`;
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return String(url || ''); }
}

function isHttp(url) { return /^https?:\/\//i.test(String(url || '')); }

function normalizeUrlClient(raw) {
  let url = String(raw || '').trim();
  if (!url) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return url;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url)) return `http://${url}`;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/i.test(url) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(url)) return `https://${url}`;
  return url;
}

function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} КБ`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} МБ`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} ГБ`;
}

function pluralDays(n) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'день';
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return 'дня';
  return 'дней';
}

function daysToNewYear(now = new Date()) {
  const year = now.getFullYear();
  const next = new Date(year + 1, 0, 1, 0, 0, 0);
  const days = Math.max(1, Math.ceil((next.getTime() - now.getTime()) / 86400000));
  const start = new Date(year, 0, 1, 0, 0, 0);
  const total = next.getTime() - start.getTime();
  const passed = now.getTime() - start.getTime();
  return { days, year: year + 1, progress: Math.max(0, Math.min(100, (passed / total) * 100)) };
}

function fmtRelative(ts) {
  const diff = Date.now() - ts;
  if (diff < 60000) return 'только что';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} мин назад`;
  const d = new Date(ts);
  const today = new Date();
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `сегодня, ${time}`;
  return `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}, ${time}`;
}

function dayGroupLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Сегодня';
  if (d.toDateString() === yesterday.toDateString()) return 'Вчера';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'long' });
}

function showToast(message, kind = 'info') {
  const wrap = $('#toasts');
  if (!wrap) return;
  const icons = { info: '❄', success: '✓', error: '!', gold: '★' };
  const node = document.createElement('div');
  node.className = `toast ${kind}`;
  node.innerHTML = `<span class="toast-ico">${icons[kind] || icons.info}</span><span>${esc(message)}</span>`;
  wrap.appendChild(node);
  setTimeout(() => node.remove(), 4200);
}

async function openExternal(url) {
  if (!url) return;
  const res = await window.mw.app.openExternal(url).catch(() => ({ ok: false }));
  if (res && res.ok === false) showToast(res.error || 'Не удалось открыть ссылку', 'error');
}

async function updateSettings(patch) {
  const res = await window.mw.settings.update(patch).catch((err) => ({ ok: false, error: err.message }));
  if (!res || !res.ok) { showToast((res && res.error) || 'Не удалось сохранить настройки', 'error'); return null; }
  S.settings = res.settings;
  applySettings();
  return res.settings;
}

function activeTab() {
  return S.tabsState.tabs.find((t) => t.id === S.tabsState.activeId) || null;
}

function brandColorFor(text) {
  const palette = ['#5aa9ff', '#7b61ff', '#2aabee', '#ff7aa8', '#5ee6a8', '#ff9f43', '#ff5f6d', '#38bdf8'];
  let hash = 0;
  for (const ch of String(text || '?')) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}

/* ------------------------------- Тема и оформление ------------------------------- */

function applySettings() {
  const s = S.settings;
  if (!s) return;
  const light = s.theme === 'light-winter';
  document.body.classList.toggle('theme-light-winter', light);
  document.body.classList.toggle('theme-newyear-dark', !light);
  if (window.MWSnow) {
    window.MWSnow.setIntensity(s.snowIntensity);
    window.MWSnow.setTheme(light);
  }
  renderRailQuick();
  if (typeof renderHome === 'function') renderHome();
  if (typeof syncSettingsForm === 'function') syncSettingsForm();
  if (typeof syncAiModeUi === 'function') syncAiModeUi();
  drawGarland();
}

/* ------------------------------- Гирлянда ------------------------------- */

let garlandWidth = 0;
function drawGarland() {
  const svg = $('#garland');
  if (!svg) return;
  const w = Math.max(320, window.innerWidth);
  if (Math.abs(w - garlandWidth) < 2 && svg.childNodes.length) return;
  garlandWidth = w;
  const h = 28;
  const swag = w < 900 ? 112 : 148;
  const segments = Math.ceil(w / swag);
  const step = w / segments;
  let path = `M0 5`;
  for (let i = 0; i < segments; i++) {
    const x0 = i * step;
    path += ` Q ${(x0 + step / 2).toFixed(1)} 39 ${(x0 + step).toFixed(1)} 5`;
  }
  const colors = ['#ffd166', '#ff7aa8', '#7ed6ff', '#8ee6b8', '#ffb36b'];
  let bulbs = '';
  let idx = 0;
  for (let i = 0; i < segments; i++) {
    const x0 = i * step;
    for (const t of [0.18, 0.36, 0.5, 0.64, 0.82]) {
      const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * (x0 + step / 2) + t * t * (x0 + step);
      const y = (1 - t) * (1 - t) * 5 + 2 * (1 - t) * t * 39 + t * t * 5;
      const color = colors[idx % colors.length];
      const delay = -((idx * 0.47) % 3.2).toFixed(2);
      bulbs += `<g class="bulb" style="animation-delay:${delay}s"><circle cx="${x.toFixed(1)}" cy="${(y + 2.2).toFixed(1)}" r="5.2" fill="${color}" class="bulb-glow"/><circle cx="${x.toFixed(1)}" cy="${(y + 2.2).toFixed(1)}" r="2.05" fill="${color}"/><circle cx="${(x - 0.6).toFixed(1)}" cy="${(y + 1.6).toFixed(1)}" r="0.65" fill="#fff" opacity=".8"/></g>`;
      idx++;
    }
  }
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.innerHTML = `<path class="wire" d="${path}"/>${bulbs}`;
}

/* ------------------------------- Вкладки ------------------------------- */

function faviconHtml(tab, cls = 'tab-favicon') {
  if (tab.internal) return `<span class="${cls}">${svgIcon(INTERNAL_ICONS[tab.internal] || 'i-snow')}</span>`;
  if (tab.isLoading) return `<span class="${cls}"><span class="tab-spinner"></span></span>`;
  const letter = (hostOf(tab.url) || '?').charAt(0).toUpperCase();
  if (tab.favicon) return `<span class="${cls}" data-fallback-text="${esc(letter)}" style="background:${brandColorFor(hostOf(tab.url))};color:#fff;font-size:10px;font-weight:800"><img src="${esc(tab.favicon)}" data-fallback alt="" draggable="false"></span>`;
  return `<span class="${cls}" style="background:${brandColorFor(hostOf(tab.url))};color:#fff;font-size:10px;font-weight:800">${esc(letter)}</span>`;
}

/** Аккуратно скрывает не загрузившиеся favicon/аватары (без inline-обработчиков из-за CSP). */
function wireImageFallbacks(root = document) {
  $$('img[data-fallback]', root).forEach((img) => {
    if (img.dataset.fallbackWired) return;
    img.dataset.fallbackWired = '1';
    const fail = () => {
      const parent = img.parentElement;
      if (parent && parent.dataset.fallbackText != null) {
        parent.textContent = parent.dataset.fallbackText;
        parent.style.display = 'grid';
        parent.style.placeItems = 'center';
        parent.style.color = '#fff';
        parent.style.fontWeight = '800';
      } else if (parent) {
        img.remove();
      }
    };
    img.addEventListener('error', fail, { once: true });
    if (img.complete && img.naturalWidth === 0) fail();
  });
}

function renderTabs() {
  const wrap = $('#tabs');
  if (!wrap) return;
  const tabs = S.tabsState.tabs;
  const liveIds = new Set(tabs.map((t) => t.id));
  for (const id of Array.from(S.renderedTabs)) if (!liveIds.has(id)) S.renderedTabs.delete(id);

  wrap.innerHTML = tabs.map((tab) => {
    const isNew = !S.renderedTabs.has(tab.id);
    if (isNew) S.renderedTabs.add(tab.id);
    const label = tab.title || hostOf(tab.url) || 'Новая вкладка';
    return `<div class="tab${tab.id === S.tabsState.activeId ? ' active' : ''}${isNew ? ' tab-enter' : ''}${tab.error ? ' has-error' : ''}" data-tab-id="${esc(tab.id)}" role="tab" aria-selected="${tab.id === S.tabsState.activeId}" title="${esc(label)}${tab.url ? `\n${esc(tab.url)}` : ''}">
      ${faviconHtml(tab)}
      <span class="tab-title">${esc(label)}</span>
      <button class="tab-close" data-tab-close="${esc(tab.id)}" title="Закрыть вкладку" aria-label="Закрыть вкладку">${svgIcon('i-close')}</button>
    </div>`;
  }).join('');
  wireImageFallbacks(wrap);
}

function renderToolbar() {
  const tab = activeTab();
  const input = $('#omnibox-input');
  const star = $('#btn-omni-star');
  const lead = $('#omni-lead');
  const back = $('#btn-back');
  const fwd = $('#btn-forward');
  const reloadIcon = $('#reload-icon');

  back.disabled = !(tab && tab.canGoBack);
  fwd.disabled = !(tab && tab.canGoForward);
  reloadIcon.innerHTML = `<use href="#${tab && tab.isLoading ? 'i-close' : 'i-reload'}"></use>`;
  $('#btn-reload').title = tab && tab.isLoading ? 'Остановить загрузку' : 'Обновить (Ctrl+R)';

  const canBookmark = Boolean(tab && !tab.internal && isHttp(tab.url));
  star.disabled = !canBookmark;
  star.classList.toggle('active', Boolean(canBookmark && tab.bookmarked));
  star.title = canBookmark ? (tab.bookmarked ? 'Удалить из закладок' : 'Добавить в закладки (Ctrl+D)') : 'Закладки доступны на веб-страницах';

  if (document.activeElement !== input) {
    if (!tab || (tab.internal === 'home')) input.value = '';
    else if (tab.internal) input.value = tab.url;
    else input.value = tab.url || '';
  }
  if (tab && tab.internal) {
    lead.className = 'omni-lead internal';
    lead.innerHTML = svgIcon(tab.internal === 'home' ? 'i-search' : (INTERNAL_ICONS[tab.internal] || 'i-snow'));
  } else if (tab && /^https:/i.test(tab.url)) {
    lead.className = 'omni-lead secure';
    lead.innerHTML = svgIcon('i-shield');
  } else if (tab && tab.url) {
    lead.className = 'omni-lead';
    lead.innerHTML = svgIcon('i-info');
  } else {
    lead.className = 'omni-lead';
    lead.innerHTML = svgIcon('i-search');
  }

  const incognito = S.tabsState.incognito;
  $('#incognito-pill').hidden = !incognito;
  document.body.classList.toggle('is-incognito', incognito);
  const maxUse = $('#btn-max use');
  if (maxUse) maxUse.setAttribute('href', S.tabsState.maximized ? '#i-restore' : '#i-maximize');
  $('#btn-max').title = S.tabsState.maximized ? 'Восстановить' : 'Развернуть';

  const servicesBtn = $('#btn-services');
  if (servicesBtn) servicesBtn.classList.toggle('active', S.servicesOpen);
  const aiBtn = $('#btn-ai');
  if (aiBtn) aiBtn.classList.toggle('active', S.aiOpen);
}

function renderActiveTabContent() {
  const tab = activeTab();
  const root = $('#internal-root');
  const underlay = $('#view-underlay');
  if (!tab) { computeLayout(); return; }

  if (tab.internal) {
    root.hidden = false;
    underlay.style.display = 'none';
    const changed = !S.currentInternal || S.currentInternal.tabId !== tab.id || S.currentInternal.key !== tab.internal;
    S.currentInternal = { tabId: tab.id, key: tab.internal };
    activateInternalPage(tab.internal, tab, changed);
  } else {
    root.hidden = true;
    S.currentInternal = { tabId: null, key: null };
    underlay.style.display = 'grid';
    renderUnderlay(tab);
  }
  computeLayout();
}

function renderUnderlay(tab) {
  const inner = $('#underlay-inner');
  if (!inner) return;
  if (tab.error) {
    inner.innerHTML = `<div class="error-card">
      <div class="error-orb">❄</div>
      <h2>Страница не открылась</h2>
      <p>${esc(tab.error)}</p>
      <div class="error-url" title="${esc(tab.url)}">${esc(tab.url)}</div>
      <div class="error-actions">
        <button class="btn-primary" type="button" id="error-retry">Повторить</button>
        <button class="btn-ghost" type="button" id="error-home">На домашнюю</button>
      </div>
    </div>`;
    const retry = $('#error-retry');
    if (retry) retry.addEventListener('click', () => window.mw.tabs.reload());
    const home = $('#error-home');
    if (home) home.addEventListener('click', () => window.mw.tabs.home());
    return;
  }
  inner.innerHTML = `<div class="underlay-brand"><img src="../../assets/icons/icon-128.png" alt=""><b>MAXIMWORLD</b></div>
    <div class="underlay-title">${esc(tab.title || hostOf(tab.url))}</div>
    <div class="underlay-spinner" aria-hidden="true"></div>`;
}

function applyTabsState(next, initial = false) {
  if (!next) return;
  S.tabsState = next;
  renderTabs();
  renderToolbar();
  renderActiveTabContent();
  updateOverlayModes();
  if (typeof renderAccount === 'function') renderAccount();
  if (typeof updateAiContextHints === 'function') updateAiContextHints();
}

/* ------------------------------- Омнибокс ------------------------------- */

function omniItemIcon(item) {
  const kind = item.type;
  if (kind === 'search') return `<span class="omni-item-icon">${svgIcon('i-search')}</span>`;
  if (kind === 'internal') return `<span class="omni-item-icon" style="color:var(--accent)">${svgIcon(item.icon || 'i-snow')}</span>`;
  if (kind === 'url') return `<span class="omni-item-icon" style="color:var(--accent)">${svgIcon('i-globe')}</span>`;
  if (item.icon) return `<span class="omni-item-icon colored" style="--ic:${esc(item.color || brandColorFor(item.title))}">${esc(item.icon)}</span>`;
  const host = hostOf(item.url || item.title);
  return `<span class="omni-item-icon" style="background:${brandColorFor(host)};color:#fff;font-weight:800">${esc((host || '?').charAt(0).toUpperCase())}</span>`;
}

function omniItemTag(item, engineLabel) {
  if (item.type === 'search') return `<span class="omni-item-tag">${esc(engineLabel || SEARCH_LABELS[S.settings.searchEngine] || 'Поиск')}</span>`;
  const tags = { quick: 'Быстрая ссылка', history: 'История', bookmark: 'Закладка', internal: 'Браузер', url: 'Адрес' };
  return `<span class="omni-item-tag">${tags[item.type] || ''}</span>`;
}

function renderOmniDropdown(engineLabel) {
  const drop = $('#omni-dropdown');
  const input = $('#omnibox-input');
  if (!S.omniDropOpen) { drop.hidden = true; return; }
  if (!S.omniItems.length) {
    drop.innerHTML = `<div class="omni-empty">Ничего не найдено. Нажмите Enter, чтобы найти «${esc(input.value.trim())}» в ${esc(engineLabel || 'поиске')}.</div>`;
  } else {
    drop.innerHTML = S.omniItems.map((item, i) => `<div class="omni-item${i === S.omniIndex ? ' active' : ''}" data-omni-index="${i}" role="option" aria-selected="${i === S.omniIndex}">
      ${omniItemIcon(item)}
      <div class="omni-item-text"><div class="omni-item-title">${esc(item.title)}</div><div class="omni-item-sub">${esc(item.subtitle || '')}</div></div>
      ${omniItemTag(item, engineLabel)}
    </div>`).join('');
  }
  drop.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  const activeEl = drop.querySelector('.omni-item.active');
  if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
  computeLayout();
}

async function loadOmniboxSuggestions(query) {
  const seq = ++S.omniSeq;
  try {
    const res = await window.mw.tabs.suggest(query || '');
    if (seq !== S.omniSeq) return;
    S.omniItems = Array.isArray(res?.items) ? res.items : [];
    S.omniIndex = -1;
    renderOmniDropdown(res?.engineLabel || '');
  } catch { /* ignore */ }
}

function openOmniboxDropdown() {
  S.omniDropOpen = true;
  loadOmniboxSuggestions($('#omnibox-input').value.trim());
}

function closeOmniboxDropdown(blur = false) {
  if (!S.omniDropOpen) { if (blur) $('#omnibox-input').blur(); return; }
  S.omniDropOpen = false;
  S.omniItems = [];
  S.omniIndex = -1;
  const drop = $('#omni-dropdown');
  drop.hidden = true;
  $('#omnibox-input').setAttribute('aria-expanded', 'false');
  if (blur) $('#omnibox-input').blur();
  computeLayout();
}

function chooseOmniItem(index) {
  const item = S.omniItems[index];
  if (!item) return;
  const input = $('#omnibox-input');
  closeOmniboxDropdown();
  input.blur();
  window.mw.tabs.navigate(item.url);
}

function initOmnibox() {
  const input = $('#omnibox-input');
  const wrap = $('#omnibox-wrap');

  input.addEventListener('focus', () => {
    setTimeout(() => input.select(), 0);
    openOmniboxDropdown();
  });
  input.addEventListener('click', () => { if (!S.omniDropOpen) openOmniboxDropdown(); });
  input.addEventListener('input', () => {
    S.omniDropOpen = true;
    loadOmniboxSuggestions(input.value.trim());
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!S.omniDropOpen) { openOmniboxDropdown(); return; }
      S.omniIndex = Math.min(S.omniItems.length - 1, S.omniIndex + 1);
      renderOmniDropdown('');
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      S.omniIndex = Math.max(-1, S.omniIndex - 1);
      renderOmniDropdown('');
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (S.omniDropOpen && S.omniIndex >= 0 && S.omniItems[S.omniIndex]) chooseOmniItem(S.omniIndex);
      else {
        const value = input.value.trim();
        if (!value) return;
        closeOmniboxDropdown();
        input.blur();
        window.mw.tabs.navigate(value);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeOmniboxDropdown(true);
    }
  });
  $('#omni-dropdown').addEventListener('mousedown', (event) => {
    const item = event.target.closest('.omni-item');
    if (!item) return;
    event.preventDefault();
    chooseOmniItem(Number(item.dataset.omniIndex));
  });
  document.addEventListener('pointerdown', (event) => {
    if (S.omniDropOpen && !wrap.contains(event.target)) closeOmniboxDropdown(false);
  });
}

/* ------------------------------- Раскладка и WebContentsView ------------------------------- */

let layoutQueued = false;
let lastLayoutKey = '';

function anyOverlayCoveringContent() {
  if (S.omniDropOpen) return true;
  const authScreen = $('#auth-screen');
  if (authScreen && !authScreen.hidden) return true;
  const waiting = $('#auth-waiting');
  if (waiting && !waiting.hidden) return true;
  const modal = $('#modal-overlay');
  if (modal && !modal.hidden) return true;
  if (S.aiOpen && !S.aiDocked) return true;
  if (S.servicesOpen && !S.servicesDocked) return true;
  const menu = $('#menu-popover');
  if (menu && !menu.hidden) return true;
  const acc = $('#account-popover');
  if (acc && !acc.hidden) return true;
  return false;
}

function updateOverlayModes() {
  const w = window.innerWidth;
  S.servicesDocked = S.servicesOpen && w >= 1000;
  S.aiDocked = S.aiOpen && w >= (S.servicesDocked ? 1280 : 1080);
  const services = $('#services-panel');
  const ai = $('#ai-panel');
  if (services) {
    services.classList.toggle('open', S.servicesOpen);
    services.classList.toggle('overlay', S.servicesOpen && !S.servicesDocked);
    services.setAttribute('aria-hidden', String(!S.servicesOpen));
  }
  if (ai) {
    ai.classList.toggle('open', S.aiOpen);
    ai.classList.toggle('overlay', S.aiOpen && !S.aiDocked);
    ai.setAttribute('aria-hidden', String(!S.aiOpen));
  }
  computeLayout();
}

function computeLayout() {
  if (layoutQueued) return;
  layoutQueued = true;
  requestAnimationFrame(async () => {
    layoutQueued = false;
    const host = $('#content-host');
    if (!host) return;
    const rect = host.getBoundingClientRect();
    const tab = activeTab();
    const overlay = anyOverlayCoveringContent();
    const hasError = Boolean(tab && tab.error && !tab.internal);
    const visible = Boolean(tab && !tab.internal && !overlay && !hasError && rect.width > 12 && rect.height > 12);
    const layout = { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height), visible };
    const key = `${layout.x},${layout.y},${layout.width},${layout.height},${layout.visible},${tab?.id || ''}`;
    if (key === lastLayoutKey) return;
    lastLayoutKey = key;
    try { await window.mw.tabs.setLayout(layout); } catch { /* ignore */ }
  });
}

function initLayoutObservers() {
  const host = $('#content-host');
  if (host && 'ResizeObserver' in window) {
    const ro = new ResizeObserver(() => computeLayout());
    ro.observe(host);
  }
  window.addEventListener('resize', () => {
    garlandWidth = 0;
    drawGarland();
    updateOverlayModes();
  });
}

/* ------------------------------- Верхние кнопки и вкладки ------------------------------- */

function initChromeEvents() {
  $('#btn-min').addEventListener('click', () => window.mw.window.minimize());
  $('#btn-max').addEventListener('click', () => window.mw.window.toggleMaximize());
  $('#btn-close').addEventListener('click', () => window.mw.window.close());
  $('#btn-new-tab').addEventListener('click', () => window.mw.tabs.create({}));
  $('#btn-brand').addEventListener('click', () => openInternalPage('home'));
  $('#btn-rail-downloads').addEventListener('click', () => openInternalPage('downloads'));
  $('#btn-back').addEventListener('click', () => window.mw.tabs.back());
  $('#btn-forward').addEventListener('click', () => window.mw.tabs.forward());
  $('#btn-reload').addEventListener('click', () => window.mw.tabs.reload());
  $('#btn-home').addEventListener('click', () => window.mw.tabs.home());
  $('#btn-omni-star').addEventListener('click', () => window.mw.bookmarks.toggle({}));

  $('#tabs').addEventListener('click', (event) => {
    const closeBtn = event.target.closest('[data-tab-close]');
    if (closeBtn) {
      event.stopPropagation();
      const id = closeBtn.dataset.tabClose;
      const tabEl = closeBtn.closest('.tab');
      if (tabEl) tabEl.classList.add('closing');
      setTimeout(() => window.mw.tabs.close(id), 170);
      return;
    }
    const tabEl = event.target.closest('.tab');
    if (tabEl) window.mw.tabs.activate(tabEl.dataset.tabId);
  });
  $('#tabs').addEventListener('auxclick', (event) => {
    if (event.button !== 1) return;
    const tabEl = event.target.closest('.tab');
    if (tabEl) window.mw.tabs.close(tabEl.dataset.tabId);
  });

  $('#rail').addEventListener('click', (event) => {
    const link = event.target.closest('.rail-link');
    if (link && link.dataset.url) { window.mw.tabs.create({ url: link.dataset.url }); return; }
    const btn = event.target.closest('.rail-btn');
    if (!btn) return;
    if (btn.id === 'btn-services') { toggleServicesPanel(); return; }
    if (btn.dataset.internal) openInternalPage(btn.dataset.internal);
  });

  $('#rail-quick').addEventListener('contextmenu', (event) => {
    const link = event.target.closest('.rail-link');
    if (!link) return;
    event.preventDefault();
    window.mw.tabs.create({ url: link.dataset.url, activate: false });
  });
}

function openInternalPage(key) {
  const existing = S.tabsState.tabs.find((t) => t.internal === key);
  if (existing) return window.mw.tabs.activate(existing.id);
  return window.mw.tabs.create({ url: `maximworld://${key}` });
}

function toggleServicesPanel(force) {
  S.servicesOpen = typeof force === 'boolean' ? force : !S.servicesOpen;
  updateOverlayModes();
  renderToolbar();
  if (S.servicesOpen && typeof onServicesOpened === 'function') onServicesOpened();
}

/* ------------------------------- Команды главного процесса и данные ------------------------------- */

function handleCommand(payload) {
  if (!payload || !payload.command) return;
  switch (payload.command) {
    case 'focus-omnibox':
      if (S.aiOpen && !S.aiDocked) closeAiPanel();
      $('#omnibox-input').focus();
      break;
    case 'toggle-ai':
      toggleAiPanel();
      break;
    case 'escape':
      if (typeof handleEscape === 'function') handleEscape();
      break;
    case 'toast':
      showToast(payload.message || '', payload.type || 'info');
      break;
    case 'hover-url': {
      const pill = $('#status-pill');
      if (payload.url) { pill.textContent = payload.url; pill.hidden = false; } else pill.hidden = true;
      break;
    }
    default: break;
  }
}

function handleDataEvent(message) {
  if (!message || !message.type) return;
  const { type, payload } = message;
  if (type === 'settings') { S.settings = payload; applySettings(); }
  else if (type === 'bookmarks') { S.bookmarks = payload || []; if (typeof onBookmarksUpdated === 'function') onBookmarksUpdated(); }
  else if (type === 'history') { S.history = payload || []; if (typeof onHistoryUpdated === 'function') onHistoryUpdated(); }
  else if (type === 'downloads') { S.downloads = payload || []; if (typeof onDownloadsUpdated === 'function') onDownloadsUpdated(); }
  else if (type === 'notes') { S.notes = payload || { text: '' }; if (typeof onNotesUpdated === 'function') onNotesUpdated(); }
  else if (type === 'ai-history') { S.aiHistory = payload || []; if (typeof onAiHistoryUpdated === 'function') onAiHistoryUpdated(); }
  else if (type === 'auth') { if (typeof onAuthUpdated === 'function') onAuthUpdated(payload); }
  else if (type === 'sync') { if (typeof onSyncResult === 'function') onSyncResult(payload); }
}

/* ------------------------------- Запуск ------------------------------- */

async function initApp() {
  try {
    const [settings, tabsState, bookmarks, history, downloads, notes, auth, appInfo, aiHistory, updatesState, vpnState] = await Promise.all([
      window.mw.settings.get(),
      window.mw.tabs.getState(),
      window.mw.bookmarks.list(),
      window.mw.history.list(),
      window.mw.downloads.list(),
      window.mw.notes.get(),
      window.mw.auth.status(),
      window.mw.app.info(),
      window.mw.ai.history(),
      window.mw.updates.get().catch(() => null),
      window.mw.vpn.state().catch(() => null)
    ]);
    S.settings = settings;
    S.updates = updatesState || S.updates;
    S.vpn = vpnState || S.vpn;
    S.bookmarks = bookmarks || [];
    S.history = history || [];
    S.downloads = downloads || [];
    S.notes = notes || { text: '' };
    S.auth = auth || null;
    S.appInfo = appInfo || null;
    S.aiHistory = aiHistory || [];
    applySettings();
    initChromeEvents();
    initOmnibox();
    if (typeof initPages === 'function') initPages();
    if (typeof initAi === 'function') initAi();
    if (typeof initAuth === 'function') initAuth();
    if (typeof renderAccount === 'function') renderAccount();
    initLayoutObservers();
    applyTabsState(tabsState, true);
    drawGarland();
    startClock();
    updateOverlayModes();
    computeLayout();

    window.mw.tabs.onState((next) => applyTabsState(next));
    window.mw.onData(handleDataEvent);
    window.mw.onCommand(handleCommand);
    if (typeof onAuthProgress === 'function') window.mw.onAuthProgress(onAuthProgress);

    if (typeof bootAuthScreen === 'function') bootAuthScreen();
    window.mw.window.isMaximized().then((max) => { S.tabsState.maximized = Boolean(max); renderToolbar(); }).catch(() => {});
  } catch (err) {
    console.error('[MaximWorld] Ошибка инициализации интерфейса:', err);
    showToast('Не удалось запустить интерфейс: ' + (err.message || err), 'error');
  }
}

document.addEventListener('DOMContentLoaded', initApp);
