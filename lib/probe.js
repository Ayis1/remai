// A model from Hugging Face can come without the pieces it needs to chat or to
// use tools. So it is tried once before jobs may use it: a plain question, and
// one that can only be answered with a tool. What came of it is in probes.json.
const fs = require('fs');
const path = require('path');
const { writeJson } = require('./files');

const mine = name => /^(hf\.co|huggingface\.co)\//i.test(name);
const file = root => path.join(root, 'probes.json');
const all = root => {
  try {
    return JSON.parse(fs.readFileSync(file(root), 'utf8'));
  } catch {
    return {};
  }
};
const keep = (root, name, value) => {
  const now = all(root);
  if (value) now[name] = value;
  else delete now[name];
  writeJson(file(root), now);
};
const LOOK = {
  type: 'function',
  function: {
    name: 'read_note',
    description: 'Read a note of the user by its name.',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }
  }
};

async function answer(ollama, wish) {
  let text = '';
  const calls = [],
    stop = AbortSignal.timeout(+process.env.REMAI_PROBE || 240000);
  for await (const p of ollama.chat(
    await ollama.request({ odds: false, ...wish, think: false, options: { num_predict: 1500, temperature: 0 } }),
    stop
  )) {
    text += p.message?.content || '';
    calls.push(...(p.message?.tool_calls || []));
  }
  return { text: text.replace(/<think>[\s\S]*?<\/think>/g, '').trim(), calls };
}
// Returns { chat, tools, why, at }.
async function probe(ollama, model) {
  const out = { chat: false, tools: false, why: '', at: Date.now() };
  try {
    const plain = await answer(ollama, {
      model,
      messages: [{ role: 'user', content: 'What is the capital of France? Answer with one word.' }]
    });
    if (!/paris/i.test(plain.text) || plain.text.length > 400 || /<\|/.test(plain.text))
      return { ...out, why: plain.text ? 'It did not answer a simple question properly.' : 'It gave no answer.' };
    out.chat = true;
    if (!(await ollama.capabilities(model)).includes('tools')) return { ...out, why: 'It cannot use tools.' };
    const messages = [{ role: 'user', content: 'Read my note called "shopping" and tell me what is on it.' }],
      one = await answer(ollama, { model, messages, tools: [LOOK] }),
      call = one.calls[0]?.function;
    if (call?.name !== 'read_note' || !/shopping/i.test(JSON.stringify(call.arguments)))
      return { ...out, why: 'It did not use a tool when it had to.' };
    const two = await answer(ollama, {
      model,
      tools: [LOOK],
      messages: [
        ...messages,
        { role: 'assistant', content: one.text, tool_calls: one.calls.slice(0, 1) },
        { role: 'tool', tool_name: 'read_note', content: 'apples, soap, 40 candles' }
      ]
    });
    if (!/candle/i.test(two.text)) return { ...out, why: 'It used a tool, but not what the tool said.' };
    return { ...out, tools: true };
  } catch (e) {
    return { ...out, why: e.name === 'TimeoutError' ? 'It was too slow to answer.' : e.message };
  }
}
// Why jobs may not use this model, or ''. Models from ollama.com are not tested.
function barred(root, name) {
  if (!mine(name)) return '';
  const p = all(root)[name];
  return !p
    ? `${name} has not been tested yet. RemAI tests it after the download, or with the button in the list of models.`
    : p.chat
      ? ''
      : `${name} did not pass RemAI's test. ${p.why}`;
}
// Whether it may be given tools.
const handy = (root, name) => !mine(name) || !!all(root)[name]?.tools;
module.exports = { probe, barred, handy, mine, all, keep };
