/*
 * MaximWorld Browser — главный процесс Electron.
 * Управляет окнами, вкладками (WebContentsView), историей, закладками,
 * загрузками, AI-помощником, OAuth-входом и синхронизацией.
 */
'use strict';

const {
  app, BrowserWindow, WebContentsView, ipcMain, session, shell, Menu
} = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const config = require('./config');
const { data, normalizeUrl } = require('./store');
const ai = require('./ai');
const oauth = require('./oauth');
const updates = require('./updates');
const vpn = require('./vpn');
const { createSyncManager } = require('./sync');

const isDev = process.argv.includes('--dev');
const screenshotMode = process.argv.includes('--screenshots');
const smokeMode = process.argv.includes('--smoke');
const noSingleInstance = process.argv.includes('--allow-multiple');
const dataDirArg = process.argv.find((a) => a.startsWith('--data-dir='));

if (dataDirArg) {
  const dir = path.resolve(dataDirArg.slice('--data-dir='.length));
  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
} else if (screenshotMode) {
  const dir = path.join(app.getPath('temp'), `maximworld-screenshots-${Date.now()}`);
  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
} else if (smokeMode) {
  const dir = path.join(app.getPath('temp'), `maximworld-smoke-${Date.now()}`);
  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
  const downloadsDir = path.join(dir, 'downloads');
  fs.mkdirSync(downloadsDir, { recursive: true });
  app.setPath('downloads', downloadsDir);
}

if (process.platform === 'win32') app.setAppUserModelId('ru.maximworld.browser');

const gotLock = (!screenshotMode && !smokeMode && !noSingleInstance) ? app.requestSingleInstanceLock() : true;
if (!gotLock) {
  app.quit();
}

/* ------------------------------- Константы ------------------------------- */

const INTERNAL_META = {
  home: { title: 'Новая вкладка' },
  settings: { title: 'Настройки' },
  bookmarks: { title: 'Закладки' },
  history: { title: 'История' },
  downloads: { title: 'Загрузки' },
  vpn: { title: 'VPN' },
  about: { title: 'О программе' },
  auth: { title: 'Вход в аккаунт' }
};

const SEARCH_ENGINE_LABELS = {
  maximworld: 'MaximWorld Search',
  yandex: 'Яндекс',
  google: 'Google'
};

const PERMISSION_ALLOW = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock']);

const windows = new Map(); // shellWebContents.id -> state окна
const viewOwners = new Map(); // view.webContents.id -> { state, tabId }
const liveDownloads = new Map(); // id -> { item, rec, incognito, lastSent }
const incognitoDownloads = new Map(); // id -> rec
const configuredSessions = new WeakSet();
let syncManager = null;

/* ------------------------------- Утилиты ------------------------------- */

function iconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(__dirname, '..', '..', 'build', 'icon.ico');
}

let cursorCssCache = null;
/** CSS-курсор-снежинка для внешних страниц (замените assets/cursor-snowflake.png на свой спрайт). */
function customCursorCss() {
  if (cursorCssCache !== null) return cursorCssCache;
  try {
    const file = path.join(app.getAppPath(), 'assets', 'cursor-snowflake.png');
    const b64 = fs.readFileSync(file).toString('base64');
    cursorCssCache = `html, body, html * { cursor: url("data:image/png;base64,${b64}") 4 4, auto !important; }`;
  } catch {
    cursorCssCache = '';
  }
  return cursorCssCache;
}

function applyCustomCursorToView(wc) {
  if (!wc || wc.isDestroyed()) return;
  const css = customCursorCss();
  if (css) wc.insertCSS(css).catch(() => {});
}

function preloadPath() {
  return path.join(__dirname, '..', 'preload', 'shell-preload.js');
}

function safeHost(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch { return false; }
}

