import { remai } from './api';
import { same, set } from './store';

let turn = 0;
/** What is connected, which skills there are, and what may be read. */
export async function loadExtras() {
  const mine = ++turn, fresh = await remai.extras();
  if (mine === turn) set(s => ({ extras: same(s.extras, fresh) }));
}
