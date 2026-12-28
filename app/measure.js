// Turns the recorded tokens of one reply into numbers. Used by the interface
// while a reply is being written and by the main process when it is saved.
// A token is [text, phase, ms since the request, probability, alternatives];
// phase is 't' (thinking), 'a' (answer) or 'c' (control tokens, never shown in the chat).
function measure(trace, now) {
  const tokens = trace.tokens;
  const count = p => tokens.reduce((n, t) => n + (t[1] === p), 0);
  const f = trace.final;
  const first = tokens.length ? tokens[0][2] : null;
  const last = tokens.length ? tokens.at(-1)[2] : null;
  const firstAnswer = tokens.find(t => t[1] === 'a')?.[2] ?? null;
  const ms = ns => (ns == null ? null : ns / 1e6);
  const thinking = count('t');
  const out = {
    tokens: f?.eval_count ?? tokens.length,
    thinking, answer: count('a'), control: count('c'),
    firstMs: first,
    thinkMs: thinking ? (firstAnswer ?? last) - first : 0,
    answerMs: firstAnswer == null ? 0 : last - firstAnswer,
    loadMs: ms(f?.load_duration),
    promptTokens: f?.prompt_eval_count ?? null,
    cached: f?.prompt_eval_cached_count ?? null,
    promptMs: ms(f?.prompt_eval_duration),
    writeMs: ms(f?.eval_duration) ?? (tokens.length > 1 ? last - first : null),
    totalMs: trace.endedMs ?? now ?? last,
    speeds: speeds(tokens)
  };
  out.perSecond = out.writeMs ? out.tokens / (out.writeMs / 1000) : null;
  out.peak = out.speeds.length ? Math.max(...out.speeds.map(s => s[1])) : null;
  out.sure = average(tokens.filter(t => t[3] != null).map(t => t[3]));
  return out;
}

const average = list => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

// Tokens per second over a sliding one-second window, sampled twice a second.
function speeds(tokens) {
  if (tokens.length < 2) return [];
  const start = tokens[0][2], end = tokens.at(-1)[2];
  const out = [];
  let lo = 0, hi = 0;
  for (let t = start + 1000; t <= end; t += 500) {
    while (hi < tokens.length && tokens[hi][2] <= t) hi++;
    while (tokens[lo][2] <= t - 1000) lo++;
    out.push([t - start, hi - lo]);
  }
  return out;
}

if (typeof module !== 'undefined') module.exports = { measure };
