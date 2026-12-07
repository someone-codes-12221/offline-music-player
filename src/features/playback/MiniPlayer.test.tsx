import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MiniPlayer } from './MiniPlayer';

describe('MiniPlayer', () => {
  it('does not occupy space when there is no current track', () => {
    const { container } = render(<MiniPlayer track={null} />);

    expect(container.firstChild).toBeNull();
  });
});
