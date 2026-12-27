import { expect, it } from 'vitest';
import { fieldText } from '../fieldText';

const form = (values: Record<string, string>) => ({
  querySelector: (selector: string) => {
    const value = values[/^\[data-field="(.+)"\]$/.exec(selector)?.[1] ?? ''];
    return value === undefined ? null : { value };
  },
}) as unknown as Pick<HTMLFormElement, 'querySelector'>;

it('reads what stands in the field, whoever filled it', () => {
  expect(fieldText(form({ password: 'filled by the browser' }), 'password')).toBe('filled by the browser');
});

it('answers nothing for a field that is not there', () => {
  expect(fieldText(form({}), 'password')).toBe('');
});
