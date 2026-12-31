/*
 * Синхронизация закладок, истории, настроек и заметок с учётной записью.
 *
 * Google  -> скрытая папка appDataFolder в Google Drive (scope drive.appdata)
 * Яндекс  -> папка приложения app:/maximworld-sync.json на Яндекс Диске
 * Telegram / MAX -> облачного хранилища у провайдера нет; используется
 *                   необязательный собственный relay (config.syncRelayUrl).
 */
'use strict';

const crypto = require('crypto');
const config = require('./config');
const oauth = require('./oauth');

const FILE_NAME = 'maximworld-sync.json';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

function errorResult(err, fallback = 'Не удалось синхронизировать данные.') {
  return { ok: false, code: err.code || 'sync_failed', message: err.message || fallback };
}

function httpError(status, body, provider) {
  let detail = '';
  try {
    const parsed = JSON.parse(body);
    detail = parsed.error?.message || parsed.message || parsed.description || parsed.error || '';
  } catch { detail = String(body || '').slice(0, 160); }
  const err = new Error(`${provider}: HTTP ${status}${detail ? ` — ${detail}` : ''}`);
  err.code = status === 401 || status === 403 ? 'auth' : 'http';
  err.status = status;
  return err;
}

function mergePayloads(local, remote) {
  if (!remote) return local;
  if (!local) return remote;
  // При первом входе настройки и заметки берём из аккаунта, а закладки и историю
  // объединяем, чтобы не потерять то, что уже было на этом компьютере.
  const remoteNotes = remote.notes && typeof remote.notes.text === 'string' ? remote.notes : null;
  const notes = remoteNotes && remoteNotes.text ? remoteNotes : (local.notes || remoteNotes || { text: '', savedAt: 0 });
  const bm = new Map();
  for (const item of [...(local.bookmarks || []), ...(remote.bookmarks || [])]) {
    if (!item || !item.url) continue;
    const prev = bm.get(item.url);
    if (!prev || (item.addedAt || 0) > (prev.addedAt || 0)) bm.set(item.url, item);
  }
  const historyMap = new Map();
  for (const item of [...(local.history || []), ...(remote.history || [])]) {
    if (!item || !item.url) continue;
    const key = item.id || `${item.url}|${item.visitedAt}`;
    const prev = historyMap.get(key);
    if (!prev || (item.visitedAt || 0) > (prev.visitedAt || 0)) historyMap.set(key, item);
  }
  return {
    version: 1,
    updatedAt: Date.now(),
    settings: remote.settings || local.settings,
    notes,
    bookmarks: [...bm.values()].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)),
    history: [...historyMap.values()].sort((a, b) => (b.visitedAt || 0) - (a.visitedAt || 0)).slice(0, 600)
  };
}

/* ------------------------------ Google Drive ------------------------------ */

async function driveRequest(token, url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
    signal: AbortSignal.timeout(25000)
  });
  return res;
}

async function googlePull(token) {
  const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
  const res = await driveRequest(token, `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)&pageSize=10`);
  if (!res.ok) throw httpError(res.status, await res.text(), 'Google Диск');
  const data = await res.json();
  const file = data.files?.[0];
  if (!file) return { payload: null, fileId: null };
  const dl = await driveRequest(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`);
  if (!dl.ok) throw httpError(dl.status, await dl.text(), 'Google Диск');
  const text = await dl.text();
  try { return { payload: JSON.parse(text), fileId: file.id }; } catch { return { payload: null, fileId: file.id }; }
}

async function googlePush(token, payload, fileId) {
  const boundary = `mw_${crypto.randomBytes(12).toString('hex')}`;
  const metadata = fileId ? { name: FILE_NAME } : { name: FILE_NAME, parents: ['appDataFolder'] };
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n`),
    Buffer.from(JSON.stringify(payload), 'utf8'),
    Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);
  const url = fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';
  const res = await driveRequest(token, url, {
    method: fileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body
  });
  if (!res.ok) throw httpError(res.status, await res.text(), 'Google Диск');
  return (await res.json()).id;
}