function internalKeyFromUrl(raw) {
  if (!/^maximworld:\/\//i.test(String(raw || ''))) return null;
  const key = String(raw).slice('maximworld://'.length).split(/[/?#]/)[0].toLowerCase() || 'home';
  return Object.prototype.hasOwnProperty.call(INTERNAL_META, key) ? key : 'home';
}

function buildSearchUrl(query) {
  const q = encodeURIComponent(String(query || '').trim());
  const engine = data.getSettings().searchEngine;
  if (engine === 'yandex') return `https://yandex.ru/search/?text=${q}`;
  if (engine === 'google') return `https://www.google.com/search?q=${q}`;
  // MaximWorld Search: фирменный шлюз. Пока использует индекс Яндекса с меткой mw=1;
  // для собственного индекса замените URL здесь (см. README).
  return `https://yandex.ru/search/?text=${q}&mw=1`;
}

function looksLikeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || /\s/.test(s)) return false;
  if (/^https?:\/\//i.test(s)) return true;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i.test(s)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(s)) return true;
  return /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/i.test(s) && /\.[a-zа-я]{2,}(:\d+)?(\/|$)/i.test(s);
}

function targetFromInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return { kind: 'internal', key: 'home' };
  if (/^maximworld:\/\//i.test(raw)) {
    if (/^maximworld:\/\/search\?/i.test(raw)) {
      try {
        const q = new URL(raw.replace(/^maximworld:/i, 'https:')).searchParams.get('q') || '';
        return { kind: 'external', url: buildSearchUrl(q) };
      } catch { return { kind: 'external', url: buildSearchUrl(raw) }; }
    }
    return { kind: 'internal', key: internalKeyFromUrl(raw) || 'home' };
  }
  if (looksLikeUrl(raw)) {
    const url = normalizeUrl(raw);
    if (isHttpUrl(url)) return { kind: 'external', url };
  }
  return { kind: 'external', url: buildSearchUrl(raw) };
}

function targetFromHomepage() {
  return targetFromInput(data.getSettings().homepage || 'maximworld://home');
}

/* ------------------------------- Сессии ------------------------------- */

function setupSession(sess, incognito) {
  if (configuredSessions.has(sess)) return;
  configuredSessions.add(sess);

  try {
    const cleanUa = sess.getUserAgent()
      .replace(/\sElectron\/[\d.]+/i, '')
      .replace(/\sMaximWorld Browser\/[\d.]+/i, '')
      .replace(/\sMaximWorldBrowser\/[\d.]+/i, '');
    sess.setUserAgent(cleanUa);
  } catch { /* ignore */ }

  const allow = (permission) => PERMISSION_ALLOW.has(permission) || (incognito && permission === 'clipboard-read');
  sess.setPermissionRequestHandler((_wc, permission, callback) => {
    try { callback(Boolean(allow(permission))); } catch { callback(false); }
  });
  sess.setPermissionCheckHandler((_wc, permission) => Boolean(allow(permission)));

  sess.on('will-download', (_event, item, webContents) => {
    handleWillDownload(incognito, item, webContents);
  });
}

function getNormalSession() {
  if (!normalSession) {
    normalSession = session.fromPartition('persist:maximworld');
    setupSession(normalSession, false);
  }
  return normalSession;
}
let normalSession = null;

function createIncognitoSession() {
  const sess = session.fromPartition(`incognito:${crypto.randomUUID()}`, { cache: false });
  setupSession(sess, true);
  return sess;
}

/* ------------------------------ Загрузки ------------------------------ */

function getDownloadsList() {
  return [...incognitoDownloads.values(), ...data.getDownloads()].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
}

/** Подбирает свободное имя файла в папке загрузок, чтобы ничего не перезаписать. */
function uniqueDownloadPath(filename) {
  const dir = app.getPath('downloads');
  fs.mkdirSync(dir, { recursive: true });
  const safeName = path.basename(String(filename || 'download.bin')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'download.bin';
  const parsed = path.parse(safeName);
  let candidate = path.join(dir, safeName);
  let index = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${parsed.name} (${index})${parsed.ext}`);
    index++;
  }
  return candidate;
}

function handleWillDownload(incognito, item) {
  const id = `dl-${crypto.randomUUID()}`;
  const rec = {
    id,
    filename: item.getFilename(),
    url: item.getURL(),
    mimeType: item.getMimeType(),
    totalBytes: item.getTotalBytes(),
    receivedBytes: 0,
    state: 'progressing',
    paused: false,
    startedAt: Date.now(),
    savePath: '',
    incognito: Boolean(incognito)
  };
  // Явно задаём путь: иначе поведение зависит от диалога сохранения и настроек Chromium,
  // а в портативной сборке папка загрузок по умолчанию может определяться иначе.
  try {
    const target = uniqueDownloadPath(rec.filename);
    item.setSavePath(target);
    rec.savePath = target;
  } catch (err) {
    console.warn('[downloads] Не удалось задать путь сохранения:', err.message);
  }
  if (incognito) incognitoDownloads.set(id, rec);
  else data.addDownload(rec);
  const entry = { item, rec, incognito: Boolean(incognito), lastSent: 0 };
  liveDownloads.set(id, entry);

  const update = (force) => {
    rec.receivedBytes = item.getReceivedBytes();
    rec.totalBytes = item.getTotalBytes();
    rec.paused = item.isPaused();
    rec.savePath = item.getSavePath() || rec.savePath;
    if (!force && Date.now() - entry.lastSent < 250) return;
    entry.lastSent = Date.now();
    if (incognito) broadcastData('downloads', getDownloadsList());
    else data.updateDownload(id, { receivedBytes: rec.receivedBytes, totalBytes: rec.totalBytes, paused: rec.paused, savePath: rec.savePath });
  };

  item.on('updated', (_ev, state) => {
    rec.state = state === 'interrupted' ? 'interrupted' : 'progressing';
    update(false);
  });
  item.once('done', (_ev, state) => {
    rec.state = state; // completed | cancelled | interrupted
    rec.receivedBytes = item.getReceivedBytes();
    rec.totalBytes = item.getTotalBytes();
    rec.savePath = item.getSavePath() || rec.savePath;
    rec.paused = false;
    rec.completedAt = Date.now();
    liveDownloads.delete(id);
    if (incognito) {
      incognitoDownloads.set(id, rec);
      broadcastData('downloads', getDownloadsList());
    } else {
      data.updateDownload(id, { state: rec.state, receivedBytes: rec.receivedBytes, totalBytes: rec.totalBytes, savePath: rec.savePath, completedAt: rec.completedAt, paused: false });
    }
  });
}

/* ------------------------------ Состояние окна ------------------------------ */

function buildTabsState(state) {
  const tabs = state.order.map((id) => {
    const t = state.tabs.get(id);
    if (!t) return null;
    return {
      id: t.id,
      url: t.url,
      title: t.title,
      favicon: t.favicon || '',
      isLoading: Boolean(t.isLoading),
      canGoBack: Boolean(t.canGoBack),
      canGoForward: Boolean(t.canGoForward),
      internal: t.internal || null,
      error: t.error || null,
      bookmarked: !t.internal && isHttpUrl(t.url) ? data.isBookmarked(t.url) : false,
      createdAt: t.createdAt,
      finishedAt: t.finishedAt || 0
    };
  }).filter(Boolean);
  return {
    tabs,
    activeId: state.activeId,
    incognito: state.incognito,
    maximized: state.win.isMaximized(),
    rev: ++state.rev
  };
}

function sendToShell(state, channel, payload) {
  if (!state || !state.win || state.win.isDestroyed()) return;
  try { state.win.webContents.send(channel, payload); } catch { /* окно уже закрывается */ }
}

function broadcastState(state) {
  sendToShell(state, 'mw:tabs', buildTabsState(state));
}

function broadcastAllTabStates() {
  for (const state of windows.values()) broadcastState(state);
}

function broadcastData(type, payload) {
  for (const state of windows.values()) sendToShell(state, 'mw:data', { type, payload });
}

function broadcastAuthProgress(payload) {
  for (const state of windows.values()) sendToShell(state, 'mw:auth-progress', payload);
}

function sendCommand(state, command, payload = {}) {
  sendToShell(state, 'mw:command', { command, ...payload });
}

function stateFromEvent(event) {
  return windows.get(event.sender.id) || null;
}

/* -------------------------------- Вкладки -------------------------------- */

function createTab(state, { url = null, activate = true } = {}) {
  const target = url == null ? targetFromHomepage() : targetFromInput(url);
  const id = `tab-${crypto.randomUUID()}`;
  const tab = {
    id,
    internal: null,
    url: '',
    title: 'Новая вкладка',
    favicon: '',
    isLoading: false,
    canGoBack: false,
    canGoForward: false,
    error: null,
    view: null,
    createdAt: Date.now(),
    finishedAt: Date.now()
  };
  if (target.kind === 'internal') {
    tab.internal = target.key;
    tab.url = `maximworld://${target.key}`;
    tab.title = INTERNAL_META[target.key]?.title || 'MaximWorld';
  } else {
    tab.url = target.url;
    tab.title = safeHost(target.url);
    tab.isLoading = true;
    tab.finishedAt = 0;
  }
  state.tabs.set(id, tab);
  state.order.push(id);
  if (target.kind === 'external') attachView(state, tab);
  if (activate) state.activeId = id;
  updateViews(state);
  broadcastState(state);
  return id;
}

function attachView(state, tab) {
  const view = new WebContentsView({
    webPreferences: {
      session: state.session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
      safeDialogs: true,
      webSecurity: true,
      backgroundThrottling: true
    }
  });
  view.setBackgroundColor(state.incognito ? '#0f0b26' : '#07142e');
  try { view.setBorderRadius(18); } catch { /* необязательно */ }
  view.setVisible(false);
  state.win.contentView.addChildView(view);
  tab.view = view;
  viewOwners.set(view.webContents.id, { state, tabId: tab.id });
  hookView(state, tab);
  view.webContents.loadURL(tab.url).catch(() => {});
}

function destroyView(state, tab) {
  const view = tab.view;
  if (!view) return;
  tab.view = null;
  viewOwners.delete(view.webContents.id);
  try { state.win.contentView.removeChildView(view); } catch { /* ignore */ }
  try { view.webContents.close(); } catch { /* ignore */ }
}

function hookView(state, tab) {
  const wc = tab.view.webContents;

  const updateNav = () => {
    try {
      tab.canGoBack = wc.navigationHistory.canGoBack();
      tab.canGoForward = wc.navigationHistory.canGoForward();
    } catch { tab.canGoBack = false; tab.canGoForward = false; }
  };

  wc.on('did-start-loading', () => {
    tab.isLoading = true;
    tab.error = null;
    updateNav();
    broadcastState(state);
  });

  wc.on('did-stop-loading', () => {
    tab.isLoading = false;
    updateNav();
    broadcastState(state);
  });

  wc.on('did-finish-load', () => {
    tab.isLoading = false;
    tab.finishedAt = Date.now();
    updateNav();
    // Курсор-снежинка и на внешних страницах (для внутренних страниц работает renderer/cursor.js).
    applyCustomCursorToView(wc);
    broadcastState(state);
  });

  wc.on('did-navigate', (_event, url, httpResponseCode, httpStatusText) => {
    if (!isHttpUrl(url)) return;
    tab.url = url;
    tab.internal = null;
    tab.error = httpResponseCode >= 400 ? `Сервер ответил ${httpResponseCode}${httpStatusText ? ` ${httpStatusText}` : ''}` : null;
    updateNav();
    if (!state.incognito) data.addHistory({ url, title: tab.title && tab.title !== safeHost(url) ? tab.title : safeHost(url), favicon: tab.favicon });
    broadcastState(state);
  });

  wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (!isMainFrame || !isHttpUrl(url)) return;
    tab.url = url;
    updateNav();
    if (!state.incognito) data.addHistory({ url, title: tab.title || safeHost(url), favicon: tab.favicon });
    broadcastState(state);
  });

  wc.on('page-title-updated', (_event, title) => {
    tab.title = String(title || safeHost(tab.url)).slice(0, 300);
    if (!state.incognito && tab.url && isHttpUrl(tab.url)) data.addHistory({ url: tab.url, title: tab.title, favicon: tab.favicon });
    broadcastState(state);
  });

  wc.on('page-favicon-updated', (_event, favicons) => {
    if (Array.isArray(favicons) && favicons.length) {
      tab.favicon = favicons.find((f) => /^https?:\/\//i.test(f)) || '';
      broadcastState(state);
    }
  });

  wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    tab.isLoading = false;
    tab.error = `Не удалось открыть страницу (${errorDescription || errorCode}).`;
    if (validatedURL && isHttpUrl(validatedURL)) tab.url = validatedURL;
    updateNav();
    broadcastState(state);
  });

  wc.on('will-navigate', (event, legacyUrl) => {
    const url = (event && event.url) || legacyUrl || '';
    if (isHttpUrl(url)) return;
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (/^(mailto:|tel:)/i.test(url)) shell.openExternal(url).catch(() => {});
  });

  wc.setWindowOpenHandler(({ url }) => {
    if (isHttpUrl(url)) {
      createTab(state, { url, activate: true });
    } else if (/^(mailto:|tel:)/i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  wc.on('update-target-url', (_event, url) => {
    if (state.activeId === tab.id) sendCommand(state, 'hover-url', { url: url || '' });
  });

  wc.on('context-menu', (_event, params) => {
    const template = [];
    if (params.linkURL && isHttpUrl(params.linkURL)) {
      template.push(
        { label: 'Открыть ссылку в новой вкладке', click: () => createTab(state, { url: params.linkURL, activate: false }) },
        { label: 'Копировать адрес ссылки', click: () => require('electron').clipboard.writeText(params.linkURL) },
        { type: 'separator' }
      );
    }
    if (params.isEditable) {
      template.push(
        { label: 'Отменить', role: 'undo', enabled: params.editFlags.canUndo },
        { label: 'Повторить', role: 'redo', enabled: params.editFlags.canRedo },
        { type: 'separator' },
        { label: 'Вырезать', role: 'cut', enabled: params.editFlags.canCut },
        { label: 'Копировать', role: 'copy', enabled: params.editFlags.canCopy },
        { label: 'Вставить', role: 'paste', enabled: params.editFlags.canPaste },
        { label: 'Выделить всё', role: 'selectAll' },
        { type: 'separator' }
      );
    } else if (params.selectionText) {
      template.push({ label: 'Копировать', role: 'copy' }, { type: 'separator' });
    }
    if (params.mediaType === 'image' && params.srcURL && isHttpUrl(params.srcURL)) {
      template.push({ label: 'Открыть изображение в новой вкладке', click: () => createTab(state, { url: params.srcURL, activate: false }) }, { type: 'separator' });
    }
    template.push(
      { label: 'Назад', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
      { label: 'Вперёд', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
      { label: 'Обновить', click: () => wc.reload() },
      { type: 'separator' },
      { label: 'Проверить страницу', click: () => wc.openDevTools({ mode: 'detach' }) }
    );
    Menu.buildFromTemplate(template).popup({ window: state.win });
  });

  wc.on('before-input-event', (event, input) => handleShortcut(state, event, input));
}

function updateViews(state) {
  if (!state || !state.win || state.win.isDestroyed()) return;
  const layout = state.layout || { visible: false, x: 0, y: 94, width: 0, height: 0 };
  const active = state.tabs.get(state.activeId);
  for (const tab of state.tabs.values()) {
    if (!tab.view) continue;
    const show = Boolean(active && tab.id === active.id && layout.visible && layout.width > 4 && layout.height > 4);
    try {
      if (show) {
        tab.view.setBounds({
          x: Math.round(layout.x),
          y: Math.round(layout.y),
          width: Math.max(0, Math.round(layout.width)),
          height: Math.max(0, Math.round(layout.height))
        });
      }
      tab.view.setVisible(show);
    } catch { /* окно закрывается */ }
  }
}

function setActiveTab(state, id) {
  if (!state.tabs.has(id)) return;
  state.activeId = id;
  const tab = state.tabs.get(id);
  if (tab) sendCommand(state, 'hover-url', { url: '' });
  updateViews(state);
  broadcastState(state);
}

function closeTab(state, id) {
  const tab = state.tabs.get(id);
  if (!tab) return;
  const index = state.order.indexOf(id);
  destroyView(state, tab);
  state.tabs.delete(id);
  state.order = state.order.filter((t) => t !== id);
  if (state.activeId === id) {
    state.activeId = null;
    if (state.order.length) {
      const nextId = state.order[Math.min(index, state.order.length - 1)];
      state.activeId = nextId;
    }
  }
  if (!state.order.length) {
    createTab(state, { url: data.getSettings().homepage, activate: true });
    return;
  }
  updateViews(state);
  broadcastState(state);
}

function cycleTab(state, delta) {
  if (state.order.length < 2) return;
  const idx = state.order.indexOf(state.activeId);
  const next = state.order[(idx + delta + state.order.length) % state.order.length];
  setActiveTab(state, next);
}

function applyTargetToTab(state, tab, target) {
  if (!tab) return null;
  if (target.kind === 'internal') {
    destroyView(state, tab);
    tab.internal = target.key;
    tab.url = `maximworld://${target.key}`;
    tab.title = INTERNAL_META[target.key]?.title || 'MaximWorld';
    tab.favicon = '';
    tab.isLoading = false;
    tab.canGoBack = false;
    tab.canGoForward = false;
    tab.error = null;
    tab.finishedAt = Date.now();
    updateViews(state);
    broadcastState(state);
    return { ok: true, tabId: tab.id, internal: target.key };
  }
  const url = target.url;
  if (tab.view) {
    tab.internal = null;
    tab.error = null;
    tab.isLoading = true;
    tab.finishedAt = 0;
    tab.url = url;
    try { tab.view.webContents.loadURL(url).catch(() => {}); } catch { /* ignore */ }
    broadcastState(state);
  } else {
    tab.internal = null;
    tab.url = url;
    tab.title = safeHost(url);
    tab.favicon = '';
    tab.error = null;
    tab.isLoading = true;
    tab.finishedAt = 0;
    attachView(state, tab);
    updateViews(state);
    broadcastState(state);
  }
  return { ok: true, tabId: tab.id, url };
}

function navigateTab(state, tab, input) {
  return applyTargetToTab(state, tab, targetFromInput(input));
}

function openInternal(state, key, { newTab = true } = {}) {
  const k = INTERNAL_META[key] ? key : 'home';
  if (!newTab) {
    const active = state.tabs.get(state.activeId);
    if (active) return applyTargetToTab(state, active, { kind: 'internal', key: k });
  }
  const existing = [...state.tabs.values()].find((t) => t.internal === k);
  if (existing) { setActiveTab(state, existing.id); return { ok: true, tabId: existing.id, internal: k }; }
  const id = createTab(state, { url: `maximworld://${k}`, activate: true });
  return { ok: true, tabId: id, internal: k };
}

function activeTab(state) {
  return state.tabs.get(state.activeId) || null;
}

function toggleBookmarkActive(state) {
  const tab = activeTab(state);
  if (!tab || tab.internal || !isHttpUrl(tab.url)) return { ok: false };
  if (data.isBookmarked(tab.url)) {
    data.removeBookmark(tab.url);
    sendCommand(state, 'toast', { message: 'Страница удалена из закладок' });
    return { ok: true, bookmarked: false };
  }
  const bookmark = data.addBookmark({ title: tab.title, url: tab.url, favicon: tab.favicon });
  sendCommand(state, 'toast', { message: 'Страница добавлена в закладки' });
  return { ok: true, bookmarked: true, bookmark };
}

/* ------------------------------ Клавиши ------------------------------ */

function handleShortcut(state, event, input) {
  if (!input || input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  const shift = input.shift;
  const alt = input.alt;
  const key = String(input.key || '').toLowerCase();
  const stop = (fn) => { if (event && typeof event.preventDefault === 'function') event.preventDefault(); fn(); };

  if (ctrl && !alt && key === 't') return stop(() => createTab(state, {}));
  if (ctrl && !alt && key === 'w') return stop(() => closeTab(state, state.activeId));
  if (ctrl && !alt && key === 'l') return stop(() => sendCommand(state, 'focus-omnibox'));
  if ((ctrl && !alt && key === 'r') || key === 'f5') return stop(() => reloadActive(state));
  if (ctrl && !alt && key === 'd') return stop(() => toggleBookmarkActive(state));
  if (ctrl && shift && key === 'a') return stop(() => sendCommand(state, 'toggle-ai'));
  if (ctrl && !alt && key === 'tab') return stop(() => cycleTab(state, shift ? -1 : 1));
  if (ctrl && shift && key === 'n') return stop(() => createWindow({ incognito: true }));
  if (ctrl && shift && key === 'o') return stop(() => openInternal(state, 'bookmarks'));
  if (ctrl && !shift && key === 'h') return stop(() => openInternal(state, 'history'));
  if (ctrl && !shift && key === 'j') return stop(() => openInternal(state, 'downloads'));
  if (ctrl && key === ',') return stop(() => openInternal(state, 'settings'));
  if (alt && key === 'arrowleft') return stop(() => goBack(state));
  if (alt && key === 'arrowright') return stop(() => goForward(state));
  if (key === 'escape' && !ctrl) sendCommand(state, 'escape');
  if (key === 'f6' && !ctrl) return stop(() => sendCommand(state, 'focus-omnibox'));
}

function goBack(state) {
  const tab = activeTab(state);
  if (tab?.view) {
    try { if (tab.view.webContents.navigationHistory.canGoBack()) tab.view.webContents.navigationHistory.goBack(); } catch { /* ignore */ }
  }
}
function goForward(state) {
  const tab = activeTab(state);
  if (tab?.view) {
    try { if (tab.view.webContents.navigationHistory.canGoForward()) tab.view.webContents.navigationHistory.goForward(); } catch { /* ignore */ }
  }
}
function reloadActive(state) {
  const tab = activeTab(state);
  if (!tab) return;
  if (tab.view) {
    try {
      if (tab.isLoading) tab.view.webContents.stop();
      else tab.view.webContents.reload();
    } catch { /* ignore */ }
  } else if (tab.internal) {
    broadcastState(state);
  }
}

/* ------------------------------ Окна ------------------------------ */

function createWindow({ incognito = false, initialUrl = null } = {}) {
  const sess = incognito ? createIncognitoSession() : getNormalSession();
  const win = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 880,
    minHeight: 600,
    frame: false,
    show: false,
    backgroundColor: incognito ? '#0d0a24' : '#050b1c',
    icon: iconPath(),
    title: 'MaximWorld Browser',
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false
    }
  });
  win.setMenuBarVisibility(false);

  const state = {
    win,
    incognito,
    session: sess,
    tabs: new Map(),
    order: [],
    activeId: null,
    layout: { x: 0, y: 94, width: 0, height: 0, visible: false },
    aiHistory: [],
    hoverUrl: '',
    rev: 0,
    createdAt: Date.now()
  };
  const shellWebContentsId = win.webContents.id;
  windows.set(shellWebContentsId, state);

  win.webContents.on('before-input-event', (event, input) => handleShortcut(state, event, input));

  win.on('maximize', () => broadcastState(state));
  win.on('unmaximize', () => broadcastState(state));
  win.on('enter-full-screen', () => broadcastState(state));
  win.on('leave-full-screen', () => broadcastState(state));
  win.on('resize', () => updateViews(state));

  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    win.show();
    if (isDev && !screenshotMode) {
      try { win.webContents.openDevTools({ mode: 'detach' }); } catch { /* ignore */ }
    }
  });

  win.on('closed', () => {
    for (const tab of state.tabs.values()) {
      if (tab.view) {
        viewOwners.delete(tab.view.webContents.id);
        tab.view = null;
      }
    }
    state.tabs.clear();
    windows.delete(shellWebContentsId);
  });

  win.webContents.on('did-finish-load', () => {
    broadcastState(state);
  });

  if (isDev || screenshotMode || smokeMode) {
    win.webContents.on('console-message', (_event, details) => {
      const level = details?.level || 'log';
      console.log(`[renderer:${level}] ${details?.message || ''} (${details?.sourceId || ''}:${details?.lineNumber || ''})`);
    });
    win.webContents.on('preload-error', (_event, preloadPathValue, error) => {
      console.error('[preload-error]', preloadPathValue, error);
    });
    win.webContents.on('render-process-gone', (_event, details) => {
      console.error('[render-process-gone]', details);
    });
  }

  if (initialUrl) createTab(state, { url: initialUrl, activate: true });
  else createTab(state, { url: null, activate: true });

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  return state;
}

