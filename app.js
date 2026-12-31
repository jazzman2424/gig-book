{
// PACKED = true in the offline build: pages come from a music file the user loads once.
const PACKED = document.documentElement.dataset.packed === '1';
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('gb.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('gb.' + k, JSON.stringify(v)); } catch {} } };
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/['’‘.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const sortKey = s => norm(s).replace(/^(the|a) (?=.)/, '');

let CHARTS = {}, LIB, TUNES = [], tab = 'T', editing = false, cur = null;

// ---------- pages: saved on this device first, then the chunk files ----------
const DB = new Promise(res => { try { const r = indexedDB.open('gigbook', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => res(r.result); r.onerror = r.onblocked = () => res(null); } catch { res(null); } });
const idb = async (mode, fn) => { const d = await DB; if (!d) return null; return new Promise((res, rej) => { const t = d.transaction('p', mode), q = fn(t.objectStore('p')); t.oncomplete = () => res(q?.result); t.onerror = t.onabort = () => rej(t.error || new Error('Storage is full')); }); };
const getSaved = k => idb('readonly', s => s.get(k)).catch(() => null);
const bytes = b64 => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
const chunkOf = (b, p) => b + '-' + Math.floor((p - 1) / LIB.books[b].per);
const mem = new Map();
const loadChunk = c => {
  if (!mem.has(c)) {
    mem.set(c, fetch('c/' + c + '.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(e => { mem.delete(c); throw e; }));
    if (mem.size > 6) mem.delete(mem.keys().next().value);
  }
  return mem.get(c);
};
const pageBytes = async (b, p) => {
  const k = b + '-' + p, s = await getSaved(k);
  if (s) return s;
  if (PACKED) throw new Error('not loaded');
  const rows = await loadChunk(chunkOf(b, p)), row = rows.find(r => r[0] === k);
  if (!row) throw new Error('missing');
  return bytes(row[1]);
};
const pageURL = async (b, p) => URL.createObjectURL(new Blob([await pageBytes(b, p)], { type: 'image/webp' }));

// ---------- search ----------
const dist = (a, b, max) => { if (Math.abs(a.length - b.length) > max) return 9; let prev = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const row = [i]; for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1])); prev = row; } return prev[b.length]; };
const score = (q, t) => {
  const qs = sortKey(q), k = t.key;
  if (!qs) return 0;
  if (k === qs || t.full === norm(q)) return 100;
  if (norm(q) !== qs && (' ' + t.full + ' ').includes(' ' + norm(q) + ' ')) return 95 - k.length / 100;
  if (k.startsWith(qs)) return 90 - k.length / 100;
  if (k.replace(/ /g, '').startsWith(qs.replace(/ /g, ''))) return 85 - k.length / 100;
  const words = (t.full + ' ' + t.alias).split(' '), qw = qs.split(' ');
  if ((' ' + t.full + ' ' + t.alias).includes(' ' + qs)) return 80 - k.length / 100;
  if (qw.every(w => words.some(x => x.startsWith(w)))) return 70 - k.length / 100;
  if (qs.length > 2 && k.includes(qs)) return 55 - k.length / 100;
  if (qs.length > 3) {
    const lim = w => w.length > 5 ? 2 : w.length > 3 ? 1 : 0;
    let sum = 0;
    for (const w of qw) { const m = lim(w); let best = 9; for (const x of words) best = Math.min(best, x.startsWith(w) ? 0 : dist(w, x, m), x.length > w.length && w.length > 3 ? dist(w, x.slice(0, w.length), m) : 9); if (best > m) { sum = 99; break; } sum += best; }
    if (sum < 9) return 45 - sum * 5 - k.length / 100;
    const d = dist(qs.replace(/ /g, ''), k.replace(/ /g, ''), 2);
    if (d <= 2) return 35 - d;
  }
  return 0;
};
const find = q => {
  const hits = TUNES.map(t => [score(q, t), t]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0] || a[1].key.localeCompare(b[1].key)).slice(0, 40);
  const books = practice().filter(b => norm(LIB.books[b].t + ' ' + LIB.books[b].by + ' ' + folderOf(b)).includes(norm(q)));
  // spelling guesses only show when nothing really matches
  return { tunes: hits.filter(x => x[0] > 50 || !(books.length || hits[0][0] > 50)).map(x => x[1]), books };
};

// ---------- practice folders (saved on this device) ----------
const practice = () => Object.keys(LIB.books).filter(b => LIB.books[b].f);
let folders;
const loadFolders = () => {
  folders = store.get('folders', null) || LIB.folders.map(n => ({ n, b: practice().filter(b => LIB.books[b].f === n) }));
  const have = new Set(folders.flatMap(f => f.b));
  for (const b of practice()) if (!have.has(b)) { const n = LIB.books[b].f; let f = folders.find(x => x.n === n); if (!f) folders.push(f = { n, b: [] }); f.b.push(b); }
};
const folderOf = b => folders.find(f => f.b.includes(b))?.n || '';
const keep = () => { store.set('folders', folders); draw(); };

// ---------- lists ----------
const label = v => 'Book ' + v.b;
// two tunes can share a page: those charts carry s:1 and are matched by title too
const chartId = (t, v) => { const k = v.b + '-' + v.p[0]; return [k, k + 'b', k + 'c'].find(i => CHARTS[i] && (!CHARTS[i].s || sortKey(CHARTS[i].t) === t.key)); };
const row = t => {
  const li = el('li');
  const b = el('button', { className: 't', textContent: t.t }); b.onclick = () => openTune(t, 0); li.append(b);
  if (t.v.some(v => chartId(t, v))) b.append(el('span', { className: 'k', textContent: '12 keys' }));
  t.v.forEach((v, i) => { const c = el('button', { className: 'v', textContent: label(v), ariaLabel: `${t.t}, Real Book ${v.b}` }); c.onclick = () => openTune(t, i); li.append(c); });
  return li;
};
const bookCard = b => {
  const B = LIB.books[b], c = el('span', { className: 'c' }), n = el('button', { className: 'book' }, c, B.t, el('small', { textContent: `${B.by ? B.by + ', ' : ''}${B.n} pages` }));
  n.onclick = () => openBook(b);
  c.style.backgroundImage = `url(${LIB.covers[b]})`;
  if (!editing) return n;
  const s = el('select', { className: 'f', ariaLabel: 'Folder for ' + B.t }, ...folders.map(f => el('option', { textContent: f.n, value: f.n, selected: f.b.includes(b) })));
  s.onchange = () => { for (const f of folders) f.b = f.b.filter(x => x !== b); folders.find(f => f.n === s.value).b.push(b); keep(); };
  return el('div', {}, n, s);
};
const draw = () => {
  const L = $('list'), q = $('q').value.trim();
  $('clear').hidden = !q;
  $('tabT').setAttribute('aria-pressed', tab === 'T'); $('tabP').setAttribute('aria-pressed', tab === 'P');
  const rail = tab === 'T' && !q;
  $('az').hidden = !rail; document.querySelector('main').classList.toggle('wide', !rail);
  $('save').hidden = !!q || !LIB;
  if (q) {
    const r = find(q), kids = [];
    if (r.tunes.length) kids.push(el('ul', { className: 'rows best' }, ...r.tunes.map(row)));
    if (r.books.length) kids.push(el('h2', { textContent: 'Practice' }), el('div', { className: 'books' }, ...r.books.map(bookCard)));
    if (!kids.length) kids.push(el('p', { className: 'state', textContent: `Nothing in your books matches “${q}”. Try fewer letters or one word of the title.` }));
    L.replaceChildren(...kids); return;
  }
  if (tab === 'T') {
    const kids = [], rec = store.get('recent', []).map(k => TUNES.find(t => t.key === k)).filter(Boolean);
    if (rec.length) kids.push(el('h2', { textContent: 'Recent' }), el('ul', { className: 'rows' }, ...rec.map(row)));
    kids.push(el('p', { className: 'state', textContent: `${TUNES.length.toLocaleString()} tunes, A to Z` }));
    let g = null, ul;
    for (const t of TUNES) { if (t.g !== g) { g = t.g; kids.push(el('h2', { textContent: g, id: 'L' + (g === '#' ? '0' : g) }), ul = el('ul', { className: 'rows' })); } ul.append(row(t)); }
    L.replaceChildren(...kids);
  } else {
    const shut = new Set(store.get('shut', []));
    const kids = folders.map(f => {
      const d = el('details', { className: 'fold', open: editing || !shut.has(f.n) }, el('summary', {}, el('span', { textContent: f.n }), el('small', { textContent: f.b.length === 1 ? '1 book' : f.b.length + ' books' })));
      if (editing) {
        const i = el('input', { className: 'f', value: f.n, ariaLabel: 'Folder name' }); i.onchange = () => { const n = i.value.trim(); if (n && !folders.some(x => x.n === n)) f.n = n; keep(); };
        const e = el('div', { className: 'ed' }, i);
        if (!f.b.length) { const x = el('button', { className: 'b', textContent: 'Delete folder' }); x.onclick = () => { folders = folders.filter(y => y !== f); keep(); }; e.append(x); }
        d.append(e);
      } else d.ontoggle = () => { d.open ? shut.delete(f.n) : shut.add(f.n); store.set('shut', [...shut]); };
      d.append(f.b.length ? el('div', { className: 'books' }, ...f.b.map(bookCard)) : el('p', { className: 'state', textContent: 'Empty. Tap Edit folders to move a book here.' }));
      return d;
    });
    const tools = el('div', { className: 'ed' }), t = el('button', { className: 'b' + (editing ? ' go' : ''), textContent: editing ? 'Done' : 'Edit folders' });
    t.onclick = () => { editing = !editing; draw(); };
    if (editing) {
      const i = el('input', { className: 'f', id: 'newf', placeholder: 'New folder name', ariaLabel: 'New folder name' }), a = el('button', { className: 'b', textContent: 'Add folder' });
      const add = () => { const n = i.value.trim(); if (n && !folders.some(f => f.n === n)) { folders.unshift({ n, b: [] }); keep(); } };
      a.onclick = add; i.onkeydown = e => { if (e.key === 'Enter') add(); }; tools.append(i, a);
    }
    tools.append(t); L.replaceChildren(tools, ...kids);
  }
};
const buildRail = () => {
  const has = new Set(TUNES.map(t => t.g));
  $('az').replaceChildren(...['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter(c => has.has(c)).map(c => { const b = el('button', { textContent: c, tabIndex: -1 }); b.dataset.l = c === '#' ? '0' : c; return b; }));
  const go = e => { const l = document.elementFromPoint(e.clientX, e.clientY)?.dataset?.l; if (l) $('L' + l)?.scrollIntoView(); };
  $('az').onpointerdown = e => { e.preventDefault(); go(e); };
  $('az').onpointermove = e => { if (e.buttons) go(e); };
};

// ---------- viewer ----------
let lazy, wake, urls = [], pageNo = 1, sizer;
const awake = async on => { try { if (on) wake = await navigator.wakeLock.request('screen'); else { await wake?.release(); wake = null; } } catch {} };
const show = (list, start) => {
  urls.forEach(URL.revokeObjectURL); urls = []; lazy?.disconnect();
  const P = $('pages');
  lazy = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { lazy.unobserve(e.target); fill(e.target); } }, { root: P, rootMargin: '0px 150% 0px 150%' });
  P.replaceChildren(...list.map(([b, p], i) => { const d = el('div', { className: 'p' }, el('em', { textContent: 'Loading page…' })); d.dataset.b = b; d.dataset.p = p; d.setAttribute('aria-label', 'Page ' + (i + 1)); return d; }));
  $('view').classList.toggle('one', list.length === 1);
  $('foot').hidden = list.length === 1; $('sl').max = list.length;
  P.scrollLeft = 0; pageNo = 1; mark();
  if (start > 1) jump(start, false);
  [...P.children].forEach(d => lazy.observe(d));
};
const fill = async d => {
  try { const u = await pageURL(d.dataset.b, +d.dataset.p); urls.push(u); d.replaceChildren(el('img', { src: u, alt: d.getAttribute('aria-label'), draggable: false })); }
  catch { const r = el('button', { className: 'b', textContent: 'Try again' }); r.onclick = e => { e.stopPropagation(); d.replaceChildren(el('em', { textContent: 'Loading page…' })); fill(d); }; d.replaceChildren(el('em', {}, PACKED ? 'This page is not on this device yet. Load your music file from the tune list. ' : 'This page could not load. Check your connection. ', r)); }
};
const mark = () => { $('sl').value = pageNo; $('pn').textContent = `${pageNo} of ${$('sl').max}`; if (cur?.book) store.set('at.' + cur.book, pageNo); };
const jump = (n, smooth = true) => { n = Math.max(1, Math.min(+$('sl').max, n)); const k = $('pages').children[n - 1]; $('pages').scrollTo({ left: k.offsetLeft - $('pages').offsetLeft, behavior: smooth && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'instant' }); pageNo = n; mark(); };
const step = d => { const two = $('pages').firstChild && $('pages').firstChild.offsetWidth < $('pages').offsetWidth * .7; jump(pageNo + d * (two ? 2 : 1)); };
const open = () => { const v = $('view'); if (v.hidden) { v.hidden = false; document.body.style.overflow = 'hidden'; try { history.pushState({ v: 1 }, ''); } catch {} } v.classList.remove('full'); $('q').blur(); awake(true); };
const shut = () => { $('view').hidden = true; document.body.style.overflow = ''; awake(false); cur = null; urls.forEach(URL.revokeObjectURL); urls = []; $('pages').replaceChildren(); };
const close = () => { shut(); try { if (history.state?.v) history.back(); } catch {} if (tab === 'T' && !$('q').value) { const y = scrollY; draw(); scrollTo(0, y); } };
function openTune(t, i) {
  open(); const v = t.v[i]; cur = { t, i };
  const rec = [t.key, ...store.get('recent', []).filter(k => k !== t.key)].slice(0, 6); store.set('recent', rec);
  $('ttl').firstChild.textContent = t.t; $('ttl').lastChild.textContent = `Real Book ${v.b} in B♭, p. ${v.n}`;
  $('vers').hidden = t.v.length < 2;
  $('vers').replaceChildren(...t.v.map((x, j) => { const b = el('button', { textContent: `Real Book ${x.b}, p. ${x.n}` }); b.setAttribute('aria-pressed', j === i); b.onclick = () => openTune(t, j); return b; }));
  const c = chartNow(), k = store.get('keys', {})[chartKey()]; sheet = c && k ? { n: k[0], oct: k[1] } : null;
  $('keys').hidden = !sheet; $('tr').setAttribute('aria-pressed', !!sheet); keyBar(); drawSheet();
}
function openBook(b) {
  open(); cur = { book: b }; const B = LIB.books[b];
  $('ttl').firstChild.textContent = B.t; $('ttl').lastChild.textContent = B.by || folderOf(b); $('vers').hidden = $('keys').hidden = $('tr').hidden = true; sheet = null; $('view').classList.remove('sheeton');
  show(Array.from({ length: B.n }, (_, i) => [b, i + 1]), store.get('at.' + b, 1));
}
$('pages').addEventListener('scroll', () => { clearTimeout(sizer); sizer = setTimeout(() => { const P = $('pages'), w = P.firstChild?.offsetWidth; if (w) { pageNo = Math.min(+$('sl').max, Math.round(P.scrollLeft / w) + 1); mark(); } }, 90); });
$('pages').onclick = e => { if (e.target.closest('button')) return; const x = e.clientX / innerWidth; if (x < .22 && pageNo > 1) step(-1); else if (x > .78 && pageNo < +$('sl').max) step(1); else $('view').classList.toggle('full'); };
$('prev').onclick = () => step(-1); $('next').onclick = () => step(1); $('sl').oninput = () => jump(+$('sl').value, false);
$('back').onclick = close;
$('again').onclick = () => { close(); tab = 'T'; $('q').value = ''; draw(); scrollTo(0, 0); $('q').focus(); };
const toggle = (id, cls) => { const on = store.get(cls, false); $('view').classList.toggle(cls, on); $(id).setAttribute('aria-pressed', on); $(id).onclick = () => { const n = pageNo, v = $('view').classList.toggle(cls); store.set(cls, v); $(id).setAttribute('aria-pressed', v); if (cls === 'width') jump(n, false); }; };
toggle('fit', 'width'); toggle('night', 'night');
addEventListener('popstate', () => { if (!$('view').hidden) shut(); });
addEventListener('resize', () => { if (!$('view').hidden) jump(pageNo, false); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('view').hidden) awake(true); });
addEventListener('keydown', e => { if ($('view').hidden) return; if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); step(1); } else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); step(-1); } else if (e.key === 'Escape') close(); });