/* ------------------------------ Яндекс Диск ------------------------------ */

const YA_API = 'https://cloud-api.yandex.net/v1/disk';
const YA_PATH = `app:/${FILE_NAME}`;

async function yandexRequest(token, url, options = {}) {
  return fetch(url, {
    ...options,
    headers: { Authorization: `OAuth ${token}`, ...(options.headers || {}) },
    signal: AbortSignal.timeout(25000)
  });
}

async function yandexPull(token) {
  const info = await yandexRequest(token, `${YA_API}/resources?path=${encodeURIComponent(YA_PATH)}&fields=name,size,modified`);
  if (info.status === 404) return { payload: null, fileId: null };
  if (!info.ok) throw httpError(info.status, await info.text(), 'Яндекс Диск');
  const linkRes = await yandexRequest(token, `${YA_API}/resources/download?path=${encodeURIComponent(YA_PATH)}`);
  if (!linkRes.ok) throw httpError(linkRes.status, await linkRes.text(), 'Яндекс Диск');
  const { href } = await linkRes.json();
  const dl = await fetch(href, { signal: AbortSignal.timeout(30000) });
  if (!dl.ok) throw httpError(dl.status, await dl.text(), 'Яндекс Диск');
  const text = await dl.text();
  try { return { payload: JSON.parse(text), fileId: YA_PATH }; } catch { return { payload: null, fileId: YA_PATH }; }
}

async function yandexPush(token, payload) {
  const linkRes = await yandexRequest(token, `${YA_API}/resources/upload?path=${encodeURIComponent(YA_PATH)}&overwrite=true`);
  if (!linkRes.ok) throw httpError(linkRes.status, await linkRes.text(), 'Яндекс Диск');
  const { href, method = 'PUT' } = await linkRes.json();
  const put = await fetch(href, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000)
  });
  if (!put.ok) throw httpError(put.status, await put.text(), 'Яндекс Диск');
  return YA_PATH;
}

/* ---------------------------- Собственный relay ---------------------------- */