/* ------------------------------ Авторизация ------------------------------ */

function getAuthStatus() {
  const account = data.getCurrentAccount();
  const providers = {};
  for (const p of oauth.PROVIDERS) {
    const c = oauth.checkConfigured(p);
    providers[p] = { configured: c.ok, hint: c.hint, missing: c.missing };
  }
  const provider = account?.provider || null;
  return {
    account,
    providers,
    syncSupported: provider ? syncManager.supports(provider) : false,
    relayConfigured: Boolean(config.syncRelayUrl),
    sync: data.getSyncMeta()
  };
}

async function loginFlow(state, provider) {
  if (!oauth.PROVIDERS.includes(provider)) {
    return { ok: false, error: { code: 'unknown_provider', message: 'Неизвестный сервис входа.' } };
  }
  try {
    const result = await oauth.login(provider, {
      parentWindow: state.win,
      emit: (p) => broadcastAuthProgress(p)
    });
    data.saveAccount(provider, result.profile, result.tokens);
    let sync = { ok: false, code: 'not_supported', message: '' };
    if (syncManager.supports(provider)) sync = await syncManager.syncNow({ initial: true });
    broadcastData('auth', getAuthStatus());
    broadcastData('sync', sync);
    return { ok: true, account: { provider, profile: result.profile }, syncSupported: syncManager.supports(provider), sync };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: err.code || 'oauth_failed',
        message: err.message || 'Не удалось войти.',
        hint: err.hint || ''
      }
    };
  } finally {
    broadcastAuthProgress({ provider, status: 'idle' });
  }
}

