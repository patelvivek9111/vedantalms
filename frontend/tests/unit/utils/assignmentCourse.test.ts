import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { courseIdOfAssignment } from '@/utils/assignmentCourse';

const get = axios.get as unknown as ReturnType<typeof vi.fn>;

describe('courseIdOfAssignment', () => {
  beforeEach(() => get.mockReset());

  it('uses the course the server sent along, without another request', async () => {
    expect(await courseIdOfAssignment({ module: { _id: 'm', course: { _id: 'c1' } } })).toBe('c1');
    expect(await courseIdOfAssignment({ groupSet: { _id: 'g', course: 'c2' } })).toBe('c2');
    expect(get).not.toHaveBeenCalled();
  });

  it('looks the course up when only an id was sent', async () => {
    get.mockResolvedValueOnce({ data: { success: true, data: { course: { _id: 'c3' } } } });
    expect(await courseIdOfAssignment({ module: 'm1' })).toBe('c3');
    expect(get.mock.calls[0][0]).toContain('/api/modules/view/m1');
    get.mockResolvedValueOnce({ data: { course: 'c4' } });
    expect(await courseIdOfAssignment({ groupSet: 'g1' })).toBe('c4');
    expect(await courseIdOfAssignment(null)).toBeNull();
  });
});
