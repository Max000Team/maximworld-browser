/* MaximWorld Browser — панель VPN и система обновлений (интерфейс) */
'use strict';

const VPN_FALLBACK_LOCATIONS = [
  { id: 'msk', name: 'Москва', country: 'Россия', code: 'RU', flag: '🇷🇺' },
  { id: 'spb', name: 'Санкт-Петербург', country: 'Россия', code: 'RU', flag: '🇷🇺' },
  { id: 'fra', name: 'Франкфурт', country: 'Германия', code: 'DE', flag: '🇩🇪' },
  { id: 'ams', name: 'Амстердам', country: 'Нидерланды', code: 'NL', flag: '🇳🇱' },
  { id: 'sto', name: 'Стокгольм', country: 'Швеция', code: 'SE', flag: '🇸🇪' },
  { id: 'tyo', name: 'Токио', country: 'Япония', code: 'JP', flag: '🇯🇵' },
  { id: 'nyc', name: 'Нью-Йорк', country: 'США', code: 'US', flag: '🇺🇸' }
];

const VPN_STATUS_LABELS = { disconnected: 'Disconnected', connecting: 'Connecting', connected: 'Connected' };

let vpnProgressTimer = null;
let vpnReconnect = false;
let updateDismissedVersion = '';
let updatesAutoTimer = null;

function vpnLocationsList() {
  return S.vpn && Array.isArray(S.vpn.locations) && S.vpn.locations.length ? S.vpn.locations : VPN_FALLBACK_LOCATIONS;
}

function vpnLocation(id) {
  const list = vpnLocationsList();
  return list.find((l) => l.id === id) || list[0];
}

