import { describe, expect, it, vi } from 'vitest';
import { saveFailure } from '../saveFailure';

function failed(patch: Partial<Parameters<typeof saveFailure>[0]> = {}) {
  const save = vi.fn();
  const submit = vi.fn();
  const returns: (() => void)[] = [];
  const failure = saveFailure({
    message: 'Saving failed',
    status: 500,
    conflict: false,
    draft: false,
    save,
    signIn: (onReturn) => returns.push(onReturn),
    labels: { signIn: 'Sign in', retry: 'Try again' },
    ...patch,
  });
  return { failure, save, submit, returns };
}

describe('what helps after saving failed', () => {
  it('stores a finished character only through the checks of "Save"', () => {
    const { failure, save, submit } = failed();
    expect(failure.action?.label).toBe('Try again');
    failure.action?.onClick(submit);
    expect(submit).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });

  it('does the same after signing in, and not before', () => {
    const { failure, save, submit, returns } = failed({ status: 401 });
    expect(failure.action?.label).toBe('Sign in');
    failure.action?.onClick(submit);
    expect(submit).not.toHaveBeenCalled();
    returns[0]();
    expect(submit).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });

  it('stores a draft as it stands', () => {
    const retried = failed({ draft: true });
    retried.failure.action?.onClick(retried.submit);
    expect(retried.save).toHaveBeenCalledOnce();
    expect(retried.submit).not.toHaveBeenCalled();
    const signedIn = failed({ draft: true, status: 401 });
    signedIn.failure.action?.onClick(signedIn.submit);
    signedIn.returns[0]();
    expect(signedIn.save).toHaveBeenCalledOnce();
    expect(signedIn.submit).not.toHaveBeenCalled();
  });

  it('offers nothing after a conflict', () => {
    expect(failed({ conflict: true }).failure).toEqual({ message: 'Saving failed' });
  });
});
