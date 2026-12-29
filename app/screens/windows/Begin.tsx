// What stands on the start page while something is missing: Ollama, or a model.
// It goes away by itself as soon as RemAI can be used.
import type { ReactNode } from 'react';
import { Answers, Bar, Button, Icon, Mark, Tag, WaitLine, type IconName } from '../../components';
import { remai } from '../../state/api';
import { planName } from '../../state/claude';
import { gb } from '../../state/format';
import { CLAUDE, connect, download, focusInput, openShop } from '../../state/models';
import { set, usePick } from '../../state/store';
import { useClaudeSetup } from '../work/Claude';

// Models that can use tools, from large to small, with what they need on the graphics card.
const FIRST: [name: string, size: number, need: number, about: string][] = [
  ['gemma4:12b', 7.7e9, 11e9, 'Good at most things, and sees pictures'], ['gemma4:e4b', 6.6e9, 9e9, 'Quick, and sees pictures'],
  ['qwen3.5:4b', 3.3e9, 5e9, 'Small and quick'], ['qwen3.5:2b', 2.7e9, 0, 'For a PC without a strong graphics card']
];
function Step({ pic, name, about, state = '', optional, children }: { pic: IconName; name: string; about: string; state?: '' | 'now' | 'done'; optional?: boolean; children?: ReactNode }) {
  return (
    <li className={state || undefined} aria-current={state === 'now' ? 'step' : undefined}>
      <Mark state={state} pic={state === 'done' ? 'check' : pic} />
      <div><b>{name}{optional && <Tag>Optional</Tag>}</b><p>{about}</p>{children}</div>
    </li>
  );
}
function Downloading({ pull }: { pull: any }) {
  return <>
    <div className="loading"><b>{pull.name}</b><span>{pull.total ? `${gb(pull.completed)} of ${gb(pull.total)}, ${Math.round((pull.completed / pull.total) * 100)}%` : 'Starting the download'}</span><Button onClick={() => remai.cancelPull()}>Stop</Button></div>
    <Bar label="Download" value={pull.completed} max={pull.total} />
  </>;
}
function Starters() {
  const { pc, pull, models } = usePick('pc', 'pull', 'models'), card = pc?.vram || 0, fits = FIRST.filter(([, , need]) => need <= card);
  return <>
    <div className="starters">{(fits.length ? fits : FIRST.slice(-1)).slice(0, 2).map(([name, size, , about], i) => (
      <button key={name} className="starter" aria-label={`Download ${name}, ${gb(size)}`} onClick={() => download(name)}>
        <span><b>{name}{!i && <Tag tone="own">{card ? 'Fits your graphics card' : 'Runs on this PC'}</Tag>}</b><small>{about}</small></span><span className="size">{gb(size)}</span><Icon name="save" />
      </button>
    ))}</div>
    {pull?.finished && !models.length && <p className="bad">{pull.message}</p>}
    <Button kind="link" onClick={() => openShop({ adding: true })}>Choose another model</Button>
  </>;
}
export function Begin() {
  const { ollama, pull, claude } = usePick('ollama', 'pull', 'claude'), got = ollama === 'ready', withClaude = claude.state === 'ready', [words, more] = useClaudeSetup('edged');
  return <>
    <h2>{got ? 'One thing left' : 'Let’s get you started'}</h2>
    <p className="lead">{got ? 'Pick a model to download, and you can start.' : 'Two things to set up, once. After that the models run on your own PC, without an account.'}</p>
    <ol className="begin-steps">
      <Step pic="save" name="Install Ollama" state={got ? 'done' : 'now'} about={got ? 'It is installed and running.' : ollama === 'failed' ? 'It is installed, but it did not start.' : 'The free program that runs the models on this PC.'}>
        {ollama === 'missing' && <><Answers><Button kind="primary" pic="out" onClick={() => window.open('https://ollama.com/download/windows')}>Get Ollama</Button></Answers><WaitLine className="hint">RemAI goes on by itself when it is installed.</WaitLine></>}
        {ollama === 'failed' && <><Answers><Button kind="primary" pic="retry" onClick={connect}>Start it again</Button></Answers><p className="hint">If that does not help, open Ollama from the Start menu.</p></>}
      </Step>
      <Step pic="cpu" name="Get a model" state={got ? 'now' : ''} about="The part that thinks and writes. You can add others later and switch between them in any chat.">
        {got && (pull && !pull.finished ? <Downloading pull={pull} /> : <Starters />)}
      </Step>
      {/* Claude is welcome, and nothing waits for it. */}
      <Step pic="share" name="Connect Claude" optional state={withClaude ? 'done' : ''} about={withClaude ? `Connected, on ${planName(claude.plan)}. It can answer in your chats and hand work to your models.`
        : `If you have a Claude plan, it can answer in your chats and hand work to your models.${claude.state === 'missing' ? '' : ' ' + words}`}>
        {withClaude ? <Button kind="link" onClick={() => { set({ skipBegin: true, model: CLAUDE }); focusInput(); }}>Start with Claude alone</Button> : more}
      </Step>
      <Step pic="chat" name="Say something" about="Ask a question, or pick a project and let the model work in its folder." />
    </ol>
  </>;
}
