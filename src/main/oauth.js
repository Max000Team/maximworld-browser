/*
 * Авторизация через Google OAuth 2.0, Яндекс ID, Telegram Login Widget и MAX.
 *
 * Поток для Google / Яндекс / MAX: Authorization Code + PKCE (RFC 7636),
 * редирект на loopback-сервер http://127.0.0.1:<port>/callback (RFC 8252).
 * Поток Telegram: локальная страница с официальным Login Widget, подпись
 * проверяется в главном процессе по алгоритму Telegram (HMAC-SHA256).
 */
'use strict';

const http = require('http');
const crypto = require('crypto');
const path = require('path');
const { shell, BrowserWindow } = require('electron');
const config = require('./config');

const PROVIDERS = ['google', 'yandex', 'max', 'telegram'];
const PLACEHOLDER_RE = /^YOUR_|ВСТАВЬТЕ|YOUR_/i;

class OAuthError extends Error {
  constructor(code, message, hint = '') {
    super(message);
    this.name = 'OAuthError';
    this.code = code;
    this.hint = hint;
  }
}

function base64url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function createPkce() {
  const verifier = base64url(crypto.randomBytes(48));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function isPlaceholder(value) {
  return !value || PLACEHOLDER_RE.test(String(value).trim());
}

function providerLabel(provider) {
  return { google: 'Google', yandex: 'Яндекс ID', telegram: 'Telegram', max: 'MAX' }[provider] || provider;
}

function getProviderConfig(provider) {
  if (!PROVIDERS.includes(provider)) throw new OAuthError('unknown_provider', `Неизвестный сервис входа: ${provider}`);
  return config[provider];
}

/** Проверяет, заполнены ли ключи; возвращает понятную причину, если нет. */
function checkConfigured(provider) {
  const cfg = getProviderConfig(provider);
  const missing = [];
  if (provider === 'telegram') {
    if (isPlaceholder(cfg.botToken)) missing.push('botToken');
    if (isPlaceholder(cfg.botUsername)) missing.push('botUsername');
  } else if (provider === 'max') {
    if (isPlaceholder(cfg.clientId)) missing.push('clientId');
    if (!cfg.authUrl) missing.push('authUrl');
    if (!cfg.tokenUrl) missing.push('tokenUrl');
    if (!cfg.userInfoUrl) missing.push('userInfoUrl');
  } else {
    if (isPlaceholder(cfg.clientId)) missing.push('clientId');
    if (isPlaceholder(cfg.clientSecret)) missing.push('clientSecret');
  }
  if (missing.length) {
    const hint = provider === 'max'
      ? 'MAX: публичный OAuth 2.0 для сторонних веб-приложений не описан в открытой документации dev.max.ru (январь 2027). Укажите clientId, clientSecret, authUrl, tokenUrl и userInfoUrl в src/main/config.js, если ваш партнёрский профиль MAX их предоставил.'
      : `Заполните ${missing.join(', ')} в src/main/config.js (блок «${provider}») или задайте переменные окружения MW_*. Подробности — в README, раздел «Авторизация и ключи API».`;
    return { ok: false, missing, hint };
  }
  return { ok: true, missing: [], hint: '' };
}

function redirectUri(provider) {
  if (provider === 'telegram') return `http://${config.oauth.redirectHost}:${config.telegram.port}/telegram`;
  return `http://${config.oauth.redirectHost}:${config.oauth.redirectPort}/callback`;
}

/* --------------------------- Loopback HTTP-сервер --------------------------- */

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      if (err.code === 'EADDRINUSE') {
        reject(new OAuthError('port_busy', `Порт ${port} занят другим приложением.`, 'Закройте программу, которая использует этот порт, или измените порт в config.js и в кабинете разработчика.'));
      } else {
        reject(new OAuthError('server_error', `Не удалось запустить локальный сервер авторизации: ${err.message}`));
      }
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    try { server.close(() => resolve()); } catch { resolve(); }
    // На случай зависших keep-alive соединений.
    setTimeout(resolve, 300).unref?.();
  });
}

