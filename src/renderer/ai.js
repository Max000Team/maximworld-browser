/* MaximWorld Browser — интерфейс AI-помощника «Алиса Max» */
'use strict';

let aiOptimistic = null;
let aiTyping = false;

/* ------------------------------- Markdown ------------------------------- */

function renderInlineMarkdown(text) {
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(«"])_([^_\n]+)_(?=[\s.,!?);:»"]|$)/g, '$1<em>$2</em>');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
    if (/^mw-search:/i.test(url)) {
      const query = url.slice('mw-search:'.length);
      return `<button type="button" class="md-search" data-search="${query}">${label}</button>`;
    }
    if (/^https?:\/\//i.test(url)) {
      return `<a href="#" class="md-link" data-external="${url}">${label}</a>`;
    }
    return match;
  });
  return s;
}

function markdownToHtml(markdown) {
  const lines = String(markdown || '').replace(/\r/g, '').split('\n');
  let html = '';
  let inCode = false;
  let codeLines = [];
  let listType = null;
  const closeList = () => { if (listType) { html += `</${listType}>`; listType = null; } };
  const openList = (type) => { if (listType !== type) { closeList(); html += `<${type}>`; listType = type; } };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      if (inCode) { html += `<pre><code>${esc(codeLines.join('\n'))}</code></pre>`; codeLines = []; inCode = false; }
      else { closeList(); inCode = true; }
      continue;
    }
    if (inCode) { codeLines.push(line); continue; }
    if (!trimmed) { closeList(); continue; }
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) { closeList(); html += '<hr>'; continue; }
    const heading = trimmed.match(/^#{1,4}\s+(.*)$/);
    if (heading) { closeList(); html += `<h4>${renderInlineMarkdown(heading[1])}</h4>`; continue; }
    const ul = trimmed.match(/^[-*•]\s+(.*)$/);
    if (ul) { openList('ul'); html += `<li>${renderInlineMarkdown(ul[1])}</li>`; continue; }
    const ol = trimmed.match(/^\d+[.)]\s+(.*)$/);
    if (ol) { openList('ol'); html += `<li>${renderInlineMarkdown(ol[1])}</li>`; continue; }
    closeList();
    html += `<p>${renderInlineMarkdown(trimmed)}</p>`;
  }
  if (inCode) html += `<pre><code>${esc(codeLines.join('\n'))}</code></pre>`;
  closeList();
  return html;
}

/* ------------------------------- Отрисовка чата ------------------------------- */

function aiAvatarHtml() {
  return `<svg viewBox="0 0 64 64" class="snowman" aria-hidden="true"><use href="#ai-snowman-art"></use></svg>`;
}

function renderAiEmpty() {
  return `<div class="ai-empty">
    <div class="ai-empty-orb" aria-hidden="true">✦</div>
    <h3>Привет! Я Алиса Max</h3>
    <p>Помогу разобраться в вопросе, перескажу открытую страницу, переведу текст или придумаю поздравление.</p>
    <div class="ai-suggest">
      <button type="button" data-suggest="Что ты умеешь?">Что ты умеешь?<small>Возможности помощника</small></button>
      <button type="button" data-suggest="Сколько дней до Нового года?">Сколько дней до Нового года?<small>Быстрый ответ и настроение</small></button>
      <button type="button" data-suggest="Придумай новогоднее поздравление">Придумай новогоднее поздравление<small>Тёплые слова для близких</small></button>
      <button type="button" data-suggest="Переведи на английский: Доброе утро, как дела?">Переведи на английский: Доброе утро, как дела?<small>Перевод текста</small></button>
    </div>
  </div>`;
}

