/* MaximWorld Browser — экран входа, аккаунт, синхронизация (интерфейс) */
'use strict';

const PROVIDER_NAMES = { google: 'Google', yandex: 'Яндекс ID', max: 'MAX', telegram: 'Telegram' };
const PROVIDER_SHORT = { google: 'G', yandex: 'Я', max: 'M', telegram: 'T' };

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '❄';
  return (parts[0].charAt(0) + (parts[1] ? parts[1].charAt(0) : '')).toUpperCase();
}

function avatarHtml(profile, cls, fallback = '❄') {
  const text = fallback || initialsOf(profile && profile.name);
  if (profile && profile.avatar && /^https?:\/\//i.test(profile.avatar)) {
    return `<span class="${cls}" data-fallback-text="${esc(text)}"><img src="${esc(profile.avatar)}" data-fallback alt="" referrerpolicy="no-referrer" draggable="false"></span>`;
  }
  return `<span class="${cls}">${esc(text)}</span>`;
}

function syncStatusText() {
  const a = S.auth;
  if (!a || !a.account) return '';
  if (!a.syncSupported) {
    const extra = a.account.provider === 'telegram'
      ? 'Telegram Login не выдаёт доступ к облачному хранилищу, поэтому данные остаются на этом компьютере.'
      : 'Для этого способа входа облачная синхронизация не настроена — данные остаются на этом компьютере.';
    return extra;
  }
  const meta = a.sync || {};
  if (!meta.lastSyncAt) return 'Синхронизация ещё не выполнялась. Нажмите «Синхронизировать», чтобы сохранить данные в облако.';
  let text = `Последняя синхронизация: ${fmtRelative(meta.lastSyncAt)}.`;
  if (meta.dirty) text += ' Есть локальные изменения — они отправятся в облако при следующей синхронизации.';
  return text;
}

/* ------------------------------- Аватар и поповер аккаунта ------------------------------- */

function renderAccount() {
  const btn = $('#btn-account');
  const avatar = $('#account-avatar');
  if (!btn || !avatar) return;
  const acc = S.auth && S.auth.account;
  btn.classList.toggle('logged', Boolean(acc));
  if (acc && acc.profile) {
    avatar.outerHTML = avatarHtml(acc.profile, 'account-avatar', initialsOf(acc.profile.name)).replace('<span class="account-avatar"', '<span class="account-avatar" id="account-avatar"');
    btn.title = `${acc.profile.name || 'Аккаунт'} · ${PROVIDER_NAMES[acc.provider] || acc.provider}`;
  } else {
    btn.classList.remove('logged');
    avatar.innerHTML = svgIcon('i-user');
    btn.title = 'Войти в аккаунт';
  }
  wireImageFallbacks(btn);
}

function renderAccountPopover() {
  const pop = $('#account-popover');
  if (!pop) return;
  const acc = S.auth && S.auth.account;
  if (!acc) {
    pop.innerHTML = `<div class="acc-head">${avatarHtml(null, 'acc-avatar', '❄')}<div><div class="acc-name">Вы не вошли в аккаунт</div><div class="acc-sub">Данные хранятся только на этом компьютере</div></div></div>
      <p class="acc-desc">Войдите через Google, Яндекс ID, MAX или Telegram, чтобы синхронизировать закладки, историю и настройки.</p>
      <div class="acc-actions"><button class="btn-primary" type="button" data-acc-action="login">Войти в аккаунт</button></div>`;
  } else {
    const p = acc.profile || {};
    const sub = p.email || p.username || `Аккаунт ${PROVIDER_NAMES[acc.provider] || acc.provider}`;
    pop.innerHTML = `<div class="acc-head">${avatarHtml(p, 'acc-avatar', initialsOf(p.name))}<div style="min-width:0"><div class="acc-name">${esc(p.name || 'Пользователь')}</div><div class="acc-sub">${esc(sub)}</div><span class="acc-provider">Вход: ${esc(PROVIDER_NAMES[acc.provider] || acc.provider)}</span></div></div>
      <div class="acc-sync-line">${svgIcon('i-snow')}<span>${esc(syncStatusText())}</span></div>
      <div class="acc-actions">
        ${S.auth.syncSupported ? `<button class="btn-primary" type="button" data-acc-action="sync">${svgIcon('i-reload')}Синхронизировать</button>` : ''}
        <button class="btn-ghost" type="button" data-acc-action="logout">Выйти</button>
      </div>`;
  }
  wireImageFallbacks(pop);
}

