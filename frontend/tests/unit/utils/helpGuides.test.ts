import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { GUIDES, audienceForRole, audienceText, findGuide, topicsFor } from '@/pages/help/guides';
import { oneTypoApart, searchGuides } from '@/pages/help/guideSearch';

const top = (query: string, audience: Parameters<typeof searchGuides>[1] = null) => searchGuides(query, audience).map((g) => g.slug);

describe('help guides', () => {
  const texts = GUIDES.flatMap((g) =>
    g.sections.flatMap((s) => [...(s.text ?? []), ...(s.steps ?? []), ...(s.points ?? [])]).map((text) => ({ slug: g.slug, text }))
  );

  it('has a unique, linkable address for every guide', () => {
    expect(new Set(GUIDES.map((g) => g.slug)).size).toBe(GUIDES.length);
    for (const g of GUIDES) expect(g.slug).toMatch(/^[a-z0-9-]{3,100}$/);
  });

  it('only links to guides that exist', () => {
    for (const g of GUIDES) {
      for (const slug of g.related) expect(findGuide(slug), `${g.slug} -> ${slug}`).toBeDefined();
      expect(g.related).not.toContain(g.slug);
    }
    for (const { slug, text } of texts) {
      for (const [, to] of text.matchAll(/\]\(\/help\/articles\/([^)]+)\)/g)) expect(findGuide(to), `${slug} -> ${to}`).toBeDefined();
    }
  });

  it('has closed markup and a picture file for every screenshot', () => {
    for (const { slug, text } of texts) expect((text.match(/\*\*/g) ?? []).length % 2, slug).toBe(0);
    for (const g of GUIDES) {
      if (g.image) expect(fs.existsSync(path.join(process.cwd(), 'public/help', `${g.image.name}.webp`)), g.image.name).toBe(true);
    }
  });

  it('shows each role its own guides and the ones for everyone', () => {
    const slugs = topicsFor('parent').flatMap((t) => t.guides.map((g) => g.slug));
    expect(slugs).toContain('see-fees');
    expect(slugs).toContain('reset-your-password');
    expect(slugs).not.toContain('import-students');
    expect(audienceForRole('accountant')).toBe('office');
    expect(audienceForRole('platform_admin')).toBeNull();
    expect(audienceText(findGuide('add-students')!)).toBe('For teachers and school admins');
    expect(audienceText(findGuide('reset-your-password')!)).toBe('');
  });
});

describe('guide search', () => {
  it.each([
    ['forgot password', 'reset-your-password'],
    ['i cant log in', 'reset-your-password'],
    ['pasword', 'reset-your-password'],
    ['upload homework', 'submit-an-assignment'],
    ['my marks are missing', 'see-your-grades'],
    ['file too large', 'file-will-not-upload'],
    ['transfer certificate', 'issue-a-certificate'],
    ['excel import', 'import-students'],
    ['dark mode', 'change-your-profile'],
    ['website is down', 'page-not-loading'],
  ])('finds %s', (query, slug) => {
    expect(top(query).slice(0, 3)).toContain(slug);
  });

  it('puts the reader’s own guides first', () => {
    expect(top('attendance', 'teacher')[0]).toBe('class-register');
    expect(top('attendance', 'office')[0]).toBe('attendance-office');
    expect(top('leave', 'parent')[0]).toBe('ask-for-leave');
  });

  it('returns nothing for blanks and nonsense', () => {
    expect(top('   ')).toEqual([]);
    expect(top('zzqx')).toEqual([]);
  });

  it('accepts one typing slip', () => {
    expect(oneTypoApart('pasword', 'password')).toBe(true);
    expect(oneTypoApart('garde', 'grade')).toBe(true);
    expect(oneTypoApart('grade', 'trade')).toBe(true);
    expect(oneTypoApart('grade', 'grand')).toBe(false);
  });
});
