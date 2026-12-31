/*
 * Локальное хранилище MaximWorld Browser.
 * Обычные данные лежат в JSON-файлах в userData, токены OAuth и ключ AI
 * шифруются через safeStorage (DPAPI в Windows), если он доступен.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { app, safeStorage } = require('electron');

const THEMES = ['newyear-dark', 'light-winter'];
const ENGINES = ['maximworld', 'yandex', 'google'];
const CHARACTERS = ['friendly', 'concise', 'detailed'];
const SNOW_LEVELS = ['low', 'medium', 'high'];
const HISTORY_LIMIT = 2500;
const DOWNLOAD_LIMIT = 200;

const DEFAULT_QUICK_LINKS = [
  { id: 'ql-yandex', title: 'Яндекс', url: 'https://ya.ru', icon: 'Я', color: '#ff4438' },
  { id: 'ql-max', title: 'MAX', url: 'https://max.ru', icon: 'M', color: '#7b61ff' },
  { id: 'ql-telegram', title: 'Telegram', url: 'https://web.telegram.org', icon: 'T', color: '#2aabee' },
  { id: 'ql-wiki', title: 'Википедия', url: 'https://ru.wikipedia.org', icon: 'W', color: '#8d99ae' },
  { id: 'ql-github', title: 'GitHub', url: 'https://github.com', icon: 'G', color: '#6e7681' },
  { id: 'ql-kinopoisk', title: 'Кинопоиск', url: 'https://www.kinopoisk.ru', icon: 'К', color: '#ff5900' }
];

const DEFAULT_SETTINGS = {
  theme: 'newyear-dark',
  homepage: 'maximworld://home',
  searchEngine: 'maximworld',
  language: 'ru',
  snowIntensity: 'medium',
  quickLinks: DEFAULT_QUICK_LINKS,
  weatherCity: 'Москва',
  onboarded: false,
  // Панель VPN: выбранная локация и состояние переключателя (демо-режим, см. src/main/vpn.js).
  vpn: {
    enabled: false,
    location: 'msk'
  },
  ai: {
    character: 'friendly',
    baseUrl: 'https://llm.api.cloud.yandex.net/v1',
    model: 'gpt://YOUR_FOLDER_ID/yandexgpt-lite/latest',
    temperature: 0.7
  }
};

function deepMerge(base, patch) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  if (!patch || typeof patch !== 'object') return out;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value && typeof value === 'object' && !Array.isArray(value) && base && typeof base[key] === 'object' && !Array.isArray(base[key])) {
      out[key] = deepMerge(base[key], value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function normalizeUrl(value) {
  let url = String(value || '').trim();
  if (!url) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return url;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url)) return `http://${url}`;
  if (/^[\w.-]+\.[a-zа-я]{2,}(\/.*)?$/i.test(url) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(url)) {
    return `https://${url}`;
  }
  return url;
}

function cleanColor(value, fallback = '#5aa9ff') {
  return /^#[0-9a-f]{3,8}$/i.test(String(value || '')) ? String(value) : fallback;
}

class JsonFile {
  constructor(file, fallback) {
    this.file = file;
    this.fallback = fallback;
    this.ensureDir();
    this.data = this.load();
  }
  ensureDir() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
  }
  load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      return JSON.parse(raw);
    } catch {
      return structuredClone(this.fallback);
    }
  }
  save() {
    try {
      this.ensureDir();
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('[store] Ошибка сохранения', this.file, err.message);
    }
  }
}

class DataService extends EventEmitter {
  init() {
    if (this.ready) return;
    this.ready = true;
    const dir = app.getPath('userData');
    this.dir = dir;
    this.settingsFile = new JsonFile(path.join(dir, 'settings.json'), DEFAULT_SETTINGS);
    this.bookmarksFile = new JsonFile(path.join(dir, 'bookmarks.json'), { items: [] });
    this.historyFile = new JsonFile(path.join(dir, 'history.json'), { items: [] });
    this.downloadsFile = new JsonFile(path.join(dir, 'downloads.json'), { items: [] });
    this.notesFile = new JsonFile(path.join(dir, 'notes.json'), { text: '', savedAt: 0 });
    this.aiHistoryFile = new JsonFile(path.join(dir, 'ai-history.json'), { items: [] });
    this.authFile = new JsonFile(path.join(dir, 'auth.json'), {
      currentProvider: null,
      accounts: {},
      sync: { localUpdatedAt: 0, lastSyncAt: 0, remoteUpdatedAt: 0, dirty: true }
    });
    this.secretsFile = new JsonFile(path.join(dir, 'secrets.json'), {});

    // Подстраховка от повреждённых данных.
    if (!Array.isArray(this.settingsFile.data.quickLinks)) this.settingsFile.data.quickLinks = DEFAULT_QUICK_LINKS;
    if (!Array.isArray(this.bookmarksFile.data.items)) this.bookmarksFile.data.items = [];
    if (!Array.isArray(this.historyFile.data.items)) this.historyFile.data.items = [];
    if (!Array.isArray(this.downloadsFile.data.items)) this.downloadsFile.data.items = [];
    if (!Array.isArray(this.aiHistoryFile.data.items)) this.aiHistoryFile.data.items = [];
    if (!this.authFile.data.accounts) this.authFile.data.accounts = {};
    if (!this.authFile.data.sync) this.authFile.data.sync = { localUpdatedAt: 0, lastSyncAt: 0, remoteUpdatedAt: 0, dirty: true };

    this._sanitizeSettings();
  }

  _emitChange(type, extra = {}) {
    this.emit('changed', { type, ...extra });
  }

  /* ------------------------------ Настройки ------------------------------ */

  _sanitizeSettings() {
    const s = deepMerge(DEFAULT_SETTINGS, this.settingsFile.data || {});
    s.theme = THEMES.includes(s.theme) ? s.theme : 'newyear-dark';
    s.searchEngine = ENGINES.includes(s.searchEngine) ? s.searchEngine : 'maximworld';
    s.language = 'ru';
    s.snowIntensity = SNOW_LEVELS.includes(s.snowIntensity) ? s.snowIntensity : 'medium';
    s.homepage = String(s.homepage || 'maximworld://home').trim() || 'maximworld://home';
    s.weatherCity = String(s.weatherCity || 'Москва').slice(0, 80) || 'Москва';
    s.onboarded = Boolean(s.onboarded);
    s.vpn = s.vpn && typeof s.vpn === 'object' ? s.vpn : { ...DEFAULT_SETTINGS.vpn };
    s.vpn.enabled = Boolean(s.vpn.enabled);
    s.vpn.location = ['msk', 'spb', 'fra', 'ams', 'sto', 'tyo', 'nyc'].includes(String(s.vpn.location)) ? String(s.vpn.location) : 'msk';
    s.ai = s.ai && typeof s.ai === 'object' ? s.ai : { ...DEFAULT_SETTINGS.ai };
    s.ai.character = CHARACTERS.includes(s.ai.character) ? s.ai.character : 'friendly';
    s.ai.baseUrl = String(s.ai.baseUrl || DEFAULT_SETTINGS.ai.baseUrl).trim();
    s.ai.model = String(s.ai.model || DEFAULT_SETTINGS.ai.model).trim();
    const t = Number(s.ai.temperature);
    s.ai.temperature = Number.isFinite(t) ? Math.min(1.2, Math.max(0, t)) : 0.7;
    s.quickLinks = (Array.isArray(s.quickLinks) ? s.quickLinks : DEFAULT_QUICK_LINKS)
      .slice(0, 24)
      .map((item, index) => ({
        id: String(item.id || `ql-${crypto.randomUUID()}`),
        title: String(item.title || 'Ссылка').slice(0, 60),
        url: normalizeUrl(item.url),
        icon: String(item.icon || (item.title || 'С').trim().charAt(0).toUpperCase()).slice(0, 4),
        color: cleanColor(item.color, ['#5aa9ff', '#7b61ff', '#2aabee', '#ff6b9d', '#5ee6a8'][index % 5])
      }))
      .filter((item) => item.url);
    this.settingsFile.data = s;
    this.settingsFile.save();
  }

  getSettings() {
    return structuredClone(this.settingsFile.data);
  }

  /** Настройки без секретов — для отправки в интерфейс. */
  getPublicSettings() {
    const s = this.getSettings();
    return {
      ...s,
      ai: {
        character: s.ai.character,
        baseUrl: s.ai.baseUrl,
        model: s.ai.model,
        temperature: s.ai.temperature,
        apiKeySet: Boolean(this.getAiApiKey()),
        apiConfigured: this.isAiConfigured()
      }
    };
  }

  updateSettings(patch = {}) {
    const current = this.getSettings();
    const next = deepMerge(current, patch);
    // Секретный ключ AI обрабатываем отдельно и никогда не храним в settings.json.
    if (patch.ai && typeof patch.ai === 'object') {
      if (patch.ai.clearApiKey) this.setAiApiKey('');
      if (typeof patch.ai.apiKey === 'string' && patch.ai.apiKey.trim()) this.setAiApiKey(patch.ai.apiKey.trim());
      next.ai = deepMerge(current.ai, patch.ai);
      delete next.ai.apiKey;
      delete next.ai.clearApiKey;
      delete next.ai.apiKeySet;
      delete next.ai.apiConfigured;
    }
    this.settingsFile.data = next;
    this._sanitizeSettings();
    this._emitChange('settings');
    this.markLocalChange();
    return this.getPublicSettings();
  }

  /* ------------------------------ Закладки ------------------------------ */

  getBookmarks() {
    return structuredClone(this.bookmarksFile.data.items);
  }

  isBookmarked(url) {
    const clean = normalizeUrl(url);
    return this.bookmarksFile.data.items.some((item) => item.url === clean);
  }

  addBookmark({ title, url, favicon }) {
    const cleanUrl = normalizeUrl(url);
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) throw new Error('Нельзя добавить в закладки этот адрес');
    const items = this.bookmarksFile.data.items;
    const existing = items.find((item) => item.url === cleanUrl);
    if (existing) {
      existing.title = String(title || existing.title).slice(0, 200);
      if (favicon) existing.favicon = favicon;
      this._saveBookmarks();
      return structuredClone(existing);
    }
    let host = cleanUrl;
    try { host = new URL(cleanUrl).hostname.replace(/^www\./, ''); } catch { /* ignore */ }
    const item = {
      id: `bm-${crypto.randomUUID()}`,
      title: String(title || host).slice(0, 200),
      url: cleanUrl,
      favicon: favicon || '',
      addedAt: Date.now()
    };
    items.unshift(item);
    this._saveBookmarks();
    return structuredClone(item);
  }

  removeBookmark(idOrUrl) {
    const items = this.bookmarksFile.data.items;
    const before = items.length;
    this.bookmarksFile.data.items = items.filter((item) => item.id !== idOrUrl && item.url !== idOrUrl);
    if (this.bookmarksFile.data.items.length !== before) this._saveBookmarks();
    return before !== this.bookmarksFile.data.items.length;
  }

  _saveBookmarks() {
    this.bookmarksFile.save();
    this._emitChange('bookmarks');
    this.markLocalChange();
  }

  /* ------------------------------- История ------------------------------- */

  getHistory() {
    return structuredClone(this.historyFile.data.items);
  }

  addHistory({ url, title, favicon }) {
    const cleanUrl = normalizeUrl(url);
    if (!/^https?:\/\//i.test(cleanUrl)) return;
    const items = this.historyFile.data.items;
    const last = items[0];
    if (last && last.url === cleanUrl && Date.now() - last.visitedAt < 60 * 1000) {
      last.visitedAt = Date.now();
      if (title) last.title = String(title).slice(0, 300);
    } else {
      let host = cleanUrl;
      try { host = new URL(cleanUrl).hostname.replace(/^www\./, ''); } catch { /* ignore */ }
      items.unshift({
        id: `hs-${crypto.randomUUID()}`,
        url: cleanUrl,
        title: String(title || host).slice(0, 300),
        favicon: favicon || '',
        visitedAt: Date.now()
      });
      if (items.length > HISTORY_LIMIT) items.length = HISTORY_LIMIT;
    }
    this.historyFile.save();
    this._emitChange('history');
    this.markLocalChange();
  }

  removeHistory(id) {
    const before = this.historyFile.data.items.length;
    this.historyFile.data.items = this.historyFile.data.items.filter((item) => item.id !== id);
    if (before !== this.historyFile.data.items.length) {
      this.historyFile.save();
      this._emitChange('history');
      this.markLocalChange();
    }
  }

  clearHistory() {
    this.historyFile.data.items = [];
    this.historyFile.save();
    this._emitChange('history');
    this.markLocalChange();
  }

  /* ------------------------------ Загрузки ------------------------------ */

  getDownloads() {
    return structuredClone(this.downloadsFile.data.items);
  }

  addDownload(item) {
    if (item.incognito) return;
    this.downloadsFile.data.items.unshift(item);
    if (this.downloadsFile.data.items.length > DOWNLOAD_LIMIT) this.downloadsFile.data.items.length = DOWNLOAD_LIMIT;
    this.downloadsFile.save();
    this._emitChange('downloads');
  }

  updateDownload(id, patch, incognito = false) {
    if (incognito) return;
    const item = this.downloadsFile.data.items.find((d) => d.id === id);
    if (!item) return;
    Object.assign(item, patch);
    this.downloadsFile.save();
    this._emitChange('downloads');
  }

  removeDownload(id) {
    this.downloadsFile.data.items = this.downloadsFile.data.items.filter((d) => d.id !== id);
    this.downloadsFile.save();
    this._emitChange('downloads');
  }

  clearDownloads() {
    this.downloadsFile.data.items = [];
    this.downloadsFile.save();
    this._emitChange('downloads');
  }

  /* -------------------------- Заметки и AI-история -------------------------- */

  getNotes() { return { ...this.notesFile.data }; }

  saveNotes(text) {
    this.notesFile.data = { text: String(text || '').slice(0, 20000), savedAt: Date.now() };
    this.notesFile.save();
    this._emitChange('notes');
    this.markLocalChange();
    return { ...this.notesFile.data };
  }

  getAiHistory() {
    return structuredClone(this.aiHistoryFile.data.items);
  }

  setAiHistory(items) {
    this.aiHistoryFile.data.items = (Array.isArray(items) ? items : []).slice(-200);
    this.aiHistoryFile.save();
    this._emitChange('ai-history');
  }

  clearAiHistory() {
    this.aiHistoryFile.data.items = [];
    this.aiHistoryFile.save();
    this._emitChange('ai-history');
  }

  /* ----------------------------- Секреты / AI ----------------------------- */

  _encrypt(text) {
    if (!text) return '';
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return `enc:v1:${safeStorage.encryptString(text).toString('base64')}`;
      }
    } catch (err) {
      console.warn('[store] safeStorage недоступен:', err.message);
    }
    return `b64:v1:${Buffer.from(text, 'utf8').toString('base64')}`;
  }

  _decrypt(value) {
    if (!value) return '';
    try {
      if (value.startsWith('enc:v1:')) {
        return safeStorage.decryptString(Buffer.from(value.slice(7), 'base64'));
      }
      if (value.startsWith('b64:v1:')) return Buffer.from(value.slice(7), 'base64').toString('utf8');
    } catch (err) {
      console.warn('[store] Не удалось расшифровать секрет:', err.message);
    }
    return '';
  }

  getAiApiKey() {
    const fromEnv = process.env.MW_AI_API_KEY;
    if (fromEnv) return fromEnv.trim();
    return this._decrypt(this.secretsFile.data.aiApiKey || '');
  }

  setAiApiKey(key) {
    this.secretsFile.data.aiApiKey = key ? this._encrypt(key) : '';
    this.secretsFile.save();
    this._emitChange('ai-secrets');
  }

  isAiConfigured() {
    const key = this.getAiApiKey();
    const model = process.env.MW_AI_MODEL || this.settingsFile.data.ai.model || '';
    return Boolean(key) && Boolean(model) && !/YOUR_|<folder_id>|ВСТАВЬТЕ/i.test(model);
  }

  /* ----------------------------- Аккаунты OAuth ----------------------------- */

  getAuthState() {
    return structuredClone(this.authFile.data.accounts);
  }

  getCurrentProvider() {
    return this.authFile.data.currentProvider || null;
  }

  getCurrentAccount() {
    const provider = this.getCurrentProvider();
    if (!provider) return null;
    const acc = this.authFile.data.accounts[provider];
    if (!acc) return null;
    return { provider, profile: acc.profile };
  }

  saveAccount(provider, profile, tokens) {
    this.authFile.data.accounts[provider] = {
      profile,
      tokens: this._encrypt(JSON.stringify(tokens || {})),
      connectedAt: Date.now()
    };
    this.authFile.data.currentProvider = provider;
    this.authFile.save();
    this._emitChange('auth', { provider });
  }

  getTokens(provider) {
    const acc = this.authFile.data.accounts[provider];
    if (!acc || !acc.tokens) return null;
    try {
      return JSON.parse(this._decrypt(acc.tokens) || 'null');
    } catch {
      return null;
    }
  }

  updateTokens(provider, tokens) {
    const acc = this.authFile.data.accounts[provider];
    if (!acc) return;
    acc.tokens = this._encrypt(JSON.stringify(tokens || {}));
    this.authFile.save();
  }

  logout(provider = this.getCurrentProvider()) {
    if (!provider) return;
    const acc = this.authFile.data.accounts[provider];
    if (acc) {
      const tokens = this.getTokens(provider);
      // Пытаемся отозвать токен, но не блокируем выход.
      this.emit('token-revoke', { provider, tokens });
    }
    delete this.authFile.data.accounts[provider];
    if (this.authFile.data.currentProvider === provider) this.authFile.data.currentProvider = null;
    this.authFile.save();
    this._emitChange('auth', { provider });
  }

  getSyncMeta() {
    return { ...this.authFile.data.sync };
  }

  setSyncMeta(patch) {
    this.authFile.data.sync = { ...this.authFile.data.sync, ...patch };
    this.authFile.save();
  }

  markLocalChange() {
    this.authFile.data.sync.localUpdatedAt = Date.now();
    this.authFile.data.sync.dirty = true;
    this.authFile.save();
    this.emit('sync-dirty');
  }

  /* ----------------------------- Синхронизация ----------------------------- */

  exportSyncPayload() {
    const s = this.getSettings();
    const meta = this.getSyncMeta();
    return {
      version: 1,
      updatedAt: meta.localUpdatedAt || Date.now(),
      settings: {
        theme: s.theme,
        homepage: s.homepage,
        searchEngine: s.searchEngine,
        snowIntensity: s.snowIntensity,
        quickLinks: s.quickLinks,
        weatherCity: s.weatherCity,
        vpn: { enabled: Boolean(s.vpn && s.vpn.enabled), location: (s.vpn && s.vpn.location) || 'msk' },
        ai: { character: s.ai.character, temperature: s.ai.temperature }
      },
      bookmarks: this.getBookmarks(),
      history: this.getHistory().slice(0, 600),
      notes: this.getNotes()
    };
  }

  applySyncPayload(payload) {
    if (!payload || typeof payload !== 'object') return false;
    const current = this.getSettings();
    if (payload.settings && typeof payload.settings === 'object') {
      const s = payload.settings;
      const patch = {};
      if (THEMES.includes(s.theme)) patch.theme = s.theme;
      if (ENGINES.includes(s.searchEngine)) patch.searchEngine = s.searchEngine;
      if (SNOW_LEVELS.includes(s.snowIntensity)) patch.snowIntensity = s.snowIntensity;
      if (typeof s.homepage === 'string' && s.homepage.trim()) patch.homepage = s.homepage.trim();
      if (typeof s.weatherCity === 'string' && s.weatherCity.trim()) patch.weatherCity = s.weatherCity.slice(0, 80);
      if (Array.isArray(s.quickLinks)) patch.quickLinks = s.quickLinks;
      if (s.vpn && typeof s.vpn === 'object') {
        patch.vpn = {
          enabled: Boolean(s.vpn.enabled),
          location: ['msk', 'spb', 'fra', 'ams', 'sto', 'tyo', 'nyc'].includes(String(s.vpn.location)) ? String(s.vpn.location) : 'msk'
        };
      }
      if (s.ai && CHARACTERS.includes(s.ai.character)) {
        patch.ai = { character: s.ai.character };
        const temp = Number(s.ai.temperature);
        if (Number.isFinite(temp)) patch.ai.temperature = Math.min(1.2, Math.max(0, temp));
      }
      this.settingsFile.data = deepMerge(current, patch);
      this._sanitizeSettings();
      this._emitChange('settings');
    }
    if (Array.isArray(payload.bookmarks)) {
      const clean = payload.bookmarks
        .filter((b) => b && /^https?:\/\//i.test(String(b.url || '')))
        .map((b) => ({
          id: String(b.id || `bm-${crypto.randomUUID()}`),
          title: String(b.title || b.url).slice(0, 200),
          url: normalizeUrl(b.url),
          favicon: String(b.favicon || ''),
          addedAt: Number(b.addedAt) || Date.now()
        }));
      this.bookmarksFile.data.items = clean;
      this.bookmarksFile.save();
      this._emitChange('bookmarks');
    }
    if (Array.isArray(payload.history)) {
      const clean = payload.history
        .filter((h) => h && /^https?:\/\//i.test(String(h.url || '')))
        .map((h) => ({
          id: String(h.id || `hs-${crypto.randomUUID()}`),
          url: normalizeUrl(h.url),
          title: String(h.title || h.url).slice(0, 300),
          favicon: String(h.favicon || ''),
          visitedAt: Number(h.visitedAt) || Date.now()
        }))
        .sort((a, b) => b.visitedAt - a.visitedAt)
        .slice(0, HISTORY_LIMIT);
      this.historyFile.data.items = clean;
      this.historyFile.save();
      this._emitChange('history');
    }
    if (payload.notes && typeof payload.notes === 'object') {
      this.notesFile.data = {
        text: String(payload.notes.text || '').slice(0, 20000),
        savedAt: Number(payload.notes.savedAt) || Date.now()
      };
      this.notesFile.save();
      this._emitChange('notes');
    }
    return true;
  }
}

module.exports = { data: new DataService(), normalizeUrl, DEFAULT_QUICK_LINKS, THEMES, ENGINES, CHARACTERS };
