'use strict';
const $ = (id) => document.getElementById(id);
const list = $('list'), trips = $('trips'), drop = $('drop'), summary = $('summary'), allBtn = $('all');
const TRIP_GAP_US = 10e6; // clips less than 10 s apart belong to the same trip
const MP4_TYPE = { description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } };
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
  const label = isDark() ? 'Switch to light mode' : 'Switch to dark mode';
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

// --- Settings panel ---
$('settingsBtn').onclick = () => {
  const open = $('settingsPanel').hidden;
  $('settingsPanel').hidden = !open;
  $('settingsBtn').setAttribute('aria-expanded', String(open));
};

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
  dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium', ...opt });
  tripFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', ...opt });
  timeFmt = new Intl.DateTimeFormat(undefined, { timeStyle: 'short', ...opt });
  hour12 = new Intl.DateTimeFormat(undefined, { hour: 'numeric', ...opt }).resolvedOptions().hour12;
}
applyClock();

function fmtDur(sec) {
  const t = Math.round(sec), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

// --- File names ---
const baseName = (file) => file.name.replace(/\.[^.]+$/, '');
const endUs = (info) => info.startUs + info.durationSec * 1e6;
function stamp(us) { // "2026-01-01 14-15-16" or "2026-01-01 02-15-16 PM" (no ':' — not allowed on Windows)
  const d = new Date(us / 1000), p = (n) => String(n).padStart(2, '0');
  let h = d.getHours(), suffix = '';
  if (hour12) { suffix = h < 12 ? ' AM' : ' PM'; h = h % 12 || 12; }
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(h)}-${p(d.getMinutes())}-${p(d.getSeconds())}${suffix}`;
}
function clipName(item) {
  return (settings.names === 'date' && item.info.startUs ? stamp(item.info.startUs) : baseName(item.file)) + '.mp4';
}
function tripName(group) {
  if (settings.names !== 'date') return baseName(group[0].file).replace(/_\d+$/, '') + '_trip.mp4';
  return spanName(group[0].info.startUs, endUs(group[group.length - 1].info));
}
function spanName(fromUs, toUs) { // "2026-01-01 14-15-16 to 14-29-38.mp4"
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
  const actions = [['preview', 'Preview', ICON.play, preview], ['download', 'Download', ICON.download, download]];
  if (canSaveAs) actions.push(['saveas', 'Save as…', ICON.folder, saveAs]);
  const box = li.querySelector('.actions');
  box.replaceChildren();
  for (const [act, text, icon, fn] of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.dataset.act = act;
    btn.innerHTML = icon + '<span></span>';
    btn.lastChild.textContent = text;
    btn.onclick = () => fn(files, getName(), li, act);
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

function refresh() {
  const done = items.filter((i) => i.state === 'ok').length;
  const failed = items.filter((i) => i.state === 'err').length;
  const busy = items.length - done - failed;
  const parts = [`${done} ready`];
  if (failed) parts.push(`${failed} failed`);
  if (busy) parts.push(`${busy} checking`);
  summary.textContent = `${items.length} clip${items.length === 1 ? '' : 's'}: ${parts.join(', ')}`;
  $('filesBox').hidden = !items.length;
  allBtn.disabled = $('saveAll').disabled = busy > 0 || done === 0;
  if (!busy) renderTrips();
}

function rerender() {
  for (const item of items) if (item.state === 'ok') showClip(item);
  if (items.every((i) => i.state !== 'wait')) renderTrips();
}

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
  for (const g of groups.filter((x) => x.length > 1)) {
    const first = g[0].info.startUs, last = endUs(g[g.length - 1].info);
    const li = row();
    setRow(li, {
      state: 'ok',
      title: `${tripFmt.format(first / 1000)} – ${timeFmt.format(last / 1000)}`,
      sub: `${g.length} clips`,
      len: fmtDur((last - first) / 1e6),
    });
    const bar = document.createElement('div');
    bar.className = 'timeline';
    bar.setAttribute('aria-hidden', 'true');
    for (const it of g) {
      const seg = document.createElement('span');
      seg.style.flexGrow = it.info.durationSec;
      bar.appendChild(seg);
    }
    li.querySelector('.info').appendChild(bar);
    addButtons(li, g.map((i) => i.file), () => tripName(g));
    trips.appendChild(li);
  }
  $('tripsBox').hidden = !trips.children.length;
}

function add(files) {
  const videos = [...files].filter((f) => /\.(h264|264)$/i.test(f.name));
  if (!videos.length) {
    alert('No .h264 files found. Choose the video files themselves (not a folder), from the dashcam folder on the USB stick.');
    return;
  }
  videos.sort((a, b) => a.name.localeCompare(b.name)).forEach((file) => {
    if (items.some((i) => i.file.name === file.name && i.file.size === file.size)) return;
    const item = { file, li: row(), state: 'wait' };
    setRow(item.li, { state: 'wait', title: file.name, sub: 'Waiting' });
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'btn btn-icon btn-quiet';
    rm.innerHTML = ICON.trash;
    rm.title = 'Remove';
    rm.setAttribute('aria-label', 'Remove ' + file.name);
    rm.onclick = () => remove([item]);
    item.li.querySelector('.rm').appendChild(rm);
    items.push(item);
    queue = queue.then(() => check(item));
  });
  sortList();
  refresh();
}

// Recording time in µs: from the video once checked, before that from the car's file name
// ("2026-01-01_141516Z+0100_..." is local time plus its UTC offset). Unknown: last.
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
  setRow(item.li, { state: 'busy', title: item.file.name, sub: 'Checking…' });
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
    setRow(item.li, { state: 'err', title: item.file.name, sub: 'Can’t convert: ' + e.message });
  }
  refresh();
}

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
const mp4 = (clips) => new Blob(LeapDashcam.mux(clips).blobParts, { type: 'video/mp4' });
const toBlob = async (files) => mp4(await readClips(files));

// Disables the row's buttons and shows "Preparing…" on the one that was used.
async function withBusy(li, act, fn) {
  const btns = li.querySelectorAll('.btn[data-act]');
  const btn = li.querySelector(`.btn[data-act="${act}"]`);
  const html = btn.innerHTML;
  btns.forEach((b) => { b.disabled = true; });
  btn.innerHTML = ICON.spinSmall + '<span>Preparing…</span>';
  btn.setAttribute('aria-busy', 'true');
  try {
    await fn();
  } catch (e) {
    if (e.name !== 'AbortError') alert('Error: ' + e.message); // AbortError: user closed the save dialog
  } finally {
    btns.forEach((b) => { b.disabled = false; });
    btn.innerHTML = html;
    btn.removeAttribute('aria-busy');
  }
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const writeTo = async (handle, blob) => blob.stream().pipeTo(await handle.createWritable());

function download(files, name, li, act) {
  return withBusy(li, act, async () => downloadBlob(await toBlob(files), name));
}

function saveAs(files, name, li, act) {
  return withBusy(li, act, async () => {
    // The dialog must open first, while the click still counts as user input.
    const target = await showSaveFilePicker({ suggestedName: name, types: [MP4_TYPE] });
    await writeTo(target, await toBlob(files));
  });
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
    if (e.name !== 'AbortError') alert('Error: ' + e.message);
  }
};

// dir = null: regular downloads; otherwise write every clip into that folder.
async function saveAll(dir) {
  allBtn.disabled = $('saveAll').disabled = true;
  for (const item of items.filter((i) => i.state === 'ok')) {
    if (!items.includes(item)) continue; // removed meanwhile
    await withBusy(item.li, 'download', async () => {
      const blob = await toBlob([item.file]);
      if (dir) {
        await writeTo(await dir.getFileHandle(await freeName(dir, clipName(item)), { create: true }), blob);
      } else {
        downloadBlob(blob, clipName(item));
        await new Promise((r) => setTimeout(r, 500)); // browsers drop downloads fired too quickly in a row
      }
    });
  }
  refresh();
}

// --- Preview: one shared player with a close button, shown under the clicked row ---
const previewBox = document.createElement('li');
previewBox.className = 'preview';
previewBox.innerHTML = `<div class="pbar"><span class="ptitle"></span><button type="button" class="btn">${ICON.close}<span>Close preview</span></button></div>`;
const player = document.createElement('video');
player.controls = true;
player.playsInline = true;
previewBox.appendChild(player);
previewBox.querySelector('.btn').onclick = closePreview;
let previewSeq = 0;

// --- Trim: cut the previewed clip or trip, without re-encoding ---
const trimBar = document.createElement('div');
trimBar.className = 'trim';
trimBar.innerHTML = '<span class="trange">Trim <b></b> – <b></b></span><div class="tbtns"></div>'
  + '<p class="thint">Play or scrub to a moment and click <b>Set start</b> or <b>Set end</b>. The cut begins at the nearest keyframe, up to a second earlier.</p>';
previewBox.appendChild(trimBar);
let cur = null; // { clips, name, from, to } of the video in the player
const [fromEl, toEl] = trimBar.querySelectorAll('.trange b');
function paintTrim() { fromEl.textContent = fmtDur(cur.from); toEl.textContent = fmtDur(cur.to); }
function setTrim(which) {
  const t = player.currentTime;
  if (which === 'from' ? t >= cur.to : t <= cur.from) { alert('The end must be after the start.'); return; }
  cur[which] = t;
  paintTrim();
}
function trimmed() {
  const out = LeapDashcam.mux(LeapDashcam.trim(cur.clips, cur.from, cur.to));
  const { startUs } = out.info;
  const name = settings.names === 'date' && startUs ? spanName(startUs, endUs(out.info)) : cur.name.replace(/\.mp4$/, '_trim.mp4');
  return { blob: new Blob(out.blobParts, { type: 'video/mp4' }), name };
}
const trimActions = [
  ['tstart', 'Set start', '', () => setTrim('from')],
  ['tend', 'Set end', '', () => setTrim('to')],
  ['tdl', 'Download trimmed', ICON.download, () => withBusy(previewBox, 'tdl', async () => { const t = trimmed(); downloadBlob(t.blob, t.name); })],
];
if (canSaveAs) {
  trimActions.push(['tsave', 'Save trimmed as…', ICON.folder, () => withBusy(previewBox, 'tsave', async () => {
    const t = trimmed(); // built before the dialog opens, so the click still counts as user input
    await writeTo(await showSaveFilePicker({ suggestedName: t.name, types: [MP4_TYPE] }), t.blob);
  })]);
}
for (const [act, text, icon, fn] of trimActions) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn';
  btn.dataset.act = act;
  btn.innerHTML = icon + '<span></span>';
  btn.lastChild.textContent = text;
  btn.onclick = fn;
  trimBar.querySelector('.tbtns').appendChild(btn);
}

function closePreview() {
  previewSeq++; // also cancels a preview that is still being prepared
  player.pause();
  if (player.src) URL.revokeObjectURL(player.src);
  player.removeAttribute('src');
  player.load(); // releases the video
  previewBox.remove();
  cur = null;
}
function preview(files, name, li, act) {
  const seq = ++previewSeq;
  return withBusy(li, act, async () => {
    const clips = await readClips(files);
    const out = LeapDashcam.mux(clips);
    const url = URL.createObjectURL(new Blob(out.blobParts, { type: 'video/mp4' }));
    // A later click won the race: drop this result so the last-clicked video is the one shown.
    if (seq !== previewSeq) { URL.revokeObjectURL(url); return; }
    if (player.src) URL.revokeObjectURL(player.src);
    player.src = url;
    cur = { clips, name, from: 0, to: out.info.durationSec };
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
