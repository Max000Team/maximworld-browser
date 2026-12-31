/* MaximWorld Browser — страницы «Закладки», «История», «Загрузки», «О программе» */
'use strict';

function plural(n, forms) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return forms[0];
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return forms[1];
  return forms[2];
}

function listFaviconHtml(item, cls = 'list-favicon') {
  const host = hostOf(item.url);
  const letter = (host || '?').charAt(0).toUpperCase();
  const color = brandColorFor(host);
  if (item.favicon && isHttp(item.favicon)) {
    return `<span class="${cls}" data-fallback-text="${esc(letter)}" style="--fav:${color}"><img src="${esc(item.favicon)}" data-fallback alt="" draggable="false"></span>`;
  }
  return `<span class="${cls}" style="--fav:${color}">${esc(letter)}</span>`;
}

function emptyState(iconChar, title, text) {
  return `<div class="empty-state"><div class="empty-orb">${iconChar}</div><b>${esc(title)}</b><span>${esc(text)}</span></div>`;
}

/* ------------------------------- Закладки ------------------------------- */

function renderBookmarksPage() {
  const list = $('#bookmarks-list');
  if (!list) return;
  const count = $('#bookmarks-count');
  if (count) count.textContent = `${S.bookmarks.length} ${plural(S.bookmarks.length, ['ссылка', 'ссылки', 'ссылок'])}`;
  const filter = ($('#bookmarks-filter')?.value || '').trim().toLowerCase();
  const items = S.bookmarks.filter((b) => !filter || `${b.title} ${b.url}`.toLowerCase().includes(filter));
  if (!S.bookmarks.length) {
    list.innerHTML = emptyState('☆', 'Закладок пока нет', 'Нажмите звёздочку в адресной строке на интересной странице — она появится здесь и в боковой панели.');
    return;
  }
  if (!items.length) {
    list.innerHTML = emptyState('⌕', 'Ничего не найдено', 'Попробуйте изменить запрос — поиск идёт по названию и адресу закладки.');
    return;
  }
  list.innerHTML = items.map((b) => `<div class="list-row">
    ${listFaviconHtml(b)}
    <div class="list-main" data-open-url="${esc(b.url)}" title="Открыть: ${esc(b.url)}">
      <div class="list-title">${esc(b.title || hostOf(b.url))}</div>
      <div class="list-sub">${esc(b.url)}</div>
    </div>
    <span class="list-meta">${esc(fmtRelative(b.addedAt))}</span>
    <div class="list-actions">
      <button class="row-btn" type="button" data-open-url="${esc(b.url)}" title="Открыть" aria-label="Открыть">${svgIcon('i-external')}</button>
      <button class="row-btn danger" type="button" data-remove-bookmark="${esc(b.id)}" title="Удалить закладку" aria-label="Удалить закладку">${svgIcon('i-trash')}</button>
    </div>
  </div>`).join('');
  wireImageFallbacks(list);
}

/* ------------------------------- История ------------------------------- */

