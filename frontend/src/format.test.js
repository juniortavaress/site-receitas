import { describe, expect, it } from 'vitest';
import { exactQty, fmtQty, lineText, mergeItems, scaleQty } from './format';

describe('fmtQty', () => {
  it.each([
    [3, '3'], [1.5, '1 ½'], [0.5, '½'], [0.25, '¼'], [0.75, '¾'], [3.667, '3 ⅔'], [0.333, '⅓'], [2.95, '3'], [0.02, '¼'], [null, ''],
  ])('%s -> %s', (q, out) => expect(fmtQty(q)).toBe(out));
});

describe('scaleQty', () => {
  it('scales and formats small quantities', () => {
    expect(scaleQty(3, 0.5)).toBe('1 ½');
    expect(scaleQty(2, 2)).toBe('4');
  });
  it('rounds large quantities to tens', () => {
    expect(scaleQty(300, 1.2)).toBe('360');
    expect(scaleQty(250, 0.5)).toBe('130');
  });
  it('is empty for ingredients without quantity', () => expect(scaleQty(null, 2)).toBe(''));
});

describe('exactQty / lineText', () => {
  it('round-trips quantities without loss', () => {
    expect(exactQty(1.5)).toBe('1 ½');
    expect(exactQty(0.333)).toBe('⅓');
    expect(exactQty(0.37)).toBe('0,37');
    expect(exactQty(2)).toBe('2');
    expect(lineText({ q: 0.5, t: 'xícara de óleo' })).toBe('½ xícara de óleo');
    expect(lineText({ q: null, t: 'sal a gosto' })).toBe('sal a gosto');
  });
});

describe('mergeItems', () => {
  it('adds up the same ingredient from several recipes', () => {
    expect(mergeItems([
      { qty: '1 ½', name: 'xícara de farinha' }, { qty: '200', name: 'g de manteiga' },
      { qty: '1 ½', name: 'Xícara de farinha' }, { qty: '', name: 'sal' }, { qty: '', name: 'sal' },
    ])).toEqual([{ qty: '3', name: 'xícara de farinha' }, { qty: '200', name: 'g de manteiga' }, { qty: '', name: 'sal' }]);
  });
  it('matches names that differ only by a note or "de"', () => {
    expect(mergeItems([
      { qty: '2', name: 'xíc Farinha (360g)' }, { qty: '1 ½', name: 'xíc Farinha' },
      { qty: '2', name: 'xíc de Açúcar (440g)' }, { qty: '2', name: 'xíc de Açúcar' },
    ])).toEqual([{ qty: '3 ½', name: 'xíc Farinha' }, { qty: '4', name: 'xíc de Açúcar' }]);
  });
  it('keeps lines with odd quantities apart', () => {
    expect(mergeItems([{ qty: 'a gosto', name: 'sal' }, { qty: '1', name: 'sal' }]).length).toBe(2);
  });
});

describe('grams use decimals, cups use fractions', () => {
  it('shows 1,6 g, not a fraction', () => {
    expect(scaleQty(1.6, 1, 'g de Fermento')).toBe('1,6');
    expect(scaleQty(1, 1.6, 'g Fermento')).toBe('1,6');
    expect(scaleQty(2, 1, 'g Fermento')).toBe('2');
  });
  it('keeps fractions for cups', () => {
    expect(scaleQty(1.5, 1, 'xíc de Farinha')).toBe('1 ½');
  });
  it('sums grams as decimals in the shopping summary', () => {
    expect(mergeItems([{ qty: '1,6', name: 'g de Fermento' }, { qty: '1,6', name: 'g de Fermento' }])).toEqual([{ qty: '3,2', name: 'g de Fermento' }]);
  });
});