function aiMessageHtml(item) {
  if (item.role === 'user') {
    return `<div class="msg user"><div class="msg-bubble">${esc(item.content)}</div></div>`;
  }
  const modeLabel = item.mode === 'llm' ? 'LLM' : 'локально';
  const time = item.ts ? new Date(item.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
  return `<div class="msg assistant"><div class="msg-bubble">${markdownToHtml(item.content)}</div>
    <div class="msg-meta"><span class="mode-dot ${item.mode === 'llm' ? '' : 'local'}"></span>${esc(modeLabel)}${time ? ` · ${esc(time)}` : ''}</div></div>`;
}

function updateAiSendButton() {
  const btn = $('#ai-send');
  const input = $('#ai-input');
  if (btn) btn.disabled = S.aiPending || !input || !input.value.trim();
}

function setAiSpeaking(on) {
  const avatar = $('#ai-avatar');
  const status = $('#ai-status');
  if (avatar) avatar.classList.toggle('speaking', Boolean(on));
  if (status) status.textContent = on ? 'Печатает…' : 'На связи';
}

function scrollAiToBottom() {
  const box = $('#ai-messages');
  if (box) box.scrollTop = box.scrollHeight;
}

function renderAiHistory() {
  const box = $('#ai-messages');
  if (!box) return;
  const history = Array.isArray(S.aiHistory) ? S.aiHistory : [];
  if (!history.length && !aiOptimistic && !aiTyping) {
    box.innerHTML = renderAiEmpty();
    return;
  }
  let html = history.map(aiMessageHtml).join('');
  if (aiOptimistic) html += `<div class="msg user"><div class="msg-bubble">${esc(aiOptimistic.content)}</div></div>`;
  if (aiTyping) html += `<div class="msg assistant typing"><div class="msg-bubble"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></div></div>`;
  box.innerHTML = html;
  scrollAiToBottom();
}

function showAiInlineError(message) {
  const box = $('#ai-messages');
  if (!box) return;
  const node = document.createElement('div');
  node.className = 'msg assistant';
  node.innerHTML = `<div class="msg-bubble">${markdownToHtml(`Не получилось ответить: ${message}. Попробуйте ещё раз или загляните в настройки AI.`)}</div>`;
  box.appendChild(node);
  scrollAiToBottom();
  setTimeout(() => node.remove(), 9000);
}

/* ------------------------------- Отправка ------------------------------- */

async function sendAiMessage(text, options = {}) {
  if (S.aiPending) return;
  const action = options.action === 'summarize' ? 'summarize' : 'chat';
  const message = String(text || '').trim();
  if (!message && action !== 'summarize') return;
  const displayMessage = String(options.displayMessage || message || 'Перескажи страницу');
  S.aiPending = true;
  aiOptimistic = { role: 'user', content: displayMessage, ts: Date.now() };
  aiTyping = true;
  setAiSpeaking(true);
  updateAiSendButton();
  renderAiHistory();
  try {
    const res = await window.mw.ai.chat({ message, action, displayMessage, page: options.page || null });
    if (!res || !res.ok) throw new Error((res && (res.error || res.message)) || 'сервис не ответил');
    S.aiHistory = Array.isArray(res.history) ? res.history : S.aiHistory;
    aiOptimistic = null;
    aiTyping = false;
    renderAiHistory();
  } catch (err) {
    aiOptimistic = null;
    aiTyping = false;
    renderAiHistory();
    showAiInlineError(err.message || String(err));
  } finally {
    S.aiPending = false;
    setAiSpeaking(false);
    updateAiSendButton();
  }
}

function summarizeActivePage() {
  if (S.aiPending) return;
  const tab = activeTab();
  if (!tab) { showToast('Откройте страницу, которую нужно пересказать', 'info'); return; }
  let page = null;
  if (tab.internal) {
    const active = $('.internal-page.active', $('#internal-root'));
    const text = active ? String(active.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 16000) : '';
    page = { title: tab.title || INTERNAL_TITLES[tab.internal] || 'Страница', url: tab.url, text };
  }
  const title = tab.title || 'Открытая страница';
  sendAiMessage('', { action: 'summarize', displayMessage: `Перескажи страницу «${title}»`, page });
}

/* ------------------------------- Панель ------------------------------- */

function syncAiCharacterRadios() {
  if (!S.settings) return;
  $$('input[name="ai-character"]').forEach((input) => { input.checked = input.value === S.settings.ai.character; });
}

function syncAiModeUi() {
  if (!S.settings) return;
  const note = $('#ai-mode-note');
  if (note) {
    if (S.tabsState.incognito) note.textContent = 'Режим инкогнито · диалог не сохраняется на диске';
    else if (S.settings.ai.apiConfigured) note.textContent = 'Подключён LLM · история хранится на этом компьютере';
    else note.textContent = 'Локальный режим · история хранится на этом компьютере';
  }
  syncAiCharacterRadios();
  updateAiContextHints();
}

function updateAiContextHints() {
  if (!S.settings) return;
  const tab = activeTab();
  const btn = $('[data-ai-action="summarize"]');
  if (btn) {
    btn.disabled = !tab;
    btn.title = tab && tab.internal === 'home' ? 'Пересказать содержимое открытой страницы' : 'Кратко пересказать открытую страницу';
  }
  if (typeof syncAiModeUi === 'function' && $('#ai-mode-note')) {
    const note = $('#ai-mode-note');
    if (S.tabsState.incognito) note.textContent = 'Режим инкогнито · диалог не сохраняется на диске';
    else if (S.settings.ai.apiConfigured) note.textContent = 'Подключён LLM · история хранится на этом компьютере';
    else note.textContent = 'Локальный режим · история хранится на этом компьютере';
    syncAiCharacterRadios();
  }
}

function openAiPanel() {
  closeMenu();
  closeAccountPopover();
  S.aiOpen = true;
  aiOptimistic = null;
  aiTyping = false;
  S.aiPending = false;
  if (!S.aiHistory || !S.aiHistory.length) window.mw.ai.history().then((h) => { if (!S.aiPending) { S.aiHistory = h || []; renderAiHistory(); } }).catch(() => {});
  updateOverlayModes();
  renderToolbar();
  renderAiHistory();
  syncAiModeUi();
  setTimeout(() => { if (S.aiOpen) { try { $('#ai-input').focus(); } catch { /* ignore */ } } }, 60);
}

function closeAiPanel() {
  if (!S.aiOpen) return;
  S.aiOpen = false;
  const pop = $('#ai-settings-pop');
  if (pop) pop.hidden = true;
  updateOverlayModes();
  renderToolbar();
}

function toggleAiPanel(force) {
  const next = typeof force === 'boolean' ? force : !S.aiOpen;
  if (next) openAiPanel(); else closeAiPanel();
}

function toggleAiSettingsPop() {
  const pop = $('#ai-settings-pop');
  if (!pop) return;
  pop.hidden = !pop.hidden;
  if (!pop.hidden) syncAiCharacterRadios();
}

function autoGrowAiInput() {
  const input = $('#ai-input');
  if (!input) return;
  input.style.height = 'auto';
  input.style.height = `${Math.min(116, input.scrollHeight)}px`;
}

function initAi() {
  const aiForm = $('#ai-form');
  const input = $('#ai-input');
  $('#btn-ai').addEventListener('click', () => toggleAiPanel());
  $('#btn-ai-close').addEventListener('click', closeAiPanel);
  $('#btn-ai-new').addEventListener('click', async () => {
    if (S.aiPending) return;
    try { await window.mw.ai.clearHistory(); } catch { /* ignore */ }
    S.aiHistory = [];
    aiOptimistic = null;
    aiTyping = false;
    renderAiHistory();
    showToast('Начат новый диалог', 'info');
    input.focus();
  });
  $('#btn-ai-settings').addEventListener('click', (event) => { event.stopPropagation(); toggleAiSettingsPop(); });
  $('#btn-ai-open-settings').addEventListener('click', () => {
    toggleAiSettingsPop();
    openInternalPage('settings');
    setTimeout(() => { const el = $('#settings-ai'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 120);
  });
  $$('input[name="ai-character"]').forEach((radio) => radio.addEventListener('change', async () => {
    if (!radio.checked) return;
    await updateSettings({ ai: { character: radio.value } });
    showToast('Характер ответов обновлён', 'success');
  }));
  document.addEventListener('pointerdown', (event) => {
    const pop = $('#ai-settings-pop');
    if (!pop || pop.hidden) return;
    if (!event.target.closest('#ai-settings-pop') && !event.target.closest('#btn-ai-settings')) pop.hidden = true;
  });

  if (input) {
    input.addEventListener('input', () => { autoGrowAiInput(); updateAiSendButton(); });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        if (!S.aiPending && input.value.trim()) {
          const text = input.value;
          input.value = '';
          autoGrowAiInput();
          updateAiSendButton();
          sendAiMessage(text);
        }
      }
    });
  }
  if (aiForm) aiForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (S.aiPending || !input.value.trim()) return;
    const text = input.value;
    input.value = '';
    autoGrowAiInput();
    updateAiSendButton();
    sendAiMessage(text);
  });

  $('#ai-quick').addEventListener('click', (event) => {
    const chip = event.target.closest('[data-ai-action]');
    if (!chip || S.aiPending) return;
    const action = chip.dataset.aiAction;
    if (action === 'summarize') summarizeActivePage();
    else if (action === 'translate') {
      input.value = 'Переведи на английский: ';
      autoGrowAiInput();
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      updateAiSendButton();
      showToast('Вставьте текст после двоеточия и нажмите Enter', 'info');
    } else if (action === 'generate') sendAiMessage('Придумай новогоднее поздравление');
    else if (action === 'help') sendAiMessage('Что ты умеешь?');
  });

  $('#ai-messages').addEventListener('click', (event) => {
    const suggest = event.target.closest('[data-suggest]');
    if (suggest) { sendAiMessage(suggest.dataset.suggest); return; }
    const search = event.target.closest('.md-search');
    if (search) {
      let query = search.dataset.search || '';
      try { query = decodeURIComponent(query); } catch { /* оставляем как есть */ }
      window.mw.ai.search(query);
      return;
    }
    const link = event.target.closest('.md-link[data-external]');
    if (link) {
      event.preventDefault();
      window.mw.tabs.create({ url: link.dataset.external, activate: true });
    }
  });

  syncAiCharacterRadios();
  updateAiSendButton();
  updateAiContextHints();
}

function onAiHistoryUpdated() {
  if (S.aiPending) return;
  if (S.tabsState.incognito) return;
  S.aiHistory = arguments[0] || S.aiHistory;
}

function handleEscape() {
  const modal = $('#modal-overlay');
  if (modal && !modal.hidden) { closeModal(false); return; }
  const menu = $('#menu-popover');
  if (menu && !menu.hidden) { closeMenu(); return; }
  if (typeof closeAccountPopover === 'function') closeAccountPopover();
  const pop = $('#ai-settings-pop');
  if (pop && !pop.hidden) { pop.hidden = true; return; }
  if (S.omniDropOpen) { closeOmniboxDropdown(true); return; }
  if (document.activeElement === $('#ai-input')) $('#ai-input').blur();
  if (document.activeElement === $('#omnibox-input')) $('#omnibox-input').blur();
}
