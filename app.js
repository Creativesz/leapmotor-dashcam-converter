'use strict';
const $ = (id) => document.getElementById(id);
const list = $('list'), trips = $('trips'), drop = $('drop'), summary = $('summary'), allBtn = $('all');
const TRIP_GAP_US = 10e6; // clips less than 10 s apart belong to the same trip
const MP4_TYPE = { description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } };
const items = [];
let queue = Promise.resolve();

// --- Settings (remembered in this browser) ---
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

// Dates are shown in the device's own language format (e.g. US: Dec 3, 2026); file names always
// use year-month-day so they sort correctly.
let dateFmt, timeFmt, hour12;
function applyClock() {
  const opt = settings.clock === 'auto' ? {} : { hour12: settings.clock === '12' };
  dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium', ...opt });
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
function stamp(us) { // "2026-12-03 14-15-16" or "2026-12-03 02-15-16 PM" (no ':' — not allowed on Windows)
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
  const to = stamp(endUs(group[group.length - 1].info));
  return `${stamp(group[0].info.startUs)} to ${to.slice(to.indexOf(' ') + 1)}.mp4`;
}

// --- Rows ---
function row(name, status) {
  const li = document.createElement('li');
  li.innerHTML = '<span class="name"></span><span class="right"><span class="st"></span></span>';
  li.querySelector('.name').textContent = name;
  li.querySelector('.st').textContent = status;
  return li;
}

// getName is called at click time, so a changed setting applies right away.
function addButtons(li, files, getName) {
  const label = li.querySelector('.name').textContent;
  const actions = [['Preview', preview], ['Download', download]];
  if (canSaveAs) actions.push(['Save as…', saveAs]);
  for (const [text, fn] of actions) {
    const btn = document.createElement('button');
    btn.textContent = text;
    btn.setAttribute('aria-label', `${text} ${label}`);
    btn.onclick = () => fn(files, getName(), li);
    li.querySelector('.right').appendChild(btn);
  }
}

function clipStatus(item) {
  const { info } = item;
  return '✓ ' + (info.startUs ? dateFmt.format(info.startUs / 1000) + ' · ' : '') + fmtDur(info.durationSec);
}

function refresh() {
  const done = items.filter((i) => i.state === 'ok').length;
  const failed = items.filter((i) => i.state === 'err').length;
  const busy = items.length - done - failed;
  summary.textContent = `${items.length} file${items.length === 1 ? '' : 's'} · ${done} ready` +
    (failed ? ` · ${failed} failed` : '') + (busy ? ` · ${busy} checking…` : '');
  $('filesBox').hidden = !items.length;
  allBtn.disabled = $('saveAll').disabled = busy > 0 || done === 0;
  if (!busy) renderTrips();
}

function rerender() {
  for (const item of items) if (item.state === 'ok') item.li.querySelector('.st').textContent = clipStatus(item);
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
    const li = row(`${dateFmt.format(first / 1000)} – ${timeFmt.format(last / 1000)}`,
      `${g.length} clips · ${fmtDur((last - first) / 1e6)}`);
    li.className = 'ok';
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
    const item = { file, li: row(file.name, 'waiting…'), state: 'wait' };
    list.appendChild(item.li);
    items.push(item);
    queue = queue.then(() => check(item));
  });
  refresh();
}

async function check(item) {
  const st = item.li.querySelector('.st');
  st.textContent = 'checking…';
  try {
    item.info = LeapDashcam.convert(new Uint8Array(await item.file.arrayBuffer())).info;
    item.state = 'ok';
    item.li.className = 'ok';
    st.textContent = clipStatus(item);
    addButtons(item.li, [item.file], () => clipName(item));
  } catch (e) {
    st.textContent = 'Error: ' + e.message;
    item.state = 'err';
    item.li.className = 'err';
  }
  refresh();
}

// --- Building and saving ---
async function toBlob(files) {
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
  return new Blob(LeapDashcam.mux(clips).blobParts, { type: 'video/mp4' });
}

async function withBusy(li, fn) {
  const btns = li.querySelectorAll('button'), st = li.querySelector('.st'), text = st.textContent;
  btns.forEach((b) => { b.disabled = true; });
  st.textContent = 'preparing…';
  try {
    await fn();
  } catch (e) {
    if (e.name !== 'AbortError') alert('Error: ' + e.message); // AbortError: user closed the save dialog
  } finally {
    btns.forEach((b) => { b.disabled = false; });
    st.textContent = text;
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

function download(files, name, li) {
  return withBusy(li, async () => downloadBlob(await toBlob(files), name));
}

function saveAs(files, name, li) {
  return withBusy(li, async () => {
    // The dialog must open first, while the click still counts as user input.
    const target = await showSaveFilePicker({ suggestedName: name, types: [MP4_TYPE] });
    await writeTo(target, await toBlob(files));
  });
}

async function freeName(dir, name) { // never overwrite in "Download all": x.mp4 -> x (2).mp4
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
    await withBusy(item.li, async () => {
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

// --- Preview: one shared player with a close button, moved under the clicked row ---
const previewBox = document.createElement('div');
previewBox.className = 'preview';
previewBox.innerHTML = '<div class="pbar"><span class="ptitle"></span><button type="button" class="close">✕ Close preview</button></div>';
const player = document.createElement('video');
player.controls = true;
player.playsInline = true;
previewBox.appendChild(player);
previewBox.querySelector('.close').onclick = closePreview;
let previewSeq = 0;

function closePreview() {
  previewSeq++; // also cancels a preview that is still being prepared
  player.pause();
  if (player.src) URL.revokeObjectURL(player.src);
  player.removeAttribute('src');
  player.load(); // releases the video
  previewBox.remove();
}
function preview(files, name, li) {
  const seq = ++previewSeq;
  return withBusy(li, async () => {
    const url = URL.createObjectURL(await toBlob(files));
    // A later click won the race: drop this result so the last-clicked video is the one shown.
    if (seq !== previewSeq) { URL.revokeObjectURL(url); return; }
    if (player.src) URL.revokeObjectURL(player.src);
    player.src = url;
    previewBox.querySelector('.ptitle').textContent = 'Preview: ' + li.querySelector('.name').textContent;
    li.after(previewBox);
    player.play().catch(() => {}); // autoplay may be blocked; the controls still work
  });
}

$('pick').addEventListener('change', (e) => { add(e.target.files); e.target.value = ''; });
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); });
