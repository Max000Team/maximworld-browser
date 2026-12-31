/*
 * Автоматическая съёмка скриншотов интерфейса для README и промо-сайта.
 * Запуск: npm run screenshots  (electron . --screenshots)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { app } = require('electron');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runScreenshots({ createWindow, data }) {
  const projectRoot = path.resolve(__dirname, '..', '..');
  const outDirs = [
    path.join(projectRoot, 'docs', 'screenshots'),
    path.join(projectRoot, 'site', 'assets', 'screenshots')
  ];
  for (const dir of outDirs) fs.mkdirSync(dir, { recursive: true });

  // Демонстрационные данные для скриншотов (во временном профиле).
  data.updateSettings({ onboarded: true, theme: 'newyear-dark', snowIntensity: 'medium', weatherCity: 'Москва' });
  for (const b of [
    { title: 'GitHub — репозиторий MaximWorld Browser', url: 'https://github.com/Max000Team/maximworld-browser' },
    { title: 'Яндекс — быстрый поиск', url: 'https://ya.ru' },
    { title: 'MAX — мессенджер', url: 'https://max.ru' },
    { title: 'Википедия — свободная энциклопедия', url: 'https://ru.wikipedia.org' },
    { title: 'Кинопоиск — фильмы и сериалы', url: 'https://www.kinopoisk.ru' }
  ]) {
    try { data.addBookmark(b); } catch { /* ignore */ }
  }

  const state = createWindow({});
  const win = state.win;
  await new Promise((resolve) => {
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
    else resolve();
  });
  try { win.setContentSize(1440, 900); } catch { /* ignore */ }
  await wait(1500);

  const js = (code) => win.webContents.executeJavaScript(code, true);
  const capture = async (name) => {
    await wait(450);
    const image = await win.webContents.capturePage();
    // capturePage возвращает кадр в физических пикселях (например, 2519×1577 при масштабе 175%).
    // Для README и сайта приводим все кадры к единому размеру 1440×900.
    const png = await sharp(image.toPNG()).resize(1440, 900, { fit: 'cover', position: 'centre' }).png({ compressionLevel: 9 }).toBuffer();
    for (const dir of outDirs) fs.writeFileSync(path.join(dir, name), png);
    console.log(`[screenshots] ${name}: 1440x900, ${Math.round(png.length / 1024)} КБ`);
  };
  const waitFor = async (expression, timeout = 15000) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      try { if (await js(expression)) return true; } catch { /* ignore */ }
      await wait(200);
    }
    return false;
  };

  // 1. Домашняя страница в тёмной новогодней теме.
  await js(`(() => { const s = document.querySelector('#snow-canvas'); return !!s; })()`);
  await wait(500);
  await capture('home-dark.png');

  // 2. AI-панель с диалогом.
  await js(`document.querySelector('#btn-ai').click(); true`);
  await wait(500);
  await js(`(() => {
    const input = document.querySelector('#ai-input');
    input.value = 'Что ты умеешь?';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#ai-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return true;
  })()`);
  await waitFor(`!S.aiPending && document.querySelectorAll('#ai-messages .msg.assistant').length > 0 && !document.querySelector('#ai-messages .msg.typing')`, 20000);
  await wait(500);
  await capture('ai-panel-dark.png');

  // 3. Панель «Сервисы»: заметки, погода, игра.
  await js(`window.mw.ai.clearHistory().then(() => { S.aiHistory = []; renderAiHistory(); });`);
  await js(`document.querySelector('#btn-ai-close').click(); true`);
  await wait(350);
  await js(`document.querySelector('#btn-services').click(); true`);
  await wait(500);
  await js(`(() => { const t = document.querySelector('#notes-text'); t.value = 'Список дел на новогодние каникулы:\\n— купить мандарины и гирлянду\\n— позвонить бабушке\\n— покататься на коньках\\n— дописать проект MaximWorld'; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await waitFor(`!!document.querySelector('#weather-body .weather-now') || !!document.querySelector('#weather-body .weather-error')`, 12000);
  await wait(350);
  await capture('services-dark.png');

  // 4. Настройки.
  await js(`document.querySelector('#btn-services-close').click(); true`);
  await wait(300);
  await js(`document.querySelector('.rail-btn[data-internal="settings"]').click(); true`);
  await wait(700);
  await capture('settings-dark.png');

  // 5. Закладки.
  await js(`document.querySelector('.rail-btn[data-internal="bookmarks"]').click(); true`);
  await wait(600);
  await capture('bookmarks-dark.png');

  // 6. Светлая зимняя тема на домашней странице.
  await js(`window.mw.settings.update({ theme: 'light-winter' }).then(() => true)`);
  await wait(350);
  await js(`document.querySelector('.rail-btn[data-internal="home"]') ? document.querySelector('.rail-btn[data-internal="home"]').click() : document.querySelector('#btn-brand').click(); true`);
  await wait(800);
  await capture('home-light.png');

  // 7. Экран входа.
  await js(`window.mw.settings.update({ theme: 'newyear-dark' }).then(() => true)`);
  await wait(250);
  await js(`showAuthScreen(); true`);
  await wait(700);
  await capture('auth-screen.png');
  await js(`hideAuthScreen(); true`);

  console.log('[screenshots] Готово.');
}

module.exports = { runScreenshots };
