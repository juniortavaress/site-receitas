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

/** Weight / volume units ("g Fermento", "ml de leite"): shown as decimals, never as fractions. */
export const isMetric = (name) => /^\s*(g|gr|kg|mg|ml|l|gramas?|quilos?|litros?)(\s|\.|$)/i.test(name || '');

/** A quantity as text for an ingredient: decimals (1,6) for g/ml/kg, fractions (1 ½) for cups, spoons and the like. */
export function formatQty(v, name) {
  if (!isMetric(name)) return fmtQty(v);
  const r = Math.round(v * 10) / 10;
  return String(r).replace('.', ',');
}

/** Scale a base quantity by k; big quantities (g, ml) are rounded to tens. */
export function scaleQty(q, k, name) {
  if (q == null) return '';
  const v = q * k;
  if (q >= 50) return String(Math.round(v / 10) * 10);
  return formatQty(v, name);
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

const FRACTION_VALUE = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };

/** "1 ½" -> 1.5, "200" -> 200, "" -> 0; null when the text is not a plain quantity. */
export function parseQty(text) {
  const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
  let total = 0;
  for (const t of tokens) {
    if (FRACTION_VALUE[t]) total += FRACTION_VALUE[t];
    else if (/^\d+([.,]\d+)?$/.test(t)) total += parseFloat(t.replace(',', '.'));
    else return null;
  }
  return total;
}

/** Same ingredient despite notes and fillers: "xíc de Farinha (360g)" and "xíc Farinha" share a key. */
const ingredientKey = (name) =>
  plain(name).replace(/\([^)]*\)/g, ' ').replace(/(de|da|do|das|dos)/g, ' ').replace(/\s+/g, ' ').trim();

/** Shopping summary: the same ingredient from several recipes becomes one line with the quantities added up. */
export function mergeItems(items) {
  const out = [];
  const byName = new Map();
  for (const item of items) {
    const key = ingredientKey(item.name);
    const value = parseQty(item.qty);
    const prev = byName.get(key);
    if (prev && value !== null && prev.value !== null) {
      prev.value += value;
      prev.name = prev.name.replace(/\s*\([^)]*\)/g, ''); // "(360g)" no longer matches the summed amount
    } else if (value !== null && !prev) {
      const entry = { name: item.name, value };
      byName.set(key, entry);
      out.push(entry);
    } else {
      out.push({ name: item.name, value: null, qty: item.qty }); // odd quantity text: keep as its own line
    }
  }
  return out.map((e) => ({ name: e.name, qty: e.value === null ? e.qty : e.value ? formatQty(e.value, e.name) : '' }));
}
