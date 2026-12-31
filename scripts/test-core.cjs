/*
 * Модульные проверки чистой логики: Telegram-подпись, PKCE, слияние синхронизации, локальный AI.
 * Запуск: npm run test:core  (electron scripts/test-core.cjs)
 */
'use strict';

const crypto = require('crypto');
const { app } = require('electron');

function makeTelegramHash(user, botToken) {
  const pairs = Object.entries(user).filter(([k]) => k !== 'hash').map(([k, v]) => [k, String(v)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = crypto.createHash('sha256').update(botToken).digest();
  return crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');
}

app.whenReady().then(() => {
  let pass = 0;
  let fail = 0;
  const check = (name, cond, details = '') => {
    if (cond) { pass++; console.log(`  PASS  ${name}`); }
    else { fail++; console.log(`  FAIL  ${name}${details ? ' — ' + details : ''}`); }
  };

  const oauth = require('../src/main/oauth');
  const { mergePayloads } = require('../src/main/sync');
  const ai = require('../src/main/ai');

  // PKCE
  const pkce = oauth.createPkce();
  const expected = crypto.createHash('sha256').update(pkce.verifier).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  check('PKCE: challenge = base64url(SHA-256(verifier))', pkce.challenge === expected && /^[A-Za-z0-9_-]{43,}$/.test(pkce.verifier));

  // Telegram Login Widget
  const botToken = '123456:TEST_BOT_TOKEN_FOR_UNIT_TESTS';
  const user = { id: 777001, first_name: 'Максим', last_name: 'Тестов', username: 'maxim_test', photo_url: 'https://t.me/i/userpic/320/test.jpg', auth_date: Math.floor(Date.now() / 1000) };
  user.hash = makeTelegramHash(user, botToken);
  check('Telegram: корректная подпись принимается', oauth.verifyTelegramAuth(user, botToken) === true);
  check('Telegram: изменённое имя отклоняется', oauth.verifyTelegramAuth({ ...user, first_name: 'Другой' }, botToken) === false);
  check('Telegram: чужой токен бота отклоняется', oauth.verifyTelegramAuth(user, '654321:OTHER_TOKEN') === false);
  const old = { ...user, auth_date: Math.floor(Date.now() / 1000) - 2 * 24 * 3600 };
  old.hash = makeTelegramHash(old, botToken);
  check('Telegram: просроченная подпись (2 суток) отклоняется', oauth.verifyTelegramAuth(old, botToken) === false);
  check('Telegram: без hash отклоняется', oauth.verifyTelegramAuth({ ...user, hash: '' }, botToken) === false);

  // Слияние при первом входе
  const local = {
    version: 1, updatedAt: Date.now(),
    settings: { theme: 'light-winter', searchEngine: 'google' }, notes: { text: 'локальная заметка', savedAt: 1 },
    bookmarks: [{ id: 'b1', title: 'Локальная', url: 'https://local.example', addedAt: 10 }, { id: 'b2', title: 'Общая', url: 'https://same.example', addedAt: 5 }],
    history: [{ id: 'h1', url: 'https://local.example', title: 'Локальная', visitedAt: 100 }]
  };
  const remote = {
    version: 1, updatedAt: Date.now() - 5000,
    settings: { theme: 'newyear-dark', searchEngine: 'yandex' }, notes: { text: 'заметка из аккаунта', savedAt: 2 },
    bookmarks: [{ id: 'b3', title: 'Облачная', url: 'https://cloud.example', addedAt: 20 }, { id: 'b2', title: 'Общая (новее)', url: 'https://same.example', addedAt: 30 }],
    history: [{ id: 'h2', url: 'https://cloud.example', title: 'Облачная', visitedAt: 200 }, { id: 'h1', url: 'https://local.example', title: 'Локальная', visitedAt: 100 }]
  };
  const merged = mergePayloads(local, remote);
  check('Синхронизация: настройки при первом входе берутся из аккаунта', merged.settings.theme === 'newyear-dark' && merged.settings.searchEngine === 'yandex');
  check('Синхронизация: заметки из аккаунта сохраняются', merged.notes.text === 'заметка из аккаунта');
  check('Синхронизация: закладки объединяются без дублей', merged.bookmarks.length === 3 && merged.bookmarks.find((b) => b.url === 'https://same.example').title === 'Общая (новее)');
  check('Синхронизация: история объединяется и сортируется по времени', merged.history.length === 2 && merged.history[0].url === 'https://cloud.example' && merged.history[0].visitedAt === 200);
  check('Синхронизация: updatedAt становится свежим', merged.updatedAt > remote.updatedAt && merged.updatedAt >= local.updatedAt);

  // Локальный AI
  const text = 'Зимой снег укрывает город мягким одеялом. Новый год приносит ощущение чуда и ожидание перемен. В России главный Дед Мороз живёт в Великом Устюге, а дети пишут ему письма круглый год. Снежинки состоят из ледяных кристаллов и почти всегда имеют шесть лучей. Праздничные гирлянды создают уют и дарят ощущение волшебства.';
  const summary = ai.summarizeLocal(text, 3);
  check('AI: локальный пересказ возвращает содержательный текст', summary.length > 80 && /снег|Новый год|Дед Мороз|Снежинки/i.test(summary), summary);
  const ny = ai.daysUntilNewYear(new Date(2027, 0, 1, 12, 0, 0));
  check('AI: 1 января 2027 до Нового 2028 года — 365 дней', ny.days === 365 && ny.year === 2028, JSON.stringify(ny));
  check('AI: словарь переводит фразу на английский', /good morning, how are you/i.test(ai.dictionaryTranslate('Доброе утро, как дела?', 'en')));

  return (async () => {
    const calc = await ai.localReply('Сколько будет 2+2*2?', { character: 'friendly' });
    check('AI: калькулятор считает 2+2*2 = 6', /=\s*\*\*6\*\*/.test(calc.reply), calc.reply);
    const greeting = await ai.localReply('Привет!', { character: 'friendly' });
    check('AI: приветствие на русском распознаётся', /Алиса Max|Привет|Здравствуй/i.test(greeting.reply), greeting.reply);
    const news = await ai.localReply('Сколько дней до Нового года?', { character: 'concise' });
    check('AI: вопрос о днях до Нового года распознаётся', /осталось \*\*\d+/.test(news.reply), news.reply);
    const congrats = await ai.localReply('Придумай новогодний тост', { character: 'friendly' });
    check('AI: генерация тоста работает без ключа', /тост|бокал/i.test(congrats.reply));
    const trans = await ai.localReply('Переведи на английский: Доброе утро, как дела?', { character: 'friendly' });
    check('AI: перевод в чате работает без ключа', /good morning/i.test(trans.reply));
    const help = await ai.localReply('Как открыть инкогнито?', { character: 'friendly' });
    check('AI: подсказка по браузеру про инкогнито', /инкогнито|Ctrl\+Shift\+N/i.test(help.reply));
    const unknown = await ai.localReply('Квазистационарный сверхпроводящий интерферометр', { character: 'friendly' });
    check('AI: на неизвестный вопрос предлагает поиск, а не выдумывает', /mw-search|Найти в MaximWorld Search/.test(unknown.reply), unknown.reply);

    console.log(`\n[test:core] Итог: ${pass} успешно, ${fail} ошибок.`);
    app.exit(fail ? 1 : 0);
  })();
});