function pageShell(title, body) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font-family:"Segoe UI",system-ui,sans-serif;color:#eef6ff;background:radial-gradient(circle at 50% 0,#16356f 0,#071226 55%,#040a17 100%)}
.card{max-width:520px;width:100%;padding:34px;border-radius:26px;background:rgba(12,27,58,.86);border:1px solid rgba(140,200,255,.22);box-shadow:0 30px 80px rgba(0,0,0,.45);text-align:center}
h1{margin:0 0 12px;font-size:26px;line-height:1.2}p{margin:0;color:#a9bddc;line-height:1.55;font-size:15px}.mark{width:64px;height:64px;margin:0 auto 18px;border-radius:50%;display:grid;place-items:center;font-size:30px;background:linear-gradient(135deg,#1f4c9a,#0d2148);box-shadow:0 0 32px rgba(110,195,255,.45)}
</style></head><body><div class="card"><div class="mark">❄</div><h1>${title}</h1><p>${body}</p></div></body></html>`;
}

function sendHtml(res, status, html) {
  const body = Buffer.from(html, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
  });
  res.end(body);
}

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

/* ------------------------------- OAuth 2.0 ------------------------------- */

async function exchangeCode(provider, code, codeVerifier) {
  const cfg = getProviderConfig(provider);
  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: redirectUri(provider)
  });
  if (cfg.pkce && codeVerifier) params.set('code_verifier', codeVerifier);

  let response;
  try {
    response = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: params.toString(),
      signal: AbortSignal.timeout(25000)
    });
  } catch (err) {
    throw new OAuthError('network', `Не удалось связаться с сервером ${providerLabel(provider)}: ${err.message}`, 'Проверьте подключение к интернету и настройки прокси.');
  }
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  if (!response.ok || !data || data.error || !data.access_token) {
    const detail = data?.error_description || data?.error || data?.message || `HTTP ${response.status}`;
    throw new OAuthError('token_exchange_failed', `${providerLabel(provider)} отклонил код авторизации: ${detail}`, 'Проверьте clientId, clientSecret и точное совпадение redirect_uri (http://127.0.0.1:53682/callback) в кабинете разработчика.');
  }
  return data;
}

async function fetchProfile(provider, tokenData) {
  const cfg = getProviderConfig(provider);
  let response;
  try {
    response = await fetch(cfg.userInfoUrl, {
      headers: {
        Authorization: cfg.tokenAuthStyle === 'oauth' ? `OAuth ${tokenData.access_token}` : `Bearer ${tokenData.access_token}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(25000)
    });
  } catch (err) {
    throw new OAuthError('network', `Не удалось получить профиль ${providerLabel(provider)}: ${err.message}`);
  }
  const text = await response.text();
  let raw = null;
  try { raw = JSON.parse(text); } catch { /* ignore */ }
  if (!response.ok || !raw) {
    throw new OAuthError('profile_failed', `${providerLabel(provider)} не вернул профиль пользователя (HTTP ${response.status}).`);
  }

  if (provider === 'google') {
    return {
      id: String(raw.sub || raw.id || ''),
      name: raw.name || raw.email || 'Пользователь Google',
      email: raw.email || '',
      avatar: raw.picture || ''
    };
  }
  if (provider === 'yandex') {
    const avatarId = raw.default_avatar_id || raw.avatar_id;
    return {
      id: String(raw.id || raw.client_id || ''),
      name: raw.real_name || raw.display_name || raw.login || 'Пользователь Яндекса',
      email: raw.default_email || (Array.isArray(raw.emails) ? raw.emails[0] : '') || '',
      avatar: !raw.is_avatar_empty && avatarId ? `https://avatars.yandex.net/get-yapic/${encodeURIComponent(avatarId)}/islands-200` : ''
    };
  }
  // MAX или другой OAuth 2.0-совместимый профиль.
  return {
    id: String(raw.sub || raw.id || raw.user_id || ''),
    name: raw.name || raw.display_name || [raw.first_name, raw.last_name].filter(Boolean).join(' ') || raw.username || 'Пользователь MAX',
    email: raw.email || '',
    avatar: raw.avatar_url || raw.avatar || raw.picture || raw.photo_url || ''
  };
}

