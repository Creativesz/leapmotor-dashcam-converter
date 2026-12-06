'use strict';
// Tiny translation helper. Each language is a file in lang/ that calls LeapI18n.add(code, name, strings).
// English (lang/en.js) is the base: a missing key in another language falls back to it.
const LeapI18n = (() => {
  const packs = {};
  let code = 'en', pref = 'auto';
  const listeners = [];

  const add = (c, name, dict) => { packs[c] = { name, dict }; };
  const detect = () => {
    for (const l of (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'])) {
      const lc = String(l).toLowerCase();
      if (packs[lc]) return lc;
      if (packs[lc.split('-')[0]]) return lc.split('-')[0];
    }
    return 'en';
  };

  // {name} placeholders; a value that is an object is a set of plural forms chosen by vars.n.
  function t(key, vars = {}) {
    let v = packs[code].dict[key];
    if (v === undefined) v = packs.en.dict[key];
    if (v === undefined) return key;
    if (typeof v === 'object') v = v[new Intl.PluralRules(code).select(vars.n)] ?? v.other;
    return v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  }

  // Text with {b}bold{/b} and {a}link{/a} (the link goes to the element's data-href), built without innerHTML.
  function rich(el, str) {
    el.replaceChildren();
    const re = /\{(b|a)\}(.*?)\{\/\1\}/g;
    let last = 0, m;
    while ((m = re.exec(str))) {
      if (m.index > last) el.append(str.slice(last, m.index));
      const n = document.createElement(m[1]);
      n.textContent = m[2];
      if (m[1] === 'a' && el.dataset.href) { n.href = el.dataset.href; n.rel = 'noopener'; }
      el.append(n);
      last = re.lastIndex;
    }
    if (last < str.length) el.append(str.slice(last));
  }

  // Fills every [data-i18n] (text; data-rich allows {b}/{a}) and [data-i18n-attr="attr:key;attr:key"] under root.
  function apply(root = document) {
    for (const el of root.querySelectorAll('[data-i18n]')) {
      const s = t(el.dataset.i18n);
      if (el.hasAttribute('data-rich')) rich(el, s); else el.textContent = s;
    }
    for (const el of root.querySelectorAll('[data-i18n-attr]')) {
      for (const pair of el.dataset.i18nAttr.split(';')) { const [attr, key] = pair.split(':'); el.setAttribute(attr, t(key)); }
    }
  }

  function set(p) {
    pref = p === 'auto' || packs[p] ? p : 'auto';
    code = pref === 'auto' ? detect() : pref;
    try { localStorage.setItem('lang', pref); } catch (e) { /* private mode */ }
    document.documentElement.lang = code;
    document.title = t('meta.title');
    apply(document);
    listeners.forEach((fn) => fn());
  }

  function init() {
    let saved = 'auto';
    try { saved = localStorage.getItem('lang') || 'auto'; } catch (e) { /* private mode */ }
    pref = saved === 'auto' || packs[saved] ? saved : 'auto';
    code = pref === 'auto' ? detect() : pref;
    document.documentElement.lang = code;
    document.title = t('meta.title');
    apply(document);
  }

  return {
    add, t, rich, apply, set, init,
    onChange: (fn) => listeners.push(fn),
    pref: () => pref,
    code: () => code,
    locale: () => (pref === 'auto' ? undefined : code), // dates follow the device unless a language is chosen
    list: () => Object.entries(packs).map(([c, p]) => [c, p.name]),
  };
})();
