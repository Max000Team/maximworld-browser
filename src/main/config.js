/*
 * MaximWorld Browser — конфигурация внешних сервисов.
 *
 * ВАЖНО: здесь нет действующих секретов. Для запуска авторизации впишите свои
 * ключи в блоки ниже (или задайте переменные окружения MW_* перед запуском).
 * Подробная инструкция — в README.md, раздел «Авторизация и ключи API».
 */
'use strict';

const env = process.env;

module.exports = {
  appName: 'MaximWorld Browser',
  version: '4.3.0',
  copyright: 'Максим Андрущенко 2027 год. Все права защищены.',
  website: 'https://github.com/Max000Team/maximworld-browser',
  github: 'https://github.com/Max000Team/maximworld-browser',

  // Источник проверки обновлений и журнал версий (changelog.json можно обновлять без пересборки).
  updateSource: env.MW_UPDATE_SOURCE || 'https://max000team.github.io/winguardian-pro-ultimate-suite/#top',
  changelogUrl: env.MW_CHANGELOG_URL || '',
  updateCheckTimeoutMs: Number(env.MW_UPDATE_TIMEOUT_MS || 7000),

  // Локальный HTTP-сервер, который принимает OAuth redirect (loopback, RFC 8252).
  // Этот же адрес нужно указать в кабинетах разработчиков:
  //   http://127.0.0.1:53682/callback
  oauth: {
    redirectHost: '127.0.0.1',
    redirectPort: Number(env.MW_OAUTH_PORT || 53682),
    timeoutMs: 5 * 60 * 1000
  },

  google: {
    clientId: env.MW_GOOGLE_CLIENT_ID || 'YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com',
    clientSecret: env.MW_GOOGLE_CLIENT_SECRET || 'YOUR_GOOGLE_CLIENT_SECRET',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    userInfoUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
    scopes: [
      'openid',
      'email',
      'profile',
      'https://www.googleapis.com/auth/drive.appdata'
    ],
    pkce: true,
    extraAuthParams: { access_type: 'offline', prompt: 'consent' }
  },

  yandex: {
    clientId: env.MW_YANDEX_CLIENT_ID || 'YOUR_YANDEX_CLIENT_ID',
    clientSecret: env.MW_YANDEX_CLIENT_SECRET || 'YOUR_YANDEX_CLIENT_SECRET',
    authUrl: 'https://oauth.yandex.ru/authorize',
    tokenUrl: 'https://oauth.yandex.ru/token',
    userInfoUrl: 'https://login.yandex.ru/info?format=json',
    scopes: [
      'login:email',
      'login:info',
      'login:avatar',
      'cloud_api:disk.app_folder'
    ],
    pkce: true,
    tokenAuthStyle: 'oauth' // Yandex принимает access_token в заголовке Authorization: OAuth <token>
  },

  telegram: {
    // Telegram Login Widget: бот создаётся в @BotFather, домен привязывается командой /setdomain.
    botToken: env.MW_TELEGRAM_BOT_TOKEN || 'YOUR_TELEGRAM_BOT_TOKEN',
    botUsername: env.MW_TELEGRAM_BOT_USERNAME || 'YOUR_BOT_USERNAME',
    // Порт локальной страницы с виджетом (http://127.0.0.1:53683/telegram).
    port: Number(env.MW_TELEGRAM_PORT || 53683),
    widgetScript: 'https://telegram.org/js/telegram-widget.js?22'
  },

  max: {
    /*
     * MAX (max.ru): в публичной документации dev.max.ru (проверено в январе 2027)
     * описан вход в Mini Apps через WebAppData + HMAC-SHA256 и Bot API, но нет
     * общедоступного OAuth 2.0 для сторонних веб-приложений. Если ваш партнёрский
     * профиль MAX выдал OAuth-эндпоинты — впишите их сюда, и сработает тот же
     * универсальный OAuth 2.0 + PKCE поток, что для Google и Яндекс ID.
     */
    clientId: env.MW_MAX_CLIENT_ID || '',
    clientSecret: env.MW_MAX_CLIENT_SECRET || '',
    authUrl: env.MW_MAX_AUTH_URL || '',
    tokenUrl: env.MW_MAX_TOKEN_URL || '',
    userInfoUrl: env.MW_MAX_USERINFO_URL || '',
    scopes: ['openid', 'profile'],
    pkce: true,
    // Публичный HTTPS-адрес мини-приложения MAX (для будущего deep-link входа).
    miniAppUrl: env.MW_MAX_MINIAPP_URL || ''
  },

  // Необязательный собственный relay для синхронизации данных аккаунтов
  // Telegram/MAX (и любого провайдера без облачного хранилища).
  // Ожидаемые запросы: GET <url> (Bearer token) -> JSON или 404; POST <url> JSON.
  syncRelayUrl: env.MW_SYNC_RELAY_URL || '',

  // Максимальный объём текста страницы для пересказа AI.
  pageTextLimit: 24000
};
