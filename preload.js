const { contextBridge, ipcRenderer } = require('electron');

const calls = ['status', 'models', 'unload', 'broke', 'spread', 'pull', 'cancelPull', 'list', 'open', 'rename',
  'delete', 'send', 'retry', 'stop', 'settings',
  'trace', 'picture', 'details', 'totals', 'watch', 'theme',
  'decide', 'extras', 'readConnector', 'addConnector', 'removeConnector', 'toggleConnector', 'connect', 'allowTool',
  'toggleSkill', 'skillHome', 'addSkill', 'openSkills', 'openFiles', 'testModel', 'fits', 'findFit', 'stopFit', 'forgetFit', 'probes', 'share', 'addFolder', 'removeFolder', 'openNotes', 'catalog', 'versions', 'removeModel', 'network', 'pc', 'searchKey', 'searchAgain', 'searchBackup',
  'allowEdits', 'tune', 'likelyChecks', 'proofs', 'setCheck', 'setFormat', 'likelyFormats', 'setCommands', 'claudeUse', 'setClaude', 'claudeLook', 'claudeInstall', 'claudeSignIn', 'claudeRefresh', 'openInClaude', 'setTalk', 'openLeads', 'desktop', 'linkDesktop', 'rules', 'writeRules', 'undoRule', 'advice', 'advise', 'endAdvice', 'takeAdvice', 'lessons', 'settleLesson', 'projectModel', 'nearby', 'addOwn', 'addFromClaude', 'undoEdit', 'review', 'back', 'forward', 'attach', 'save', 'queue', 'pauseQueue', 'moveJob', 'retryJob', 'times', 'appSaid', 'runCode', 'appCode', 'saveApp', 'openOutside', 'servers', 'stopServer', 'serverSaid', 'giveWork', 'handover', 'leaveHandover', 'saveTime', 'turnTime', 'removeTime', 'runTime', 'undoJob', 'sayToJob', 'applyJob', 'findSkillRepos', 'findConnectors', 'addFound', 'skillSources', 'findSkills', 'fetchSkill', 'draft', 'stopDraft', 'makeSkill', 'makeConnector', 'removeSkill', 'edit', 'version', 'about', 'projects', 'claudeProjects', 'addProject', 'linkProject', 'renameProject', 'removeProject'];
const api = Object.fromEntries(calls.map(n => [n, (...args) => ipcRenderer.invoke(n, ...args)]));
api.onEvent = fn => ipcRenderer.on('event', (_e, data) => fn(data));
contextBridge.exposeInMainWorld('remai', api);
