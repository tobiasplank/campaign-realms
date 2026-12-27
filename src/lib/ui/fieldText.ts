/**
 * What stands in a field of a form when it is submitted. Browsers and password
 * managers may fill a field without telling the page, so the state a form
 * keeps while typing can still be empty then (Firefox does it).
 */
export function fieldText(form: Pick<HTMLFormElement, 'querySelector'>, field: string): string {
  return form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${field}"]`)?.value ?? '';
}
