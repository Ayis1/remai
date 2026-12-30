// Ready-made jobs: work that comes back often, with instructions that were
// written once and well. Claude names one, or the user types it in Claude Code.
//   wish(a, ctx) turns what Claude passed into an ordinary job
const need = (v, why) => {
  if (!v?.length) throw new Error(why);
  return v;
};
const READY = {
  commit_message: {
    title: 'Commit message',
    about: 'for what is staged, or else for all that is not committed',
    wish: a => ({
      kind: 'code',
      git: a.git || 'staged or uncommitted',
      task: 'Write the commit message for this change. The first line says what the change does for whoever uses or reads the code, in at most 72 characters, without a full stop. If one line cannot say it, add an empty line and then a few short lines with the reasons and anything surprising. Say only what the change shows. Do not list files. Answer with the message and nothing else.'
    })
  },
  review: {
    title: 'Review',
    about: 'of a git change or of files, where every finding quotes its line and survives a second look',
    wish: a => ({
      kind: 'audit',
      proof: true,
      ...(a.files?.length && !a.git ? {} : { git: a.git || 'uncommitted' }),
      task: `Look for mistakes${a.files?.length && !a.git ? ' in this code' : ' this change brings in'}: wrong conditions, cases that are not handled, wrong order, values that can be missing, broken callers, lost data, races, and holes in security.`
    })
  },
  changelog: {
    title: 'Changelog',
    about: 'from the commits between two points, such as v1.0..HEAD',
    wish: a => ({
      kind: 'general',
      git: need(a.git, 'A changelog needs git: two commits, tags or branches with .. between them, such as v1.0..HEAD.'),
      story: true,
      task: 'Write a changelog from these commits, for the people who use the program. Group it under New, Changed and Fixed, and leave out a group with nothing in it. One short line each, in plain words, about what they notice. Join commits that belong together, and leave out what users do not notice, such as tests and tidying. Do not make anything up. Answer in Markdown, with the list only.'
    })
  },
  log_summary: {
    title: 'Log summary',
    about: 'of log files: what went wrong first, what followed from it, and what repeats',
    wish: a => ({
      kind: 'general',
      files: need(a.files, 'A log summary needs files.'),
      task: 'Summarise this log for somebody who has to find out what went wrong. Start with the first real error, quoted exactly, with its time. Then say what followed from it. Then list what repeats, with how often. Leave out what is normal. If nothing went wrong, say that. At most 25 lines.'
    })
  },
  tests: {
    title: 'Tests',
    about: 'for files, written into test_file',
    wish: (a, there) => ({
      kind: 'code',
      change: true,
      change_tests: true,
      look_at: need(a.files, 'Tests need files: the code to test.'),
      ...(there(need(a.test_file, 'Tests need test_file: where they go.')) ? { files: [a.test_file] } : { new_files: [a.test_file] }),
      check: a.check,
      task: `Write tests for the code you may only read, into ${a.test_file}. Use the test tools the project uses already, and the style of the tests that are there. Test what the code promises: the normal case, the edges, and what has to fail. Each test has one clear reason and a real assertion about a result. Do not test private details, and do not repeat the code in the test.`
    })
  },
  comments: {
    title: 'Comments',
    about: 'added to files, only where the code does not say it itself',
    wish: a => ({
      kind: 'code',
      change: true,
      check: a.check,
      files: need(a.files, 'Comments need files.'),
      task: 'Add short comments where the reason cannot be seen from the code: why it is done this way, units, limits, and what surprises. Follow the way this file writes comments. Do not say what a line already says, do not touch the code, and keep the comments that are there. A few good ones are better than many.'
    })
  }
};
// The job for one of them. there(file): whether it exists.
function ready(a, there) {
  const r = READY[a.what];
  if (!r) throw new Error(`There is no ready-made job called ${a.what}. There are: ${Object.keys(READY).join(', ')}.`);
  const { what, note, test_file, ...rest } = a,
    wish = r.wish(a, there);
  return { ...rest, ...wish, title: a.title || r.title, task: wish.task + (note?.trim() ? `\n\nAlso: ${note.trim()}` : '') };
}
module.exports = { READY, ready };
