/*
 * Интеграционный смоук-тест MaximWorld Browser.
 * Запуск: npm run smoke  (electron . --smoke)
 * Поднимает локальный HTTP-сервер, драйвит реальный интерфейс через IPC
 * и проверяет вкладки, омнибокс, закладки, AI, настройки, сервисы, загрузки,
 * экран входа и режим инкогнито.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runSmoke({ createWindow, windows, data }) {
  let passed = 0;
  let failed = 0;
  const failures = [];
  const check = (name, condition, details = '') => {
    if (condition) { passed++; console.log(`  PASS  ${name}`); }
    else { failed++; failures.push(`${name}${details ? ` — ${details}` : ''}`); console.log(`  FAIL  ${name}${details ? ` — ${details}` : ''}`); }
  };

  const PAGE_TEXT = 'Зимой снег укрывает город мягким одеялом. Новый год приносит ощущение чуда и ожидание перемен. В России главный Дед Мороз живёт в Великом Устюге, а дети пишут ему письма круглый год. Снежинки состоят из ледяных кристаллов и почти всегда имеют шесть лучей. Праздничные гирлянды создают уют и дарят ощущение волшебства.';
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/page') {
      const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Тестовая страница MaximWorld</title></head><body style="font-family:Segoe UI,sans-serif;padding:40px;max-width:760px;margin:auto"><h1>Тестовая страница MaximWorld</h1><p>${PAGE_TEXT}</p><p>${PAGE_TEXT}</p><p><a href="/download">Скачать тестовый файл</a></p></body></html>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (url.pathname === '/download') {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="maximworld-test.txt"',
        'Content-Length': Buffer.byteLength('MaximWorld download test — всё работает!')
      });
      res.end('MaximWorld download test — всё работает!');
      return;
    }
    if (url.pathname === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('User-agent: *\nDisallow:'); return; }
    res.writeHead(404); res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  console.log(`[smoke] Локальный тестовый сервер: ${base}`);

  data.updateSettings({ onboarded: true, theme: 'newyear-dark', snowIntensity: 'medium', searchEngine: 'maximworld' });
  data.clearHistory();

  const state = createWindow({});
  const win = state.win;
  await new Promise((resolve) => {
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
    else resolve();
  });
  try { win.setContentSize(1440, 900); } catch { /* ignore */ }
  await wait(1400);

  const js = (code) => win.webContents.executeJavaScript(code, true);
  const json = async (expression) => JSON.parse(await js(`JSON.stringify(${expression})`));
  const waitFor = async (expression, timeout = 8000) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      try { if (await js(`Boolean(${expression})`)) return true; } catch { /* ignore */ }
      await wait(160);
    }
    return false;
  };
  const consoleErrors = [];
  win.webContents.on('console-message', (_event, details) => {
    if (details && details.level === 'error') consoleErrors.push(details.message);
  });
  const replyText = () => js(`(() => { const list = document.querySelectorAll('#ai-messages .msg.assistant .msg-bubble'); const last = list[list.length - 1]; return last ? last.innerText : ''; })()`);
  const sendAi = (text) => js(`(() => { const input = document.querySelector('#ai-input'); input.value = ${JSON.stringify(text)}; input.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#ai-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); return true; })()`);

  /* 1. Старт */
  let s = await json(`({ tabs: S.tabsState.tabs.length, internal: activeTab().internal, authHidden: document.querySelector('#auth-screen').hidden, settingTheme: S.settings.theme })`);
  check('Старт: открыта одна домашняя вкладка', s.tabs === 1 && s.internal === 'home', JSON.stringify(s));
  check('Экран входа не мешает после пропуска', s.authHidden === true);

  /* 2. Вкладки */
  await js(`document.querySelector('#btn-new-tab').click(); true`);
  await waitFor(`S.tabsState.tabs.length === 2`, 3000);
  s = await json(`({ count: S.tabsState.tabs.length, activeInternal: activeTab().internal })`);
  check('Кнопка «+» создаёт новую вкладку', s.count === 2 && s.activeInternal === 'home', JSON.stringify(s));
  const secondTabId = await js(`S.tabsState.activeId`);
  await js(`window.mw.tabs.activate(${JSON.stringify(state.order.find((id) => id !== secondTabId))}); true`);
  await waitFor(`S.tabsState.activeId !== ${JSON.stringify(secondTabId)}`, 2000);
  check('Переключение вкладок работает', (await js(`S.tabsState.activeId`)) !== secondTabId);
  await js(`window.mw.tabs.activate(${JSON.stringify(secondTabId)}); true`);
  await waitFor(`S.tabsState.activeId === ${JSON.stringify(secondTabId)}`, 2000);
  await js(`(() => { const b = document.querySelector('[data-tab-close="${secondTabId}"]'); if (b) b.click(); return true; })()`);
  await waitFor(`S.tabsState.tabs.length === 1`, 3000);
  check('Закрытие вкладки возвращает к первой', (await json(`({ count: S.tabsState.tabs.length, internal: activeTab().internal })`)).count === 1);

  /* 3. Омнибокс и веб-страница */
  await js(`(() => { const i = document.querySelector('#omnibox-input'); i.focus(); i.value = ${JSON.stringify(base + '/page')}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await waitFor(`S.omniDropOpen && S.omniItems.length > 0`, 3000);
  s = await json(`({ count: S.omniItems.length, types: S.omniItems.map(i => i.type), open: S.omniDropOpen })`);
  check('Омнибокс показывает умные подсказки', s.open && s.count > 0 && s.types.includes('url'), JSON.stringify(s));
  await js(`(() => { const i = document.querySelector('#omnibox-input'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()`);
  await waitFor(`activeTab() && activeTab().url === ${JSON.stringify(base + '/page')} && activeTab().title === 'Тестовая страница MaximWorld' && !activeTab().isLoading && activeTab().finishedAt > 0`, 12000);
  await wait(900);
  s = await json(`({ url: activeTab().url, title: activeTab().title, internal: activeTab().internal, dropOpen: S.omniDropOpen, input: document.querySelector('#omnibox-input').value })`);
  check('Адресная строка открывает сайт и показывает заголовок', s.url === `${base}/page` && s.title === 'Тестовая страница MaximWorld' && s.internal === null, JSON.stringify(s));
  check('Омнибокс синхронизирует адрес и закрывает подсказки', s.dropOpen === false && s.input === `${base}/page`, JSON.stringify({ dropOpen: s.dropOpen, input: s.input }));

  const extTab = [...state.tabs.values()].find((t) => t.url === `${base}/page`);
  const boundsBefore = extTab && extTab.view ? extTab.view.getBounds() : null;
  check('WebContentsView видим и занимает область контента', Boolean(extTab && extTab.view && extTab.view.getVisible() && boundsBefore.width > 800 && boundsBefore.height > 500), JSON.stringify(boundsBefore));
  check('WebContentsView загрузил нужный URL', Boolean(extTab && extTab.view && extTab.view.webContents.getURL() === `${base}/page`), extTab && extTab.view ? extTab.view.webContents.getURL() : 'нет view');

  /* 4. Закладка */
  const bmBefore = data.getBookmarks().length;
  await js(`document.querySelector('#btn-omni-star').click(); true`);
  await waitFor(`S.tabsState.tabs.find(t => t.id === S.tabsState.activeId)?.bookmarked === true`, 3000);
  check('Звёздочка добавляет страницу в закладки', data.getBookmarks().length === bmBefore + 1 && data.isBookmarked(`${base}/page`));
  check('Иконка закладки становится активной', await js(`document.querySelector('#btn-omni-star').classList.contains('active')`));

  /* 5. AI: панель и пересказ страницы */
  await js(`document.querySelector('#btn-ai').click(); true`);
  await wait(800);
  s = await json(`({ open: S.aiOpen, docked: S.aiDocked, overlay: document.querySelector('#ai-panel').classList.contains('overlay') })`);
  check('AI-панель открывается закреплённой справа', s.open && s.docked && !s.overlay, JSON.stringify(s));
  const boundsWithAi = extTab.view.getBounds();
  check('AI-панель уменьшает страницу, а не перекрывает её', extTab.view.getVisible() && boundsWithAi.width < boundsBefore.width - 300, JSON.stringify({ before: boundsBefore.width, after: boundsWithAi.width }));

  await js(`document.querySelector('[data-ai-action="summarize"]').click(); true`);
  const sumOk = await waitFor(`!S.aiPending && !document.querySelector('#ai-messages .msg.typing') && [...document.querySelectorAll('#ai-messages .msg.assistant .msg-bubble')].some(m => /Тестовая страница|снег|зим|праздник/i.test(m.innerText))`, 20000);
  let reply = await replyText();
  check('«Пересказать страницу» читает открытый сайт и пересказывает', sumOk, reply.slice(0, 180));
  check('Пересказ помечен как локальный режим', /локально/i.test(await js(`(() => { const m = [...document.querySelectorAll('#ai-messages .msg-meta')].pop(); return m ? m.innerText : ''; })()`)));

  /* 6. AI: калькулятор, перевод, генерация */
  await sendAi('Сколько будет 2+2*2?');
  await waitFor(`!S.aiPending && /6/.test([...document.querySelectorAll('#ai-messages .msg.assistant .msg-bubble')].pop()?.innerText || '')`, 12000);
  reply = await replyText();
  check('AI считает пример 2+2*2 = 6', /=\s*6|6\b/.test(reply), reply.slice(0, 120));

  await sendAi('Переведи на английский: Доброе утро, как дела?');
  await waitFor(`!S.aiPending && /good morning/i.test([...document.querySelectorAll('#ai-messages .msg.assistant .msg-bubble')].pop()?.innerText || '')`, 25000);
  reply = await replyText();
  check('AI переводит фразу на английский', /good morning/i.test(reply), reply.slice(0, 180));

  await sendAi('Придумай новогоднее поздравление');
  await waitFor(`!S.aiPending && /Новым годом|поздрав/i.test([...document.querySelectorAll('#ai-messages .msg.assistant .msg-bubble')].pop()?.innerText || '')`, 12000);
  reply = await replyText();
  check('AI генерирует новогоднее поздравление', /С Новым годом/i.test(reply), reply.slice(0, 140));
  const aiHist = data.getAiHistory();
  check('История чата AI сохраняется локально', aiHist.length >= 8 && aiHist.some((m) => m.role === 'assistant'), `сообщений: ${aiHist.length}`);

  /* 7. Настройки */
  await js(`document.querySelector('#btn-ai-close').click(); true`);
  await wait(400);
  extTab.view.webContents.focus();
  await js(`document.querySelector('.rail-btn[data-internal="settings"]').click(); true`);
  await waitFor(`activeTab().internal === 'settings'`, 4000);
  await wait(500);
  await js(`document.querySelector('.theme-option[data-theme-value="light-winter"]').click(); true`);
  await waitFor(`S.settings.theme === 'light-winter' && document.body.classList.contains('theme-light-winter')`, 3000);
  check('Переключение на светлую зимнюю тему', data.getSettings().theme === 'light-winter' && (await js(`document.body.classList.contains('theme-light-winter')`)));
  await js(`(() => { const el = document.querySelector('#set-ai-character'); el.value = 'concise'; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await waitFor(`S.settings.ai.character === 'concise'`, 3000);
  check('Смена характера ответов AI сохраняется', data.getSettings().ai.character === 'concise');
  await js(`(() => { const el = document.querySelector('#set-engine'); el.value = 'google'; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await waitFor(`S.settings.searchEngine === 'google'`, 3000);
  check('Смена поисковой системы сохраняется', data.getSettings().searchEngine === 'google');
  await js(`(() => { const el = document.querySelector('#set-engine'); el.value = 'maximworld'; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await waitFor(`S.settings.searchEngine === 'maximworld'`, 3000);
  await js(`document.querySelector('.theme-option[data-theme-value="newyear-dark"]').click(); true`);
  await waitFor(`S.settings.theme === 'newyear-dark'`, 3000);
  await js(`(() => { const el = document.querySelector('#set-ai-character'); el.value = 'friendly'; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await waitFor(`S.settings.ai.character === 'friendly'`, 3000);

  /* 8. Быстрые ссылки на домашней странице */
  await js(`openInternalPage('home'); true`);
  await waitFor(`activeTab().internal === 'home'`, 3000);
  await wait(350);
  await js(`document.querySelector('#btn-edit-tiles').click(); true`);
  await wait(300);
  await js(`document.querySelector('#tile-add').click(); true`);
  await waitFor(`!document.querySelector('#modal-overlay').hidden && !!document.querySelector('#tile-form')`, 3000);
  await js(`(() => { const t = document.querySelector('#tile-title'); t.value = 'Тестовая ссылка'; t.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#tile-url').value = 'example.com/test'; document.querySelector('#tile-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); return true; })()`);
  await waitFor(`!document.querySelector('#tile-form') && S.settings.quickLinks.length === 7`, 4000);
  check('Редактирование плиток: добавление ссылки', data.getSettings().quickLinks.length === 7 && data.getSettings().quickLinks[6].url === 'https://example.com/test', JSON.stringify(data.getSettings().quickLinks[6]));
  await js(`document.querySelector('[data-tile-remove="6"]').click(); true`);
  await waitFor(`S.settings.quickLinks.length === 6`, 3000);
  check('Редактирование плиток: удаление ссылки', data.getSettings().quickLinks.length === 6);
  await js(`document.querySelector('#btn-edit-tiles').click(); true`);

  /* 9. Сервисы: заметки и мини-игра */
  await js(`document.querySelector('#btn-services').click(); true`);
  await wait(700);
  check('Панель «Сервисы» открывается', await js(`S.servicesOpen && document.querySelector('#services-panel').classList.contains('open')`));
  await js(`(() => { const t = document.querySelector('#notes-text'); t.value = 'Смоук-заметка'; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await wait(1000);
  check('Заметки автоматически сохраняются', data.getNotes().text === 'Смоук-заметка');
  await js(`document.querySelector('#game-start').click(); true`);
  await wait(1400);
  s = await json(`({ running: S.game.running, flakes: S.game.flakes.length, time: Number(document.querySelector('#game-time').textContent) })`);
  check('Мини-игра «Снежный тир» запускается', s.running && s.flakes > 0 && s.time <= 29, JSON.stringify(s));
  const hit = await js(`(() => { const c = document.querySelector('#game-canvas'); const f = S.game.flakes[0]; if (!f) return false; const r = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + (f.x / 540) * r.width, clientY: r.top + (f.y / 360) * r.height, bubbles: true })); return S.game.score > 0; })()`);
  check('Попадание по снежинке начисляет очки', Boolean(hit), `счёт: ${await js(`S.game.score`)}`);
  await js(`gameEnd(); true`);
  await js(`document.querySelector('#btn-services-close').click(); true`);
  await wait(400);

  /* 10. Загрузки */
  await js(`window.mw.tabs.create({ url: ${JSON.stringify(base + '/download')} }); true`);
  const dlOk = await waitFor(`S.downloads.some(d => d.url === ${JSON.stringify(base + '/download')} && d.state === 'completed')`, 15000);
  const dl = data.getDownloads().find((d) => d.url === `${base}/download`);
  check('Загрузка файла появляется в списке и завершается', dlOk && Boolean(dl) && dl.filename === 'maximworld-test.txt', JSON.stringify(dl && { filename: dl.filename, state: dl.state, savePath: dl.savePath }));
  check('Скачанный файл сохранён на диск', Boolean(dl && dl.savePath && fs.existsSync(dl.savePath) && fs.readFileSync(dl.savePath, 'utf8').includes('MaximWorld download test')));
  await js(`openInternalPage('downloads'); true`);
  await waitFor(`activeTab().internal === 'downloads'`, 3000);
  await wait(500);
  check('Страница «Загрузки» показывает файл', (await js(`document.querySelectorAll('#downloads-list .dl-row').length`)) >= 1);

  /* 11. Экран входа: понятная ошибка без ключей */
  const googleConfigured = Boolean(process.env.MW_GOOGLE_CLIENT_ID);
  if (!googleConfigured) {
    await js(`showAuthScreen(); true`);
    await wait(450);
    await js(`document.querySelector('#auth-screen [data-login-provider="google"]').click(); true`);
    const errShown = await waitFor(`document.querySelector('#auth-note').classList.contains('error')`, 10000);
    const note = await js(`document.querySelector('#auth-note').innerText`);
    const authDebug = await json(`({ pending: S.authPendingProvider, waitingHidden: document.querySelector('#auth-waiting').hidden, screenHidden: document.querySelector('#auth-screen').hidden, noteClass: document.querySelector('#auth-note').className, note: document.querySelector('#auth-note').innerText })`);
    check('Ненастроенный вход показывает понятную подсказку', errShown && /не настроен/i.test(note) && /config\.js/i.test(note), JSON.stringify(authDebug));
    await js(`hideAuthScreen(); true`);
    await wait(300);
  } else {
    console.log('  SKIP  Проверка ошибки OAuth (ключи Google заданы в окружении)');
  }

  /* 12. О программе */
  await js(`openInternalPage('about'); true`);
  await waitFor(`activeTab().internal === 'about'`, 3000);
  await wait(450);
  const aboutText = await js(`document.querySelector('#page-about').innerText`);
  check('«О программе» содержит копирайт автора', aboutText.includes('Максим Андрущенко 2027 год. Все права защищены.'));
  check('«О программе» показывает версию 4.3.0 и Electron', aboutText.includes('4.3.0') && /Electron\s+\d/.test(aboutText));

  /* 12b. Обновления и журнал версий 1.1–4.3 */
  await waitFor(`document.querySelectorAll('#changelog-list .changelog-item').length >= 13`, 4000);
  const updatesUi = await json(`({ current: document.querySelector('#updates-current-version').textContent, versions: [...document.querySelectorAll('#changelog-list .changelog-item')].map(el => el.dataset.version), source: document.querySelector('#btn-open-update-source').title, status: document.querySelector('#updates-status').textContent })`);
  check('Страница «О программе / Обновления» показывает журнал версий 1.1–4.3', updatesUi.versions.includes('4.3.0') && updatesUi.versions.includes('1.1.0') && updatesUi.current === '4.3.0', JSON.stringify({ current: updatesUi.current, count: updatesUi.versions.length, first: updatesUi.versions[0], last: updatesUi.versions[updatesUi.versions.length - 1] }));
  check('Источник обновлений указан в интерфейсе', /winguardian-pro-ultimate-suite/.test(updatesUi.source), updatesUi.source);
  await js(`document.querySelector('#btn-check-updates').click(); true`);
  const checkDone = await waitFor(`!S.updates.checking && (S.updates.lastCheck || S.updates.error)`, 12000);
  const checkState = await json(`({ lastCheck: S.updates.lastCheck, error: S.updates.error, latest: S.updates.latestVersion, current: S.updates.currentVersion, status: document.querySelector('#updates-status').textContent })`);
  check('Проверка обновлений обрабатывает ответ источника', checkDone && (/^4\.\d+(\.\d+)?$/.test(checkState.latest) || Boolean(checkState.error)), JSON.stringify(checkState));

  /* 12c. VPN: переключатель, локации, статусы и прогресс */
  await js(`openInternalPage('vpn'); true`);
  await waitFor(`activeTab().internal === 'vpn'`, 3000);
  await wait(350);
  s = await json(`({ locations: document.querySelectorAll('#vpn-locations .vpn-location').length, status: document.querySelector('#vpn-status-text').textContent, hasCursor: Boolean(document.querySelector('#mw-cursor') && document.querySelector('#mw-cursor-trail')), cursorVar: getComputedStyle(document.documentElement).getPropertyValue('--mw-cursor-sprite') })`);
  check('Панель VPN содержит 7 локаций и статус Disconnected', s.locations === 7 && s.status === 'Disconnected', JSON.stringify(s));
  check('Кастомный курсор-снежинка подключён в оболочке', s.hasCursor && /❄/.test(s.cursorVar), JSON.stringify({ hasCursor: s.hasCursor, cursorVar: s.cursorVar }));
  await js(`document.querySelector('#vpn-toggle').click(); true`);
  await waitFor(`S.vpn.status === 'connecting'`, 1500);
  const vpnConnecting = await json(`({ status: S.vpn.status, label: document.querySelector('#vpn-status-text').textContent, progress: document.querySelector('#vpn-progress-bar').style.width })`);
  check('VPN показывает статус Connecting и прогресс', vpnConnecting.status === 'connecting' && vpnConnecting.label === 'Connecting', JSON.stringify(vpnConnecting));
  const vpnConnected = await waitFor(`S.vpn.status === 'connected'`, 5000);
  s = await json(`({ status: S.vpn.status, label: document.querySelector('#vpn-status-text').textContent, percent: document.querySelector('#vpn-progress-percent').textContent, settings: S.settings.vpn })`);
  s.stored = data.getSettings().vpn;
  check('VPN переходит в Connected и сохраняет локацию', vpnConnected && s.label === 'Connected' && s.percent === '100%' && s.stored.enabled === true && s.stored.location === 'msk', JSON.stringify(s));
  await js(`document.querySelector('[data-vpn-location="fra"]').click(); true`);
  await waitFor(`S.settings.vpn.location === 'fra' && S.vpn.status === 'connected'`, 5000);
  s = await json(`({ settings: S.settings.vpn, selected: document.querySelector('.vpn-location.selected')?.dataset.vpnLocation })`);
  s.stored = data.getSettings().vpn;
  check('Смена локации VPN сохраняется в настройках', s.stored.location === 'fra' && s.selected === 'fra' && s.stored.enabled === true, JSON.stringify(s));
  await js(`document.querySelector('#vpn-toggle').click(); true`);
  await waitFor(`S.vpn.status === 'disconnected' && S.settings.vpn.enabled === false`, 3000);
  s = await json(`({ status: S.vpn.status, label: document.querySelector('#vpn-status-text').textContent, percent: document.querySelector('#vpn-progress-percent').textContent })`);
  s.stored = data.getSettings().vpn;
  check('VPN отключается и сохраняет выбранную локацию', s.status === 'disconnected' && s.label === 'Disconnected' && s.percent === '0%' && s.stored.enabled === false && s.stored.location === 'fra', JSON.stringify(s));

  /* 13. Инкогнито */
  const historyBeforeIncognito = data.getHistory().length;
  const incognitoState = createWindow({ incognito: true });
  const incognitoWin = incognitoState.win;
  await new Promise((resolve) => {
    if (incognitoWin.webContents.isLoading()) incognitoWin.webContents.once('did-finish-load', resolve);
    else resolve();
  });
  try { incognitoWin.setContentSize(1180, 780); } catch { /* ignore */ }
  await wait(1400);
  const incognitoId = incognitoWin.webContents.id;
  const incog = JSON.parse(await incognitoWin.webContents.executeJavaScript(`JSON.stringify({ incognito: S.tabsState.incognito, pillHidden: document.querySelector('#incognito-pill').hidden, greeting: document.querySelector('#home-greeting').textContent, aiHistory: S.aiHistory.length, session: ${JSON.stringify(state.session.storagePath || 'persistent')} !== ${JSON.stringify(incognitoState.session.storagePath || 'memory')} })`, true));
  check('Окно инкогнито: отдельная сессия и новогодний экран', incog.incognito === true && incog.pillHidden === false && /инкогнито/i.test(incog.greeting) && incog.aiHistory === 0, JSON.stringify(incog));
  incognitoWin.close();
  await wait(500);
  check('Закрытие окна инкогнито не меняет историю и список окон', data.getHistory().length === historyBeforeIncognito && !windows.has(incognitoId));

  /* 14. Консоль */
  check('В консоли рендерера нет ошибок', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

  server.close();
  console.log(`\n[smoke] Итог: ${passed} успешно, ${failed} ошибок.`);
  if (failed) console.log('[smoke] Провалы:\n - ' + failures.join('\n - '));
  return failed ? 1 : 0;
}

module.exports = { runSmoke };
