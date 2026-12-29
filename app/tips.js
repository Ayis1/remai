// Tooltips in the look of the app. Everything keeps its plain title attribute.
// While the pointer or the keyboard is on it, the title is taken away so that
// Windows does not show its own, and it is put back afterwards.
(() => {
  const tip = document.getElementById('tip'), WAIT = 450, NEXT = 400;
  let on = null, words = '', timer, shownAt = 0, hidAt = 0;
  // A shortcut at the end, such as (Ctrl B), is drawn as keys.
  const draw = text => {
    const m = /^([\s\S]*?)\s*\(((?:Ctrl|Shift|Alt)[^)]*)\)$/.exec(text);
    tip.replaceChildren(el('span', '', m ? m[1] : text), ...m ? [/^(Ctrl|Shift|Alt)( (Ctrl|Shift|Alt))* \S+$/.test(m[2]) ? keys(m[2]) : el('small', '', m[2])] : []);
  };
  const place = () => {
    const r = on.getBoundingClientRect(); tip.style.left = tip.style.top = '0px'; const w = tip.offsetWidth, h = tip.offsetHeight, above = r.top - h - 8;
    // Under the thing, or above it when it sits low, so that it does not cover what comes next.
    const up = above > 8 && (r.bottom + h + 16 > innerHeight || r.top > innerHeight * 0.62);
    tip.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`; tip.style.top = `${up ? above : Math.min(r.bottom + 8, innerHeight - h - 8)}px`;
    tip.classList.toggle('up', up);
  };
  const show = () => { if (!on?.isConnected || !words.trim() || on.getAttribute('aria-haspopup') && on.getAttribute('aria-expanded') === 'true') return; draw(words); if (!tip.matches(':popover-open')) tip.showPopover(); place(); shownAt = Date.now(); };
  const watch = new MutationObserver(() => { const t = on?.getAttribute('title'); if (!t) return; words = t; on.removeAttribute('title'); if (tip.matches(':popover-open')) show(); });
  const leave = () => {
    clearTimeout(timer); watch.disconnect();
    if (on && !on.hasAttribute('title') && words) on.setAttribute('title', words);
    if (tip.matches(':popover-open')) { tip.hidePopover(); hidAt = Date.now(); }
    on = null; words = '';
  };
  const enter = (node, wait) => {
    if (node === on) return; leave(); if (!node) return;
    on = node; words = node.getAttribute('title') || ''; node.removeAttribute('title'); watch.observe(node, { attributeFilter: ['title'] });
    timer = setTimeout(show, node.matches('.explain') || Date.now() - hidAt < NEXT ? 60 : wait); // from one to the next it goes quickly
  };
  document.addEventListener('pointerover', e => { if (e.pointerType !== 'touch') enter(e.target.closest?.('[title]') || (on?.contains(e.target) ? on : null), WAIT); });
  document.addEventListener('pointerout', e => { if (!e.relatedTarget) leave(); });
  document.addEventListener('focusin', e => { if (e.target.matches?.(':focus-visible') && !e.target.matches('input, textarea, select')) enter(e.target.closest('[title]'), WAIT); });
  for (const what of ['pointerdown', 'keydown', 'wheel', 'focusout']) document.addEventListener(what, leave, { capture: true, passive: true });
  addEventListener('blur', leave); addEventListener('scroll', () => { if (Date.now() - shownAt > 50) leave(); }, true);
})();