// ---------- transpose: charts stored as notes, redrawn in any key ----------
let engraver, sheet = null;
const loadEngraver = () => engraver ||= new Promise((res, rej) => { const s = el('script', { src: 'abcjs.js' }); s.onload = () => res(window.ABCJS); s.onerror = () => { engraver = null; s.remove(); rej(new Error('engraver')); }; document.head.append(s); });
const chartKey = () => cur?.t && chartId(cur.t, cur.t.v[cur.i]) || '';
const chartNow = () => CHARTS[chartKey()];
const setKey = (n, oct = 0) => {
  const was = store.get('keys', {}); if (n === null) delete was[chartKey()]; else was[chartKey()] = [n, oct]; store.set('keys', was);
  sheet = n === null ? null : { n, oct }; keyBar(); drawSheet();
};
const keyBar = () => {
  const c = chartNow(), K = $('keys'); $('tr').hidden = !c; if (!c) { K.hidden = true; return; }
  const home = Chart.home(c), at = K.scrollLeft;
  const b = (t, on, fn, aria, cls = '') => { const x = el('button', { textContent: t, className: cls }); if (on !== null) x.setAttribute('aria-pressed', on); if (aria) x.setAttribute('aria-label', aria); x.onclick = fn; return x; };
  const oct = sheet?.oct || 0;
  const move = [el('i'), b('8va ↓', null, () => setKey(sheet.n, Math.max(-1, oct - 1)), 'Down an octave'), b('8va ↑', null, () => setKey(sheet.n, Math.min(1, oct + 1)), 'Up an octave')];
  if (sheet) { move[1].disabled = oct < 0; move[2].disabled = oct > 0; }
  K.replaceChildren(b('Original page', !sheet, () => setKey(null)), b('Concert', !!sheet && sheet.n === (home + 10) % 12, () => setKey((home + 10) % 12)), b('E♭ horns', !!sheet && sheet.n === (home + 7) % 12, () => setKey((home + 7) % 12)), el('i'),
    ...Array.from({ length: 12 }, (_, i) => (home + i) % 12).map(n => b(Chart.label(c, n), sheet?.n === n, () => setKey(n, 0), 'Key of ' + Chart.label(c, n) + (n === home ? ', as printed' : ''), n === home ? 'in0' : '')), ...(sheet ? move : []));
  K.scrollLeft = at;
};
const how = (c, n) => { const d = (n - Chart.home(c) + 12) % 12; return d === 0 ? 'the printed B♭ key' : d === 10 ? 'concert key' : d === 7 ? 'key for E♭ horns' : ''; };
// after a key change the engraver repeats its cancelling naturals at the start of the next line: keep them only at the change itself
const tidyKeys = t => { for (const l of t.lines) for (const s of l.staff || []) if (s.key?.accidentals) s.key.accidentals = s.key.accidentals.filter(a => a.acc !== 'natural'); return t; };
const drawSheet = async () => {
  const c = chartNow(), v = $('view'); v.classList.toggle('sheeton', !!sheet);
  const r = cur.t.v[cur.i];
  if (!sheet) { $('ttl').lastChild.textContent = `Real Book ${r.b} in B♭, p. ${r.n}`; show(r.p.map(p => [r.b, p]), 1); return; }
  const want = sheet; let A; try { A = await loadEngraver(); } catch { A = null; } if (want !== sheet || v.hidden) return;
  lazy?.disconnect(); urls.forEach(URL.revokeObjectURL); urls = [];
  const name = Chart.label(c, want.n), as = how(c, want.n), ink = el('div', { className: 'ink' });
  $('ttl').lastChild.textContent = `In ${name}${as ? ', ' + as : ''}`;
  const S = el('div', { className: 'sheet' }, el('h3', { textContent: c.t }), el('p', { textContent: [name + (as ? ` (${as})` : ''), c.feel].filter(Boolean).join(' · ') }));
  // the player's own sign-off, kept on this device; it lapses if the chart's music later changes
  const ok = store.get('checked', {}), id = chartKey(), music = c.lines.join('\n');
  if (ok[id] !== music) {
    const w = el('div', { className: 'warn' }, 'Not checked by you yet. Compare with the original page before a gig. '), b = el('button', { className: 'b', textContent: 'Mark as checked' });
    b.onclick = e => { e.stopPropagation(); store.set('checked', { ...store.get('checked', {}), [id]: music }); w.remove(); }; w.append(b); S.append(w);
  }
  S.append(ink); if (c.note) S.append(el('p', { textContent: 'Note: ' + (want.n === Chart.home(c) ? c.note : c.note + ' Chord names in this note are in the printed key.') }));
  $('pages').replaceChildren(el('div', { className: 'p' }, S)); $('pages').scrollLeft = 0; $('foot').hidden = true; v.classList.add('one');
  if (!A) { ink.textContent = 'The music could not be drawn. Close the app and open it again while online.'; return; }
  const w = Math.min(1000, $('pages').clientWidth - 24), phone = w < 560;
  A.renderAbc(ink, Chart.toABC(c, want.n, want.oct, phone ? 2 : 0), { staffwidth: phone ? 400 : 760, paddingtop: 0, paddingbottom: 0, paddingleft: 4, paddingright: 4, responsive: 'resize', add_classes: true, jazzchords: false, afterParsing: tidyKeys, format: { gchordfont: 'Arial 15 bold', annotationfont: 'Arial 14 bold', stretchlast: 1, staffsep: 30, sysstaffsep: 20, measurefont: 'Arial 10' } });
  // words over the last bar can run past the right edge: slide them back in
  const W = ink.querySelector('svg')?.viewBox.baseVal.width; if (W) for (const t of ink.querySelectorAll('text')) { const b = t.getBBox(), over = b.x + b.width + 4 - W; if (over > 0) t.setAttribute('transform', `translate(${-over})`); }
};
$('tr').onclick = () => { const o = $('keys').hidden; $('keys').hidden = !o; $('tr').setAttribute('aria-pressed', o); };