/* ------------------------------ Погода ------------------------------ */

const WEATHER_CODES = {
  0: ['Ясно', '☀'], 1: ['Почти ясно', '🌤'], 2: ['Переменная облачность', '⛅'], 3: ['Пасмурно', '☁'],
  45: ['Туман', '🌫'], 48: ['Изморозь', '🌫'], 51: ['Морось', '🌦'], 53: ['Морось', '🌦'], 55: ['Морось', '🌧'],
  56: ['Ледяная морось', '🌧'], 57: ['Ледяная морось', '🌧'], 61: ['Небольшой дождь', '🌦'], 63: ['Дождь', '🌧'], 65: ['Сильный дождь', '🌧'],
  66: ['Ледяной дождь', '🌧'], 67: ['Ледяной дождь', '🌧'], 71: ['Небольшой снег', '🌨'], 73: ['Снег', '🌨'], 75: ['Сильный снег', '❄'],
  77: ['Снежная крупа', '❄'], 80: ['Небольшой ливень', '🌦'], 81: ['Ливень', '🌧'], 82: ['Сильный ливень', '⛈'],
  85: ['Снегопад', '🌨'], 86: ['Сильный снегопад', '❄'], 95: ['Гроза', '⛈'], 96: ['Гроза с градом', '⛈'], 99: ['Сильная гроза с градом', '⛈']
};

