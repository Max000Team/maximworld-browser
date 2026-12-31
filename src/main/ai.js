/*
 * «Алиса Max» — AI-помощник MaximWorld Browser.
 *
 * Если в настройках указан API-ключ и модель, запросы идут в любой
 * OpenAI-совместимый /chat/completions (Яндекс Foundation Models, OpenAI,
 * OpenRouter и т. п.). Без ключа помощник работает в локальном режиме:
 * пересказ страницы, перевод через MyMemory + словарь, краткие справки
 * Википедии, калькулятор, поздравления и подсказки по браузеру.
 */
'use strict';

const config = require('./config');

class AiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const SYSTEM_PROMPTS = {
  friendly: 'Ты — «Алиса Max», доброжелательный новогодний AI-помощник в браузере MaximWorld. Отвечай по-русски, тепло и живо, но по делу, без длинных вступлений. Используй лёгкое новогоднее настроение, если это уместно. Не выдумывай факты: если не уверена, скажи об этом и предложи поиск.',
  concise: 'Ты — «Алиса Max», AI-помощник в браузере MaximWorld. Отвечай по-русски максимально кратко и точно: 1–3 предложения или короткий список. Без вступлений, извинений и повторов вопроса. Если данных не хватает — прямо скажи об этом.',
  detailed: 'Ты — «Алиса Max», AI-помощник в браузере MaximWorld. Отвечай по-русски подробно и структурно: заголовок, несколько разделов или пунктов, примеры и итог. Сохраняй точность, отделяй известные факты от предположений и предлагай следующий шаг.'
};

const STOP_WORDS = new Set('и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее мне было вот от меня еще нет о из ему теперь когда даже ну вдруг ли если уже или ни быть был него до вас нибудь опять уж вам сказал ведь там потом себя ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без будто чего раз тоже себе под будет ж тогда кто этот того потому этого какой совсем ним здесь эту сказать всех никогда сегодня можно при наконец два об другой хоть после над больше тот через эти нас про всего них какая много разве скажи три эту моя впрочем хорошо свою этой перед иногда лучше чуть том нельзя такой им более всегда конечно всю между'.split(' '));

const DICT = {
  'привет': 'hello', 'здравствуйте': 'hello', 'доброе утро': 'good morning', 'добрый день': 'good afternoon',
  'добрый вечер': 'good evening', 'спокойной ночи': 'good night', 'до свидания': 'goodbye', 'пока': 'bye',
  'спасибо': 'thank you', 'пожалуйста': 'please', 'извините': 'sorry', 'как дела': 'how are you',
  'как тебя зовут': 'what is your name', 'меня зовут': 'my name is', 'я тебя люблю': 'I love you',
  'с новым годом': 'happy new year', 'с рождеством': 'merry christmas', 'новый год': 'new year',
  'снег': 'snow', 'снежинка': 'snowflake', 'зима': 'winter', 'ёлка': 'christmas tree', 'подарок': 'gift',
  'подарки': 'gifts', 'мороз': 'frost', 'дед мороз': 'santa claus', 'снегурочка': 'snow maiden',
  'браузер': 'browser', 'вкладка': 'tab', 'страница': 'page', 'сайт': 'website', 'поиск': 'search',
  'закладка': 'bookmark', 'история': 'history', 'настройки': 'settings', 'скачать': 'download',
  'вода': 'water', 'хлеб': 'bread', 'молоко': 'milk', 'чай': 'tea', 'кофе': 'coffee', 'дом': 'home',
  'город': 'city', 'страна': 'country', 'друг': 'friend', 'семья': 'family', 'работа': 'work',
  'время': 'time', 'день': 'day', 'ночь': 'night', 'утро': 'morning', 'вечер': 'evening',
  'книга': 'book', 'музыка': 'music', 'фильм': 'movie', 'погода': 'weather', 'солнце': 'sun',
  'луна': 'moon', 'звезда': 'star', 'небо': 'sky', 'море': 'sea', 'лес': 'forest', 'кот': 'cat',
  'собака': 'dog', 'окно': 'window', 'дверь': 'door', 'стол': 'table', 'компьютер': 'computer',
  'телефон': 'phone', 'интернет': 'internet', 'письмо': 'letter', 'текст': 'text', 'слово': 'word',
  'перевод': 'translation', 'помощник': 'assistant', 'помощь': 'help', 'мир': 'world', 'жизнь': 'life',
  'счастье': 'happiness', 'любовь': 'love', 'надежда': 'hope', 'мечта': 'dream', 'успех': 'success',
  'мир': 'peace', 'сегодня': 'today', 'завтра': 'tomorrow', 'вчера': 'yesterday', 'сейчас': 'now',
  'здесь': 'here', 'там': 'there', 'да': 'yes', 'нет': 'no', 'хорошо': 'good', 'плохо': 'bad',
  'большой': 'big', 'маленький': 'small', 'новый': 'new', 'старый': 'old', 'красивый': 'beautiful',
  'холодный': 'cold', 'тёплый': 'warm', 'белый': 'white', 'синий': 'blue', 'я': 'I', 'ты': 'you',
  'мы': 'we', 'они': 'they', 'это': 'this', 'и': 'and', 'или': 'or', 'но': 'but', 'очень': 'very'
};