// ---------- keep the music on this device ----------
const allPages = (real) => Object.entries(LIB.books).filter(([, B]) => !real || !B.f).flatMap(([b, B]) => Array.from({ length: B.n }, (_, i) => b + '-' + (i + 1)));
const savedKeys = async () => new Set(await idb('readonly', s => s.getAllKeys()).catch(() => []) || []);
// true only once the app's own files are really stored for opening offline
const appSaved = async () => {
  if (!PACKED || !('serviceWorker' in navigator)) return false;
  try {
    await navigator.serviceWorker.register('sw.js');
    return await Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise(r => setTimeout(() => r(false), 8000))]);
  } catch { try { return !!(await navigator.serviceWorker.getRegistration())?.active; } catch { return false; } }
};
const saveUI = async note => {
  if (!LIB) return loadUI(note);
  const have = await savedKeys(), real = allPages(true), all = allPages(false), R = real.filter(k => have.has(k)).length, A = all.filter(k => have.has(k)).length;
  $('pr').hidden = true; $('sb').replaceChildren();
  const btn = (t, fn, go) => { const b = el('button', { className: 'b' + (go ? ' go' : ''), textContent: t }); b.onclick = fn; $('sb').append(b); };
  if (PACKED) {
    const offline = await appSaved();
    $('sh').textContent = 'Your music is on this device';
    $('sp').textContent = note || `${A.toLocaleString()} of ${all.length.toLocaleString()} pages are stored here. ${offline ? 'The app is ready to open with no internet.' : 'The app itself is not saved for offline use yet. Stay online, close it and open it again.'}`;
    const f = el('input', { type: 'file', hidden: true, id: 'pack' }); f.onchange = () => f.files[0] && importPack(f.files[0]); $('sb').append(f);
    btn('Load a newer music file', () => f.click());
  } else {
    $('sh').textContent = A === all.length ? 'Everything is saved on this device' : 'Save charts on this device';
    $('sp').textContent = note || (A === all.length ? 'Charts open instantly and keep working if the signal drops while the app is open. Opening the app still needs internet.' : `Charts then open instantly and keep working if the signal drops while the app is open. ${R === real.length ? 'The Real Books are saved.' : R ? 'Saving stopped part way and will pick up where it left off.' : 'Use Wi-Fi.'}`);
    if (R < real.length) btn(`Save Real Books (${LIB.mb.real} MB)`, () => saveAll(true), true);
    if (A < all.length) btn(`Save everything (${LIB.mb.all} MB)`, () => saveAll(false), R === real.length);
  }
};
// offline build, before any music is on the device
const loadUI = note => {
  $('save').hidden = false; $('pr').hidden = true; $('list').replaceChildren(); $('az').hidden = true;
  document.querySelector('.find').hidden = document.querySelector('.tabs').hidden = true;
  $('sh').textContent = 'Load your music';
  $('sp').textContent = note || 'Choose the file GigBook.gigbook from Files. It is copied into this app on this device only. After that, everything works with no internet.';
  const f = el('input', { type: 'file', hidden: true, id: 'pack' }), b = el('button', { className: 'b go', textContent: 'Choose music file' });
  f.onchange = () => f.files[0] && importPack(f.files[0]); b.onclick = () => f.click(); $('sb').replaceChildren(f, b);
};
const put = pairs => idb('readwrite', s => { let q; for (const [k, v] of pairs) q = s.put(v, k); return q; });
const saveAll = async real => {
  try { await navigator.storage?.persist?.(); } catch {}
  const have = await savedKeys(), todo = [...new Set(allPages(real).filter(k => !have.has(k)).map(k => { const i = k.lastIndexOf('-'); return chunkOf(k.slice(0, i), +k.slice(i + 1)); }))];
  $('sb').replaceChildren(); $('pr').hidden = false; $('pr').value = 0; let n = 0;
  try {
    if (!await DB) throw new Error('This browser does not allow saving here');
    for (const c of todo) { const rows = await (await fetch('c/' + c + '.json')).json(); await put(rows.map(r => [r[0], bytes(r[1])])); $('pr').value = ++n / todo.length; $('sp').textContent = `Saving, ${Math.round(100 * n / todo.length)}% done. Keep this page open.`; }
    saveUI();
  } catch (e) { saveUI(`Saving stopped at ${Math.round(100 * n / todo.length)}%: ${e.message}. Tap to continue.`); }
};
const importPack = async file => {
  $('sb').replaceChildren(); $('pr').hidden = false; $('pr').value = 0;
  try {
    try { await navigator.storage?.persist?.(); } catch {}
    const head = new DataView(await file.slice(0, 12).arrayBuffer());
    if (file.size < 12 || head.getUint32(0) !== 0x47494742) throw new Error('that is not a Gig Book music file');
    const len = head.getUint32(8), idx = JSON.parse(await file.slice(12, 12 + len).text()); let at = 12 + len;
    for (let i = 0; i < idx.length; i += 20) {
      const part = idx.slice(i, i + 20), size = part.reduce((s, x) => s + x[1], 0), buf = await file.slice(at, at + size).arrayBuffer(); let o = 0;
      if (buf.byteLength !== size) throw new Error('the file is incomplete');
      await put(part.map(([k, n]) => [k, new Uint8Array(buf.slice(o, o += n))])); at += size;
      $('pr').value = (i + part.length) / idx.length; $('sp').textContent = `Loading, ${Math.round(100 * $('pr').value)}% done. Keep the app open.`;
    }
    location.reload();
  } catch (e) { saveUI('Loading stopped: ' + e.message + '. Try again.'); }
};

