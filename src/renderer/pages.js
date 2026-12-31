/* MaximWorld Browser — внутренние страницы: переключение, настройки, общие обработчики */
'use strict';

function activateInternalPage(key, tab, changed) {
  const root = $('#internal-root');
  const pages = $$('.internal-page', root);
  pages.forEach((p) => p.classList.toggle('active', p.dataset.page === key));
  if (changed) {
    if (key === 'home') renderHome();
    else if (key === 'settings') renderSettingsPage();
    else if (key === 'bookmarks') renderBookmarksPage();
    else if (key === 'history') renderHistoryPage();
    else if (key === 'downloads') renderDownloadsPage();
    else if (key === 'vpn') { if (typeof renderVpn === 'function') renderVpn(); }
    else if (key === 'auth') renderAuthInternalPage();
    else if (key === 'about') { renderAboutPage(); if (typeof renderUpdatesUI === 'function') renderUpdatesUI(); }
    root.scrollTop = 0;
  }
}

/* ------------------------------- Настройки ------------------------------- */

function setInputValue(selector, value) {
  const el = $(selector);
  if (!el) return;
  if (document.activeElement === el) return;
  el.value = value == null ? '' : String(value);
}

function syncSettingsForm() {
  const s = S.settings;
  if (!s) return;
  $$('.theme-option').forEach((btn) => {
    const selected = btn.dataset.themeValue === s.theme;
    btn.classList.toggle('selected', selected);
    btn.setAttribute('aria-pressed', String(selected));
  });
  setInputValue('#set-snow', s.snowIntensity);
  setInputValue('#set-engine', s.searchEngine);
  setInputValue('#set-homepage', s.homepage);
  setInputValue('#set-ai-character', s.ai.character);
  setInputValue('#set-ai-base', s.ai.baseUrl);
  setInputValue('#set-ai-model', s.ai.model);

  const keyInput = $('#set-ai-key');
  if (keyInput) keyInput.placeholder = s.ai.apiKeySet ? 'Ключ сохранён — введите новый, чтобы заменить' : 'Ключ не задан';
  const badge = $('#ai-mode-badge');
  if (badge) {
    badge.textContent = s.ai.apiConfigured ? 'LLM подключён' : 'Локальный режим';
    badge.classList.toggle('on', Boolean(s.ai.apiConfigured));
    badge.classList.toggle('warn', !s.ai.apiConfigured);
  }
  const hint = $('#ai-key-hint');
  if (hint) {
    hint.innerHTML = s.ai.apiConfigured
      ? 'LLM подключён: ответы, перевод и пересказ идут через выбранный AI-сервис. Ключ хранится зашифрованным через Windows DPAPI и не покидает этот компьютер, кроме запросов к API. Чтобы вернуться в локальный режим, удалите ключ.'
      : 'Без ключа Алиса Max работает локально: пересказ страниц, перевод, справки, калькулятор и поздравления. Ключ хранится зашифрованным через Windows DPAPI и не покидает этот компьютер, кроме запросов к выбранному AI-сервису. Подходит любой OpenAI-совместимый <code>/chat/completions</code>.';
  }
  if (typeof renderSettingsAccountSection === 'function') renderSettingsAccountSection();
  if (typeof updateAiContextHints === 'function') updateAiContextHints();
}

function renderSettingsPage() {
  syncSettingsForm();
}