const EN_TO_RU = Object.fromEntries(Object.entries(DICT).filter(([, en]) => !en.includes(' ')).map(([ru, en]) => [en.toLowerCase(), ru]));

function charPrefix(character) {
  if (character === 'concise') return '';
  return character === 'detailed' ? '### Коротко\n' : '';
}

function clampText(text, limit = 8000) {
  const clean = String(text || '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return clean.length > limit ? `${clean.slice(0, limit)}…` : clean;
}

/* ------------------------------- Локальный AI ------------------------------- */

function splitSentences(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?…]+[.!?…]+(\s|$)|[^.!?…]+$/g) || [clean];
  return parts.map((s) => s.trim()).filter((s) => s.length > 24);
}

function summarizeLocal(text, maxSentences = 4) {
  const clean = clampText(text, 18000);
  const sentences = splitSentences(clean);
  if (!sentences.length) {
    const short = clampText(clean, 900);
    return short || 'На странице не нашлось достаточно текста для пересказа.';
  }
  if (sentences.length <= maxSentences) return sentences.join(' ');
  const words = clean.toLowerCase().match(/[а-яёa-z]{4,}/gi) || [];
  const freq = new Map();
  for (const w of words) {
    if (STOP_WORDS.has(w)) continue;
    freq.set(w, (freq.get(w) || 0) + 1);
  }
  const scored = sentences.slice(0, 160).map((s, i) => {
    const sw = s.toLowerCase().match(/[а-яёa-z]{4,}/gi) || [];
    const score = sw.reduce((sum, w) => sum + (STOP_WORDS.has(w) ? 0 : (freq.get(w) || 0)), 0) / Math.sqrt(sw.length + 4);
    return { s, i, score: score + (i < 2 ? 2.5 : 0) };
  });
  const picked = scored.sort((a, b) => b.score - a.score).slice(0, maxSentences).sort((a, b) => a.i - b.i);
  return picked.map((p) => p.s).join(' ');
}

function detectLanguage(text) {
  const cyr = (text.match(/[а-яё]/gi) || []).length;
  const lat = (text.match(/[a-z]/gi) || []).length;
  return cyr >= lat ? 'ru' : 'en';
}