async function loginOAuth(provider, emit) {
  const cfg = getProviderConfig(provider);
  const state = base64url(crypto.randomBytes(24));
  const pkce = cfg.pkce ? createPkce() : null;
  const port = config.oauth.redirectPort;
  const host = config.oauth.redirectHost;
  const redirect = redirectUri(provider);

  let resolveCode;
  let rejectCode;
  const codePromise = new Promise((resolve, reject) => { resolveCode = resolve; rejectCode = reject; });

  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, `http://${host}:${port}`); } catch { sendHtml(res, 400, pageShell('Некорректный запрос', 'Обновите страницу входа.')); return; }
    if (url.pathname !== '/callback') {
      sendHtml(res, 404, pageShell('Страница не найдена', 'Этот локальный сервер принимает только OAuth-редиректы.'));
      return;
    }
    const error = url.searchParams.get('error');
    const gotState = url.searchParams.get('state');
    const code = url.searchParams.get('code');
    if (error) {
      sendHtml(res, 400, pageShell('Вход отменён', 'Сервис вернул отказ в доступе. Закройте вкладку и попробуйте снова.'));
      rejectCode(new OAuthError('access_denied', `Доступ отклонён: ${error}`));
      return;
    }
    if (!gotState || gotState !== state) {
      sendHtml(res, 400, pageShell('Проверка не пройдена', 'Параметр state не совпал. Запустите вход заново из браузера.'));
      rejectCode(new OAuthError('state_mismatch', 'Проверка state не пройдена. Запустите вход заново.'));
      return;
    }
    if (!code) {
      sendHtml(res, 400, pageShell('Нет кода авторизации', 'Сервис не передал code. Попробуйте ещё раз.'));
      rejectCode(new OAuthError('no_code', 'Сервис не вернул код авторизации.'));
      return;
    }
    sendHtml(res, 200, pageShell('Готово! Можно закрыть вкладку', 'MaximWorld Browser получил разрешение и завершает вход. Вернитесь в окно браузера — окно закроется автоматически.'));
    resolveCode(code);
  });

  try {
    await listen(server, port, host);
  } catch (err) {
    throw err;
  }

  const authUrl = new URL(cfg.authUrl);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', cfg.clientId);
  authUrl.searchParams.set('redirect_uri', redirect);
  authUrl.searchParams.set('scope', cfg.scopes.join(' '));
  authUrl.searchParams.set('state', state);
  if (pkce) {
    authUrl.searchParams.set('code_challenge', pkce.challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
  }
  for (const [k, v] of Object.entries(cfg.extraAuthParams || {})) authUrl.searchParams.set(k, String(v));

  emit?.({ provider, status: 'waiting', message: `Открыл ${providerLabel(provider)} в системном браузере. Подтвердите вход.` });
  try {
    await shell.openExternal(authUrl.toString());
  } catch (err) {
    await closeServer(server);
    throw new OAuthError('browser_failed', `Не удалось открыть браузер: ${err.message}`);
  }

  let timer;
  try {
    const code = await Promise.race([
      codePromise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new OAuthError('timeout', 'Время ожидания входа истекло (5 минут).', 'Запустите вход ещё раз.')), config.oauth.timeoutMs);
      })
    ]);
    emit?.({ provider, status: 'exchanging', message: 'Получаю токен и профиль…' });
    const tokenData = await exchangeCode(provider, code, pkce?.verifier);
    const profile = await fetchProfile(provider, tokenData);
    const expiresIn = Number(tokenData.expires_in) || 0;
    const tokens = {
      access_token: tokenData.access_token,
      refresh_token: tokenData.refresh_token || '',
      token_type: tokenData.token_type || 'Bearer',
      scope: tokenData.scope || cfg.scopes.join(' '),
      expires_at: expiresIn ? Date.now() + expiresIn * 1000 : 0
    };
    return { provider, profile, tokens };
  } finally {
    clearTimeout(timer);
    await closeServer(server);
  }
}

/** Обновляет access_token Google по refresh_token; для остальных возвращает текущий. */
async function refreshAccessToken(provider, tokens) {
  if (!tokens) return null;
  if (!tokens.expires_at || Date.now() < tokens.expires_at - 60 * 1000) return tokens;
  if (provider !== 'google' || !tokens.refresh_token) return tokens;
  const cfg = getProviderConfig(provider);
  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: tokens.refresh_token,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret
  });
  try {
    const res = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: params.toString(),
      signal: AbortSignal.timeout(20000)
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) return null;
    return {
      ...tokens,
      access_token: data.access_token,
      refresh_token: data.refresh_token || tokens.refresh_token,
      expires_at: data.expires_in ? Date.now() + Number(data.expires_in) * 1000 : 0
    };
  } catch {
    return null;
  }
}

