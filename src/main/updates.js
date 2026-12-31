/*
 * MaximWorld Browser — система обновлений и журнал версий.
 *
 * Источник проверки: https://max000team.github.io/winguardian-pro-ultimate-suite/#top
 * Журнал версий хранится в отдельном JSON-файле (changelog.json), поэтому его
 * можно обновить без пересборки приложения:
 *   1) положить новый файл в userData/changelog.json — он имеет приоритет;
 *   2) либо обновить remote JSON (MW_CHANGELOG_URL) / страницу источника.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const BUNDLED_CHANGELOG = path.join(__dirname, '..', '..', 'changelog.json');

function parseVersion(value) {
  const m = String(value || '').trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
  if (!m) return [0, 0, 0];
  return [Number(m[1]) || 0, Number(m[2]) || 0, Number(m[3]) || 0];
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function normalizeDate(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 40);
  return d.toISOString().slice(0, 10);
}

function normalizeChangelog(raw, fallbackSource = '') {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const list = Array.isArray(obj.versions) ? obj.versions : Array.isArray(obj.changelog) ? obj.changelog : [];
  const versions = list
    .map((item) => ({
      version: String(item && (item.version || item.ver) || '').replace(/^v/i, '').trim(),
      date: normalizeDate(item && (item.date || item.released || item.updatedAt)),
      title: String(item && (item.title || item.name || 'Обновление')).slice(0, 140),
      changes: Array.isArray(item && item.changes)
        ? item.changes.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 20)
        : (item && typeof item.changes === 'string' ? [item.changes] : [])
    }))
    .filter((v) => v.version)
    .sort((a, b) => compareVersions(b.version, a.version));
  const latest = versions.length ? versions[0].version : String(obj.latest || '0.0.0').replace(/^v/i, '');
  return {
    app: String(obj.app || 'MaximWorld Browser'),
    schema: Number(obj.schema) || 1,
    latest,
    source: String(obj.source || fallbackSource || ''),
    note: String(obj.note || ''),
    versions
  };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function bundledChangelog(app, config) {
  const candidates = [];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'changelog.json'));
  try { candidates.push(path.join(path.dirname(app.getAppPath()), 'changelog.json')); } catch { /* ignore */ }
  try { candidates.push(path.join(app.getAppPath(), 'changelog.json')); } catch { /* ignore */ }
  candidates.push(BUNDLED_CHANGELOG);
  for (const file of candidates) {
    const parsed = readJson(file);
    if (parsed) return normalizeChangelog(parsed, config.updateSource);
  }
  try {
    // На случай нестандартной упаковки — встроенная копия из asar.
    return normalizeChangelog(require('../../changelog.json'), config.updateSource);
  } catch {
    return normalizeChangelog({ versions: [] }, config.updateSource);
  }
}

/** Загружает журнал: userData/changelog.json имеет приоритет над встроенным. */
function loadChangelog(app, config) {
  const candidates = [];
  try { candidates.push(path.join(app.getPath('userData'), 'changelog.json')); } catch { /* ignore */ }
  for (const file of candidates) {
    const parsed = readJson(file);
    if (parsed) {
      const normalized = normalizeChangelog(parsed, config.updateSource);
      if (normalized.versions.length) {
        normalized.origin = 'userData';
        return normalized;
      }
    }
  }
  const bundled = bundledChangelog(app, config);
  bundled.origin = 'bundled';
  return bundled;
}

/** Извлекает версии из HTML-страницы источника (например, WinGuardian Pro). */
function parseVersionsFromHtml(html) {
  const text = String(html || '');
  const found = new Set();
  // Основной источник — разметка журнала версий (например, <span class="ch-ver">V4.3</span>).
  for (const m of text.matchAll(/<span[^>]*class=["'][^"']*ch-ver[^"']*["'][^>]*>\s*V?(\d+\.\d+(?:\.\d+)?)\s*<\/span>/gi)) found.add(m[1]);
  if (found.size) return [...found].sort((a, b) => compareVersions(b, a));
  // Запасной вариант — только видимый текст без HTML-атрибутов (чтобы не ловить "v5.7" из SVG path).
  const plain = text
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
  for (const m of plain.matchAll(/(?:Версия|Version|\bV)\s*v?(\d+\.\d+(?:\.\d+)?)/gi)) found.add(m[1]);
  for (const m of text.matchAll(/["']version["']\s*:\s*["'](\d+\.\d+(?:\.\d+)?)["']/gi)) found.add(m[1]);
  const versions = [...found].sort((a, b) => compareVersions(b, a));
  return versions;
}

function defaultState(app, config) {
  const changelog = loadChangelog(app, config);
  const currentVersion = app.getVersion();
  const latestVersion = changelog.latest || '0.0.0';
  return {
    currentVersion,
    latestVersion,
    updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
    sourceUrl: config.updateSource,
    changelog,
    origin: changelog.origin || 'bundled',
    lastCheck: null,
    checking: false,
    error: null
  };
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'MaximWorldBrowser/4.3 (desktop update check)',
        'Accept': 'text/html,application/json;q=0.9,*/*;q=0.8'
      }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Проверяет обновления. Сначала пробует отдельный JSON (MW_CHANGELOG_URL),
 * затем HTML-источник config.updateSource. Если сеть недоступна, возвращает
 * локальный журнал и понятную ошибку, не ломая интерфейс.
 */
async function checkForUpdates(app, config, data) {
  const state = defaultState(app, config);
  const local = state;
  try {
    let remoteVersions = [];
    let remoteChangelog = null;
    if (config.changelogUrl) {
      try {
        const raw = await fetchWithTimeout(config.changelogUrl, config.updateCheckTimeoutMs || 7000);
        const parsed = JSON.parse(raw);
        remoteChangelog = normalizeChangelog(parsed, config.updateSource);
        remoteVersions = remoteChangelog.versions.map((v) => v.version);
      } catch { /* попробуем HTML-источник */ }
    }
    if (!remoteVersions.length) {
      const html = await fetchWithTimeout(config.updateSource, config.updateCheckTimeoutMs || 7000);
      remoteVersions = parseVersionsFromHtml(html);
    }
    if (!remoteVersions.length) throw new Error('В источнике не найдена информация о версии');
    const remoteLatest = remoteVersions[0];
    const changelog = remoteChangelog || loadChangelog(app, config);
    if (remoteChangelog && data) {
      try {
        fs.writeFileSync(path.join(app.getPath('userData'), 'changelog.json'), JSON.stringify(remoteChangelog, null, 2), 'utf8');
      } catch { /* кэш необязателен */ }
    }
    const latest = compareVersions(remoteLatest, local.currentVersion) > 0 ? remoteLatest : remoteLatest;
    return {
      ...local,
      latestVersion: latest,
      updateAvailable: compareVersions(latest, local.currentVersion) > 0,
      changelog: changelog.versions.length ? changelog : local.changelog,
      lastCheck: Date.now(),
      checking: false,
      error: null,
      origin: remoteChangelog ? 'remote-json' : 'remote-html'
    };
  } catch (err) {
    return {
      ...local,
      lastCheck: Date.now(),
      checking: false,
      error: err.name === 'AbortError' ? 'Источник обновлений не ответил вовремя.' : `Не удалось проверить обновления: ${err.message}`
    };
  }
}

module.exports = {
  compareVersions,
  parseVersion,
  normalizeChangelog,
  parseVersionsFromHtml,
  loadChangelog,
  defaultState,
  checkForUpdates
};
