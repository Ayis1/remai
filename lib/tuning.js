// Settings per model: how freely it chooses its words, how much it thinks when
// it thinks, and extra instructions. What the user did not set is left to the
// maker of the model, with one exception for code.
const CONTEXTS = [8192, 16384, 32768, 65536, 131072];

// What the makers advise for answers without thinking, where the model itself only carries the numbers for thinking.
// Qwen: https://huggingface.co/Qwen/Qwen3.8-27B
const usual = (model, kind, think) =>
  !think && /^(code|audit)$/.test(kind || '') ? { temperature: 0.7, ...(/(^|\/)qwen/i.test(model) ? { top_p: 0.8 } : {}) } : {};

function tuning(settings, model, { kind, think } = {}) {
  const own = settings.tuning?.[model] || {};
  return {
    think: think === true && own.think ? own.think : think,
    options: { ...usual(model, kind, think), ...(own.temperature != null ? { temperature: own.temperature } : {}) },
    extra: own.extra || '',
    ...(own.context ? { context: own.context } : {})
  };
}
// Only what makes sense is kept. An empty value goes back to the default.
function clean({ temperature, think, extra, context } = {}) {
  const out = {},
    t = temperature === '' || temperature == null ? null : Number(String(temperature).replace(',', '.'));
  if (t != null) {
    if (!(t >= 0 && t <= 2)) throw new Error('The temperature is a number from 0 to 2.');
    out.temperature = t;
  }
  if (/^[a-z]{2,12}$/.test(think || '')) out.think = think;
  if (CONTEXTS.includes(+context)) out.context = +context;
  if (String(extra || '').trim()) out.extra = String(extra).trim().slice(0, 2000);
  return out;
}
module.exports = { tuning, clean, CONTEXTS };
