# Промо-сайт MaximWorld Browser

Статический сайт-визитка браузера: тёмный новогодний фон, canvas-снег, параллакс, появление блоков при скролле, анимированный логотип, галерея скриншотов с лайтбоксом, переключатель тёмной/светлой темы, блок загрузки и кастомный курсор-снежинка со шлейфом и снежной вспышкой при клике.

## Локальный просмотр

```powershell
node site/serve.cjs          # http://127.0.0.1:4173
node site/serve.cjs 8080     # другой порт
```

Или просто откройте `site/index.html` в браузере — сайт работает без сборки и без интернета (шрифты Unbounded и Manrope лежат локально в `assets/fonts/`, лицензии OFL — рядом).

## Структура

```text
site/
├─ index.html
├─ styles.css        шрифты, база, шапка, герой, бегущая строка
├─ sections.css      возможности, AI, галерея, темы, загрузка, футер, адаптивность
├─ cursor.css        кастомный курсор, лайтбокс, reduced-motion
├─ script.js         снег, reveal, параллакс, галерея, темы, курсор, ссылки из CONFIG
├─ serve.cjs         локальный статический сервер (только для разработки)
└─ assets/
   ├─ icon-16…1024.png, favicon.ico
   ├─ fonts/          Unbounded, Manrope (woff2) + OFL-*.txt
   └─ screenshots/    7 скриншотов 1440×900 (генерируются `npm run screenshots`)
```

## Настройка перед публикацией

Адрес репозитория уже указан в `site/script.js`:

```js
const CONFIG = {
  repo: 'https://github.com/Max000Team/maximworld-browser'
};
```

Скрипт подставляет этот адрес в ссылки GitHub, README, Issues, лицензию и в кнопки скачивания:

- «Скачать для Windows» / «Скачать .exe» → `https://github.com/Max000Team/maximworld-browser/releases/latest`;
- «Все релизы» → `https://github.com/Max000Team/maximworld-browser/releases`.

Если JavaScript отключён, используются те же ссылки из `index.html`. При публикации форка под другим аккаунтом замените `Max000Team` на свой логин в `script.js` и `index.html`.

Скриншоты обновляются командой `npm run screenshots` из корня проекта: они сохраняются одновременно в `docs/screenshots/` и `site/assets/screenshots/`.

## Публикация на GitHub Pages

### Через GitHub Actions (рекомендуется)

В корне репозитория лежит `.github/workflows/pages.yml`. Он срабатывает на push в `main` при изменениях в `site/**` и по кнопке **Run workflow**.

1. Запушьте репозиторий на GitHub.
2. **Settings → Pages → Build and deployment → Source:** выберите **GitHub Actions**.
3. Дождитесь завершения workflow **Deploy promo site to GitHub Pages**.
4. Сайт будет доступен по адресу **https://max000team.github.io/maximworld-browser/**.

### Без Actions

**Settings → Pages → Deploy from a branch → main → папка `/site`** → Save. Файл `.nojekyll` уже добавлен, чтобы GitHub не трогал статику через Jekyll.

## Кастомный курсор

- Включается только на устройствах с точным указателем (`pointer: fine`) и при отсутствии `prefers-reduced-motion`.
- Основной курсор: светящаяся точка + кольцо + снежинка; при наведении на ссылки/кнопки/карточки кольцо увеличивается и становится золотым.
- Шлейф и снежная вспышка рисуются на отдельном canvas (`#cursor-trail`) в `requestAnimationFrame`; при клике разлетаются 18 частиц-снежинок и точек.
- На сенсорных устройствах и при `prefers-reduced-motion: reduce` курсор и анимации отключаются, контент показывается сразу.

## Доступность и адаптивность

- Семантические секции, `aria-label` у навигации и галереи, `role="tab"` у миниатюр и переключателя тем, видимый `:focus-visible`.
- Кнопка «Перейти к содержанию» (skip-link).
- Лайтбокс закрывается по `Esc`, клику по фону и кнопке; стрелки ←/→ переключают скриншоты.
- Брейкпоинты 1080 / 960 / 640 px: мобильная шапка без меню, одноколоночный bento, горизонтальная лента миниатюр, полноширинные кнопки.
- При открытии сайта в фоновой вкладке блоки с `[data-reveal]` показываются сразу, чтобы контент не оставался скрытым до переключения вкладки.

## Лицензии

- Код сайта — MIT (см. корневой `LICENSE`).
- Шрифты **Unbounded** и **Manrope** — SIL Open Font License 1.1 (`assets/fonts/OFL-Unbounded.txt`, `OFL-Manrope.txt`).
- Иконки и скриншоты — MaximWorld.
