// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

describe('test lane: .tsx component tests', () => {
  it('collects a .tsx file, compiles JSX and runs it under jsdom', () => {
    const { getByText } = render(<p>lane works</p>);
    expect(document.body.contains(getByText('lane works'))).toBe(true);
  });
});
