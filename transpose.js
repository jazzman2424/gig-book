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
  const m = /^(\(?)([A-G][#b]?)([^/)]*)(?:\/([A-G][#b]?))?(\)?)$/.exec(s); if (!m) throw new Error('chord ' + s);
  return m[1] + moveRoot(m[2], st, se) + m[3] + (m[4] ? '/' + moveRoot(m[4], st, se) : '') + m[5];
};
const pretty = s => s.replace(/#/g, '♯').replace(/b/g, '♭');
const TOK = /\s+|"([^"]*)"|\[([12])|\[([A-Z])\]|(\|\]|\|\||\|:|:\||\|)|(\(3)|([_^=]?)([A-Ga-gz])([,']*)(\d*)(\/?)(-?)/y;
// text -> bars of { notes, chords }, every note as an absolute pitch
const parse = c => {
  const sig = sigOf(c.sig, c.minor, c.open), lines = []; let ties = {};
  for (const text of c.lines) {
    const bars = []; let b = null, acc = {}, trip = 0, t = 0; TOK.lastIndex = 0;
    const bar = () => b ||= { pre: '', notes: [], chords: [], end: '' };
    const fresh = () => { b = null; acc = {}; t = 0; };
    while (TOK.lastIndex < text.length) {
      const at = TOK.lastIndex, m = TOK.exec(text); if (!m) throw new Error(`${c.t}: cannot read "${text.slice(at, at + 12)}"`);
      if (m[1] !== undefined) { const x = /^@(\d+)(.*)$/.exec(m[1]); bar().chords.push([x ? +x[1] : t, x ? x[2] : m[1]]); }
      else if (m[2]) bar().volta = m[2]; else if (m[3]) bar().mark = m[3];
      else if (m[4]) { if (b) { b.end = m[4]; b.len = t; bars.push(b); fresh(); } else bar().pre = m[4]; }
      else if (m[5]) trip = 3;
      else if (m[7]) {
        const d = (m[9] ? +m[9] : 1) / (m[10] ? 2 : 1), n = { d, tie: !!m[11], trip: trip ? 4 - trip : 0, sp: at > 0 && text[at - 1] === ' ' };
        if (m[7] !== 'z') {
          const up = m[7].toUpperCase(), i = L.indexOf(up), o = 4 + (m[7] !== up) + (m[8][0] === "'" ? m[8].length : -m[8].length), k = o * 7 + i;
          n.k = k; n.held = ties[k] !== undefined;
          n.a = m[6] ? acc[k] = { '^': 1, _: -1, '=': 0 }[m[6]] : n.held && acc[k] === undefined ? ties[k] : acc[k] ?? sig[up];
          ties = n.tie ? { [k]: n.a } : {};
        } else ties = {};
        t += trip ? d * 2 / 3 : d; if (trip) trip--; bar().notes.push(n);
      }
    }
    if (b) throw new Error(c.t + ': line does not end with a bar line');
    lines.push(bars);
  }
  return lines;
};
// a chord change inside a long note splits that note in two tied halves, so the change lands on its beat
const split = lines => lines.map(bars => bars.map(b => {
  const notes = []; let t = 0;
  for (const x of b.notes) {
    const len = x.trip ? x.d * 2 / 3 : x.d, cut = x.trip ? [] : b.chords.map(c => c[0]).filter(p => p > t + .01 && p < t + len - .01).sort((p, q) => p - q); let from = t, rest = x;
    for (const p of cut) { notes.push({ ...rest, d: p - from, tie: x.k !== undefined }); rest = { ...rest, d: t + len - p, held: x.k !== undefined, tie: x.tie, sp: true }; from = p; }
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
  if (n !== home) { const p = parse(c).flat().flatMap(b => b.notes).filter(x => x.k !== undefined).map(x => 12 * Math.floor(x.k / 7) + S[x.k % 7] + x.a); const lo = Math.min(...p), hi = Math.max(...p);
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
  const { to, st, se } = plan(c, n, oct), sig = sigOf(c.open ? 'C' : to, c.minor, c.open), out = []; let before = {}, heldA = null, src = split(parse(c));
  if (perLine) { const all = src.flat(), l = [[]]; let n = 0; for (const b of all) { if (n >= perLine) { l.push([]); n = 0; } l.at(-1).push(b); if (b.len >= 8) n++; } src = l; }
  for (const bars of src) {
    let s = '';
    for (const b of bars) {
      const acc = {}; let mel = '', t = 0;
      for (const x of b.notes) {
        let v = 'z';
        if (x.k !== undefined) {
          const { k, a } = st || se ? lead(plain(move(x, st, se), sig), to, c.minor) : x, l = L[k % 7], now = acc[k] ?? sig[l], carried = x.held && heldA && heldA.k === k && acc[k] === undefined && heldA.a === a;
          let sign = '';
          if (!carried && (a !== now || (acc[k] === undefined && before[k] !== undefined && before[k] !== a))) { sign = a > 0 ? '^' : a < 0 ? '_' : '='; acc[k] = a; }
          else if (!carried && acc[k] === undefined) acc[k] = a;
          const o = Math.floor(k / 7); v = sign + (o > 4 ? l.toLowerCase() + "'".repeat(o - 5) : l + ','.repeat(4 - o));
          heldA = x.tie ? { k, a } : null;
        } else heldA = null;
        const cd = b.chords.find(c => Math.abs(c[0] - t) < .01);
        mel += (x.sp ? ' ' : '') + (cd ? `"${pretty(chord(cd[1], st, se))}"` : '') + (x.trip === 1 ? '(3' : '') + v + (x.d === .5 ? '/' : x.d === 1 ? '' : x.d) + (x.tie ? '-' : ''); t += x.trip ? x.d * 2 / 3 : x.d;
      }
      before = Object.fromEntries(Object.entries(acc).filter(([k, a]) => a !== sig[L[k % 7]]));
      s += (b.pre ? b.pre : '') + (b.volta ? `[${b.volta} yy` : '') + (b.mark ? `[P:${b.mark}]` : '') + mel + ' ' + b.end + ' ';
    }
    out.push(s);
  }
  return `X:1\nM:4/4\nL:1/8\nK:${c.open ? 'none' : to + (c.minor ? 'm' : '')}\n${out.join('\n')}\n`;
};
const label = (c, n) => pretty(n === pc(c.tonic) ? c.tonic : names(c)[n]) + (c.minor ? '-' : '');
root.Chart = { parse, split, toABC, plan, label, home: c => pc(c.tonic), chord, move };
})(typeof window === 'undefined' ? globalThis : window);
