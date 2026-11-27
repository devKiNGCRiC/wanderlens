// Opening a spot with the tapped photo carried over.
import { describe, it, expect } from '@jest/globals';
import { spotHref } from '@/lib/spotLinks';

describe('spotHref', () => {
  it('includes the cover when there is one', () => {
    expect(spotHref('s1', 'https://x/p.jpg')).toEqual({ pathname: '/spot/[id]', params: { id: 's1', cover: 'https://x/p.jpg' } });
  });
  it('omits the cover for null, undefined or empty', () => {
    expect(spotHref('s1', null).params).toEqual({ id: 's1' });
    expect(spotHref('s1').params).toEqual({ id: 's1' });
    expect(spotHref('s1', '').params).toEqual({ id: 's1' });
  });
});