async function relayPull(token) {
  if (!config.syncRelayUrl) return { payload: null, fileId: null };
  const res = await fetch(config.syncRelayUrl, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (res.status === 404) return { payload: null, fileId: null };
  if (!res.ok) throw httpError(res.status, await res.text(), 'Relay');
  try { return { payload: await res.json(), fileId: 'relay' }; } catch { return { payload: null, fileId: null }; }
}

async function relayPush(token, payload) {
  if (!config.syncRelayUrl) throw Object.assign(new Error('Relay не настроен'), { code: 'not_supported' });
  const res = await fetch(config.syncRelayUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw httpError(res.status, await res.text(), 'Relay');
  return 'relay';
}

/* ------------------------------ Менеджер ------------------------------ */

function createSyncManager(data) {
  let timer = null;
  let syncing = false;

  function supports(provider) {
    return provider === 'google' || provider === 'yandex' || Boolean(config.syncRelayUrl);
  }

  async function pullRemote(provider, token) {
    if (provider === 'google') return googlePull(token);
    if (provider === 'yandex') return yandexPull(token);
    return relayPull(token);
  }

  async function pushRemote(provider, token, payload, fileId) {
    if (provider === 'google') return googlePush(token, payload, fileId);
    if (provider === 'yandex') return yandexPush(token, payload);
    return relayPush(token, payload);
  }

  async function syncNow({ initial = false } = {}) {
    if (syncing) return { ok: false, code: 'busy', message: 'Синхронизация уже идёт.' };
    const account = data.getCurrentAccount();
    if (!account) return { ok: false, code: 'not_signed_in', message: 'Войдите в аккаунт, чтобы синхронизировать данные.' };
    const provider = account.provider;
    if (!supports(provider)) {
      return { ok: false, code: 'not_supported', message: `У ${oauth.providerLabel(provider)} нет облачного хранилища для данных браузера. Закладки, история и настройки сохраняются локально на этом компьютере.` };
    }
    let tokens = data.getTokens(provider);
    if (!tokens) return { ok: false, code: 'no_token', message: 'Сессия входа не найдена. Войдите в аккаунт заново.' };

    syncing = true;
    try {
      const refreshed = await oauth.refreshAccessToken(provider, tokens);
      if (refreshed && refreshed.access_token) {
        tokens = refreshed;
        if (refreshed.access_token !== data.getTokens(provider)?.access_token) data.updateTokens(provider, tokens);
      }
      const token = tokens.access_token;
      const meta = data.getSyncMeta();
      const localBefore = data.exportSyncPayload();
      const remoteRes = await pullRemote(provider, token).catch((err) => {
        if (err.code === 'auth') throw Object.assign(new Error('Сессия входа истекла или нет доступа к облачному хранилищу. Войдите заново.'), { code: 'auth' });
        throw err;
      });
      const remote = remoteRes.payload;
      const fileId = remoteRes.fileId;
      const now = Date.now();

      if (!remote) {
        const id = await pushRemote(provider, token, localBefore, null);
        data.setSyncMeta({ lastSyncAt: now, remoteUpdatedAt: localBefore.updatedAt, dirty: false, fileId: id || null });
        return { ok: true, action: 'pushed', message: 'Данные сохранены в облако.', at: now };
      }

      if (initial) {
        const merged = mergePayloads(localBefore, remote);
        data.suppressAutoSync = true;
        try { data.applySyncPayload(merged); } finally { data.suppressAutoSync = false; }
        const id = await pushRemote(provider, token, merged, fileId);
        data.setSyncMeta({ lastSyncAt: now, remoteUpdatedAt: merged.updatedAt, dirty: false, fileId: id || null });
        return { ok: true, action: 'merged', message: 'Данные из облака объединены с локальными.', at: now };
      }

      const remoteNewer = (remote.updatedAt || 0) > (meta.remoteUpdatedAt || 0) || (meta.lastSyncAt || 0) === 0;
      const localChanged = meta.dirty || (localBefore.updatedAt || 0) > (remote.updatedAt || 0);

      if (localChanged && !(remoteNewer && (remote.updatedAt || 0) > (localBefore.updatedAt || 0))) {
        const id = await pushRemote(provider, token, localBefore, fileId);
        data.setSyncMeta({ lastSyncAt: now, remoteUpdatedAt: localBefore.updatedAt, dirty: false, fileId: id || null });
        return { ok: true, action: 'pushed', message: 'Изменения отправлены в облако.', at: now };
      }

      if ((remote.updatedAt || 0) > (meta.remoteUpdatedAt || 0) || (meta.lastSyncAt || 0) === 0) {
        data.suppressAutoSync = true;
        try { data.applySyncPayload(remote); } finally { data.suppressAutoSync = false; }
        data.setSyncMeta({ lastSyncAt: now, remoteUpdatedAt: remote.updatedAt || now, localUpdatedAt: remote.updatedAt || now, dirty: false, fileId: fileId || null });
        return { ok: true, action: 'pulled', message: 'Получены свежие данные из облака.', at: now };
      }

      data.setSyncMeta({ lastSyncAt: now, remoteUpdatedAt: remote.updatedAt || meta.remoteUpdatedAt || now, dirty: false });
      return { ok: true, action: 'noop', message: 'Всё уже синхронизировано.', at: now };
    } catch (err) {
      data.setSyncMeta({ dirty: true });
      return errorResult(err);
    } finally {
      syncing = false;
    }
  }

  function schedule(delay = 3500) {
    clearTimeout(timer);
    timer = setTimeout(() => { syncNow({ initial: false }).catch(() => {}); }, delay);
    timer.unref?.();
  }

  function cancel() {
    clearTimeout(timer);
    timer = null;
  }

  return { syncNow, schedule, cancel, supports };
}

module.exports = { createSyncManager, mergePayloads };
