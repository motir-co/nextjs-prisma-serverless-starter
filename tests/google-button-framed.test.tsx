// @vitest-environment jsdom
// Google cannot be shown in a frame, so inside one the button opens a tab
// (MOTIR-13312).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GoogleButton } from '@/app/(auth)/_components/GoogleButton';

const social = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/client', () => ({ signIn: { social } }));

const open = vi.fn();
const onError = vi.fn();

function click(framed: boolean): HTMLButtonElement {
  vi.stubGlobal('top', framed ? {} : window.self);
  vi.stubGlobal('open', open);
  render(<GoogleButton callbackURL="/dashboard" onError={onError} />);
  const button = screen.getByRole<HTMLButtonElement>('button');
  fireEvent.click(button);
  return button;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('opens this page in a new tab when the app is in a frame, and stays usable', () => {
  const button = click(true);
  expect(open).toHaveBeenCalledWith(window.location.href, '_blank', 'noopener');
  expect(social).not.toHaveBeenCalled();
  expect(button.disabled).toBe(false);
});

it('goes to Google from the app’s own tab', async () => {
  social.mockResolvedValue({ data: {} });
  const button = click(false);
  expect(social).toHaveBeenCalledWith({ provider: 'google', callbackURL: '/dashboard' });
  expect(open).not.toHaveBeenCalled();
  await waitFor(() => expect(button.disabled).toBe(true));
});

it.each([
  ['an error answer', () => social.mockResolvedValue({ error: { message: 'x' } })],
  ['an error answer with no message', () => social.mockResolvedValue({ error: {} })],
  ['a failed request', () => social.mockRejectedValue(new Error('offline'))],
  ['a failure that is not an Error', () => social.mockRejectedValue('offline')],
])('says so after %s, and can be pressed again', async (_name, arrange) => {
  arrange();
  const button = click(false);
  await waitFor(() =>
    expect(onError).toHaveBeenLastCalledWith(expect.stringMatching(/try again/i)),
  );
  await waitFor(() => expect(button.disabled).toBe(false));
});
