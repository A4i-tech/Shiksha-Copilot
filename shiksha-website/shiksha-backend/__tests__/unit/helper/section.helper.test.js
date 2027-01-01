const { sectionId } = require('../../../helper/section.helper');

describe('section helper', () => {
  it('gives the same id for the same inputs', () => {
    expect(sectionId('s1', 'CBSE', 'en', 8, 'A')).toBe(sectionId('s1', 'CBSE', 'en', 8, 'A'));
  });
  it('gives different ids for different sections', () => {
    expect(sectionId('s1', 'CBSE', 'en', 8, '8A')).not.toBe(sectionId('s1', 'CBSE', 'en', 8, '8B'));
  });
  it('gives different ids for different subjects of the same class', () => {
    expect(sectionId('s1', 'CBSE', 'en', 8, 'B', 'Physics')).not.toBe(sectionId('s1', 'CBSE', 'en', 8, 'B', 'Science'));
  });
  it('defaults the section to A', () => {
    expect(sectionId('s1', 'CBSE', 'en', 8)).toBe(sectionId('s1', 'CBSE', 'en', 8, 'A'));
  });
  it('prefixes sec_ and has length 20', () => {
    const id = sectionId('s1', 'CBSE', 'en', 8);
    expect(id.startsWith('sec_')).toBe(true);
    expect(id).toHaveLength(20);
  });
});
