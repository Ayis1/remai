// How much of a model goes on the graphics card, tried out by RemAI. See lib/fit.js.
import type { ReactNode } from 'react';
import { Answers, Bar, Button, WaitLine } from '../../components';
import { remai } from '../../state/api';
import { fmt } from '../../state/format';
import { lookAtFits, memoryOf, roomFor } from '../../state/models';
import { usePick } from '../../state/store';

const press = (fn: () => Promise<unknown>) => async () => { await fn(); lookAtFits(); };
export function Split({ model }: { model: string }) {
  const { fits, tuned, models, pc } = usePick('fits', 'tuned', 'models', 'pc');
  if (!fits) return <div className="split" />;
  const memory = memoryOf(model, { tuned, fits }), r = fits.best[model]?.[memory], other = !r && fits.best[model], of = r?.total ? ` of its ${r.total}` : '', size = models.find(m => m.name === model)?.size, half = r?.half;
  if (fits.now?.model === model) return <Fitting now={fits.now} />;
  let words: ReactNode;
  if (r?.fits) words = <p>All{r.total ? ` ${r.total}` : ''} layers fit on the graphics card, so this model already runs as fast as it can.</p>;
  else if (r?.crowded) {
    words = <p>{`Other programs held ${Math.round(r.others / 102.4) / 10} GB of the graphics card when this was measured. ${r.layers}${of} layers fitted beside them${r.speed ? `, at ${r.speed} tokens per second` : ''}. Close them and fit it again, to see what the free card can do.`}</p>;
  } else if (r?.layers) {
    words = <>
      <p>{`This model runs ${Math.round((r.speed / r.was - 1) * 100)}% faster with RemAI's setting: ${r.speed} tokens per second instead of ${r.was}. By default, Ollama puts ${r.usual}${of} layers on the graphics card. RemAI tested it and found room for ${r.layers}.`}</p>
      {r.total > 0 && <Layers r={r} />}
      <small>If a game or another program is using the graphics card when the model loads, RemAI puts fewer layers on it.</small>
    </>;
  } else if (r) words = <p>{`Ollama's default is already the best setting for this model: ${r.usual}${of} layers on the graphics card. RemAI tested more, and it did not get clearly faster.`}</p>;
  else {
    words = <>
      {other && <p>This model was fitted for a different memory size. Fit it again for {fmt.n(memory)} tokens.</p>}
      <small>{size && roomFor(size, pc)[0] === 'good' ? 'A model is made of layers, and it runs fastest when all of them are on the graphics card. This one is small enough for that, so fitting it mostly shows how fast it is at each speed.'
        : 'A model is made of layers, and the more of them are on the graphics card, the faster it runs. Ollama leaves some room unused. RemAI can test how many layers really fit, at Max and at Balanced, and measure the slower speeds. It takes a few minutes. Jobs wait until it is done, and a message of yours stops it.'}</small>
    </>;
  }
  return (
    <div className="split">
      <b>Layers on the graphics card</b>{words}
      {half && <small>{`At Balanced, ${half.layers}${of} layers go on the card${half.speed ? `, at ${half.speed} tokens per second` : ''}.`}</small>}
      {fits.bad?.model === model && <p className="bad">{fits.bad.why}</p>}
      <Answers>
        <Button disabled={!!fits.now} onClick={press(() => remai.findFit(model))}>{r || other ? 'Fit again' : 'Fit to the card'}</Button>
        {r?.layers > 0 && <Button onClick={press(() => remai.forgetFit(model))}>Use Ollama's default</Button>}
      </Answers>
    </div>
  );
}
function Layers({ r }: { r: { total: number; usual: number; layers: number } }) {
  const parts: [string, number, string][] = [['was', r.usual, `${r.usual} by default`], ['more', r.layers - r.usual, `${r.layers - r.usual} added by RemAI`], ['', r.total - r.layers, `${r.total - r.layers} in normal memory (slower)`]];
  return <>
    <div className="layers" aria-hidden="true">{parts.map(([cls, n]) => <i key={cls} className={cls} style={{ flexGrow: n }} />)}</div>
    <div className="layer-key">{parts.map(([cls, , words]) => <span key={cls}><i className={cls} />{words}</span>)}</div>
  </>;
}
function Fitting({ now }: { now: any }) {
  const part = now.part, share = now.share || 0;
  return (
    <div className="split">
      <b>Layers on the graphics card</b><small>RemAI looks for the most layers that fit on the card, and measures the model at every speed. It takes a few minutes. Jobs wait until it is done, and a message of yours stops it.</small>
      <div className="fitting">
        <div className="far">
          <span>{!part ? 'Not started yet' : `${part.of > 1 ? `Part ${part.at} of ${part.of}: ` : ''}${part.speeds ? 'the slower speeds' : `${part.big ? 'big jobs' : 'chats and normal jobs'}, ${fmt.n(part.context)} tokens of memory`}`}</span>
          <b>{part ? `About ${Math.round(share * 100)}%` : ''}</b>
        </div>
        <Bar label="How far the fitting is" value={share} max={1} />
        <WaitLine>{now.doing}</WaitLine>
      </div>
      <Button onClick={press(() => remai.stopFit())}>Stop</Button>
    </div>
  );
}
