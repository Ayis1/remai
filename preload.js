const { contextBridge, ipcRenderer } = require('electron');

const calls = ['status', 'models', 'unload', 'pull', 'cancelPull', 'list', 'open', 'rename',
  'delete', 'send', 'retry', 'stop', 'settings',
  'prepare', 'trace', 'details', 'totals', 'watch', 'theme'];
const api = Object.fromEntries(calls.map(n => [n, (...args) => ipcRenderer.invoke(n, ...args)]));
api.onEvent = fn => ipcRenderer.on('event', (_e, data) => fn(data));
contextBridge.exposeInMainWorld('remai', api);