function renderHistoryPage() {
  const list = $('#history-list');
  if (!list) return;
  const total = S.history.length;
  const count = $('#history-count');
  if (count) count.textContent = `${total} ${plural(total, ['запись', 'записи', 'записей'])}`;
  const clearBtn = $('#btn-history-clear');
  if (clearBtn) clearBtn.disabled = total === 0;
  const filter = ($('#history-filter')?.value || '').trim().toLowerCase();
  const items = S.history.filter((h) => !filter || `${h.title} ${h.url}`.toLowerCase().includes(filter));
  if (!total) {
    list.innerHTML = emptyState('◷', 'История пуста', 'Страницы, которые вы открываете, появятся здесь. В режиме инкогнито история не записывается.');
    return;
  }
  if (!items.length) {
    list.innerHTML = emptyState('⌕', 'Ничего не найдено', 'Попробуйте другой запрос — поиск идёт по названию страницы и адресу.');
    return;
  }
  let html = '';
  let group = '';
  for (const h of items) {
    const label = dayGroupLabel(h.visitedAt);
    if (label !== group) {
      group = label;
      html += `<div class="history-group-title">${esc(label)}</div>`;
    }
    const time = new Date(h.visitedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    html += `<div class="list-row">
      ${listFaviconHtml(h)}
      <div class="list-main" data-open-url="${esc(h.url)}" title="Открыть: ${esc(h.url)}">
        <div class="list-title">${esc(h.title || hostOf(h.url))}</div>
        <div class="list-sub">${esc(h.url)}</div>
      </div>
      <span class="list-meta">${esc(time)}</span>
      <div class="list-actions">
        <button class="row-btn danger" type="button" data-remove-history="${esc(h.id)}" title="Удалить из истории" aria-label="Удалить из истории">${svgIcon('i-close')}</button>
      </div>
    </div>`;
  }
  list.innerHTML = html;
  wireImageFallbacks(list);
}

/* ------------------------------- Загрузки ------------------------------- */

const DOWNLOAD_LABELS = { progressing: 'Загружается', completed: 'Готово', cancelled: 'Отменено', interrupted: 'Прервано', paused: 'Пауза' };

function renderDownloadsPage() {
  const list = $('#downloads-list');
  if (!list) return;
  const items = S.downloads || [];
  const count = $('#downloads-count');
  if (count) count.textContent = `${items.length} ${plural(items.length, ['файл', 'файла', 'файлов'])}`;
  const clearBtn = $('#btn-downloads-clear');
  if (clearBtn) clearBtn.disabled = items.length === 0;
  if (!items.length) {
    list.innerHTML = emptyState('⇩', 'Загрузок пока нет', 'Скачайте файл на любой странице — он появится здесь. Можно открыть файл, показать его в папке или поставить загрузку на паузу.');
    return;
  }
  list.innerHTML = items.map((d) => {
    const active = d.state === 'progressing' || d.state === 'paused';
    const total = Number(d.totalBytes) || 0;
    const received = Number(d.receivedBytes) || 0;
    const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : (d.state === 'completed' ? 100 : 0);
    const label = d.state === 'progressing' && d.paused ? 'Пауза' : (DOWNLOAD_LABELS[d.state] || d.state);
    const sizeText = total > 0 ? `${fmtBytes(received)} из ${fmtBytes(total)}` : (received > 0 ? fmtBytes(received) : 'Размер неизвестен');
    return `<div class="list-row dl-row">
      <span class="list-favicon file">${d.state === 'completed' ? '✓' : d.state === 'cancelled' || d.state === 'interrupted' ? '!' : '⇩'}</span>
      <div class="dl-main">
        <div class="dl-title-row"><div class="dl-title" title="${esc(d.filename)}">${esc(d.filename)}</div><span class="dl-status ${esc(d.state)}">${esc(label)}${active && total > 0 ? ` · ${pct}%` : ''}</span></div>
        <div class="dl-progress" aria-hidden="true"><div style="width:${pct}%"></div></div>
        <div class="dl-sub"><span>${esc(sizeText)}</span><span title="${esc(d.url)}">${esc(hostOf(d.url))}</span><span>${esc(fmtRelative(d.startedAt))}</span>${d.incognito ? '<span>Инкогнито</span>' : ''}</div>
      </div>
      <div class="list-actions">
        ${d.state === 'completed' ? `<button class="row-btn" type="button" data-dl-action="open" data-dl-id="${esc(d.id)}" title="Открыть файл" aria-label="Открыть файл">${svgIcon('i-external')}</button>` : ''}
        ${d.savePath ? `<button class="row-btn" type="button" data-dl-action="show" data-dl-id="${esc(d.id)}" title="Показать в папке" aria-label="Показать в папке">${svgIcon('i-folder')}</button>` : ''}
        ${active ? (d.paused
          ? `<button class="row-btn" type="button" data-dl-action="resume" data-dl-id="${esc(d.id)}" title="Продолжить" aria-label="Продолжить">${svgIcon('i-play')}</button>`
          : `<button class="row-btn" type="button" data-dl-action="pause" data-dl-id="${esc(d.id)}" title="Пауза" aria-label="Пауза">${svgIcon('i-pause')}</button>`) : ''}
        ${active ? `<button class="row-btn danger" type="button" data-dl-action="cancel" data-dl-id="${esc(d.id)}" title="Отменить загрузку" aria-label="Отменить загрузку">${svgIcon('i-close')}</button>` : ''}
        ${!active ? `<button class="row-btn danger" type="button" data-dl-action="remove" data-dl-id="${esc(d.id)}" title="Убрать из списка" aria-label="Убрать из списка">${svgIcon('i-trash')}</button>` : ''}
      </div>
    </div>`;
  }).join('');
}

/* ------------------------------- О программе ------------------------------- */

function renderAboutPage() {
  const info = S.appInfo;
  if (!info) return;
  const set = (id, value) => { const el = $(id); if (el) el.textContent = value; };
  set('#about-version', info.version);
  set('#about-electron', info.electron);
  set('#about-chrome', info.chrome);
  set('#about-node', info.node);
  set('#about-v8', info.v8);
  if (typeof renderUpdatesUI === 'function') renderUpdatesUI();
}

function initAboutPage() {
  const gh = $('#btn-about-github');
  if (gh) gh.addEventListener('click', () => openExternal((S.appInfo && S.appInfo.github) || 'https://github.com/Max000Team/maximworld-browser'));
  const site = $('#btn-about-site');
  if (site) site.addEventListener('click', () => openExternal((S.appInfo && S.appInfo.website) || 'https://github.com/Max000Team/maximworld-browser'));
}

/* ------------------------------- Инициализация списков ------------------------------- */

function initLists() {
  initAboutPage();
  const bf = $('#bookmarks-filter');
  if (bf) bf.addEventListener('input', renderBookmarksPage);
  const hf = $('#history-filter');
  if (hf) hf.addEventListener('input', renderHistoryPage);

  const hc = $('#btn-history-clear');
  if (hc) hc.addEventListener('click', async () => {
    if (!S.history.length) return;
    const ok = await confirmAction({ title: 'Очистить историю?', text: 'Будут удалены все записи о посещённых страницах на этом компьютере. Закладки и настройки останутся на месте.', confirmLabel: 'Очистить', danger: true });
    if (ok) { await window.mw.history.clear(); showToast('История очищена', 'success'); }
  });

  const dc = $('#btn-downloads-clear');
  if (dc) dc.addEventListener('click', async () => {
    if (!S.downloads.length) return;
    const ok = await confirmAction({ title: 'Очистить список загрузок?', text: 'Самые файлы останутся на диске — из списка исчезнут только записи о них. Активные загрузки не отменяются.', confirmLabel: 'Очистить список', danger: true });
    if (ok) { await window.mw.downloads.clear(); showToast('Список загрузок очищен', 'success'); }
  });

  const dl = $('#downloads-list');
  if (dl) dl.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-dl-action]');
    if (!btn) return;
    const action = btn.dataset.dlAction;
    const id = btn.dataset.dlId;
    try {
      let res = { ok: true };
      if (action === 'open') res = await window.mw.downloads.open(id);
      else if (action === 'show') res = await window.mw.downloads.show(id);
      else if (action === 'pause') res = await window.mw.downloads.pause(id);
      else if (action === 'resume') res = await window.mw.downloads.resume(id);
      else if (action === 'cancel') res = await window.mw.downloads.cancel(id);
      else if (action === 'remove') res = await window.mw.downloads.remove(id);
      if (res && res.ok === false && res.error) showToast(res.error, 'error');
    } catch (err) { showToast(err.message || 'Не удалось выполнить действие', 'error'); }
  });
}