function dictionaryTranslate(text, target) {
  const ruToEn = target === 'en';
  const map = ruToEn ? DICT : EN_TO_RU;
  const sorted = Object.keys(map).sort((a, b) => b.length - a.length);
  let out = String(text);
  for (const key of sorted) {
    const re = new RegExp(ruToEn ? `(?<![а-яёa-z])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![а-яёa-z])` : `\\b${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
    out = out.replace(re, (m) => {
      const rep = map[key];
      if (ruToEn) return rep;
      return m[0] === m[0].toUpperCase() ? rep.charAt(0).toUpperCase() + rep.slice(1) : rep;
    });
  }
  return out;
}

async function translateChunk(text, source, target) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${source}|${target}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const translated = data?.responseData?.translatedText;
  if (!translated || /MYMEMORY WARNING|INVALID LANGUAGE PAIR|QUERY LENGTH LIMIT/i.test(translated)) throw new Error('bad translation');
  return translated;
}

async function translateLocal(text, preferredTarget = '') {
  const clean = clampText(text, 4000);
  if (!clean) return { reply: 'Напишите, что перевести, например: «Переведи на английский: Доброе утро, как дела?»', mode: 'local' };
  const source = detectLanguage(clean);
  let target = preferredTarget || (source === 'ru' ? 'en' : 'ru');
  if (!['ru', 'en'].includes(target)) target = source === 'ru' ? 'en' : 'ru';
  if (target === source) target = source === 'ru' ? 'en' : 'ru';
  const chunks = [];
  let rest = clean;
  while (rest.length && chunks.length < 8) {
    if (rest.length <= 420) { chunks.push(rest); break; }
    let cut = rest.lastIndexOf('. ', 420);
    if (cut < 120) cut = rest.lastIndexOf(' ', 420);
    if (cut < 120) cut = 420;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  let translated = '';
  let used = 'mymemory';
  try {
    const parts = [];
    for (const chunk of chunks) parts.push(await translateChunk(chunk, source, target));
    translated = parts.join(' ');
  } catch {
    used = 'dictionary';
    translated = dictionaryTranslate(chunks.join(' '), target);
  }
  const langLabel = target === 'en' ? 'английский' : 'русский';
  const note = used === 'mymemory'
    ? 'Перевод выполнен бесплатным сервисом MyMemory (без ключа). Для длинных текстов и точной терминологии подключите LLM API в настройках.'
    : 'Сервис перевода недоступен, поэтому использован встроенный словарь. Для полноценного перевода подключите LLM API в настройках.';
  return { reply: `${charPrefix('friendly')}**Перевод на ${langLabel}:**\n\n${translated}\n\n_${note}_`, mode: 'local', action: 'translate' };
}

function daysUntilNewYear(now = new Date()) {
  const year = now.getFullYear();
  let next = new Date(year + 1, 0, 1, 0, 0, 0);
  if (now.getMonth() === 0 && now.getDate() === 1) next = new Date(year + 1, 0, 1, 0, 0, 0);
  // Если сегодня ещё не наступил следующий Новый год (для дат до 1 января это очевидно).
  const diff = Math.ceil((next.getTime() - now.getTime()) / 86400000);
  return { days: diff, year: next.getFullYear() };
}

function formatNow(now = new Date()) {
  let tz = 'локальное время';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch { /* ignore */ }
  const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(now);
  const date = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  return { time, date, tz };
}

function safeCalc(expr) {
  let s = String(expr).replace(/,/g, '.').replace(/\s+/g, '').replace(/[×х]/gi, '*').replace(/÷/g, '/').replace(/\^/g, '**');
  if (!s || s.length > 80 || !/^[0-9+\-*/().%*]+$/.test(s)) return null;
  let depth = 0;
  for (const ch of s) { if (ch === '(') depth++; if (ch === ')') depth--; if (depth < 0) return null; }
  if (depth !== 0) return null;
  try {
    // Выражение уже проверено регулярным выражением: только цифры и операторы.
    const value = Function(`"use strict"; return (${s});`)();
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    return Math.round(value * 1e10) / 1e10;
  } catch { return null; }
}

const GREETINGS = {
  friendly: ['Привет! Я Алиса Max, ваш новогодний помощник. Чем могу помочь: найти информацию, пересказать страницу, перевести текст или придумать поздравление?', 'Здравствуйте! Я Алиса Max. Снежинки за окном, а я на связи. Спросите что угодно — или нажмите «Пересказать страницу».'],
  concise: ['На связи. Задайте вопрос, перескажу страницу или переведу текст.'],
  detailed: ['Здравствуйте! Я «Алиса Max» — встроенный помощник MaximWorld Browser.\n\nЧто я умею:\n- отвечать на вопросы и подсказывать, где искать информацию;\n- пересказывать открытую страницу по кнопке «Пересказать страницу»;\n- переводить текст на русский и английский;\n- помогать с поздравлениями, тостами и другими текстами;\n- считать простые примеры и подсказывать по работе браузера.\n\nНапишите, с чего начнём.']
};

function greetingReply(character) {
  const variants = GREETINGS[character] || GREETINGS.friendly;
  return variants[Math.floor(Math.random() * variants.length)];
}

function congratsReply(query, character) {
  const q = query.toLowerCase();
  if (/стих|стихотвор/.test(q)) {
    return `**Снежный стих**\n\nЗа окном кружит снежок,\nСеребрится огонёк.\nПусть в новом году случится\nВсё, о чём мечталось, в срок.\n\nПусть здоровье будет крепким,\nДом — уютным и тёплым,\nА удача — частым гостем\nЗа праздничным столом!`;
  }
  if (/тост/.test(q)) {
    return `**Новогодний тост**\n\nДрузья! Поднимем бокалы за то, чтобы старый год забрал с собой всё лишнее, а новый принёс только то, что делает нас счастливее: здоровье близких, верных друзей, интересные идеи и время на самое важное. С Новым годом!`;
  }
  if (/день рожд|юбил/.test(q)) {
    return `**Поздравление с днём рождения**\n\nОт всей души поздравляю! Желаю крепкого здоровья, энергии, ярких впечатлений и людей рядом, которые ценят и поддерживают. Пусть каждый день приносит повод для улыбки, а задуманное обязательно сбывается. С днём рождения!`;
  }
  const detailed = character === 'detailed';
  const short = character === 'concise';
  if (short) return 'С Новым годом! Пусть он принесёт здоровье, удачу и много поводов для радости.';
  return `**Поздравление с Новым годом**\n\nС Новым годом! Пусть он войдёт в дом тихо и светло, как снег за окном, и принесёт самое главное: здоровье близким, мир и достаток в семье, верных друзей и смелые мечты. Пусть всё, что задумано, обязательно сбудется, а каждый день будет поводом для улыбки.${detailed ? '\n\nЖелаю, чтобы в новом году было больше времени на важное, интересные задачи приносили удовольствие, а рядом всегда были те, кто готов поддержать. Счастья, тепла и вдохновения!' : ''}\n\n_Текст можно открыть в поле ввода и отредактировать под себя._`;
}

async function wikiLookup(topic) {
  const t = String(topic || '').trim().replace(/[?.!]+$/g, '');
  if (!t) return null;
  try {
    const res = await fetch(`https://ru.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}?redirect=true`, {
      headers: { Accept: 'application/json', 'User-Agent': 'MaximWorldBrowser/1.0 (desktop assistant)' },
      signal: AbortSignal.timeout(9000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.type !== 'standard' || !data.extract) return null;
    return { title: data.title, extract: clampText(data.extract, 1200), url: data.content_urls?.ru?.page?.url || `https://ru.wikipedia.org/wiki/${encodeURIComponent(t)}` };
  } catch { return null; }
}

function browserHelp(query, character) {
  const q = query.toLowerCase();
  const prefix = character === 'concise' ? '' : 'Подсказка: ';
  if (/инкогнито/.test(q)) return `${prefix}режим инкогнито открывается из меню ⋮ → «Новое окно инкогнито» (или Ctrl+Shift+N). Он не сохраняет историю, закладки и файлы cookie после закрытия окна.`;
  if (/закладк/.test(q)) return `${prefix}нажмите звёздочку в адресной строке, чтобы добавить страницу в закладки. Все закладки — в боковой панели и в разделе «Закладки» (Ctrl+Shift+O).`;
  if (/скач|загрузк/.test(q)) return `${prefix}все загрузки видны в боковой панели и по адресу maximworld://downloads. Там файл можно открыть, показать в папке или удалить из списка.`;
  if (/пересказ|страниц/.test(q)) return `${prefix}откройте нужную страницу и нажмите «Алиса Max» справа вверху, затем «Пересказать страницу». Помощник прочитает основной текст и выделит главное.`;
  if (/поиск|адресн/.test(q)) return `${prefix}нажмите Ctrl+L и введите запрос или адрес: браузер сам поймёт, что это. Подсказки из истории и закладок появляются под строкой; стрелки ↑↓ и Enter помогут выбрать нужное.`;
  if (/тема|оформлен|снег|гирлянд/.test(q)) return `${prefix}тему и интенсивность снегопада можно сменить в Настройках → Оформление. Доступны «Новогодняя тёмная» и «Светлая зимняя».`;
  return `${prefix}подсказки по браузеру собраны в Настройках и в разделе «О программе». Спросите, например: «Как открыть инкогнито?» или «Где закладки?».`;
}

async function localReply(query, { character = 'friendly' } = {}) {
  const q = String(query || '').trim();
  const low = q.toLowerCase().replace(/ё/g, 'е');
  if (!q) return { reply: 'Напишите вопрос — я рядом.', mode: 'local' };

  if (/^(привет|здравствуй|доброе утро|добрый день|добрый вечер|хай|hello|hi)(?![а-яёa-z])/.test(low)) {
    return { reply: greetingReply(character), mode: 'local' };
  }
  if (/кто ты|что ты умеешь|что ты можешь|твои возможности|help|помощь/.test(low)) {
    return {
      reply: `${character === 'concise' ? '' : 'Я — **Алиса Max**, встроенный помощник MaximWorld Browser.\n\n'}Мои возможности:\n- отвечаю на вопросы и подсказываю, где искать информацию;\n- **пересказываю открытую страницу** (кнопка «Пересказать страницу»);\n- **перевожу текст** (напишите: «Переведи на английский: …»);\n- помогаю сочинить поздравление, тост или короткий стих;\n- считаю примеры, подсказываю время, дату и дни до Нового года;\n- объясняю, как пользоваться браузером.\n\nСейчас активен локальный режим. Чтобы включить полноценный AI без ограничений, укажите API-ключ и модель в Настройках → AI-помощник.`,
      mode: 'local'
    };
  }
  if (/нов(ый|ого) год|до нового года|сколько дней/.test(low) && /(дн|нов|скольк|когда)/.test(low)) {
    const { days, year } = daysUntilNewYear();
    const now = formatNow();
    return { reply: `До Нового ${year} года осталось **${days} ${pluralDays(days)}**. Сегодня ${now.date}.`, mode: 'local' };
  }
  if (/который час|сколько времени|какое сегодня число|какая сегодня дата|какое число/.test(low)) {
    const n = formatNow();
    return { reply: `Сейчас **${n.time}** (${n.tz}). Сегодня ${n.date}.`, mode: 'local' };
  }
  if (/инкогнито|закладк|скач|загрузк|адресн|пересказ|тем[ауы]|оформлен|гирлянд|как пользоваться браузером/.test(low) && /(как|где|что|зачем|открыть|найти|включить|сменить|работает)/.test(low)) {
    return { reply: browserHelp(q, character), mode: 'local', action: 'browser-help' };
  }

  // Перевод: «переведи на английский: текст» / «translate ...»
  const tr = q.match(/^(?:переведи|перевести|translate)(?![а-яёa-z])(?:\s+на\s+(английский|русский))?[\s:,-]*(.+)$/i);
  if (tr) {
    const target = tr[1] ? (tr[1].toLowerCase() === 'английский' ? 'en' : 'ru') : '';
    return translateLocal(tr[2], target);
  }

  // Калькулятор.
  const calc = q.match(/^(?:сколько будет|посчитай|вычисли|calculate)?\s*([-+*/().,\d\s×÷^%]+)\??$/i);
  if (calc && /\d/.test(calc[1]) && /[+\-*/^]/.test(calc[1])) {
    const value = safeCalc(calc[1]);
    if (value !== null) return { reply: `${calc[1].trim().replace(/,/g, '.')} = **${String(value).replace('.', ',')}**`, mode: 'local' };
  }

  // Поздравления и генерация текста.
  if (/поздрав|сочини|придумай|напиши|сгенерируй|тост|стих/.test(low) && /(нов|год|рожд|юбил|тост|стих|поздрав|текст|письм|иде)/.test(low)) {
    if (/письм|иде|текст|план/.test(low) && !/поздрав|тост|стих/.test(low)) {
      const topic = q.replace(/^(напиши|сочини|придумай|сгенерируй|создай)\s+(мне\s+)?(текст|письмо|план|идеи)\s*(на тему|про|о|по теме|для)?\s*/i, '').trim() || 'новогоднее настроение';
      return {
        reply: `**Черновик: ${topic}**\n\n${topic.charAt(0).toUpperCase() + topic.slice(1)} — тема, в которой хочется соединить традицию и что-то личное. Начните с яркого образа или вопроса, затем раскройте главную мысль двумя-тремя примерами и завершите выводом или приглашением к действию.\n\n_Это каркас текста из локального режима. Подключите LLM API в Настройках → AI-помощник, и я напишу полноценный уникальный текст по вашему запросу._`,
        mode: 'local', action: 'generate'
      };
    }
    return { reply: congratsReply(q, character), mode: 'local', action: 'generate' };
  }

  // Справка из Википедии для вопросов «что такое / кто такой / расскажи о».
  const what = q.match(/^(?:что такое|кто такой|кто такая|кто такие|что значит|расскажи(?:те)? (?:о|про|об)|что за)\s+(.+?)\??$/i);
  if (what) {
    const topic = what[1].replace(/\s+это$/, '').trim();
    const wiki = await wikiLookup(topic);
    if (wiki) {
      const extra = character === 'concise' ? '' : `\n\n_Источник: Википедия, статья «${wiki.title}»._`;
      return { reply: `**${wiki.title}**\n\n${wiki.extract}${extra}\n\n[Открыть статью](${wiki.url})`, mode: 'local', action: 'wiki' };
    }
  }

  if (/^(найди|поищи|поиск|найти)(?![а-яёa-z])/i.test(q)) {
    const queryText = q.replace(/^(найди|поищи|поиск|найти)\s*/i, '').trim() || q;
    return { reply: `Открываю поиск по запросу «${queryText}». [Найти в MaximWorld Search](mw-search:${encodeURIComponent(queryText)})`, mode: 'local', action: 'search' };
  }

  // Общий вопрос: сначала пробуем Википедию по ключевым словам, затем предлагаем поиск.
  const topicGuess = q.replace(/^(расскажи|подскажи|объясни|а|скажи)\s+/i, '').replace(/[?.!]+$/g, '').trim();
  if (topicGuess.length >= 3 && topicGuess.length <= 60) {
    const wiki = await wikiLookup(topicGuess);
    if (wiki) {
      return { reply: `**${wiki.title}**\n\n${wiki.extract}\n\n[Открыть статью](${wiki.url})\n\n[Найти больше в MaximWorld Search](mw-search:${encodeURIComponent(q)})`, mode: 'local', action: 'wiki' };
    }
  }
  return {
    reply: `В локальном режиме у меня нет доступа к большой языковой модели, поэтому на такой вопрос я не отвечу достоверно. Могу поискать информацию: [Найти в MaximWorld Search](mw-search:${encodeURIComponent(q)}).\n\n${character === 'concise' ? '' : 'Чтобы я отвечала свободно и развёрнуто, укажите API-ключ и модель в Настройках → AI-помощник.\n\n'}А пока можно спросить о погоде за окном, попросить пересказ страницы, перевод или поздравление.`,
    mode: 'local', action: 'fallback'
  };
}

function pluralDays(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'день';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'дня';
  return 'дней';
}

/* -------------------------------- LLM-режим -------------------------------- */

async function callLlm(data, messages) {
  if (!data.isAiConfigured()) return null;
  const settings = data.getSettings();
  const key = data.getAiApiKey();
  const baseUrl = String(process.env.MW_AI_BASE_URL || settings.ai.baseUrl || '').replace(/\/+$/, '');
  const model = String(process.env.MW_AI_MODEL || settings.ai.model || '').trim();
  const url = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ model, messages, temperature: settings.ai.temperature, max_tokens: 1400 }),
      signal: AbortSignal.timeout(60000)
    });
  } catch (err) {
    throw new AiError('network', `Нет связи с AI-сервисом: ${String(err.message).replaceAll(key, '***')}`);
  }
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  if (!res.ok) {
    const detail = json?.error?.message || json?.error || json?.message || `HTTP ${res.status}`;
    throw new AiError('llm_error', String(detail).replaceAll(key, '***').slice(0, 300));
  }
  const content = json?.choices?.[0]?.message?.content;
  if (!content) throw new AiError('empty_response', 'AI-сервис вернул пустой ответ.');
  return Array.isArray(content) ? content.map((c) => c.text || '').join('') : String(content);
}