function closeAccountPopover() {
  const pop = $('#account-popover');
  if (pop && !pop.hidden) { pop.hidden = true; computeLayout(); }
}

function toggleAccountPopover() {
  const pop = $('#account-popover');
  const btn = $('#btn-account');
  if (!pop || !btn) return;
  const willOpen = pop.hidden;
  closeMenu();
  if (!willOpen) { closeAccountPopover(); return; }
  renderAccountPopover();
  pop.style.visibility = 'hidden';
  pop.hidden = false;
  const rect = btn.getBoundingClientRect();
  const width = 312;
  const left = Math.max(8, Math.min(window.innerWidth - width - 10, rect.right - width + 20));
  pop.style.left = `${left}px`;
  pop.style.top = `${rect.bottom + 8}px`;
  pop.style.right = 'auto';
  pop.style.visibility = 'visible';
  computeLayout();
}

/* ------------------------------- Секция аккаунта в настройках и внутренняя страница ------------------------------- */

function renderSettingsAccountSection() {
  const body = $('#settings-account-body');
  const badge = $('#settings-sync-badge');
  if (!body) return;
  const a = S.auth || {};
  const acc = a.account;
  if (!acc) {
    if (badge) { badge.textContent = 'Не выполнен вход'; badge.className = 'mode-badge warn'; }
    body.innerHTML = `<p class="form-hint" style="margin-top:0">Войдите через один из сервисов. После входа закладки, история, настройки и заметки будут синхронизироваться между устройствами, где выполнен вход в тот же аккаунт.</p>
      <div class="login-inline-grid">
        ${['google', 'yandex', 'max', 'telegram'].map((p) => `<button class="login-inline-btn" type="button" data-login-provider="${p}"><span class="login-inline-dot ${p}">${PROVIDER_SHORT[p]}</span><span>${p === 'yandex' ? 'Яндекс ID' : p === 'google' ? 'Google' : p === 'max' ? 'MAX' : 'Telegram'}</span></button>`).join('')}
      </div>
      <p class="form-hint">Google — синхронизация через скрытую папку Google Drive. Яндекс — через папку приложения на Яндекс Диске. Telegram и MAX требуют собственного relay (см. README).</p>`;
    return;
  }
  const p = acc.profile || {};
  if (badge) {
    badge.textContent = a.syncSupported ? 'Синхронизация доступна' : 'Только локально';
    badge.className = `mode-badge ${a.syncSupported ? 'on' : 'warn'}`;
  }
  body.innerHTML = `<div class="account-settings-head">
      ${avatarHtml(p, 'account-settings-avatar', initialsOf(p.name))}
      <div><div class="account-settings-name">${esc(p.name || 'Пользователь')}</div><div class="account-settings-sub">${esc(p.email || p.username || '')}${p.email || p.username ? ' · ' : ''}${esc(PROVIDER_NAMES[acc.provider] || acc.provider)}</div></div>
    </div>
    <div class="sync-status">${esc(syncStatusText())}</div>
    <div class="inline-buttons">
      ${a.syncSupported ? `<button class="btn-primary" type="button" data-acc-action="sync">${svgIcon('i-reload')}Синхронизировать сейчас</button>` : ''}
      <button class="btn-ghost" type="button" data-acc-action="view-account">Открыть страницу аккаунта</button>
      <button class="btn-ghost btn-danger" type="button" data-acc-action="logout">Выйти из аккаунта</button>
    </div>`;
  wireImageFallbacks(body);
}