// ---------- start ----------
$('q').oninput = () => { draw(); scrollTo(0, 0); };
$('q').onkeydown = e => { if (e.key === 'Enter' && $('q').value.trim()) { const r = find($('q').value.trim()); if (r.tunes[0]) openTune(r.tunes[0], 0); else if (r.books[0]) openBook(r.books[0]); } };
$('clear').onclick = () => { $('q').value = ''; draw(); $('q').focus(); };
$('tabT').onclick = () => { tab = 'T'; $('q').value = ''; draw(); scrollTo(0, 0); };
$('tabP').onclick = () => { tab = 'P'; $('q').value = ''; draw(); scrollTo(0, 0); };
const start = async old => {
  if (PACKED) {
    const saved = await getSaved('library');
    if (!saved) return loadUI();
    LIB = JSON.parse(new TextDecoder().decode(saved));
    try { CHARTS = JSON.parse(new TextDecoder().decode(await getSaved('charts') || new Uint8Array([123, 125]))); } catch {}
  } else try { fetch('charts.json').then(r => r.ok ? r.json() : {}).then(c => { CHARTS = c; draw(); }).catch(() => {}); LIB = await (await fetch('library.json')).json(); } catch { $('list').replaceChildren(el('p', { className: 'state', textContent: 'Your tune list could not load. Check your connection and reopen the app.' })); return; }
  const by = new Map();
  for (const [t, b, p, n, alias] of LIB.tunes) { const key = sortKey(t); let x = by.get(key); if (!x) by.set(key, x = { t, key, full: norm(t), alias: norm(alias || ''), g: /^[a-z]/.test(key) ? key[0].toUpperCase() : '#', v: [] }); if (!x.alias && alias) x.alias = norm(alias); x.v.push({ b: String(b), p, n }); }
  TUNES = [...by.values()].sort((a, b) => a.key < b.key ? -1 : 1);
  loadFolders(); buildRail();
  if (old?.q) $('q').value = old.q; if (old?.tab) tab = old.tab;
  draw(); saveUI();
};
window.claude?.hot?.snapshot?.(() => ({ q: $('q').value, tab }));
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
if (PACKED) appSaved();
}
