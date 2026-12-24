/**
 * The bridge between the page and the desktop app: `window.duckbord`.
 * The page never touches Node or Electron; it can only make these calls,
 * and the main process checks each one.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { AgentCall, DesktopBridge } from '@devbord/shared';

const bridge: DesktopBridge = {
  platform: process.platform,
  github: ipcRenderer.sendSync('app:github') === true,
  boards: {
    list: () => ipcRenderer.invoke('boards:list'),
    get: (id) => ipcRenderer.invoke('boards:get', id),
    save: (board) => ipcRenderer.invoke('boards:save', board),
    remove: (id) => ipcRenderer.invoke('boards:remove', id),
  },
  docs: {
    get: (key) => ipcRenderer.invoke('docs:get', key),
    put: (key, state) => ipcRenderer.invoke('docs:put', key, state),
    remove: (key) => ipcRenderer.invoke('docs:remove', key),
  },
  calendar: {
    get: (boardId) => ipcRenderer.invoke('calendar:get', boardId),
    create: (boardId) => ipcRenderer.invoke('calendar:create', boardId),
    remove: (boardId) => ipcRenderer.invoke('calendar:remove', boardId),
  },
  agents: {
    background: process.argv.includes('--duckbord-background'),
    onShown: (run) => void ipcRenderer.once('agents:shown', () => run()),
    onCall: (run) => {
      ipcRenderer.removeAllListeners('agents:call');
      ipcRenderer.on('agents:call', (_event, id: number, call: AgentCall) => {
        void run(call).then((answer) => ipcRenderer.send('agents:answer', id, answer));
      });
      ipcRenderer.send('agents:ready');
    },
    show: () => ipcRenderer.send('agents:show'),
    ask: (question) => ipcRenderer.invoke('agents:ask', question),
  },
  terminal: {
    installed: () => ipcRenderer.invoke('terminal:installed'),
    openCard: (boardId, card) => ipcRenderer.send('terminal:open-card', boardId, card),
  },
  setLocale: (locale) => ipcRenderer.send('app:locale', locale),
  log: (level, message, detail) => ipcRenderer.send('app:log', level, message, detail),
};

contextBridge.exposeInMainWorld('duckbord', bridge);
