// Label sorting in the app's language (audit WP-19, F-A6-11)
import { describe, expect, it } from 'vitest';
import { compareLabels } from '../collate';

describe('compareLabels', () => {
  it('sorts umlauts as German readers expect and numbers by value', () => {
    expect(['Zwerg', 'Ärger', 'Apfel'].sort((a, b) => compareLabels(a, b, 'de'))).toEqual(['Apfel', 'Ärger', 'Zwerg']);
    expect(['Raum 10', 'Raum 2'].sort((a, b) => compareLabels(a, b, 'en'))).toEqual(['Raum 2', 'Raum 10']);
  });
});
