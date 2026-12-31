// Transposes one chart and turns it into music the engraver (abcjs) can draw.
// A chart: { t, sig, tonic, minor, open, feel, note, lines: [text] }. sig is the printed key; open means no key signature.
(root => {
const L = 'CDEFGAB', S = [0, 2, 4, 5, 7, 9, 11], MAJ = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'], MIN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const alt = a => a === '#' ? 1 : a === 'b' ? -1 : 0;
const pc = n => (S[L.indexOf(n[0])] + alt(n[1]) + 12) % 12;
// accidentals of a key signature, by letter
const sigOf = (tonic, minor, open) => {
  const o = {}; for (const c of L) o[c] = 0; if (open) return o;
  let f = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, F: -1 }[tonic[0]] + 7 * alt(tonic[1]) - (minor ? 3 : 0);
  for (let i = 0; i < f; i++) o['FCGDAEB'[i % 7]]++;
  for (let i = 0; i < -f; i++) o['BEADGCF'[i % 7]]--;
  return o;
};
const names = c => c.minor ? MIN : MAJ;
const SIMPLE = { 'E#': 'F', 'B#': 'C', 'Cb': 'B', 'Fb': 'E' };
const spell = (letter, a) => { // letter index 0-6, alteration; returns a plain name
  let p = (S[letter] + a + 120) % 12, n = L[letter] + (a > 0 ? '#'.repeat(a) : 'b'.repeat(-a));
  if (Math.abs(a) > 1) n = (a > 0 ? ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] : ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'])[p];
  return SIMPLE[n] || n;
};
const moveRoot = (n, st, se) => { if (!st && !se) return n; const i = L.indexOf(n[0]), j = i + st, l = ((j % 7) + 7) % 7; return spell(l, S[i] + alt(n[1]) + se - (S[l] + 12 * Math.floor(j / 7))); };
const chord = (s, st, se) => {
  const m = /^(\(?)([A-G][#b]?)((?:6\/9|[^/)])*)(?:\/([A-G][#b]?))?(\)?)$/.exec(s); if (!m) throw new Error('chord ' + s);
  return m[1] + moveRoot(m[2], st, se) + m[3] + (m[4] ? '/' + moveRoot(m[4], st, se) : '') + m[5];
};
const pretty = s => s.replace('6/9', '6\u20449').replace(/#/g, '♯').replace(/b/g, '♭');
const TOK = /\s+|"([^"]*)"|\[([12])|\[([A-Z])\]|(\|\]|\|\||\|:|:\||\|)|\((3)(?::2:(\d))?|([_^=]?)([A-Ga-gzx])([,']*)(\d*)(\/\d*)?(-?)|\[K:([A-G][#b]?)(m?)\]|\$([^$]*)\$|(~)|(\{)|(\})|&([_^=]?)([A-Ga-g])([,']*)/y;
// text -> bars of { notes, chords }, every note as an absolute pitch
const parse = c => {
  let sig = sigOf(c.sig, c.minor, c.open); const lines = []; let ties = {}, was = {};
  for (const text of c.lines) {
    const bars = []; let b = null, acc = {}, trip = 0, tn = 3, t = 0, gr = 0; TOK.lastIndex = 0;
    const bar = () => b ||= { pre: '', notes: [], chords: [], end: '' };
    const fresh = () => { b = null; acc = {}; t = 0; };
    while (TOK.lastIndex < text.length) {
      const at = TOK.lastIndex, m = TOK.exec(text); if (!m) throw new Error(`${c.t}: cannot read "${text.slice(at, at + 12)}"`);
      if (m[1] !== undefined) { const x = /^@(\d+)(.*)$/.exec(m[1]); bar().chords.push([x ? +x[1] : t, x ? x[2] : m[1]]); }
      else if (m[2]) bar().volta = m[2]; else if (m[3]) bar().mark = m[3];
      else if (m[4]) { if (b) { b.end = m[4]; b.len = t; bars.push(b); fresh(); } else bar().pre = m[4]; }
      else if (m[5]) trip = tn = m[6] ? +m[6] : 3;
      else if (m[13]) { bar().key = [m[13], m[14] ? 1 : 0]; sig = sigOf(m[13], m[14]); }
      else if (m[15] !== undefined) (bar().text ||= []).push([bar().notes.length, m[15]]);
      else if (m[16]) bar().odd = 1;
      else if (m[20]) { // a second note sounding with the one before it
        const n = b.notes.at(-1), up = m[20].toUpperCase(), i = L.indexOf(up), k = (4 + (m[20] !== up) + (m[21][0] === "'" ? m[21].length : -m[21].length)) * 7 + i, held = was[k] !== undefined;
        const a = m[19] ? acc[k] = { '^': 1, _: -1, '=': 0 }[m[19]] : held && acc[k] === undefined ? was[k] : acc[k] ?? sig[up];
        (n.also ||= []).push({ k, a, held }); if (n.tie) ties[k] = a;
      }
      else if (m[17]) gr = 1; else if (m[18]) gr = 0;
      else if (m[8]) {
        const d = (m[10] ? +m[10] : 1) / (m[11] ? +m[11].slice(1) || 2 : 1), n = { d, tie: !!m[12], trip: trip ? tn + 1 - trip : 0, tn, sp: at > 0 && text[at - 1] === ' ' };
        if (m[8] === 'x') n.blank = 1;
        was = ties;
        if (gr) { n.g = 1; n.d = 0; n.trip = 0; }
        if (m[8] !== 'z' && m[8] !== 'x') {
          const up = m[8].toUpperCase(), i = L.indexOf(up), o = 4 + (m[8] !== up) + (m[9][0] === "'" ? m[9].length : -m[9].length), k = o * 7 + i;
          n.k = k; n.held = ties[k] !== undefined;
          n.a = m[7] ? acc[k] = { '^': 1, _: -1, '=': 0 }[m[7]] : n.held && acc[k] === undefined ? ties[k] : acc[k] ?? sig[up];
          ties = n.tie ? { [k]: n.a } : {};
        } else ties = {};
        if (!gr) { t += trip ? d * 2 / 3 : d; if (trip) trip--; } bar().notes.push(n);
      }
    }
    if (b) throw new Error(c.t + ': line does not end with a bar line');
    lines.push(bars);
  }
  // a tie with nothing to land on (into a repeat sign, say) would be drawn as a long stray curve: keep only ties that meet the same pitch
  const all = lines.flat().flatMap(b => b.notes).filter(n => !n.g);
  all.forEach((n, i) => { if (!n.tie) return; const has = q => [all[i + 1], ...(all[i + 1]?.also || [])].some(z => z && z.k === q.k && z.a === q.a), ps = [n, ...(n.also || [])]; if (!ps.every(has)) { n.loose = 1; if (!ps.some(has)) n.tie = false; } });
  return lines;
};
// a chord change inside a long note splits that note in two tied halves, so the change lands on its beat
const split = lines => lines.map(bars => bars.map(b => {
  const notes = []; let t = 0;
  for (const x of b.notes) {
    if (x.g) { notes.push(x); continue; }
    const len = x.trip ? x.d * 2 / 3 : x.d, cut = x.trip ? [] : b.chords.map(c => c[0]).filter(p => p > t + .01 && p < t + len - .01).sort((p, q) => p - q); let from = t, rest = x;
    for (const p of cut) { notes.push({ ...rest, d: p - from, tie: x.k !== undefined }); rest = { ...rest, also: x.also?.map(q => ({ ...q, held: true })), d: t + len - p, held: x.k !== undefined, tie: x.tie, sp: true }; from = p; }
    notes.push(rest); t += len;
  }
  return { ...b, notes };
}));
// n: target key as an index into the 12 names, oct: whole octaves up or down
const plan = (c, n, oct = 0) => {
  const home = pc(c.tonic), to = n === home ? c.tonic : names(c)[n];
  let st = L.indexOf(to[0]) - L.indexOf(c.tonic[0]), se = S[L.indexOf(to[0])] + alt(to[1]) - S[L.indexOf(c.tonic[0])] - alt(c.tonic[1]);
  while (se > 6) { se -= 12; st -= 7; } while (se < -5) { se += 12; st += 7; }
  // stay on the staff: use the direction that sits best for a horn, never below low B flat (written) when avoidable
  if (n !== home) { const p = parse(c).flat().flatMap(b => b.notes).filter(x => x.k !== undefined).flatMap(x => [x, ...(x.also || [])]).map(x => 12 * Math.floor(x.k / 7) + S[x.k % 7] + x.a); const lo = Math.min(...p), hi = Math.max(...p);
    const cost = s => Math.max(0, 58 - 12 - lo - s) * 4 + Math.max(0, hi + s - (86 - 12)) * 3 + Math.abs(s) * .5;
    const other = se > 0 ? se - 12 : se + 12; if (cost(other) < cost(se)) { st += other > se ? 7 : -7; se = other; } }
  return { to, st: st + 7 * oct, se: se + 12 * oct };
};
const move = (x, st, se) => { // absolute pitch -> transposed pitch, avoiding double accidentals
  let k = x.k + st, a = S[x.k % 7] + 12 * Math.floor(x.k / 7) + x.a + se - S[((k % 7) + 7) % 7] - 12 * Math.floor(k / 7);
  while (a > 1) { const u = S[(k + 1) % 7] - S[k % 7] + (k % 7 === 6 ? 12 : 0); k++; a -= u; } while (a < -1) { const u = S[k % 7] - S[(k + 6) % 7] + (k % 7 === 0 ? 12 : 0); k--; a += u; }
  return { k, a };
};
// C flat, F flat, E sharp and B sharp read badly at sight unless the key itself has them
const plain = ({ k, a }, sig) => { const l = L[k % 7]; if (sig[l] === a) return { k, a }; if (a === -1 && (l === 'C' || l === 'F')) return { k: k - 1, a: 0 }; if (a === 1 && (l === 'E' || l === 'B')) return { k: k + 1, a: 0 }; return { k, a }; };
// in a minor key the note under the tonic is written as a raised seventh (D sharp, not E flat, in E minor)
const lead = (x, to, minor) => { if (!minor || (S[x.k % 7] + x.a - pc(to) + 24) % 12 !== 11) return x; const w = (L.indexOf(to[0]) + 6) % 7, k = x.k + ((w - x.k % 7 + 10) % 7) - 3, a = x.a + S[x.k % 7] + 12 * Math.floor(x.k / 7) - S[w] - 12 * Math.floor(k / 7); return Math.abs(a) < 2 ? { k, a } : x; };
const toABC = (c, n = pc(c.tonic), oct = 0, perLine = 0) => {
  const pl = plan(c, n, oct), { se } = pl, full = c.m ? 8 * c.m.split('/')[0] / c.m.split('/')[1] : 8; let { to, st } = pl, minor = c.minor, sig = sigOf(c.open ? 'C' : to, c.minor, c.open), out = []; let before = {}, heldA = [], src = split(parse(c));
  if (perLine) { const all = src.flat(), l = [[]]; let n = 0; for (const b of all) { if (n >= perLine) { l.push([]); n = 0; } l.at(-1).push(b); if (b.len >= full - .01) n++; } src = l; }
  for (const bars of src) {
    let s = '';
    for (const b of bars) {
      let kc = '';
      if (b.key) { // a key change inside the tune moves by the same distance, spelled the usual way
        const from = b.key[0], pcN = (pc(from) + se + 120) % 12; minor = b.key[1]; to = se % 12 ? (minor ? MIN : MAJ)[pcN] : from; sig = sigOf(to, minor);
        const raw = S[L.indexOf(from[0])] + alt(from[1]) + se; let i = L.indexOf(to[0]) - L.indexOf(from[0]); while (Math.abs(S[L.indexOf(to[0])] + alt(to[1]) + 12 * Math.floor((L.indexOf(from[0]) + i) / 7) - raw) > 1) i += raw > S[L.indexOf(to[0])] + alt(to[1]) + 12 * Math.floor((L.indexOf(from[0]) + i) / 7) ? 7 : -7;
        st = i; kc = `[K:${to + (minor ? 'm' : '')}]`;
      }
      const acc = {}; let mel = '', t = 0, idx = 0;
      for (const x of b.notes) {
        let v = x.blank ? 'x' : 'z', words = ''; for (const [at, w] of b.text || []) if (at === idx) words += w === 'S' ? '!segno!' : w === 'C' ? '!coda!' : `"^${w.replace(/<([A-G][#b]?)>/g, (q, r) => pretty(moveRoot(r, st, se)))}"`; idx++;
        if (x.k !== undefined) { const now0 = [], all = [x, ...(x.also || [])].map(x => {
          const { k, a } = st || se ? lead(plain(move(x, st, se), sig), to, minor) : x, l = L[k % 7], now = acc[k] ?? sig[l], carried = x.held && acc[k] === undefined && heldA.some(h => h.k === k && h.a === a);
          let sign = '';
          if (!carried && (a !== now || (acc[k] === undefined && before[k] !== undefined && before[k] !== a))) { sign = a > 0 ? '^' : a < 0 ? '_' : '='; acc[k] = a; }
          else if (!carried && acc[k] === undefined) acc[k] = a;
          const o = Math.floor(k / 7); now0.push({ k, a }); return sign + (o > 4 ? l.toLowerCase() + "'".repeat(o - 5) : l + ','.repeat(4 - o));
          }); v = all.length > 1 ? `[${all.join('')}]` : all[0]; heldA = x.tie ? now0 : []; } else heldA = [];
        const cd = b.chords.find(c => Math.abs(c[0] - t) < .01 && !(b.notes[idx - 2]?.g));
        const g0 = x.g && !b.notes[idx - 2]?.g ? '{' : '', g1 = x.g && !b.notes[idx]?.g ? '}' : '';
        mel += (x.sp ? ' ' : '') + (cd ? `"${pretty(chord(cd[1], st, se))}"` : '') + words + g0 + (x.trip === 1 ? (x.tn === 3 ? '(3' : `(3:2:${x.tn}`) : '') + v + (x.g ? g1 : x.d === .5 ? '/' : x.d === 1 ? '' : Number.isInteger(x.d) ? x.d : x.d * 4 % 2 ? x.d * 4 + '/4' : x.d * 2 + '/2') + (x.tie ? '-' : ''); t += x.trip ? x.d * 2 / 3 : x.d;
      }
      before = Object.fromEntries(Object.entries(acc).filter(([k, a]) => a !== sig[L[k % 7]]));
      s += kc + (b.pre ? b.pre : '') + (b.volta ? `[${b.volta} yy` : '') + (b.mark ? `[P:${b.mark}]` : '') + mel + ' ' + b.end + ' ';
    }
    out.push(s);
  }
  return `X:1\nM:${c.m || '4/4'}\nL:1/8\nK:${c.open ? 'none' : pl.to + (c.minor ? 'm' : '')}\n${out.join('\n')}\n`;
};
const label = (c, n) => pretty(n === pc(c.tonic) ? c.tonic : names(c)[n]) + (c.minor ? '-' : '');
root.Chart = { parse, split, toABC, plan, label, home: c => pc(c.tonic), chord, move };
})(typeof window === 'undefined' ? globalThis : window);