function renderAuthInternalPage() {
  const body = $('#auth-page-body');
  if (!body) return;
  const a = S.auth || {};
  const acc = a.account;
  if (!acc) {
    body.innerHTML = `<header class="doc-head"><span class="eyebrow">MaximWorld ID</span><h1>Вход в аккаунт</h1><p>Синхронизируйте закладки, историю, настройки и заметки. Без входа браузер полностью работает, а данные остаются на этом компьютере.</p></header>
      <section class="settings-card" style="margin-top:18px">
        <div class="login-inline-grid" style="margin-top:0">
          ${['google', 'yandex', 'max', 'telegram'].map((p) => `<button class="login-inline-btn" type="button" data-login-provider="${p}"><span class="login-inline-dot ${p}">${PROVIDER_SHORT[p]}</span><span>${p === 'google' ? 'Войти через Google' : p === 'yandex' ? 'Войти с Яндекс ID' : p === 'max' ? 'Войти через MAX' : 'Войти через Telegram'}</span></button>`).join('')}
        </div>
        <p class="form-hint">Вход работает через OAuth 2.0 + PKCE (Google, Яндекс ID, MAX) и Telegram Login Widget. Ключи приложения настраиваются в <code>src/main/config.js</code>; подробная инструкция — в README.</p>
      </section>
      <section class="settings-card"><h2>Что синхронизируется</h2><ul class="about-list"><li>Закладки и быстрые ссылки</li><li>История посещений (последние 600 записей)</li><li>Настройки темы, поиска, домашней страницы и характера AI</li><li>Заметки из панели «Сервисы»</li></ul></section>`;
    return;
  }
  const p = acc.profile || {};
  body.innerHTML = `<header class="doc-head"><span class="eyebrow">MaximWorld ID</span><h1>Аккаунт</h1><p>Вы вошли как <b>${esc(p.name || 'Пользователь')}</b> через ${esc(PROVIDER_NAMES[acc.provider] || acc.provider)}.</p></header>
    <section class="settings-card" style="margin-top:18px">
      <div class="account-settings-head">${avatarHtml(p, 'account-settings-avatar', initialsOf(p.name))}<div><div class="account-settings-name">${esc(p.name || 'Пользователь')}</div><div class="account-settings-sub">${esc(p.email || p.username || '')}</div></div></div>
      <div class="sync-status">${esc(syncStatusText())}</div>
      <div class="inline-buttons">${a.syncSupported ? `<button class="btn-primary" type="button" data-acc-action="sync">${svgIcon('i-reload')}Синхронизировать сейчас</button>` : ''}<button class="btn-ghost btn-danger" type="button" data-acc-action="logout">Выйти из аккаунта</button></div>
    </section>`;
  wireImageFallbacks(body);
}

function applyAuthState(auth) {
  S.auth = auth;
  renderAccount();
  renderAccountPopover();
  renderSettingsAccountSection();
  renderAuthInternalPage();
  if (S.auth && S.auth.account) { hideAuthScreen(); }
  computeLayout();
}

function onAuthUpdated(payload) {
  if (payload) applyAuthState(payload);
}

function onSyncResult(res) {
  if (!res) return;
  if (res.message) showToast(res.message, res.ok ? 'success' : 'error');
  window.mw.auth.status().then(applyAuthState).catch(() => {});
}

/* ------------------------------- Экран входа ------------------------------- */

function showAuthScreen(message = '', hint = '', isError = false) {
  const screen = $('#auth-screen');
  if (!screen) return;
  screen.hidden = false;
  const note = $('#auth-note');
  if (note) {
    note.className = `auth-note${isError ? ' error' : ''}`;
    note.innerHTML = message ? `${esc(message)}${hint ? `<span class="auth-hint">${esc(hint)}</span>` : ''}` : '';
  }
  computeLayout();
}

function hideAuthScreen() {
  const screen = $('#auth-screen');
  if (screen) screen.hidden = true;
  computeLayout();
}

function bootAuthScreen() {
  if (!S.auth || !S.settings) return;
  if (!S.auth.account && !S.settings.onboarded && !S.tabsState.incognito) showAuthScreen();
}

