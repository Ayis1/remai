// Pictures for the models. They are made smaller in the hidden browser, whose
// sandbox opens them, and kept beside the conversations, not inside them.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MOST = 6,
  WORTH = 8000; // pictures in one question, and the characters each is counted as
const KIND = /\.(png|jpe?g|webp|gif|bmp)$/i;
const isPicture = f => KIND.test(f);
// The first bytes say what it really is, whatever the name says.
const real = b =>
  b.length > 12 &&
  (b.subarray(0, 4).toString('latin1') === '\x89PNG' ||
    (b[0] === 0xff && b[1] === 0xd8) ||
    /^GIF8/.test(b.subarray(0, 4).toString('latin1')) ||
    b.subarray(0, 2).toString('latin1') === 'BM' ||
    (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'));

// Files the user shared, checked before anything starts.
function check(shared, list) {
  if (list.length > MOST) throw new Error(`One job looks at ${MOST} pictures at most. Give one job for each, with local_jobs.`);
  return list.map(f => {
    const file = shared.resolve(f),
      size = fs.statSync(file).size;
    if (!isPicture(file)) throw new Error(`${f} is not a picture RemAI can open. These work: png, jpg, webp, gif, bmp.`);
    if (size > 40e6) throw new Error(`${f} is too big.`);
    const head = Buffer.alloc(16),
      fd = fs.openSync(file, 'r');
    try {
      fs.readSync(fd, head);
    } finally {
      fs.closeSync(fd);
    }
    if (!real(head)) throw new Error(`${f} is not really a picture.`);
    return file;
  });
}
// Resolves to [{ path, data }], with data as a JPEG of a size the models can use.
async function open(browser, files, signal) {
  const out = [];
  for (const f of files) {
    const b = fs.readFileSync(f);
    if (!real(b)) throw new Error(`${f} is not really a picture.`);
    const r = await browser.ask({ kind: 'picture', data: b.toString('base64') }, signal);
    out.push({ path: f, data: r.data });
  }
  return out;
}
// Kept once per conversation, under its number, so they go when it goes.
function keep(root, id, list) {
  const dir = path.join(root, 'pictures');
  fs.mkdirSync(dir, { recursive: true });
  return list.map(({ path: from, name, data }) => {
    const b = Buffer.from(data, 'base64'),
      file = `${id}-${crypto.createHash('sha256').update(b).digest('hex').slice(0, 16)}.jpg`,
      at = path.join(dir, file);
    if (!fs.existsSync(at)) fs.writeFileSync(at, b);
    return { name: name || path.basename(from), ...(from ? { path: from } : {}), file };
  });
}
function load(root, file) {
  try {
    return fs.readFileSync(path.join(root, 'pictures', path.basename(file))).toString('base64');
  } catch {
    return null;
  }
}
// What the interface and the record of a request show in place of the bytes.
const plain = messages =>
  messages.map(m => (m.images ? { ...m, images: m.images.map(i => `(a picture, ${Math.round((i.length * 0.75) / 1024)} kB)`) } : m));
module.exports = { isPicture, real, check, open, keep, load, plain, MOST, WORTH };
