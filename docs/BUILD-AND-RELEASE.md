# Сборка .exe, релиз и распространение

Пошаговая инструкция для Windows 10/11 x64. Все команды выполняются в папке `maximworld-browser`.

## 1. Подготовка окружения

1. Установите **Node.js 22.12 или новее** (проверено на 24.24) с [nodejs.org](https://nodejs.org/). Проверьте:
   ```powershell
   node --version
   npm --version
   ```
2. Установите зависимости:
   ```powershell
   npm install
   ```
   При первом `npm start` Electron 45 сам скачивает бинарник (~100 МБ); для `npm run dist` `electron-builder` скачает Electron, NSIS и toolchain в кэш `%LOCALAPPDATA%\electron-builder\Cache`.
3. Убедитесь, что на диске C: свободно не менее 2–3 ГБ.

## 2. Ключи и персонализация (до сборки)

- Впишите ключи OAuth и AI в `src/main/config.js` (или задайте переменные окружения `MW_*`). Ключи, заданные в `config.js` на этапе сборки, попадают внутрь `app.asar` — помните об этом, если репозиторий публичный. Для публичного репозитория безопаснее передавать ключи через переменные окружения или отдельный шаг CI с GitHub Secrets.
- Замените `maximworld` на ваш GitHub-логин в `src/main/config.js` (`github`, `website`), `site/script.js` (`CONFIG.repo`) и ссылках `site/index.html`.
- При необходимости замените `assets/logo-source.jpg` и пересоберите иконки:
  ```powershell
  npm run icons
  ```

## 3. Проверка перед сборкой

```powershell
npm run test:core
npm run smoke
```

- `test:core` — 21 модульная проверка (PKCE, подпись Telegram, слияние синхронизации, локальный AI).
- `smoke` — 38 интеграционных проверок реального окна Electron. Тест создаёт временный профиль и локальный HTTP-сервер, не затрагивая ваши закладки и историю.

Если `smoke` падает на проверке OAuth-ошибки, значит в окружении заданы реальные ключи Google — это ожидаемо; замените проверку или уберите переменные `MW_GOOGLE_*` на время теста.

## 4. Сборка

```powershell
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'   # отключить поиск сертификата, если подписи нет
npm run dist
```

Результат в `release/` (папка задана в `package.json` → `build.directories.output`):

| Файл | Назначение |
|---|---|
| `MaximWorld-Browser-Setup-4.3.0.exe` | Установщик NSIS: `perMachine`, выбор папки, ярлыки, деинсталлятор |
| `MaximWorld-Browser-Portable-4.3.0.exe` | Портативный запуск без установки |
| `win-unpacked/MaximWorld Browser.exe` | Приложение для отладки и проверки манифеста |

> В `portable`-сборке дополнительно задано `"requestExecutionLevel": "admin"`, поэтому манифест `requireAdministrator` есть и у портативного `.exe`, и у установщика, и у самого приложения.

Отдельные цели: `npm run dist:nsis`, `npm run dist:portable`, `npm run pack` (только `win-unpacked`).

### Проверка манифеста администратора

`requestedExecutionLevel: "requireAdministrator"` задан в `package.json` → `build.win`. После сборки можно убедиться, что строка `requireAdministrator` присутствует в PE-ресурсах:

```powershell
$exe = 'release\win-unpacked\MaximWorld Browser.exe'
$bytes = [IO.File]::ReadAllBytes($exe)
$text = [Text.Encoding]::UTF8.GetString($bytes) + [Text.Encoding]::Unicode.GetString($bytes)
$text.Contains('requireAdministrator')
```

При запуске `.exe` Windows покажет UAC-запрос. Если нужно проверить запуск без запроса UAC, временно замените уровень на `asInvoker` и пересоберите.

### Запасной вариант: запуск от администратора через ярлык

1. Правый клик по ярлыку **MaximWorld Browser** → **Свойства**.
2. Вкладка **Совместимость** → галочка **«Выполнять эту программу от имени администратора»**.
3. **Применить** → **ОК**.

## 5. Подпись кода (рекомендуется для распространения)

Без подписи SmartScreen покажет «Неизвестный издатель». Для подписи нужен сертификат code signing (OV/EV) и один из вариантов:

- переменные `CSC_LINK` (путь/URL к `.pfx`) и `CSC_KEY_PASSWORD`;
- либо хранилище сертификатов Windows и `win.certificateSubjectName` / `win.certificateSha1` в `package.json`.

После настройки уберите `CSC_IDENTITY_AUTO_DISCOVERY=false` и пересоберите. Проверьте подпись:

```powershell
Get-AuthenticodeSignature 'release\MaximWorld-Browser-Setup-4.3.0.exe' | Format-List Status,SignerCertificate
```

## 6. Публикация релиза на GitHub

### Вариант А — автоматически (workflow)

Workflow `.github/workflows/windows-build.yml` запускается по тегу `v*` или вручную (`workflow_dispatch`):

```powershell
git tag v4.3.0
git push origin v4.3.0
```

Он выполнит `npm ci`, `test:core`, `smoke`, `dist` и прикрепит `.exe` к GitHub Release. Для ручного запуска: **Actions → Windows build and release → Run workflow**.

### Вариант Б — вручную

1. Откройте **Releases → Draft a new release**.
2. Тег: `v4.3.0`, заголовок: `MaximWorld Browser 4.3.0`.
3. Прикрепите `release\MaximWorld-Browser-Setup-4.3.0.exe` и `release\MaximWorld-Browser-Portable-4.3.0.exe`.
4. Опишите изменения и нажмите **Publish release**.

Кнопка «Скачать .exe» на промо-сайте ведёт на `https://github.com/Max000Team/maximworld-browser/releases/latest`, поэтому после публикации релиза она сразу заработает.

## 7. Распространение

- Делитесь ссылкой на **GitHub Release** или на **GitHub Pages** (промо-сайт).
- Для установки корпоративным пользователям подойдёт `perMachine`-установщик; для запуска с флешки — Portable-версия.
- При обновлении версии меняйте `version` в `package.json` (и тег `vX.Y.Z`).
- Напоминайте пользователям, что установщик запрашивает права администратора — это требование манифеста (`requireAdministrator`).
- Не выкладывайте в публичный доступ `auth.json`, `secrets.json`, `.pfx` и переменные с ключами.

## 8. Частые проблемы

| Симптом | Причина и решение |
|---|---|
| `electron-builder` не может скачать Electron/NSIS | Проверьте интернет/прокси; повторите `npm run dist`; кэш лежит в `%LOCALAPPDATA%\electron-builder\Cache` |
| Ошибка `Cannot create symbolic link` при сборке | Запустите терминал от имени администратора или включите режим разработчика Windows (нужно для извлечения winCodeSign) |
| `smoke` не находит окно/падает по таймауту | Запускайте на машине с интерактивным рабочим столом; закройте другие экземпляры приложения |
| Вход Google/Яндекс: `redirect_uri_mismatch` | Redirect URI в кабинете должен точно совпадать с `http://127.0.0.1:53682/callback` (включая порт) |
| Telegram: «Bot domain invalid» | Привяжите домен через `/setdomain`; loopback может не поддерживаться — используйте HTTPS-домен (см. README) |
| AI отвечает «в локальном режиме» | Не задан ключ или модель содержит заглушку `YOUR_` / `<folder_id>`; проверьте Настройки → AI-помощник |
| Синхронизация Telegram/MAX недоступна | У этих сервисов нет облачного хранилища в текущей схеме; нужен собственный relay (`MW_SYNC_RELAY_URL`) |

## 9. Чек-лист релиза

- [ ] `npm run test:core` — без ошибок
- [ ] `npm run smoke` — без ошибок
- [ ] `npm run dist` — оба `.exe` собраны
- [ ] В `release/win-unpacked/MaximWorld Browser.exe`, установщике и Portable `.exe` есть манифест `requireAdministrator`
- [ ] Иконка приложения и установщика отображается корректно
- [ ] Ссылки на GitHub указывают на `https://github.com/Max000Team/maximworld-browser` (`config.js`, `site/script.js`, `site/index.html`)
- [ ] Промо-сайт открыт локально (`node site/serve.cjs`) и проверен на телефоне/ПК
- [ ] Создан релиз с двумя `.exe`
- [ ] Включён GitHub Pages, сайт открывается по `https://max000team.github.io/maximworld-browser/`
- [ ] В футере сайта и в «О программе» есть строка «Максим Андрущенко 2027 год. Все права защищены.»
