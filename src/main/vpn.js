/*
 * MaximWorld Browser — панель VPN (демо-режим).
 *
 * ВАЖНО: это логика-заглушка. Реальный VPN-туннель здесь не создаётся,
 * ключи и сертификаты не используются. Статусы и прогресс показывает интерфейс.
 *
 * Куда подключать реальный протокол (SOCKS5 / HTTP proxy):
 *   1. В connect() ниже нужно поднять/подключить локальный SOCKS5- или HTTP-прокси
 *      (например, через дочерний процесс xray/v2ray/sing-box/ssh -D или корпоративный клиент).
 *   2. После запуска прокси примените его к сессии Electron:
 *        session.defaultSession.setProxy({ proxyRules: 'socks5://127.0.0.1:1080' })
 *      или для конкретной сессии: state.session.setProxy({ proxyRules: 'http://127.0.0.1:8080' }).
 *   3. Для отключения: session.defaultSession.setProxy({ mode: 'direct' }) и остановите процесс.
 *   4. Список локаций и порты можно вынести в конфигурацию ниже; не храните здесь
 *      реальные сертификаты и секретные ключи.
 */
'use strict';

const LOCATIONS = [
  { id: 'msk', name: 'Москва', country: 'Россия', code: 'RU', flag: '🇷🇺', endpoint: 'socks5://127.0.0.1:1080' },
  { id: 'spb', name: 'Санкт-Петербург', country: 'Россия', code: 'RU', flag: '🇷🇺', endpoint: 'socks5://127.0.0.1:1081' },
  { id: 'fra', name: 'Франкфурт', country: 'Германия', code: 'DE', flag: '🇩🇪', endpoint: 'socks5://127.0.0.1:1082' },
  { id: 'ams', name: 'Амстердам', country: 'Нидерланды', code: 'NL', flag: '🇳🇱', endpoint: 'socks5://127.0.0.1:1083' },
  { id: 'sto', name: 'Стокгольм', country: 'Швеция', code: 'SE', flag: '🇸🇪', endpoint: 'socks5://127.0.0.1:1084' },
  { id: 'tyo', name: 'Токио', country: 'Япония', code: 'JP', flag: '🇯🇵', endpoint: 'socks5://127.0.0.1:1085' },
  { id: 'nyc', name: 'Нью-Йорк', country: 'США', code: 'US', flag: '🇺🇸', endpoint: 'socks5://127.0.0.1:1086' }
];

const DEFAULT_LOCATION = 'msk';
let runtime = { status: 'disconnected', progress: 0 };

function getLocation(id) {
  return LOCATIONS.find((l) => l.id === id) || LOCATIONS[0];
}

function getState(data) {
  const settings = data.getSettings();
  const cfg = settings.vpn && typeof settings.vpn === 'object' ? settings.vpn : {};
  const location = getLocation(cfg.location || DEFAULT_LOCATION);
  const enabled = Boolean(cfg.enabled);
  // При старте приложения заглушка считает сохранённый VPN уже подключённым.
  const status = enabled ? (runtime.status === 'connecting' ? 'connecting' : 'connected') : 'disconnected';
  return {
    enabled,
    location: location.id,
    locationName: location.name,
    status,
    progress: enabled ? (status === 'connected' ? 100 : runtime.progress || 35) : 0,
    locations: LOCATIONS.map((l) => ({ id: l.id, name: l.name, country: l.country, code: l.code, flag: l.flag })),
    demo: true,
    note: 'Демо-режим: реальный туннель не создаётся. Точка подключения — src/main/vpn.js (SOCKS5/HTTP).'
  };
}

function connect(data, locationId) {
  const current = data.getSettings().vpn || {};
  const location = getLocation(locationId || current.location || DEFAULT_LOCATION);
  data.updateSettings({ vpn: { enabled: true, location: location.id } });
  runtime.status = 'connecting';
  runtime.progress = 35;
  // TODO: здесь запустите реальный SOCKS5/HTTP-прокси и вызовите
  // session.defaultSession.setProxy({ proxyRules: location.endpoint }) (см. комментарий в начале файла).
  runtime.status = 'connected';
  runtime.progress = 100;
  return { ok: true, ...getState(data) };
}

function disconnect(data) {
  data.updateSettings({ vpn: { enabled: false } });
  runtime.status = 'disconnected';
  runtime.progress = 0;
  // TODO: для реального протокола остановите прокси-процесс и сбросьте настройки:
  // session.defaultSession.setProxy({ mode: 'direct' }).
  return { ok: true, ...getState(data) };
}

function setLocation(data, locationId) {
  const location = getLocation(locationId);
  const current = data.getSettings().vpn || {};
  data.updateSettings({ vpn: { location: location.id } });
  if (current.enabled) {
    // При смене локации переподключаемся (для реального протокола — перезапуск туннеля).
    return connect(data, location.id);
  }
  return { ok: true, ...getState(data) };
}

module.exports = { LOCATIONS, getState, connect, disconnect, setLocation };
