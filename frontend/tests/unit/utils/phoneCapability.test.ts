import { describe, expect, it } from 'vitest';
import { laptopOnlyBlock } from '../../../src/utils/phoneCapability';

describe('laptopOnlyBlock', () => {
  it('keeps teacher phone work open and blocks course building', () => {
    expect(laptopOnlyBlock('/assignments/abc/grade', 'teacher')).toBeNull();
    expect(laptopOnlyBlock('/assignments/abc/edit', 'teacher')).toBeNull();
    expect(laptopOnlyBlock('/class-register', 'teacher')).toBeNull();
    expect(laptopOnlyBlock('/inbox', 'teacher')).toBeNull();
    expect(laptopOnlyBlock('/courses/create', 'teacher')?.title).toMatch(/computer/i);
    expect(laptopOnlyBlock('/courses/c1/gradebook', 'teacher')).not.toBeNull();
    expect(laptopOnlyBlock('/modules/m1/assignments/create', 'teacher')).not.toBeNull();
    expect(laptopOnlyBlock('/courses/c1/rubrics', 'teacher')).not.toBeNull();
    expect(laptopOnlyBlock('/courses/c1/quizwave', 'teacher')).not.toBeNull();
    expect(laptopOnlyBlock('/welfare', 'teacher')).not.toBeNull();
  });

  it('blocks student peer reviews and registrar office pages', () => {
    expect(laptopOnlyBlock('/assignments/abc/view', 'student')).toBeNull();
    expect(laptopOnlyBlock('/assignments/abc/peer-reviews/pr1', 'student')).not.toBeNull();
    expect(laptopOnlyBlock('/quizwave/join', 'student')).toBeNull();
    expect(laptopOnlyBlock('/registrar/records', 'registrar')).not.toBeNull();
    expect(laptopOnlyBlock('/registrar', 'registrar')?.instead?.to).toBe('/help/desk');
    expect(laptopOnlyBlock('/registrar', 'department_admin')?.instead).toBeUndefined();
    expect(laptopOnlyBlock('/inbox', 'registrar')).toBeNull();
  });
});
