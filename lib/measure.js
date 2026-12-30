// Turns the recorded tokens of one reply into numbers. Used by the interface
// while a reply is being written and by the main process when it is saved.
// A token is [text, phase, ms since the request, probability, alternatives];
// phase is 't' (thinking), 'a' (answer), 'u' (asking for a tool) or 'c' (control tokens).
// Using tools takes several rounds of the model; trace.rounds holds where each one starts.
function measure(trace, now) {
  const tokens = trace.tokens;
  const count = p => tokens.reduce((n, t) => n + (t[1] === p), 0);
  const f = trace.final;
  const first = tokens.length ? tokens[0][2] : null;
  const last = tokens.length ? tokens.at(-1)[2] : null;
  const ms = ns => (ns == null ? null : ns / 1e6);
  const thinking = count('t');
  const spent = { t: 0, a: 0, u: 0 };
  const starts = new Set(trace.rounds || []);
  let phase = thinking ? 't' : 'a';
  tokens.forEach((t, i) => {
    if (i && !starts.has(i)) spent[phase] += t[2] - tokens[i - 1][2];
    if (t[1] !== 'c') phase = t[1];
  });
  const out = {
    tokens: f?.eval_count ?? tokens.length,
    thinking,
    answer: count('a'),
    control: count('c'),
    firstMs: first,
    thinkMs: spent.t,
    answerMs: spent.a,
    toolMs: spent.u + (trace.toolMs || 0),
    asking: count('u'),
    rounds: f?.rounds || 1,
    context: f?.context ?? null,
    loadMs: ms(f?.load_duration),
    promptTokens: f?.prompt_eval_count ?? null,
    cached: f?.prompt_eval_cached_count ?? null,
    promptMs: ms(f?.prompt_eval_duration),
    writeMs: ms(f?.eval_duration) ?? (tokens.length > 1 ? last - first : null),
    totalMs: trace.endedMs ?? now ?? last,
    speeds: speeds(tokens)
  };
  out.perSecond = out.writeMs ? out.tokens / (out.writeMs / 1000) : null;
  out.peak = out.speeds.length ? Math.max(...out.speeds.map(s => s[1]), out.perSecond || 0) : null; // a short answer has no full second of writing
  out.sure = average(tokens.filter(t => t[3] != null).map(t => t[3]));
  return out;
}

const average = list => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

// Tokens per second over a sliding one-second window, sampled twice a second.
function speeds(tokens) {
  if (tokens.length < 2) return [];
  const start = tokens[0][2],
    end = tokens.at(-1)[2];
  const out = [];
  let lo = 0,
    hi = 0;
  for (let t = start + 1000; t <= end; t += 500) {
    while (hi < tokens.length && tokens[hi][2] <= t) hi++;
    while (tokens[lo][2] <= t - 1000) lo++;
    out.push([t - start, hi - lo]);
  }
  return out;
}

// Adds text to the last part of a reply when it is of the same kind, or starts a new part.
function writePart(reply, kind, text, tokens, at) {
  let p = reply.parts.at(-1);
  if (p?.kind !== kind) reply.parts.push((p = { kind, text: '', tokens: 0, from: at, to: at }));
  p.text += text;
  p.tokens += tokens;
  p.to = at;
  if (kind === 'text') reply.content += text;
  else reply.thinking += text;
}

module.exports = { measure, writePart };
