import './tokens.css';
import './components.css';
import './style.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Safe } from './Safe';
import { remai } from './state/api';
import { listen, newChat, open, refreshList } from './state/chats';
import { lookForClaude } from './state/claude';
import { loadExtras } from './state/extras';
import { beginning, connect, lookAtFits, lookAtProbes, openShop, pick, refreshModels } from './state/models';
import { closeStage } from './state/stage';
import { get, set } from './state/store';
import { go, loadProjects } from './state/work';
import { through } from './screens/chat/tools';
import { keepList } from './screens/windows/Catalog';

/** What was chosen the last time, and then everything that changes. */
async function start() {
  const kept = await remai.settings();
  set(s => ({
    defaults: kept, think: kept.think ?? true, levels: kept.levels || {}, openThought: !!kept.openThought, openCode: !!kept.openCode, prompts: kept.prompts || null,
    model: kept.model || kept.jobModel || null, views: kept.views || {}, side: kept.side !== false, tuned: kept.tuning || {}, stage: { ...s.stage, wide: kept.stage || 0 }
  }));
  set({ projects: await remai.projects() });
  createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>);
  listen();
  refreshList(); loadExtras(); remai.lookForUpdate().then((update: any) => set({ update })).catch(() => {}); lookForClaude(); lookAtProbes(); lookAtFits();
  remai.pc().then(pc => set({ pc }));
  remai.servers().then(servers => set({ servers }));
  if (await connect() && beginning() && !get().id) newChat(); // the first steps stand on the start page
}
start();
// What the tests need to bring the app into a state that is hard to reach by hand.
Object.assign(window, { app: { get, set, open, newChat, go, pick, openShop, loadProjects, lookAtFits, refreshModels, through, keepList, closeStage } });
