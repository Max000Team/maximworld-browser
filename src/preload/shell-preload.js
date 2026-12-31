/*
 * Изолированный preload оболочки браузера.
 * Наружу отдаётся только window.mw — узкий набор IPC-методов.
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
const subscribe = (channel) => (callback) => {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('mw', {
  platform: process.platform,
  isMac: process.platform === 'darwin',

  window: {
    minimize: () => invoke('window:minimize'),
    toggleMaximize: () => invoke('window:toggle-maximize'),
    close: () => invoke('window:close'),
    isMaximized: () => invoke('window:is-maximized'),
    newWindow: (incognito = false) => invoke('window:new-window', Boolean(incognito))
  },

  tabs: {
    getState: () => invoke('tabs:get-state'),
    create: (options = {}) => invoke('tabs:create', options),
    close: (id) => invoke('tabs:close', id),
    activate: (id) => invoke('tabs:activate', id),
    navigate: (input, id) => invoke('tabs:navigate', { input, id }),
    back: (id) => invoke('tabs:back', id),
    forward: (id) => invoke('tabs:forward', id),
    reload: (id) => invoke('tabs:reload', id),
    stop: (id) => invoke('tabs:stop', id),
    home: () => invoke('tabs:home'),
    setLayout: (layout) => invoke('tabs:set-layout', layout),
    suggest: (query) => invoke('omnibox:suggest', query),
    onState: subscribe('mw:tabs')
  },

  bookmarks: {
    list: () => invoke('bookmarks:list'),
    add: (item) => invoke('bookmarks:add', item),
    remove: (idOrUrl) => invoke('bookmarks:remove', idOrUrl),
    toggle: (item) => invoke('bookmarks:toggle', item)
  },

  history: {
    list: () => invoke('history:list'),
    remove: (id) => invoke('history:remove', id),
    clear: () => invoke('history:clear')
  },

  downloads: {
    list: () => invoke('downloads:list'),
    open: (id) => invoke('downloads:open', id),
    show: (id) => invoke('downloads:show', id),
    pause: (id) => invoke('downloads:pause', id),
    resume: (id) => invoke('downloads:resume', id),
    cancel: (id) => invoke('downloads:cancel', id),
    remove: (id) => invoke('downloads:remove', id),
    clear: () => invoke('downloads:clear')
  },

  settings: {
    get: () => invoke('settings:get'),
    update: (patch) => invoke('settings:update', patch)
  },

  notes: {
    get: () => invoke('notes:get'),
    save: (text) => invoke('notes:save', text)
  },

  ai: {
    history: () => invoke('ai:history'),
    chat: (payload) => invoke('ai:chat', payload),
    clearHistory: () => invoke('ai:clear-history'),
    search: (query) => invoke('ai:search', query)
  },

  auth: {
    status: () => invoke('auth:status'),
    login: (provider) => invoke('auth:login', provider),
    logout: () => invoke('auth:logout'),
    syncNow: () => invoke('auth:sync-now')
  },

  weather: {
    get: (city) => invoke('weather:get', city)
  },

  updates: {
    get: () => invoke('updates:get'),
    check: () => invoke('updates:check')
  },

  vpn: {
    state: () => invoke('vpn:state'),
    connect: (locationId) => invoke('vpn:connect', locationId),
    disconnect: () => invoke('vpn:disconnect'),
    setLocation: (locationId) => invoke('vpn:set-location', locationId)
  },

  app: {
    info: () => invoke('app:info'),
    openExternal: (url) => invoke('app:open-external', url)
  },

  onData: subscribe('mw:data'),
  onAuthProgress: subscribe('mw:auth-progress'),
  onCommand: subscribe('mw:command')
});
