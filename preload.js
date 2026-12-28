const { contextBridge, ipcRenderer } = require('electron');

const calls = ['status', 'models', 'unload', 'pull', 'cancelPull', 'list', 'open', 'rename',
  'delete', 'send', 'retry', 'stop', 'settings',
  'prepare', 'trace', 'details', 'totals', 'watch'];
const api = Object.fromEntries(calls.map(n => [n, (...args) => ipcRenderer.invoke(n, ...args)]));
api.onEvent = fn => ipcRenderer.on('event', (_e, data) => fn(data));
contextBridge.exposeInMainWorld('nook', api);