function setAuthButtonsDisabled(disabled) {
  $$('[data-login-provider]').forEach((btn) => { btn.disabled = Boolean(disabled); });
}

function showAuthWaiting(provider) {
  const box = $('#auth-waiting');
  if (!box) return;
  $('#auth-waiting-title').textContent = `Вход через ${PROVIDER_NAMES[provider] || provider}`;
  $('#auth-waiting-text').textContent = provider === 'telegram'
    ? 'Открыли окно Telegram. Нажмите кнопку входа и подтвердите аккаунт.'
    : 'Открыли сервис в системном браузере. Подтвердите вход и вернитесь сюда.';
  $('#auth-waiting-hint').textContent = 'Окно можно скрыть — вход продолжится в фоне, а результат появится в браузере.';
  S.authWaitingVisible = true;
  box.hidden = false;
  computeLayout();
}

function hideAuthWaiting() {
  const box = $('#auth-waiting');
  if (box) box.hidden = true;
  S.authWaitingVisible = false;
  computeLayout();
}

function onAuthProgress(progress) {
  if (!progress) return;
  if (progress.status === 'waiting' || progress.status === 'exchanging') {
    const title = $('#auth-waiting-title');
    const text = $('#auth-waiting-text');
    if (title) title.textContent = progress.status === 'exchanging' ? 'Завершаем вход…' : `Подтвердите вход: ${PROVIDER_NAMES[progress.provider] || progress.provider}`;
    if (text) text.textContent = progress.message || 'Ожидаем подтверждение…';
  } else if (progress.status === 'idle') {
    if (S.authWaitingVisible) hideAuthWaiting();
  }
}

async function startLogin(provider) {
  if (S.authPendingProvider) { showToast('Вход уже выполняется. Завершите его или подождите.', 'info'); return; }
  if (!PROVIDER_NAMES[provider]) return;
  S.authPendingProvider = provider;
  S.authHiddenByUser = false;
  setAuthButtonsDisabled(true);
  showAuthWaiting(provider);
  let res;
  try {
    res = await window.mw.auth.login(provider);
  } catch (err) {
    res = { ok: false, error: { code: 'ipc_error', message: err.message || 'Не удалось запустить вход.' } };
  }
  S.authPendingProvider = null;
  setAuthButtonsDisabled(false);
  const hiddenByUser = Boolean(S.authHiddenByUser);
  S.authHiddenByUser = false;
  hideAuthWaiting();
  if (res && res.ok) {
    await updateSettings({ onboarded: true });
    let status = null;
    try { status = await window.mw.auth.status(); } catch { /* ignore */ }
    if (status) applyAuthState(status);
    hideAuthScreen();
    const name = res.account && res.account.profile ? res.account.profile.name : 'аккаунт';
    showToast(`Вы вошли как ${name}`, 'success');
    if (res.sync && res.sync.message) setTimeout(() => showToast(res.sync.message, res.sync.ok ? 'success' : 'gold'), 700);
  } else {
    const error = (res && res.error) || { message: 'Не удалось войти.' };
    if (hiddenByUser) showToast(error.message + (error.hint ? ` ${error.hint}` : ''), 'error');
    else showAuthScreen(error.message, error.hint || '', true);
  }
}

async function runAccountAction(action) {
  if (action === 'login') { closeAccountPopover(); showAuthScreen(); return; }
  if (action === 'view-account') { closeAccountPopover(); openInternalPage('auth'); return; }
  if (action === 'logout') {
    closeAccountPopover();
    try { await window.mw.auth.logout(); } catch { /* ignore */ }
    showToast('Вы вышли из аккаунта. Данные остались на этом компьютере.', 'info');
    return;
  }
  if (action === 'sync') {
    const buttons = $$('[data-acc-action="sync"]');
    buttons.forEach((b) => { b.disabled = true; });
    let res;
    try { res = await window.mw.auth.syncNow(); } catch (err) { res = { ok: false, message: err.message || 'Ошибка синхронизации.' }; }
    buttons.forEach((b) => { b.disabled = false; });
    if (res && res.message !== undefined) { /* тост покажет onSyncResult */ }
    window.mw.auth.status().then(applyAuthState).catch(() => {});
  }
}

