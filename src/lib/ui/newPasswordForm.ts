/**
 * The bridge between a page script and the fields for a new password
 * (components/auth/NewPassword.tsx), which stand as an island inside the
 * page's form: the island stops a form that is not ready, reads what the
 * server said against the password and starts anew after a change.
 */
import { fieldText } from './fieldText';

export const REFUSED = 'realm:new-password-refused';

export interface TypedPassword {
  password: string;
  confirm: string;
}

export const typedPassword = (form: HTMLFormElement): TypedPassword => ({ password: fieldText(form, 'password'), confirm: fieldText(form, 'confirm') });

/** Shows below the password what the server said against it; an empty text empties the fields after a change */
export const answerPassword = (form: HTMLFormElement, message: string): boolean => form.dispatchEvent(new CustomEvent(REFUSED, { detail: message }));
