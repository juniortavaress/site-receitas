const FRACTIONS = { 0.25: '¼', 0.5: '½', 0.75: '¾', 0.333: '⅓', 0.667: '⅔' };
export const FRACTION_PARTS = { '¼': [1, 4], '½': [1, 2], '¾': [3, 4], '⅓': [1, 3], '⅔': [2, 3] };

/** Friendly display of a (scaled) quantity: 1.5 -> "1 ½", 3.667 -> "3 ⅔". */
export function fmtQty(q) {
  if (q == null) return '';
  const whole = Math.floor(q + 0.01);
  const rest = q - whole;
  let frac = '';
  if (rest > 0.1 && rest < 0.29) frac = '¼';
  else if (rest >= 0.29 && rest < 0.4) frac = '⅓';
  else if (rest >= 0.4 && rest < 0.6) frac = '½';
  else if (rest >= 0.6 && rest < 0.7) frac = '⅔';
  else if (rest >= 0.7 && rest < 0.9) frac = '¾';
  const w = rest >= 0.9 ? whole + 1 : whole;
  if (w === 0) return frac || '¼';
  return frac ? `${w} ${frac}` : String(w);
}

/** Scale a base quantity by k; big quantities (g, ml) are rounded to tens. */
export function scaleQty(q, k) {
  if (q == null) return '';
  const v = q * k;
  return q >= 50 ? String(Math.round(v / 10) * 10) : fmtQty(v);
}

/** Lossless text for the editor so a save never changes the quantity. */
export function exactQty(q) {
  if (q == null) return '';
  const whole = Math.floor(q);
  const rest = +(q - whole).toFixed(3);
  if (rest === 0) return String(whole);
  if (FRACTIONS[rest]) return whole ? `${whole} ${FRACTIONS[rest]}` : FRACTIONS[rest];
  return String(q).replace('.', ',');
}

export const lineText = (item) => [exactQty(item.q), item.t].filter(Boolean).join(' ');

export const NUTRITION = [
  { key: 'kcal', label: 'Calorias', unit: 'kcal' },
  { key: 'carb', label: 'Carboidratos', unit: 'g' },
  { key: 'prot', label: 'Proteínas', unit: 'g' },
  { key: 'gord', label: 'Gorduras totais', unit: 'g' },
  { key: 'fibra', label: 'Fibras', unit: 'g' },
  { key: 'sodio', label: 'Sódio', unit: 'mg' },
];

export const dayIndex = () => Math.floor(Date.now() / 864e5);

/** Lower-case without accents, for forgiving comparisons. */
export const plain = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