function openAuthSetupHelp() {
  openModal(`<h2 style="margin:0 0 6px;font-family:var(--font-display);font-size:21px">Как настроить вход</h2>
    <p style="margin:0 0 12px;color:var(--text-2);font-size:13px;line-height:1.55">Ключи приложений хранятся только в файле <code>src/main/config.js</code> (или в переменных окружения <code>MW_*</code>). В готовой сборке файл лежит внутри <code>resources/app.asar</code>, поэтому для публикации удобнее собирать со своими ключами или задавать переменные окружения.</p>
    <ul style="margin:0 0 12px;padding-left:18px;color:var(--text-2);font-size:13px;line-height:1.65">
      <li><b>Google:</b> Google Cloud Console → APIs &amp; Services → OAuth consent screen → Credentials → OAuth client ID → Desktop app. Redirect URI: <code>http://127.0.0.1:53682/callback</code>.</li>
      <li><b>Яндекс ID:</b> oauth.yandex.ru → «Создать приложение» → платформа «Веб-сервисы», Redirect URI <code>http://127.0.0.1:53682/callback</code>, доступы login:email, login:info, login:avatar, cloud_api:disk.app_folder.</li>
      <li><b>Telegram:</b> @BotFather → /newbot → токен в <code>telegram.botToken</code>, имя бота в <code>telegram.botUsername</code>, затем /setdomain для домена виджета.</li>
      <li><b>MAX:</b> публичного OAuth 2.0 для сторонних веб-приложений в открытой документации dev.max.ru нет. Если партнёрский профиль выдал authorize/token/userinfo URL — впишите их в блок <code>max</code>.</li>
    </ul>
    <div class="tile-modal-actions"><span class="spacer"></span><button class="btn-ghost" type="button" id="auth-help-close">Понятно</button><button class="btn-primary" type="button" id="auth-help-readme">Открыть README</button></div>`, 'auth-help-card');
  $('#auth-help-close').addEventListener('click', () => closeModal());
  $('#auth-help-readme').addEventListener('click', () => {
    closeModal();
    openExternal(((S.appInfo && S.appInfo.github) || 'https://github.com/maximworld/maximworld-browser') + '#readme');
  });
}

function initAuth() {
  const btnAccount = $('#btn-account');
  if (btnAccount) btnAccount.addEventListener('click', (event) => { event.stopPropagation(); toggleAccountPopover(); });
  document.addEventListener('pointerdown', (event) => {
    const pop = $('#account-popover');
    if (!pop || pop.hidden) return;
    if (!event.target.closest('#account-popover') && !event.target.closest('#btn-account')) closeAccountPopover();
  });
  document.addEventListener('click', (event) => {
    const loginBtn = event.target.closest('[data-login-provider]');
    if (loginBtn) {
      event.preventDefault();
      startLogin(loginBtn.dataset.loginProvider);
      return;
    }
    const accBtn = event.target.closest('[data-acc-action]');
    if (accBtn) {
      event.preventDefault();
      runAccountAction(accBtn.dataset.accAction);
    }
  });

  const skip = $('#auth-skip');
  if (skip) skip.addEventListener('click', async () => {
    await updateSettings({ onboarded: true });
    hideAuthScreen();
    showToast('Можно войти позже — нажмите на аватар в правом верхнем углу', 'info');
  });
  const help = $('#auth-setup-help');
  if (help) help.addEventListener('click', openAuthSetupHelp);
  const hideWait = $('#auth-waiting-hide');
  if (hideWait) hideWait.addEventListener('click', () => {
    if (S.authWaitingVisible) {
      S.authHiddenByUser = true;
      hideAuthWaiting();
      showToast('Вход продолжится в фоне. Результат появится в браузере.', 'info');
    }
  });
  renderAccountPopover();
  renderSettingsAccountSection();
  renderAuthInternalPage();
  renderAccount();
}