/* ------------------------------- Telegram ------------------------------- */

function verifyTelegramAuth(user, botToken, maxAgeSeconds = 24 * 60 * 60) {
  if (!user || typeof user !== 'object' || !botToken) return false;
  const hash = String(user.hash || '');
  if (!/^[0-9a-f]{64}$/i.test(hash)) return false;
  const pairs = [];
  for (const [key, value] of Object.entries(user)) {
    if (key === 'hash' || value === undefined || value === null) continue;
    pairs.push([key, String(value)]);
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');
  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const computed = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  const a = Buffer.from(computed, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  const authDate = Number(user.auth_date);
  if (!Number.isFinite(authDate) || authDate <= 0) return false;
  const age = Math.floor(Date.now() / 1000) - authDate;
  if (age > maxAgeSeconds || age < -300) return false;
  return true;
}

function telegramPage(botUsername) {
  const safeBot = String(botUsername).replace(/[^a-zA-Z0-9_]/g, '');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Вход через Telegram — MaximWorld</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;padding:28px;font-family:"Segoe UI",system-ui,sans-serif;color:#eef6ff;background:radial-gradient(circle at 50% 0,#1b4382 0,#08152f 58%,#050b1c 100%);display:grid;place-items:center}
.card{width:100%;max-width:440px;text-align:center;padding:30px 26px;border-radius:26px;background:rgba(10,25,55,.9);border:1px solid rgba(130,195,255,.22);box-shadow:0 26px 70px rgba(0,0,0,.45)}
.logo{width:64px;height:64px;margin:0 auto 14px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(135deg,#229ed9,#196aa0);font-size:30px;box-shadow:0 0 30px rgba(42,171,238,.45)}
h1{font-size:23px;margin:0 0 8px}p{font-size:14px;line-height:1.55;color:#a9bddc;margin:0 0 20px}
#tg{border-radius:14px;overflow:hidden;display:inline-block;min-height:44px;min-width:200px;background:rgba(255,255,255,.04);padding:8px}
#msg{min-height:22px;margin-top:16px;font-size:14px;color:#ffd166}.ok{color:#7ff0bb!important}.err{color:#ff9b9b!important}
code{color:#bfe3ff;font-size:12px;word-break:break-all}.hint{margin-top:18px;font-size:12px;color:#7890b5;line-height:1.5}
</style></head><body><div class="card"><div class="logo">✈</div><h1>Вход через Telegram</h1><p>Подтвердите вход в аккаунт Telegram. Пароль от аккаунта вводить не нужно — Telegram сам пришлёт подтверждение в приложение.</p>
<div id="tg"><script async src="${config.telegram.widgetScript}" data-telegram-login="${safeBot}" data-size="large" data-radius="14" data-request-access="write" data-onsuccess="onTelegramAuth"></script></div>
<div id="msg" role="status"></div><div class="hint">Если кнопка не появилась, проверьте, что домен привязан к боту командой <code>/setdomain</code> в @BotFather. Локальный адрес: <code>127.0.0.1</code>.</div></div>
<script>
function onTelegramAuth(user){
  var msg=document.getElementById('msg'); msg.className=''; msg.textContent='Проверяю подпись…';
  fetch('/telegram/success',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(user)})
    .then(function(r){return r.json().then(function(d){return {ok:r.ok,data:d};});})
    .then(function(res){ if(res.ok){ msg.className='ok'; msg.textContent='Готово! Вернитесь в окно MaximWorld Browser.'; } else { msg.className='err'; msg.textContent=res.data.error||'Не удалось подтвердить вход.'; } })
    .catch(function(){ msg.className='err'; msg.textContent='Ошибка связи с локальным сервером. Закройте окно и попробуйте снова.'; });
}
</script></body></html>`;
}

async function loginTelegram(parent, emit) {
  const cfg = getProviderConfig('telegram');
  const port = cfg.port;
  const host = config.oauth.redirectHost;
  const botToken = cfg.botToken;

  let resolveAuth;
  let rejectAuth;
  const authPromise = new Promise((resolve, reject) => { resolveAuth = resolve; rejectAuth = reject; });
  let settled = false;
  const settle = (fn, value) => {
    if (settled) return;
    settled = true;
    fn(value);
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${host}:${port}`);
    const csp = "default-src 'self'; script-src 'self' https://telegram.org https://*.telegram.org; frame-src https://telegram.org https://*.telegram.org https://oauth.telegram.org; connect-src 'self'; style-src 'unsafe-inline'; img-src 'self' data: https:; base-uri 'none'; form-action 'self'";
    if (req.method === 'GET' && (url.pathname === '/telegram' || url.pathname === '/')) {
      const body = Buffer.from(telegramPage(cfg.botUsername), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      res.end(body);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/telegram/success') {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
        if (raw.length > 20000) req.destroy();
      });
      req.on('end', () => {
        let user;
        try { user = JSON.parse(raw); } catch { sendJson(res, 400, { error: 'Некорректные данные Telegram.' }); return; }
        if (!verifyTelegramAuth(user, botToken)) {
          sendJson(res, 400, { error: 'Подпись Telegram не прошла проверку. Проверьте токен бота.' });
          return;
        }
        sendJson(res, 200, { ok: true });
        const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || 'Пользователь Telegram';
        settle(resolveAuth, {
          provider: 'telegram',
          profile: {
            id: String(user.id),
            name,
            email: '',
            username: user.username ? `@${user.username}` : '',
            avatar: user.photo_url || ''
          },
          tokens: { access_token: '', refresh_token: '', expires_at: 0, telegram_id: String(user.id), auth_date: Number(user.auth_date) }
        });
      });
      return;
    }
    sendHtml(res, 404, pageShell('Страница не найдена', 'Локальный сервер Telegram-входа работает только во время авторизации.'));
  });

  await listen(server, port, host);
  emit?.({ provider: 'telegram', status: 'waiting', message: 'Открыл окно Telegram. Нажмите «Log in with Telegram» и подтвердите вход.' });

  const authWin = new BrowserWindow({
    width: 500,
    height: 660,
    parent: parent || undefined,
    modal: false,
    show: false,
    autoHideMenuBar: true,
    title: 'Вход через Telegram — MaximWorld Browser',
    backgroundColor: '#07142e',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.ico'),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'persist:maximworld-telegram-auth'
    }
  });
  authWin.setMenuBarVisibility(false);
  authWin.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (u.protocol === 'https:' && /(^|\.)telegram\.org$/i.test(u.hostname)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 480,
            height: 620,
            parent: authWin,
            autoHideMenuBar: true,
            backgroundColor: '#ffffff',
            webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:maximworld-telegram-auth' }
          }
        };
      }
    } catch { /* ignore */ }
    return { action: 'deny' };
  });
  authWin.on('closed', () => {
    settle(rejectAuth, new OAuthError('cancelled', 'Вход через Telegram отменён.'));
  });
  authWin.once('ready-to-show', () => { if (!authWin.isDestroyed()) authWin.show(); });
  authWin.loadURL(`http://${host}:${port}/telegram`).catch(() => {});

  let timer;
  try {
    const result = await Promise.race([
      authPromise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new OAuthError('timeout', 'Время ожидания входа через Telegram истекло (5 минут).')), config.oauth.timeoutMs);
      })
    ]);
    emit?.({ provider: 'telegram', status: 'exchanging', message: 'Подпись проверена, вхожу…' });
    return result;
  } finally {
    clearTimeout(timer);
    await closeServer(server);
    if (!authWin.isDestroyed()) authWin.close();
  }
}

/* -------------------------------- Вход -------------------------------- */

async function login(provider, { parentWindow, emit } = {}) {
  const check = checkConfigured(provider);
  if (!check.ok) throw new OAuthError('not_configured', `Вход через ${providerLabel(provider)} пока не настроен.`, check.hint);
  if (provider === 'telegram') return loginTelegram(parentWindow, emit);
  return loginOAuth(provider, emit);
}

async function revoke(provider, tokens) {
  if (!tokens) return;
  try {
    if (provider === 'google' && tokens.access_token) {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokens.refresh_token || tokens.access_token)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(8000)
      });
    }
  } catch { /* отзыв токена не должен мешать выходу */ }
}

module.exports = {
  PROVIDERS,
  OAuthError,
  providerLabel,
  checkConfigured,
  redirectUri,
  createPkce,
  exchangeCode,
  fetchProfile,
  refreshAccessToken,
  verifyTelegramAuth,
  login,
  revoke
};