function normalizeVpnState(raw) {
  const base = S.vpn && typeof S.vpn === 'object' ? S.vpn : {};
  const merged = { ...base, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (!merged.location) merged.location = (S.settings && S.settings.vpn && S.settings.vpn.location) || 'msk';
  if (!merged.locations || !merged.locations.length) merged.locations = VPN_FALLBACK_LOCATIONS;
  if (!merged.status) merged.status = merged.enabled ? 'connected' : 'disconnected';
  merged.progress = Number(merged.progress);
  if (!Number.isFinite(merged.progress)) merged.progress = merged.status === 'connected' ? 100 : 0;
  S.vpn = merged;
  if (S.settings) S.settings.vpn = { enabled: Boolean(merged.enabled), location: merged.location };
  return merged;
}

function renderVpn() {
  const state = normalizeVpnState();
  const status = state.status || 'disconnected';
  const loc = vpnLocation(state.location);
  const percent = status === 'connected' ? 100 : status === 'disconnected' ? 0 : Math.max(0, Math.min(100, Math.round(state.progress || 0)));

  const badge = $('#vpn-status-badge');
  if (badge) badge.className = `vpn-status-badge ${status}`;
  const statusText = $('#vpn-status-text');
  if (statusText) statusText.textContent = VPN_STATUS_LABELS[status] || status;
  const current = $('#vpn-current-location');
  if (current) current.textContent = `Локация: ${loc.name} · ${loc.country}`;
  const toggle = $('#vpn-toggle');
  if (toggle) {
    toggle.classList.toggle('on', status === 'connected');
    toggle.classList.toggle('connecting', status === 'connecting');
    toggle.setAttribute('aria-checked', String(status === 'connected' || status === 'connecting'));
    toggle.setAttribute('aria-label', status === 'disconnected' ? 'Включить VPN' : 'Выключить VPN');
  }
  const bar = $('#vpn-progress-bar');
  if (bar) bar.style.width = `${percent}%`;
  const percentEl = $('#vpn-progress-percent');
  if (percentEl) percentEl.textContent = `${percent}%`;
  const progressLabel = $('#vpn-progress-label');
  if (progressLabel) progressLabel.textContent = status === 'connected' ? 'Защищённое соединение установлено' : status === 'connecting' ? 'Подключение…' : 'Ожидание подключения';
  const detail = $('#vpn-status-detail');
  if (detail) {
    detail.textContent = status === 'connected'
      ? `Соединение активно: ${loc.name} (${loc.country}). Демо-режим: реальный туннель не создаётся.`
      : status === 'connecting'
        ? `Устанавливаем соединение с локацией ${loc.name}…`
        : 'VPN выключен. Выберите локацию и включите переключатель.';
  }
  const card = $('.vpn-control-card');
  if (card) {
    card.classList.toggle('is-connecting', status === 'connecting');
    card.classList.toggle('is-connected', status === 'connected');
  }
  const list = $('#vpn-locations');
  if (list) {
    list.innerHTML = vpnLocationsList().map((l) => `<button class="vpn-location${l.id === state.location ? ' selected' : ''}" type="button" role="radio" aria-checked="${l.id === state.location}" data-vpn-location="${esc(l.id)}">
      <span class="vpn-location-flag" aria-hidden="true">${esc(l.flag || '🌐')}</span>
      <span class="vpn-location-text"><span class="vpn-location-name">${esc(l.name)}</span><span class="vpn-location-country">${esc(l.country)} · ${esc(l.code || '')}</span></span>
      <span class="vpn-location-check" aria-hidden="true">✓</span>
    </button>`).join('');
  }
}

function applyVpnResponse(res) {
  if (!res || res.ok === false) {
    if (res && res.error) showToast(res.error, 'error');
    return null;
  }
  normalizeVpnState(res);
  renderVpn();
  return res;
}

function startVpnProgress() {
  if (vpnProgressTimer) clearInterval(vpnProgressTimer);
  S.vpn.status = 'connecting';
  S.vpn.enabled = true;
  S.vpn.progress = Math.max(4, Number(S.vpn.progress) || 6);
  renderVpn();
  vpnProgressTimer = setInterval(() => {
    if (!S.vpn) return;
    const next = Math.min(100, (Number(S.vpn.progress) || 0) + 7 + Math.random() * 9);
    S.vpn.progress = Math.round(next);
    if (next >= 100) {
      clearInterval(vpnProgressTimer);
      vpnProgressTimer = null;
      S.vpn.status = 'connected';
      S.vpn.progress = 100;
      S.vpn.enabled = true;
      renderVpn();
      const loc = vpnLocation(S.vpn.location);
      showToast(`VPN подключён: ${loc.name}`, 'success');
      if (vpnReconnect) { vpnReconnect = false; }
    } else {
      renderVpn();
    }
  }, 120);
}

async function toggleVpn() {
  const currentlyEnabled = Boolean(S.vpn && (S.vpn.enabled || S.vpn.status === 'connecting' || S.vpn.status === 'connected'));
  if (currentlyEnabled) {
    if (vpnProgressTimer) { clearInterval(vpnProgressTimer); vpnProgressTimer = null; }
    const res = await window.mw.vpn.disconnect();
    applyVpnResponse(res);
    showToast('VPN отключён', 'info');
    return;
  }
  const locId = (S.vpn && S.vpn.location) || (S.settings && S.settings.vpn && S.settings.vpn.location) || 'msk';
  const res = await window.mw.vpn.connect(locId);
  if (!applyVpnResponse(res)) return;
  // Визуально показываем Connecting и плавно заполняем прогресс-бар до Connected.
  S.vpn.status = 'connecting';
  S.vpn.progress = 5;
  startVpnProgress();
}

async function selectVpnLocation(id) {
  if (!id) return;
  if (S.vpn && S.vpn.location === id && S.vpn.status !== 'disconnected') return;
  const wasEnabled = Boolean(S.vpn && S.vpn.enabled);
  const res = await window.mw.vpn.setLocation(id);
  if (!applyVpnResponse(res)) return;
  if (wasEnabled) {
    vpnReconnect = true;
    S.vpn.status = 'connecting';
    S.vpn.progress = 5;
    startVpnProgress();
  } else {
    showToast(`Локация VPN: ${vpnLocation(id).name}`, 'info');
  }
}

/* ------------------------------- Обновления ------------------------------- */

function renderUpdatesUI() {
  const u = (S.updates && typeof S.updates === 'object') ? S.updates : {};
  const current = u.currentVersion || (S.appInfo && S.appInfo.version) || '—';
  const latest = u.latestVersion || current;
  const setText = (id, value) => { const el = $(id); if (el) el.textContent = value; };
  setText('#updates-current-version', current);
  setText('#updates-latest-version', latest);
  const status = $('#updates-status');
  if (status) {
    status.className = 'updates-status';
    if (u.checking) {
      status.textContent = 'Проверяю источник обновлений…';
    } else if (u.error) {
      status.textContent = `${u.error} Показан локальный журнал версий.`;
      status.classList.add('error');
    } else if (u.lastCheck) {
      if (u.updateAvailable) {
        status.textContent = `Доступна новая версия ${latest} (установлена ${current}).`;
        status.classList.add('gold');
      } else {
        status.textContent = `Установлена последняя версия ${current}. Проверено: ${fmtRelative(u.lastCheck)}.`;
        status.classList.add('ok');
      }
    } else {
      status.textContent = 'Нажмите «Проверить обновления», чтобы проверить источник.';
    }
  }
  const sourceBtn = $('#btn-open-update-source');
  if (sourceBtn) {
    const url = u.sourceUrl || (S.appInfo && S.appInfo.updateSource) || 'https://max000team.github.io/winguardian-pro-ultimate-suite/#top';
    sourceBtn.title = url;
  }
  const list = $('#changelog-list');
  if (!list) return;
  const versions = (u.changelog && Array.isArray(u.changelog.versions)) ? u.changelog.versions : [];
  if (!versions.length) {
    list.innerHTML = '<div class="weather-empty">Журнал версий загружается…</div>';
    return;
  }
  list.innerHTML = versions.map((v) => {
    const isLatest = v.version === latest || v.version === (u.changelog && u.changelog.latest);
    const isCurrent = v.version === current;
    const changes = Array.isArray(v.changes) && v.changes.length ? v.changes : ['Описание изменений появится позже.'];
    return `<article class="changelog-item${isLatest ? ' latest' : ''}${isCurrent ? ' current' : ''}" data-version="${esc(v.version)}">
      <div class="changelog-marker" aria-hidden="true"><span class="changelog-dot"></span></div>
      <div class="changelog-body">
        <div class="changelog-top">
          <span class="changelog-ver">v${esc(v.version)}</span>
          ${v.date ? `<span class="changelog-date">${esc(v.date)}</span>` : ''}
          ${isLatest ? '<span class="changelog-tag">Последняя</span>' : ''}
          ${isCurrent ? '<span class="changelog-tag current">Установлена</span>' : ''}
        </div>
        <h4>${esc(v.title || 'Обновление')}</h4>
        <ul>${changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
      </div>
    </article>`;
  }).join('');
}

function hideUpdateBanner() {
  const banner = $('#update-banner');
  if (banner) banner.hidden = true;
}

function showUpdateBanner(state) {
  if (!state || !state.updateAvailable || !state.latestVersion) return;
  if (updateDismissedVersion && state.latestVersion === updateDismissedVersion) return;
  const banner = $('#update-banner');
  if (!banner) return;
  const title = $('#update-banner-title');
  if (title) title.textContent = `Доступно обновление ${state.latestVersion}`;
  const text = $('#update-banner-text');
  if (text) text.textContent = `Установлена версия ${state.currentVersion || '—'}. Откройте «О программе / Обновления», чтобы посмотреть список изменений.`;
  banner.hidden = false;
  if (!banner.dataset.notified || banner.dataset.notified !== state.latestVersion) {
    banner.dataset.notified = state.latestVersion;
    showToast(`Доступно обновление ${state.latestVersion}`, 'gold');
  }
}

async function checkUpdates(manual = false) {
  if (S.updates && S.updates.checking) return;
  S.updates = { ...(S.updates || {}), checking: true, error: null };
  renderUpdatesUI();
  let res;
  try { res = await window.mw.updates.check(); } catch (err) { res = { ok: false, error: err.message || 'Не удалось проверить обновления.' }; }
  if (res && res.ok === false && !res.currentVersion) {
    S.updates = { ...(S.updates || {}), checking: false, error: res.error || 'Не удалось проверить обновления.' };
  } else {
    S.updates = { ...(S.updates || {}), ...res, checking: false };
  }
  renderUpdatesUI();
  if (S.updates.updateAvailable) {
    showUpdateBanner(S.updates);
    if (manual) showToast(`Доступна новая версия ${S.updates.latestVersion}`, 'gold');
  } else if (manual && !S.updates.error) {
    showToast(`Установлена последняя версия ${S.updates.currentVersion || ''}`.trim(), 'success');
  } else if (manual && S.updates.error) {
    showToast(S.updates.error, 'error');
  }
}

function initFeatures() {
  const toggle = $('#vpn-toggle');
  if (toggle) toggle.addEventListener('click', () => { toggleVpn().catch((err) => showToast(err.message, 'error')); });
  const locations = $('#vpn-locations');
  if (locations) locations.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-vpn-location]');
    if (!btn) return;
    selectVpnLocation(btn.dataset.vpnLocation).catch((err) => showToast(err.message, 'error'));
  });
  const check = $('#btn-check-updates');
  if (check) check.addEventListener('click', () => checkUpdates(true));
  const source = $('#btn-open-update-source');
  if (source) source.addEventListener('click', () => openExternal((S.updates && S.updates.sourceUrl) || (S.appInfo && S.appInfo.updateSource) || 'https://max000team.github.io/winguardian-pro-ultimate-suite/#top'));
  const bannerOpen = $('#update-banner-open');
  if (bannerOpen) bannerOpen.addEventListener('click', () => {
    hideUpdateBanner();
    openInternalPage('about');
    setTimeout(() => { const el = $('#about-updates'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 180);
  });
  const bannerClose = $('#update-banner-close');
  if (bannerClose) bannerClose.addEventListener('click', () => {
    updateDismissedVersion = (S.updates && S.updates.latestVersion) || '';
    hideUpdateBanner();
  });

  renderVpn();
  renderUpdatesUI();
  // Тихая фоновая проверка обновлений при запуске (в инкогнито не проверяем).
  if (updatesAutoTimer) clearTimeout(updatesAutoTimer);
  updatesAutoTimer = setTimeout(() => {
    if (!(S.tabsState && S.tabsState.incognito)) checkUpdates(false).catch(() => {});
  }, 1500);
}
