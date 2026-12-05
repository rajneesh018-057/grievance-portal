// Subject similarity for duplicate detection (pure). max(bigram Dice, token Jaccard).
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

function bigrams(s) {
  const out = new Map();
  const t = s.replace(/\s/g, '');
  for (let i = 0; i < t.length - 1; i++) {
    const b = t.slice(i, i + 2);
    out.set(b, (out.get(b) || 0) + 1);
  }
  return out;
}

export function similarity(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const bx = bigrams(x);
  const by = bigrams(y);
  let inter = 0;
  for (const [k, v] of bx) inter += Math.min(v, by.get(k) || 0);
  const total = [...bx.values()].reduce((s, v) => s + v, 0) + [...by.values()].reduce((s, v) => s + v, 0);
  const dice = total ? (2 * inter) / total : 0;
  const tx = new Set(x.split(' '));
  const ty = new Set(y.split(' '));
  const common = [...tx].filter((w) => ty.has(w)).length;
  const jaccard = common / (tx.size + ty.size - common);
  return Math.max(dice, jaccard);
}
