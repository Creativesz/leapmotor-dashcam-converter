'use strict';
const $ = (id) => document.getElementById(id);
const t = LeapI18n.t;
LeapI18n.init(); // picks the saved or device language and translates the page
const list = $('list'), trips = $('trips'), drop = $('drop'), summary = $('summary'), allBtn = $('all');
const TRIP_GAP_US = 10e6; // clips less than 10 s apart belong to the same trip
const mp4Type = () => ({ description: t('mp4.type'), accept: { 'video/mp4': ['.mp4'] } });
const items = [];
let queue = Promise.resolve();

// Inline icons (static markup only; never mixed with file data).
const svg = (d, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  play: svg('<path d="M7 5v14l11-7z"/>'),
  download: svg('<path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M5 19h14"/>'),
  folder: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  trash: svg('<path d="M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>'),
  check: svg('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>', 20),
  error: svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v5m0 3v.01"/>', 20),
  wait: svg('<circle cx="12" cy="12" r="9" stroke-dasharray="3 4"/>', 20),
  spin: '<svg class="spin" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9"/></svg>',
  spinSmall: '<svg class="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9"/></svg>',
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', 18),
  moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>', 18),
};

// --- Light / dark toggle (choice remembered; default follows the device) ---
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (document.documentElement.dataset.theme || (darkQuery.matches ? 'dark' : 'light')) === 'dark';
function paintThemeBtn() {
  const label = t(isDark() ? 'theme.toLight' : 'theme.toDark');
  $('themeBtn').innerHTML = isDark() ? ICON.sun : ICON.moon;
  $('themeBtn').setAttribute('aria-label', label);
  $('themeBtn').title = label;
}
$('themeBtn').onclick = () => {
  const next = isDark() ? 'light' : 'dark', root = document.documentElement;
  root.classList.add('switching'); // switch colours in one go, without hover transitions fading through grey
  root.dataset.theme = next;
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('switching')));
  try { localStorage.setItem('theme', next); } catch (e) { /* private mode */ }
  paintThemeBtn();
};
darkQuery.addEventListener('change', paintThemeBtn);
paintThemeBtn();

// --- Settings (file names, time format) ---
const canSaveAs = 'showSaveFilePicker' in window; // Chrome/Edge on desktop
$('saveAll').hidden = !canSaveAs;
const settings = { names: 'original', clock: 'auto' };
try {
  const stored = JSON.parse(localStorage.getItem('settings') || '{}');
  for (const key of Object.keys(settings)) if (typeof stored[key] === 'string') settings[key] = stored[key];
} catch (e) { /* private mode or bad data */ }
for (const key of Object.keys(settings)) {
  const el = $('set-' + key);
  el.value = settings[key];
  if (!el.value) el.selectedIndex = 0; // unknown stored value
  settings[key] = el.value;
  el.addEventListener('change', () => {
    settings[key] = el.value;
    try { localStorage.setItem('settings', JSON.stringify(settings)); } catch (e) { /* private mode */ }
    applyClock();
    rerender();
  });
}

// Dates are shown in the device's own language format (e.g. US: Jan 1, 2026); file names always
// use year-month-day so they sort correctly.
let dateFmt, tripFmt, timeFmt, hour12;
function applyClock() {
  const opt = settings.clock === 'auto' ? {} : { hour12: settings.clock === '12' };
  const loc = LeapI18n.locale(); // device format, unless a language was chosen
  dateFmt = new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeStyle: 'medium', ...opt });
  tripFmt = new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeStyle: 'short', ...opt });
  timeFmt = new Intl.DateTimeFormat(loc, { timeStyle: 'short', ...opt });
  hour12 = new Intl.DateTimeFormat(loc, { hour: 'numeric', ...opt }).resolvedOptions().hour12;
}
applyClock();