function initSettingsPage() {
  $$('.theme-option').forEach((btn) => btn.addEventListener('click', async () => {
    const value = btn.dataset.themeValue;
    if (value === S.settings.theme) return;
    await updateSettings({ theme: value });
    showToast(value === 'light-winter' ? 'Включена светлая зимняя тема' : 'Включена новогодняя тёмная тема', 'success');
  }));

  const snow = $('#set-snow');
  if (snow) snow.addEventListener('change', () => updateSettings({ snowIntensity: snow.value }));

  const engine = $('#set-engine');
  if (engine) engine.addEventListener('change', async () => {
    await updateSettings({ searchEngine: engine.value });
    showToast(`Поиск: ${SEARCH_LABELS[engine.value] || engine.value}`, 'success');
  });

  const homeForm = $('#settings-home-form');
  if (homeForm) homeForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = $('#set-homepage');
    let value = input.value.trim();
    if (!value) { showToast('Укажите адрес домашней страницы', 'error'); input.focus(); return; }
    if (/^maximworld:\/\//i.test(value)) {
      const key = value.slice('maximworld://'.length).split(/[/?#]/)[0].toLowerCase() || 'home';
      if (!INTERNAL_TITLES[key]) { showToast('Неизвестная внутренняя страница. Доступны: home, settings, bookmarks, history, downloads, vpn, about.', 'error'); return; }
      value = `maximworld://${key}`;
    } else {
      const normalized = normalizeUrlClient(value);
      if (!/^https?:\/\//i.test(normalized)) { showToast('Адрес должен начинаться с http:// или https://', 'error'); input.focus(); return; }
      value = normalized;
    }
    await updateSettings({ homepage: value });
    showToast('Домашняя страница сохранена', 'success');
  });

  const reset = $('#btn-homepage-reset');
  if (reset) reset.addEventListener('click', async () => {
    await updateSettings({ homepage: 'maximworld://home' });
    showToast('Домашняя страница сброшена', 'success');
  });

  const character = $('#set-ai-character');
  if (character) character.addEventListener('change', async () => {
    await updateSettings({ ai: { character: character.value } });
    syncAiCharacterRadios();
    showToast('Характер ответов сохранён', 'success');
  });

  const aiForm = $('#settings-ai-form');
  if (aiForm) aiForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const baseUrl = $('#set-ai-base').value.trim();
    const model = $('#set-ai-model').value.trim();
    const key = $('#set-ai-key').value.trim();
    if (!/^https?:\/\//i.test(baseUrl)) { showToast('API Base URL должен начинаться с http:// или https://', 'error'); $('#set-ai-base').focus(); return; }
    if (!model) { showToast('Укажите модель', 'error'); $('#set-ai-model').focus(); return; }
    const patch = { ai: { baseUrl, model } };
    if (key) patch.ai.apiKey = key;
    const saved = await updateSettings(patch);
    if (saved) {
      $('#set-ai-key').value = '';
      showToast(saved.ai.apiConfigured ? 'LLM подключён — Алиса Max готова отвечать' : 'Настройки AI сохранены. Для работы LLM осталось указать ключ и корректную модель.', 'success');
    }
  });

  const clearKey = $('#btn-ai-key-clear');
  if (clearKey) clearKey.addEventListener('click', async () => {
    const saved = await updateSettings({ ai: { clearApiKey: true } });
    if (saved) {
      $('#set-ai-key').value = '';
      showToast('API-ключ удалён. Алиса Max работает в локальном режиме.', 'info');
    }
  });

  const gh = $('#btn-settings-github');
  if (gh) gh.addEventListener('click', () => openExternal((S.appInfo && S.appInfo.github) || 'https://github.com/Max000Team/maximworld-browser'));
}

/* ------------------------------- Общие обработчики данных ------------------------------- */

function initPages() {
  initSettingsPage();
  initHomeEvents();
  initMenu();
  initServices();
  if (typeof initFeatures === 'function') initFeatures();
  if (typeof initLists === 'function') initLists();

  const root = $('#internal-root');
  if (root) root.addEventListener('click', (event) => {
    const go = event.target.closest('[data-internal-go]');
    if (go) { openInternalPage(go.dataset.internalGo); return; }
    const open = event.target.closest('[data-open-url]');
    if (open) { window.mw.tabs.create({ url: open.dataset.openUrl, activate: true }); return; }
    const rmBm = event.target.closest('[data-remove-bookmark]');
    if (rmBm) { window.mw.bookmarks.remove(rmBm.dataset.removeBookmark); return; }
    const rmHist = event.target.closest('[data-remove-history]');
    if (rmHist) { window.mw.history.remove(rmHist.dataset.removeHistory); return; }
  });

  updateDownloadBadge();
  updateAiContextHints();
}

function onBookmarksUpdated() {
  if (typeof renderBookmarksPage === 'function') renderBookmarksPage();
}

function onHistoryUpdated() {
  if (typeof renderHistoryPage === 'function') renderHistoryPage();
}

function onDownloadsUpdated() {
  updateDownloadBadge();
  if (typeof renderDownloadsPage === 'function') renderDownloadsPage();
}