async function fetchWeather(city) {
  const name = String(city || '').trim().slice(0, 80);
  if (!name) return { ok: false, error: 'Укажите город.' };
  try {
    const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=ru&format=json`, { signal: AbortSignal.timeout(12000) });
    if (!geoRes.ok) throw new Error(`HTTP ${geoRes.status}`);
    const geo = await geoRes.json();
    const place = geo.results?.[0];
    if (!place) return { ok: false, error: `Город «${name}» не найден. Проверьте название.` };
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto`;
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const cur = json.current || {};
    const code = Number(cur.weather_code);
    const info = WEATHER_CODES[code] || ['Погода', '❄'];
    return {
      ok: true,
      city: place.name,
      country: place.country || '',
      temperature: Math.round(Number(cur.temperature_2m)),
      apparent: Math.round(Number(cur.apparent_temperature)),
      humidity: Math.round(Number(cur.relative_humidity_2m)),
      wind: Math.round(Number(cur.wind_speed_10m)),
      code,
      description: info[0],
      icon: info[1],
      max: Math.round(Number(json.daily?.temperature_2m_max?.[0])),
      min: Math.round(Number(json.daily?.temperature_2m_min?.[0])),
      updatedAt: Date.now(),
      source: 'Open-Meteo'
    };
  } catch (err) {
    return { ok: false, error: `Не удалось получить погоду: ${err.message}. Проверьте подключение к интернету.` };
  }
}