async function chat(data, { message, history = [] }) {
  const settings = data.getPublicSettings();
  const character = settings.ai.character;
  const q = String(message || '').trim();
  if (!q) return { reply: 'Напишите вопрос.', mode: 'local' };

  if (data.isAiConfigured()) {
    const messages = [{ role: 'system', content: SYSTEM_PROMPTS[character] || SYSTEM_PROMPTS.friendly }];
    for (const item of (Array.isArray(history) ? history : []).slice(-16)) {
      if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') continue;
      // Ссылки mw-search: не отправляем модели как внешние адреса.
      messages.push({ role: item.role, content: item.content.slice(0, 4000) });
    }
    messages.push({ role: 'user', content: q });
    try {
      const reply = await callLlm(data, messages);
      return { reply, mode: 'llm' };
    } catch (err) {
      const local = await localReply(q, { character });
      return {
        reply: `_(AI-сервис недоступен: ${err.message}. Ответила в локальном режиме.)_\n\n${local.reply}`,
        mode: 'local',
        warning: err.message
      };
    }
  }
  return localReply(q, { character });
}

async function summarizePage(data, page) {
  const title = String(page?.title || 'Открытая страница').slice(0, 200);
  const url = String(page?.url || '');
  const text = clampText(page?.text || '', page?.limit || config.pageTextLimit);
  if (!text || text.length < 120) {
    return { reply: 'На этой странице слишком мало текста для пересказа. Откройте статью или документ и попробуйте снова.', mode: 'local', action: 'summarize' };
  }
  const settings = data.getPublicSettings();
  const character = settings.ai.character;
  if (data.isAiConfigured()) {
    const messages = [
      { role: 'system', content: SYSTEM_PROMPTS[character] || SYSTEM_PROMPTS.friendly },
      { role: 'user', content: `Перескажи главное со страницы «${title}». Выдели 3–6 ключевых мыслей, фактов или выводов. Не выдумывай того, чего нет в тексте. Пиши по-русски.\n\nТекст страницы:\n${text}` }
    ];
    try {
      const reply = await callLlm(data, messages);
      return { reply, mode: 'llm', action: 'summarize' };
    } catch (err) {
      const summary = summarizeLocal(text, character === 'concise' ? 3 : character === 'detailed' ? 6 : 4);
      return { reply: `_(AI-сервис недоступен: ${err.message}. Использован локальный пересказ.)_\n\n**${title}**\n\n${summary}`, mode: 'local', action: 'summarize', warning: err.message };
    }
  }
  const count = character === 'concise' ? 3 : character === 'detailed' ? 6 : 4;
  const summary = summarizeLocal(text, count);
  const words = (text.match(/\S+/g) || []).length;
  const details = character === 'detailed'
    ? `\n\n---\nСтраница: ${title}${url ? `\nАдрес: ${url}` : ''}\nОбъём текста: около ${words} слов.\n\n_Это локальный экстрактивный пересказ: выбраны самые значимые предложения оригинала. Для пересказа своими словами подключите LLM API в настройках._`
    : '\n\n_Локальный пересказ: выбраны ключевые предложения страницы._';
  return { reply: `**${title}**\n\n${summary}${details}`, mode: 'local', action: 'summarize' };
}

module.exports = {
  AiError,
  SYSTEM_PROMPTS,
  chat,
  summarizePage,
  summarizeLocal,
  translateLocal,
  daysUntilNewYear,
  localReply,
  callLlm,
  dictionaryTranslate
};