// --- Output mode (Lossless / Edit) and its options, remembered like the settings ---
const CAMS = ['front', 'rear', 'left', 'right'];
const opts = { mode: 'lossless', cam: 'all', cams: [...CAMS], separate: false, hide: { speed: false, date: false, vin: false } };
try {
  const s = JSON.parse(localStorage.getItem('edit') || '{}');
  if (['lossless', 'edit'].includes(s.mode)) opts.mode = s.mode;
  if (Array.isArray(s.cams) && s.cams.some((x) => CAMS.includes(x))) opts.cams = CAMS.filter((x) => s.cams.includes(x));
  opts.separate = s.separate === true;
  if (s.hide) for (const k of Object.keys(opts.hide)) opts.hide[k] = s.hide[k] === true;
} catch (e) { /* private mode or bad data */ }
const modeRadios = [...document.querySelectorAll('input[name="mode"]')];
const camBoxes = [...$('opt-cams').querySelectorAll('input')];
const camRadios = [...$('opt-cam').querySelectorAll('input')];
function paintOpts() {
  for (const r of modeRadios) r.checked = r.value === opts.mode;
  $('losslessOpts').hidden = opts.mode !== 'lossless';
  for (const el of document.querySelectorAll('.edit-only')) el.hidden = opts.mode !== 'edit';
  for (const r of camRadios) r.checked = r.value === opts.cam;
  $('camNote').hidden = opts.cam === 'all';
  for (const b of camBoxes) b.checked = opts.cams.includes(b.value);
  $('opt-separate').checked = opts.separate;
  for (const k of Object.keys(opts.hide)) $('opt-' + k).checked = opts.hide[k];
  paintApply();
}
function saveOpts() {
  try { localStorage.setItem('edit', JSON.stringify(opts)); } catch (e) { /* private mode */ }
  paintOpts();
  paintMasks();
}
// A changed mode or camera changes the previewed video itself, so the preview closes.
for (const r of modeRadios) r.addEventListener('change', () => { opts.mode = r.value; closePreview(); saveOpts(); });
for (const r of camRadios) r.addEventListener('change', () => { opts.cam = r.value; closePreview(); saveOpts(); });
// Edit options are a draft until Apply: the checkboxes show the draft, saving uses the applied options.
const hideKeys = Object.keys(opts.hide);
const draft = () => ({
  cams: CAMS.filter((x) => camBoxes.find((y) => y.value === x).checked),
  separate: $('opt-separate').checked,
  hide: Object.fromEntries(hideKeys.map((k) => [k, $('opt-' + k).checked])),
});
function paintApply() {
  const dirty = JSON.stringify(draft()) !== JSON.stringify({ cams: opts.cams, separate: opts.separate, hide: opts.hide });
  $('applyBtn').disabled = !dirty;
  $('applyState').className = dirty ? 'todo' : 'ok';
  $('applyState').textContent = t(dirty ? 'apply.todo' : 'apply.ok');
}
for (const b of camBoxes) b.addEventListener('change', () => { if (!camBoxes.some((y) => y.checked)) b.checked = true; paintApply(); }); // at least one camera
for (const id of ['opt-separate', ...hideKeys.map((k) => 'opt-' + k)]) $(id).addEventListener('change', paintApply);
$('applyBtn').addEventListener('click', () => { Object.assign(opts, draft()); saveOpts(); });
paintOpts();
LeapEncoder.supported().then((ok) => {
  if (ok) return;
  $('modeEdit').disabled = true;
  $('editUnsupported').hidden = false;
  if (opts.mode === 'edit') { opts.mode = 'lossless'; paintOpts(); } // not saved: the choice stays for a browser that can
});