/* ------------------------------ Подсказки омнибокса ------------------------------ */

function buildSuggestions(query) {
  const q = String(query || '').trim();
  const engine = data.getSettings().searchEngine;
  const engineLabel = SEARCH_ENGINE_LABELS[engine] || 'поиск';
  const items = [];
  const seen = new Set();
  const add = (item) => {
    const key = item.url || `${item.type}:${item.title}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push(item);
  };

  if (!q) {
    for (const ql of data.getSettings().quickLinks.slice(0, 5)) {
      add({ type: 'quick', title: ql.title, subtitle: safeHost(ql.url), url: ql.url, icon: ql.icon, color: ql.color });
    }
    const hist = data.getHistory();
    const hosts = new Set();
    for (const h of hist) {
      const host = safeHost(h.url);
      if (hosts.has(host)) continue;
      hosts.add(host);
      add({ type: 'history', title: h.title || host, subtitle: h.url, url: h.url });
      if (hosts.size >= 5) break;
    }
    return { items, engineLabel };
  }

  const low = q.toLowerCase();
  if (looksLikeUrl(q)) {
    const url = normalizeUrl(q);
    if (isHttpUrl(url)) add({ type: 'url', title: q, subtitle: 'Перейти по адресу', url, icon: '→' });
  }

  const commands = [
    ['настройки', 'settings', 'Открыть настройки'], ['история', 'history', 'Открыть историю'],
    ['закладки', 'bookmarks', 'Открыть закладки'], ['загрузки', 'downloads', 'Открыть загрузки'],
    ['о программе', 'about', 'Открыть «О программе»'], ['новая вкладка', 'home', 'Открыть новую вкладку']
  ];
  for (const [needle, key, label] of commands) {
    if (needle.startsWith(low) || low.includes(needle)) {
      add({ type: 'internal', title: label, subtitle: `maximworld://${key}`, url: `maximworld://${key}`, icon: '❄' });
      break;
    }
  }

  add({ type: 'search', title: `Искать «${q}»`, subtitle: engineLabel, url: buildSearchUrl(q), icon: '🔍', searchQuery: q });

  for (const ql of data.getSettings().quickLinks) {
    if (`${ql.title} ${ql.url}`.toLowerCase().includes(low)) {
      add({ type: 'quick', title: ql.title, subtitle: ql.url, url: ql.url, icon: ql.icon, color: ql.color });
    }
  }
  for (const b of data.getBookmarks()) {
    if (`${b.title} ${b.url}`.toLowerCase().includes(low)) add({ type: 'bookmark', title: b.title, subtitle: b.url, url: b.url });
    if (items.length >= 10) break;
  }
  for (const h of data.getHistory()) {
    if (`${h.title} ${h.url}`.toLowerCase().includes(low)) add({ type: 'history', title: h.title, subtitle: h.url, url: h.url });
    if (items.length >= 10) break;
  }
  return { items: items.slice(0, 10), engineLabel };
}

/* ------------------------------ AI-контекст страницы ------------------------------ */

async function captureActivePage(state) {
  const tab = activeTab(state);
  if (!tab || !tab.view || !isHttpUrl(tab.url)) return null;
  try {
    const limit = config.pageTextLimit;
    const dataObj = await Promise.race([
      tab.view.webContents.executeJavaScript(
        `(() => { const body = document.body ? document.body.innerText : ''; return { title: document.title || '', url: location.href, text: String(body || '').slice(0, ${limit}) }; })()`,
        true
      ),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000))
    ]);
    return { title: dataObj.title || tab.title, url: dataObj.url || tab.url, text: dataObj.text || '' };
  } catch {
    return { title: tab.title, url: tab.url, text: '' };
  }
}

/* ------------------------------ Регистрация IPC ------------------------------ */

