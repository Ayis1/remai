// Patterns for files, such as *.cpp or Source/**/Skill*.h
const slash = p =>
  String(p)
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\.?\/+/, '');
const body = p => p.replace(/[.+^${}()|[\]]/g, '\\$&').replace(/\*\*\/?|\*|\?/g, m => (m[1] ? '.*' : m === '*' ? '[^/]*' : '[^/]'));

// Fits the end of a path.
function fits(pattern) {
  const re = new RegExp('(^|/)' + body(slash(pattern)) + '$', 'i');
  return file => re.test(file.replaceAll('\\', '/'));
}
// Fits a path inside a folder, and everything in a folder that fits. As in .gitignore, a pattern
// with a slash counts from the top of the folder, and one without a slash fits anywhere.
function under(pattern) {
  const p = slash(pattern).replace(/\/+(\*\*)?$/, '');
  if (!p) throw new Error('A pattern is empty, or stands for the whole project.');
  const re = new RegExp((p.includes('/') ? '^' : '(^|/)') + body(p) + '(/|$)', 'i');
  return rel => re.test(slash(rel));
}
module.exports = { fits, under, slash };
