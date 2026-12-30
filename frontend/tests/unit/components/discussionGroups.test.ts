import { describe, expect, it } from 'vitest';
import { defaultDiscussionGroup, discussionGroupOptions } from '../../../src/components/threads/discussionGroups';

const groups = [{ name: 'Homework', weight: 30 }, { name: 'Projects', weight: 70 }];

describe('mark groups for a discussion', () => {
  it('offers the course groups and says when a choice would not count', () => {
    expect(discussionGroupOptions(groups).map((o) => o.label)).toEqual(['Homework (30%)', 'Projects (70%)', 'Discussions (not in the course total)']);
    expect(discussionGroupOptions([]).map((o) => o.label)).toEqual(['Discussions']);
    expect(discussionGroupOptions(groups, 'Old group').at(-1)?.value).toBe('Old group');
  });
  it('starts on a group that counts', () => {
    expect(defaultDiscussionGroup(groups)).toBe('Homework');
    expect(defaultDiscussionGroup([...groups, { name: 'Discussions', weight: 0 }])).toBe('Discussions');
    expect(defaultDiscussionGroup([])).toBe('Discussions');
  });
});