function registerIpc() {
  ipcMain.handle('window:minimize', (e) => { const s = stateFromEvent(e); if (s) s.win.minimize(); });
  ipcMain.handle('window:toggle-maximize', (e) => {
    const s = stateFromEvent(e);
    if (!s) return false;
    if (s.win.isMaximized()) s.win.unmaximize(); else s.win.maximize();
    return s.win.isMaximized();
  });
  ipcMain.handle('window:close', (e) => { const s = stateFromEvent(e); if (s) s.win.close(); });
  ipcMain.handle('window:is-maximized', (e) => { const s = stateFromEvent(e); return Boolean(s && s.win.isMaximized()); });
  ipcMain.handle('window:new-window', (_e, incognito = false) => { createWindow({ incognito: Boolean(incognito) }); return { ok: true }; });

  ipcMain.handle('tabs:get-state', (e) => { const s = stateFromEvent(e); return s ? buildTabsState(s) : null; });

  ipcMain.handle('tabs:create', (e, options = {}) => {
    const s = stateFromEvent(e); if (!s) return null;
    const id = createTab(s, { url: options.url ?? null, activate: options.activate !== false });
    return { ok: true, tabId: id };
  });

  ipcMain.handle('tabs:close', (e, id) => { const s = stateFromEvent(e); if (s) closeTab(s, id || s.activeId); return { ok: true }; });
  ipcMain.handle('tabs:activate', (e, id) => { const s = stateFromEvent(e); if (s) setActiveTab(s, id); return { ok: true }; });

  ipcMain.handle('tabs:navigate', (e, payload = {}) => {
    const s = stateFromEvent(e); if (!s) return { ok: false };
    const tab = payload.id ? s.tabs.get(payload.id) : activeTab(s);
    if (!tab) return { ok: false };
    return navigateTab(s, tab, payload.input);
  });

  ipcMain.handle('tabs:back', (e, id) => { const s = stateFromEvent(e); const t = s && (id ? s.tabs.get(id) : activeTab(s)); if (t?.view) { try { t.view.webContents.navigationHistory.goBack(); } catch {} } return { ok: true }; });
  ipcMain.handle('tabs:forward', (e, id) => { const s = stateFromEvent(e); const t = s && (id ? s.tabs.get(id) : activeTab(s)); if (t?.view) { try { t.view.webContents.navigationHistory.goForward(); } catch {} } return { ok: true }; });
  ipcMain.handle('tabs:reload', (e, id) => { const s = stateFromEvent(e); if (s) reloadActive(s); return { ok: true }; });
  ipcMain.handle('tabs:stop', (e) => { const s = stateFromEvent(e); const t = s && activeTab(s); if (t?.view) { try { t.view.webContents.stop(); } catch {} } return { ok: true }; });
  ipcMain.handle('tabs:home', (e) => { const s = stateFromEvent(e); if (!s) return { ok: false }; const t = activeTab(s); return t ? applyTargetToTab(s, t, targetFromHomepage()) : { ok: false }; });

  ipcMain.handle('tabs:set-layout', (e, layout = {}) => {
    const s = stateFromEvent(e); if (!s) return;
    s.layout = {
      x: Number(layout.x) || 0,
      y: Number(layout.y) || 0,
      width: Math.max(0, Number(layout.width) || 0),
      height: Math.max(0, Number(layout.height) || 0),
      visible: Boolean(layout.visible)
    };
    updateViews(s);
  });

  ipcMain.handle('omnibox:suggest', (e, query) => buildSuggestions(query));

  ipcMain.handle('bookmarks:list', () => data.getBookmarks());
  ipcMain.handle('bookmarks:add', (_e, item = {}) => {
    try { return { ok: true, bookmark: data.addBookmark(item) }; } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('bookmarks:remove', (_e, idOrUrl) => ({ ok: data.removeBookmark(idOrUrl) }));
  ipcMain.handle('bookmarks:toggle', (e, item = {}) => {
    const s = stateFromEvent(e);
    if (item.url) {
      if (data.isBookmarked(item.url)) { data.removeBookmark(item.url); return { ok: true, bookmarked: false }; }
      try { return { ok: true, bookmarked: true, bookmark: data.addBookmark(item) }; } catch (err) { return { ok: false, error: err.message }; }
    }
    return s ? toggleBookmarkActive(s) : { ok: false };
  });

  ipcMain.handle('history:list', () => data.getHistory());
  ipcMain.handle('history:remove', (_e, id) => { data.removeHistory(id); return { ok: true }; });
  ipcMain.handle('history:clear', () => { data.clearHistory(); return { ok: true }; });

  ipcMain.handle('downloads:list', () => getDownloadsList());
  ipcMain.handle('downloads:open', async (_e, id) => {
    const item = getDownloadsList().find((d) => d.id === id);
    if (!item || item.state !== 'completed' || !item.savePath) return { ok: false, error: 'Файл ещё не готов или не найден.' };
    const err = await shell.openPath(item.savePath);
    return err ? { ok: false, error: err } : { ok: true };
  });
  ipcMain.handle('downloads:show', (_e, id) => {
    const item = getDownloadsList().find((d) => d.id === id);
    if (!item || !item.savePath) return { ok: false, error: 'Файл ещё не сохранён.' };
    shell.showItemInFolder(item.savePath);
    return { ok: true };
  });
  ipcMain.handle('downloads:pause', (_e, id) => { const e = liveDownloads.get(id); if (e) { try { e.item.pause(); return { ok: true }; } catch (err) { return { ok: false, error: err.message }; } } return { ok: false }; });
  ipcMain.handle('downloads:resume', (_e, id) => { const e = liveDownloads.get(id); if (e) { try { e.item.resume(); return { ok: true }; } catch (err) { return { ok: false, error: err.message }; } } return { ok: false }; });
  ipcMain.handle('downloads:cancel', (_e, id) => { const e = liveDownloads.get(id); if (e) { try { e.item.cancel(); return { ok: true }; } catch (err) { return { ok: false, error: err.message }; } } return { ok: false }; });
  ipcMain.handle('downloads:remove', (_e, id) => {
    if (liveDownloads.has(id)) return { ok: false, error: 'Сначала отмените активную загрузку.' };
    incognitoDownloads.delete(id);
    const existed = data.getDownloads().some((d) => d.id === id);
    if (existed) data.removeDownload(id); else broadcastData('downloads', getDownloadsList());
    return { ok: true };
  });
  ipcMain.handle('downloads:clear', () => {
    incognitoDownloads.clear();
    data.clearDownloads();
    broadcastData('downloads', getDownloadsList());
    return { ok: true };
  });

  ipcMain.handle('settings:get', () => data.getPublicSettings());
  ipcMain.handle('settings:update', (_e, patch = {}) => {
    try { return { ok: true, settings: data.updateSettings(patch) }; } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('notes:get', () => data.getNotes());
  ipcMain.handle('notes:save', (_e, text) => data.saveNotes(text));

  ipcMain.handle('ai:history', (e) => { const s = stateFromEvent(e); return s && s.incognito ? structuredClone(s.aiHistory) : data.getAiHistory(); });

  ipcMain.handle('ai:chat', async (e, payload = {}) => {
    const s = stateFromEvent(e);
    if (!s) return { ok: false, error: 'Окно не найдено.' };
    const action = payload.action === 'summarize' ? 'summarize' : 'chat';
    const message = String(payload.message || '').trim();
    if (!message && action === 'chat') return { ok: false, error: 'Пустое сообщение.' };
    const history = s.incognito ? s.aiHistory : data.getAiHistory();
    const displayMessage = String(payload.displayMessage || message || 'Перескажи страницу').slice(0, 2000);
    const userItem = { id: `ai-${crypto.randomUUID()}`, role: 'user', content: displayMessage, ts: Date.now(), action };

    let result;
    if (action === 'summarize') {
      let page = null;
      const active = activeTab(s);
      if (active && active.view) {
        page = await captureActivePage(s);
      }
      if ((!page || !page.text) && payload.page && typeof payload.page.text === 'string') {
        page = { title: String(payload.page.title || active?.title || 'Страница'), url: String(payload.page.url || active?.url || ''), text: String(payload.page.text).slice(0, config.pageTextLimit) };
      }
      if (!page) page = { title: active?.title || 'Страница', url: active?.url || '', text: '' };
      result = await ai.summarizePage(data, page);
    } else {
      result = await ai.chat(data, { message, history });
    }
    const assistantItem = {
      id: `ai-${crypto.randomUUID()}`,
      role: 'assistant',
      content: result.reply,
      ts: Date.now(),
      mode: result.mode || 'local',
      action: result.action || action
    };
    const newHistory = [...history, userItem, assistantItem].slice(-200);
    if (s.incognito) s.aiHistory = newHistory;
    else data.setAiHistory(newHistory);
    return { ok: true, userMessage: userItem, message: assistantItem, mode: assistantItem.mode, action: assistantItem.action, history: newHistory };
  });

  ipcMain.handle('ai:clear-history', (e) => {
    const s = stateFromEvent(e);
    if (s && s.incognito) s.aiHistory = [];
    else data.clearAiHistory();
    return { ok: true };
  });

  ipcMain.handle('ai:search', (e, query) => {
    const s = stateFromEvent(e); if (!s) return { ok: false };
    const id = createTab(s, { url: buildSearchUrl(query), activate: true });
    return { ok: true, tabId: id };
  });

  ipcMain.handle('auth:status', () => getAuthStatus());
  ipcMain.handle('auth:login', (e, provider) => { const s = stateFromEvent(e); if (!s) return { ok: false, error: { code: 'no_window', message: 'Окно не найдено.' } }; return loginFlow(s, provider); });
  ipcMain.handle('auth:logout', async () => {
    data.logout();
    syncManager.cancel();
    broadcastData('auth', getAuthStatus());
    return { ok: true };
  });
  ipcMain.handle('auth:sync-now', async () => {
    const result = await syncManager.syncNow({ initial: false });
    broadcastData('sync', result);
    broadcastData('auth', getAuthStatus());
    return result;
  });

  ipcMain.handle('weather:get', (_e, city) => fetchWeather(city));

  ipcMain.handle('updates:get', () => updates.defaultState(app, config));
  ipcMain.handle('updates:check', async () => ({ ok: true, ...(await updates.checkForUpdates(app, config, data)) }));

  ipcMain.handle('vpn:state', () => ({ ok: true, ...vpn.getState(data) }));
  ipcMain.handle('vpn:connect', (_e, locationId) => vpn.connect(data, locationId));
  ipcMain.handle('vpn:disconnect', () => vpn.disconnect(data));
  ipcMain.handle('vpn:set-location', (_e, locationId) => vpn.setLocation(data, locationId));

  ipcMain.handle('app:info', () => ({
    name: config.appName,
    version: app.getVersion(),
    copyright: config.copyright,
    github: config.github,
    website: config.website,
    updateSource: config.updateSource,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    v8: process.versions.v8,
    userData: app.getPath('userData'),
    isAdmin: false
  }));

  ipcMain.handle('app:open-external', async (_e, url) => {
    try {
      const u = new URL(String(url));
      if (!['https:', 'http:', 'mailto:'].includes(u.protocol)) return { ok: false, error: 'Ссылка заблокирована.' };
      await shell.openExternal(u.toString());
      return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
  });
}

/* ------------------------------ События данных ------------------------------ */

function onDataChanged(change) {
  const { type } = change;
  if (type === 'settings' || type === 'ai-secrets') broadcastData('settings', data.getPublicSettings());
  else if (type === 'bookmarks') { broadcastData('bookmarks', data.getBookmarks()); broadcastAllTabStates(); }
  else if (type === 'history') broadcastData('history', data.getHistory());
  else if (type === 'downloads') broadcastData('downloads', getDownloadsList());
  else if (type === 'notes') broadcastData('notes', data.getNotes());
  else if (type === 'ai-history') broadcastData('ai-history', data.getAiHistory());
  else if (type === 'auth') broadcastData('auth', getAuthStatus());

  const syncable = ['settings', 'bookmarks', 'history', 'notes'];
  if (syncable.includes(type) && !data.suppressAutoSync && syncManager) syncManager.schedule();
}

/* ------------------------------ Запуск ------------------------------ */

if (gotLock) {
  app.on('second-instance', (_event, argv) => {
    let state = [...windows.values()].find((s) => !s.incognito) || [...windows.values()][0];
    const urlArg = argv.find((a) => /^https?:\/\//i.test(a));
    if (!state) {
      if (app.isReady()) createWindow({ initialUrl: urlArg || null });
      return;
    }
    if (state.win.isMinimized()) state.win.restore();
    state.win.focus();
    if (urlArg) createTab(state, { url: urlArg, activate: true });
  });

  app.whenReady().then(async () => {
    data.init();
    syncManager = createSyncManager(data);
    data.on('changed', onDataChanged);
    data.on('sync-dirty', () => { if (!data.suppressAutoSync) syncManager.schedule(); });
    data.on('token-revoke', ({ provider, tokens }) => { oauth.revoke(provider, tokens).catch(() => {}); });

    Menu.setApplicationMenu(null);
    registerIpc();

    if (screenshotMode) {
      const { runScreenshots } = require('./screenshots');
      try {
        await runScreenshots({ createWindow, windows, data });
      } catch (err) {
        console.error('[screenshots] Ошибка:', err);
      }
      app.quit();
      return;
    }

    if (smokeMode) {
      const { runSmoke } = require('./smoke');
      let code = 1;
      try {
        code = await runSmoke({ createWindow, windows, data });
      } catch (err) {
        console.error('[smoke] Необработанная ошибка:', err);
        code = 1;
      }
      app.exit(code);
      return;
    }

    createWindow({});
  });

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow({}); });

  app.on('window-all-closed', () => { app.quit(); });

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (ev) => ev.preventDefault());
  });
}