function fmtDur(sec) {
  const total = Math.round(sec), h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

// --- File names ---
const baseName = (file) => file.name.replace(/\.[^.]+$/, '');
const endUs = (info) => info.startUs + info.durationSec * 1e6;
function stamp(us) { // "2026-01-01 12-00-00" or "2026-01-01 12-00-00 PM" (no ':' — not allowed on Windows)
  const d = new Date(us / 1000), p = (n) => String(n).padStart(2, '0');
  let h = d.getHours(), suffix = '';
  if (hour12) { suffix = h < 12 ? ' AM' : ' PM'; h = h % 12 || 12; }
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(h)}-${p(d.getMinutes())}-${p(d.getSeconds())}${suffix}`;
}
// Edit with Hide date: no date anywhere, so names are just numbered.
const anon = () => opts.mode === 'edit' && opts.hide.date;
const withSuffix = (name, suffix) => name.replace(/\.mp4$/, suffix + '.mp4');
function clipName(item) {
  if (anon()) return `video ${items.filter((i) => i.state === 'ok').indexOf(item) + 1}.mp4`;
  return (settings.names === 'date' && item.info.startUs ? stamp(item.info.startUs) : baseName(item.file)) + '.mp4';
}
function tripName(group, n) {
  if (anon()) return `trip ${n}.mp4`;
  if (settings.names !== 'date') return baseName(group[0].file).replace(/_\d+$/, '') + '_trip.mp4';
  return spanName(group[0].info.startUs, endUs(group[group.length - 1].info));
}
function spanName(fromUs, toUs) { // "2026-01-01 12-00-00 to 12-15-00.mp4"
  const to = stamp(toUs);
  return `${stamp(fromUs)} to ${to.slice(to.indexOf(' ') + 1)}.mp4`;
}

// --- Rows: state icon | title + subline | length | actions | remove (empty for trips, keeps columns aligned) ---
function row() {
  const li = document.createElement('li');
  li.className = 'row';
  li.innerHTML = '<span class="state"></span><div class="info"><span class="title"></span><span class="sub"></span></div><span class="len"></span><div class="actions"></div><div class="rm"></div>';
  return li;
}
function setRow(li, { state, title, sub, len = '' }) {
  li.className = 'row ' + state;
  li.querySelector('.state').innerHTML = { ok: ICON.check, err: ICON.error, wait: ICON.wait, busy: ICON.spin }[state];
  li.querySelector('.title').textContent = title;
  li.querySelector('.sub').textContent = sub;
  li.querySelector('.len').textContent = len;
}

// getName is called at click time, so a changed setting applies right away.
function addButtons(li, files, getName) {
  const actions = [['preview', 'btn.preview', ICON.play, preview], ['download', 'btn.download', ICON.download, download]];
  if (canSaveAs) actions.push(['saveas', 'btn.saveAs', ICON.folder, saveAs]);
  const box = li.querySelector('.actions');
  box.replaceChildren();
  for (const [act, key, icon, fn] of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.dataset.act = act;
    btn.innerHTML = icon + '<span></span>';
    btn.lastChild.dataset.i18n = key;
    btn.lastChild.textContent = t(key);
    btn.onclick = () => fn(files, getName(), li, act, getName);
    box.appendChild(btn);
  }
  labelButtons(li);
}
function labelButtons(li) {
  const title = li.querySelector('.title').textContent;
  for (const b of li.querySelectorAll('.actions .btn')) b.setAttribute('aria-label', `${b.lastChild.textContent} ${title}`);
}

function showClip(item) {
  const { info, file } = item;
  setRow(item.li, {
    state: 'ok',
    title: info.startUs ? dateFmt.format(info.startUs / 1000) : file.name,
    sub: file.name,
    len: fmtDur(info.durationSec),
  });
  labelButtons(item.li);
}

function paintSummary() {
  const done = items.filter((i) => i.state === 'ok').length;
  const failed = items.filter((i) => i.state === 'err').length;
  const busy = items.length - done - failed;
  const parts = [t('clips.ready', { n: done })];
  if (failed) parts.push(t('clips.failed', { n: failed }));
  if (busy) parts.push(t('clips.checking', { n: busy }));
  summary.textContent = t('clips.summary', { count: t('clips.count', { n: items.length }), parts: parts.join(t('list.sep')) });
}

function refresh() {
  const done = items.filter((i) => i.state === 'ok').length;
  const failed = items.filter((i) => i.state === 'err').length;
  const busy = items.length - done - failed;
  paintSummary();
  $('filesBox').hidden = !items.length;
  allBtn.disabled = $('saveAll').disabled = busy > 0 || done === 0;
  if (!busy) renderTrips();
}

function rerender() {
  for (const item of items) if (item.state === 'ok') showClip(item);
  if (items.every((i) => i.state !== 'wait')) renderTrips();
}

const tripText = (tr) => ({ title: `${tripFmt.format(tr.first / 1000)} – ${timeFmt.format(tr.last / 1000)}`, sub: t('clips.count', { n: tr.count }) });

function renderTrips() {
  const timed = items.filter((i) => i.state === 'ok' && i.info.startUs).sort((a, b) => a.info.startUs - b.info.startUs);
  const groups = [];
  let prevEnd = -Infinity;
  for (const it of timed) {
    if (it.info.startUs - prevEnd > TRIP_GAP_US) groups.push([]);
    groups[groups.length - 1].push(it);
    prevEnd = endUs(it.info);
  }
  if (previewBox.closest('#trips')) closePreview();
  trips.replaceChildren();
  for (const [n, g] of groups.filter((x) => x.length > 1).entries()) {
    const first = g[0].info.startUs, last = endUs(g[g.length - 1].info);
    const li = row();
    li.trip = { first, last, count: g.length };
    li.dataset.kind = 'trip';
    setRow(li, { state: 'ok', ...tripText(li.trip), len: fmtDur((last - first) / 1e6) });
    const bar = document.createElement('div');
    bar.className = 'timeline';
    bar.setAttribute('aria-hidden', 'true');
    for (const it of g) {
      const seg = document.createElement('span');
      seg.style.flexGrow = it.info.durationSec;
      bar.appendChild(seg);
    }
    li.querySelector('.info').appendChild(bar);
    addButtons(li, g.map((i) => i.file), () => tripName(g, n + 1));
    trips.appendChild(li);
  }
  $('tripsBox').hidden = !trips.children.length;
}

function paintRemove(item) {
  item.rm.title = t('btn.remove');
  item.rm.setAttribute('aria-label', t('btn.removeFile', { name: item.file.name }));
}

function add(files) {
  const videos = [...files].filter((f) => /\.(h264|264)$/i.test(f.name));
  if (!videos.length) {
    alert(t('alert.noFiles'));
    return;
  }
  videos.sort((a, b) => a.name.localeCompare(b.name)).forEach((file) => {
    if (items.some((i) => i.file.name === file.name && i.file.size === file.size)) return;
    const item = { file, li: row(), state: 'wait' };
    setRow(item.li, { state: 'wait', title: file.name, sub: t('row.waiting') });
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'btn btn-icon btn-quiet';
    rm.innerHTML = ICON.trash;
    item.rm = rm;
    paintRemove(item);
    rm.onclick = () => remove([item]);
    item.li.querySelector('.rm').appendChild(rm);
    items.push(item);
    queue = queue.then(() => check(item));
  });
  sortList();
  refresh();
}

// Recording time in µs: from the video once checked, before that from the car's file name
// ("2026-01-01_120000Z+0100_..." is local time plus its UTC offset). Unknown: last.
function timeKey(item) {
  if (item.info && item.info.startUs) return item.info.startUs;
  const m = item.file.name.match(/^(\d{4})-(\d\d)-(\d\d)_(\d\d)(\d\d)(\d\d)Z([+-])(\d\d)(\d\d)/);
  if (!m) return Infinity;
  const [, y, mo, d, h, mi, s, sign, oh, om] = m.map(Number);
  const offsetMs = (m[7] === '-' ? -1 : 1) * (oh * 60 + om) * 60000;
  return (Date.UTC(y, mo - 1, d, h, mi, s) - offsetMs) * 1000;
}
function sortList() {
  items.sort((a, b) => timeKey(a) - timeKey(b) || a.file.name.localeCompare(b.file.name));
  const shown = [...list.children].filter((c) => c !== previewBox);
  if (items.every((it, i) => shown[i] === it.li)) return; // moving rows would pause a playing preview
  const owner = previewBox.parentNode === list ? previewBox.previousElementSibling : null;
  list.append(...items.map((i) => i.li));
  if (owner) owner.after(previewBox);
}

function remove(gone) {
  for (const item of gone) {
    if (previewBox.previousElementSibling === item.li) closePreview();
    item.li.remove();
    items.splice(items.indexOf(item), 1);
  }
  refresh();
}
$('removeAll').onclick = () => remove([...items]);

async function check(item) {
  if (!items.includes(item)) return; // removed while waiting
  item.checking = true;
  setRow(item.li, { state: 'busy', title: item.file.name, sub: t('row.checking') });
  try {
    const info = LeapDashcam.convert(new Uint8Array(await item.file.arrayBuffer())).info;
    if (!items.includes(item)) return; // removed while checking
    item.info = info;
    item.state = 'ok';
    sortList();
    addButtons(item.li, [item.file], () => clipName(item));
    showClip(item);
  } catch (e) {
    item.state = 'err';
    item.err = e.message;
    setRow(item.li, { state: 'err', title: item.file.name, sub: t('row.cantConvert', { msg: tErr(item.err) }) });
  }
  refresh();
}

// Messages the converter and encoder throw, in the chosen language (unknown ones stay as they are).
const ERR_KEYS = {
  'Bad SPS': 'err.header', 'Unsupported or damaged video header': 'err.header', 'Crop area does not fit this video': 'err.header',
  'No H.264 video found in this file': 'err.noVideo',
  'These clips have different video settings and cannot be merged': 'err.settings',
  'Video too long (over 13 hours)': 'err.tooLong',
  'This browser can’t encode H.264 video': 'err.noEncode',
  'No frames to encode': 'err.noFrames',
};
const tErr = (msg) => (ERR_KEYS[msg] ? t(ERR_KEYS[msg]) : msg);

// --- Building and saving ---
// Parsed clips keep only frame positions; the video data sits in Blobs or the original files.
async function readClips(files) {
  const clips = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const clip = LeapDashcam.parse(bytes);
    if (LeapDashcam.pack(bytes, clip)) {
      clip.region = new Blob([bytes]); // one piece per file: fast
    } else {
      // Unusual stream layout: reference the file piece by piece instead (slower, but works).
      for (const au of clip.aus) au.nals = au.nals.map((n) => file.slice(n.byteOffset, n.byteOffset + n.length));
    }
    clips.push(clip);
  }
  return clips;
}
// Lossless with one camera: frames stay in the file (sliced on demand); only the cropped SPS is new.
async function readCropped(files, cam) {
  const clips = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const clip = LeapDashcam.crop(LeapDashcam.parse(bytes), cam);
    for (const au of clip.aus) au.nals = au.nals.map((n) => (n.buffer === bytes.buffer ? file.slice(n.byteOffset, n.byteOffset + n.length) : n));
    clips.push(clip);
  }
  return clips;
}

let encodeQueue = Promise.resolve(); // one re-encode at a time: each already uses the whole video chip

// The videos one click makes, with the options as they are now: [{ blob, suffix, info }].
// More than one only for "Save each camera as a separate file".
async function build(files, range, onProgress, signal, o = opts) {
  const cut = (clips) => (range ? LeapDashcam.trim(clips, range.from, range.to) : clips);
  if (o.mode !== 'edit') {
    const clips = o.cam === 'all' ? await readClips(files) : await readCropped(files, o.cam);
    const out = LeapDashcam.mux(cut(clips));
    return [{ blob: new Blob(out.blobParts, { type: 'video/mp4' }), suffix: o.cam === 'all' ? '' : ' ' + o.cam, info: out.info }];
  }
  const job = { cams: [...o.cams], separate: o.separate, hide: { ...o.hide } };
  // Wait for the running encode, but let Cancel end the wait at once. The next job still waits
  // for the running one: release only fires after prev.
  const prev = encodeQueue;
  let release;
  encodeQueue = new Promise((r) => { release = r; });
  const cancelled = new Promise((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('Cancelled', 'AbortError')), { once: true }));
  cancelled.catch(() => {});
  try {
    await Promise.race([prev, cancelled]);
    // shortcut: whole files sit in memory while encoding (~0.5 GB for a 15-minute trip); read frames from the files instead if long trips run out of memory.
    const clips = [];
    for (const file of files) clips.push(LeapDashcam.parse(new Uint8Array(await file.arrayBuffer())));
    const outs = await LeapEncoder.encode(cut(clips), job, onProgress, signal);
    return outs.map((x) => ({ blob: new Blob(x.blobParts, { type: 'video/mp4' }), suffix: x.suffix, info: x.info }));
  } finally {
    prev.then(release);
  }
}
const manyFiles = (o) => o.mode === 'edit' && o.separate && o.cams.length > 1;
// Suffix of the single file a click makes (needed for the save dialog, before building).
const suffixNow = (o) => (o.mode === 'edit' ? (o.separate ? ' ' + o.cams[0] : '') : (o.cam === 'all' ? '' : ' ' + o.cam));

// Disables the row's buttons and shows "Preparing…" on the one that was used. A cancellable job
// (re-encoding) keeps that button enabled as "Cancel 42%". Returns true if the user cancelled.
async function withBusy(li, act, fn, cancellable = false) {
  const btns = li.querySelectorAll('.btn[data-act]');
  const btn = li.querySelector(`.btn[data-act="${act}"]`);
  const html = btn.innerHTML, click = btn.onclick, ctrl = new AbortController();
  btns.forEach((b) => { b.disabled = true; });
  btn.innerHTML = ICON.spinSmall + '<span></span>';
  btn.lastChild.textContent = t('busy.preparing');
  btn.setAttribute('aria-busy', 'true');
  if (cancellable) {
    btn.disabled = false;
    btn.lastChild.textContent = t('busy.cancel');
    btn.onclick = () => ctrl.abort();
  }
  const progress = (f) => { btn.lastChild.textContent = t('busy.cancelPct', { pct: Math.floor(f * 100) }); };
  try {
    await fn(progress, ctrl.signal);
  } catch (e) {
    if (e.name !== 'AbortError') alert(t('alert.error', { msg: tErr(e.message) })); // AbortError: cancelled, or the save dialog was closed
  } finally {
    btns.forEach((b) => { b.disabled = false; });
    btn.innerHTML = html;
    btn.onclick = click;
    btn.removeAttribute('aria-busy');
  }
  return ctrl.signal.aborted;
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const pause = () => new Promise((res) => setTimeout(res, 500)); // browsers drop downloads fired too quickly in a row
async function deliver(results, name) {
  for (const [i, r] of results.entries()) {
    if (i) await pause();
    downloadBlob(r.blob, withSuffix(name, r.suffix));
  }
}

const writeTo = async (handle, blob) => blob.stream().pipeTo(await handle.createWritable());
async function writeAll(dir, results, name) {
  for (const r of results) await writeTo(await dir.getFileHandle(await freeName(dir, withSuffix(name, r.suffix)), { create: true }), r.blob);
}
// The dialog must open first, while the click still counts as user input; several files go to a folder.
// The name was made with the options at click time; the video is built with the same ones.
async function pickAndSave(files, range, name, onProgress, signal) {
  const o = structuredClone(opts);
  if (manyFiles(o)) {
    const dir = await showDirectoryPicker({ mode: 'readwrite' });
    await writeAll(dir, await build(files, range, onProgress, signal, o), name);
    return;
  }
  const target = await showSaveFilePicker({ suggestedName: withSuffix(name, suffixNow(o)), types: [mp4Type()] });
  await writeTo(target, (await build(files, range, onProgress, signal, o))[0].blob);
}

const editing = () => opts.mode === 'edit';
function download(files, name, li, act) {
  return withBusy(li, act, async (p, s) => deliver(await build(files, null, p, s), name), editing());
}
function saveAs(files, name, li, act) {
  return withBusy(li, act, (p, s) => pickAndSave(files, null, name, p, s), editing());
}

async function freeName(dir, name) { // never overwrite in "Save all": x.mp4 -> x (2).mp4
  for (let i = 1; ; i++) {
    const n = i === 1 ? name : name.replace(/\.mp4$/, ` (${i}).mp4`);
    try { await dir.getFileHandle(n); } catch (e) { if (e.name === 'NotFoundError') return n; throw e; }
  }
}

allBtn.onclick = () => saveAll(null);
$('saveAll').onclick = async () => {
  try { await saveAll(await showDirectoryPicker({ mode: 'readwrite' })); } catch (e) {
    if (e.name !== 'AbortError') alert(t('alert.error', { msg: tErr(e.message) }));
  }
};

// dir = null: regular downloads; otherwise write every clip into that folder. Cancelling one stops the rest.
async function saveAll(dir) {
  allBtn.disabled = $('saveAll').disabled = true;
  for (const item of items.filter((i) => i.state === 'ok')) {
    if (!items.includes(item)) continue; // removed meanwhile
    const cancelled = await withBusy(item.li, 'download', async (p, s) => {
      const name = clipName(item); // same options as the build that starts right after
      const results = await build([item.file], null, p, s);
      if (dir) await writeAll(dir, results, name);
      else { await deliver(results, name); await pause(); }
    }, editing());
    if (cancelled) break;
  }
  refresh();
}

// --- Preview: one shared player with a close button, shown under the clicked row ---
const previewBox = document.createElement('li');
previewBox.className = 'preview';
previewBox.innerHTML = `<div class="pbar"><span class="ptitle"></span><button type="button" class="btn">${ICON.close}<span data-i18n="preview.close">Close preview</span></button></div>`;
const player = document.createElement('video');
player.controls = true;
player.playsInline = true;
const pwrap = document.createElement('div'), maskLayer = document.createElement('div');
pwrap.className = 'pwrap';
pwrap.append(player, maskLayer);
previewBox.appendChild(pwrap);
// Edit preview plays the original 4-camera video with black boxes where the saved video will have black.
function paintMasks() {
  maskLayer.replaceChildren();
  if (opts.mode !== 'edit') return;
  const rects = CAMS.filter((x) => !opts.cams.includes(x)).map((x) => { const [qx, qy] = LeapDashcam.QUADRANTS[x]; return { x: qx, y: qy, w: 640, h: 480 }; });
  for (const [k, o] of Object.entries(LeapEncoder.OVERLAYS)) if (opts.hide[k] && opts.cams.includes(o.cam)) rects.push(o);
  for (const r of rects) {
    const d = document.createElement('div');
    d.className = 'mask';
    Object.assign(d.style, { left: r.x / 12.8 + '%', top: r.y / 9.6 + '%', width: r.w / 12.8 + '%', height: r.h / 9.6 + '%' });
    maskLayer.appendChild(d);
  }
}
previewBox.querySelector('.btn').onclick = closePreview;
let previewSeq = 0;

// --- Trim: cut the previewed clip or trip, without re-encoding ---
const trimBar = document.createElement('div');
trimBar.className = 'trim';
trimBar.innerHTML = '<span class="trange"></span><div class="tbtns"></div><p class="thint"></p>';
previewBox.appendChild(trimBar);
let cur = null; // { files, clips, getName, from, to } of the video in the player; the name is asked at click time
const rangeEl = trimBar.querySelector('.trange');
function paintTrim() { LeapI18n.rich(rangeEl, t('trim.range', { from: fmtDur(cur.from), to: fmtDur(cur.to) })); }
// The hint names the two buttons, so it is filled from their labels (also after a language change).
function paintTrimHint() { LeapI18n.rich(trimBar.querySelector('.thint'), t('trim.hint', { start: t('trim.setStart'), end: t('trim.setEnd') })); }
function setTrim(which) {
  const now = player.currentTime; // not "t": that is the translation function
  if (which === 'from' ? now >= cur.to : now <= cur.from) { alert(t('alert.endAfterStart')); return; }
  cur[which] = now;
  paintTrim();
}
function trimName() {
  const name = cur.getName();
  if (anon()) return name.replace(/\.mp4$/, '_trim.mp4');
  const info = LeapDashcam.mux(LeapDashcam.trim(cur.clips, cur.from, cur.to)).info;
  return settings.names === 'date' && info.startUs ? spanName(info.startUs, endUs(info)) : name.replace(/\.mp4$/, '_trim.mp4');
}
const trimActions = [
  ['tstart', 'trim.setStart', '', () => setTrim('from')],
  ['tend', 'trim.setEnd', '', () => setTrim('to')],
  ['tdl', 'trim.download', ICON.download, () => {
    const name = trimName(), range = { from: cur.from, to: cur.to }, files = cur.files;
    return withBusy(previewBox, 'tdl', async (p, s) => deliver(await build(files, range, p, s), name), editing());
  }],
];
if (canSaveAs) {
  trimActions.push(['tsave', 'trim.saveAs', ICON.folder, () => {
    const name = trimName(), range = { from: cur.from, to: cur.to }, files = cur.files;
    return withBusy(previewBox, 'tsave', (p, s) => pickAndSave(files, range, name, p, s), editing());
  }]);
}
for (const [act, key, icon, fn] of trimActions) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn';
  btn.dataset.act = act;
  btn.innerHTML = icon + '<span></span>';
  btn.lastChild.dataset.i18n = key;
  btn.lastChild.textContent = t(key);
  btn.onclick = fn;
  trimBar.querySelector('.tbtns').appendChild(btn);
}

paintTrimHint();

function closePreview() {
  previewSeq++; // also cancels a preview that is still being prepared
  player.pause();
  if (player.src) URL.revokeObjectURL(player.src);
  player.removeAttribute('src');
  player.load(); // releases the video
  previewBox.remove();
  cur = null;
}
function preview(files, name, li, act, getName) {
  const seq = ++previewSeq;
  return withBusy(li, act, async () => {
    const clips = await readClips(files);
    const out = LeapDashcam.mux(clips);
    // Lossless with one camera plays the cropped video; Edit plays all four with black boxes on top.
    const blob = opts.mode === 'lossless' && opts.cam !== 'all' ? (await build(files, null))[0].blob : new Blob(out.blobParts, { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);
    // A later click won the race: drop this result so the last-clicked video is the one shown.
    if (seq !== previewSeq) { URL.revokeObjectURL(url); return; }
    if (player.src) URL.revokeObjectURL(player.src);
    player.src = url;
    cur = { files, clips, getName, from: 0, to: out.info.durationSec };
    paintMasks();
    paintTrim();
    previewBox.querySelector('.ptitle').textContent = li.querySelector('.title').textContent;
    li.after(previewBox);
    player.play().catch(() => {}); // autoplay may be blocked; the controls still work
  });
}

$('pick').addEventListener('change', (e) => { add(e.target.files); e.target.value = ''; });
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); });

// --- Language: dropdown in the header; Automatic follows the device ---
const langSel = $('langSel');
function fillLangSel() {
  langSel.replaceChildren();
  for (const [value, label] of [['auto', t('lang.auto')], ...LeapI18n.list()]) langSel.add(new Option(label, value));
  langSel.value = LeapI18n.pref();
}
fillLangSel();
langSel.addEventListener('change', () => LeapI18n.set(langSel.value));
LeapI18n.onChange(() => {
  LeapI18n.apply(previewBox); // the preview box is not in the page while closed
  fillLangSel();
  paintThemeBtn();
  applyClock();
  paintApply();
  paintSummary();
  paintTrimHint();
  if (cur) paintTrim();
  for (const li of trips.children) setRow(li, { state: 'ok', ...tripText(li.trip), len: li.querySelector('.len').textContent });
  for (const item of items) {
    paintRemove(item);
    if (item.state === 'ok') showClip(item);
    else if (item.state === 'err') setRow(item.li, { state: 'err', title: item.file.name, sub: t('row.cantConvert', { msg: tErr(item.err) }) });
    else setRow(item.li, { state: item.checking ? 'busy' : 'wait', title: item.file.name, sub: t(item.checking ? 'row.checking' : 'row.waiting') });
  }
  for (const li of trips.children) labelButtons(li);
});
