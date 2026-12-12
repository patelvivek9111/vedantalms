import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import StudentViewBanner from '@/components/course/StudentViewBanner';
import { leaveStudentView } from '@/services/studentViewApi';

vi.mock('@/services/studentViewApi', () => ({
  leaveStudentView: vi.fn(),
}));

const mockedLeave = leaveStudentView as unknown as ReturnType<typeof vi.fn>;

describe('StudentViewBanner (P2-T1, P2-T2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not render when not visible', () => {
    const { container } = render(
      <StudentViewBanner visible={false} onLeave={vi.fn()} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders banner copy when session is active', () => {
    render(
      <StudentViewBanner
        visible
        onLeave={vi.fn()}
      />
    );
    expect(screen.getByTestId('student-view-banner')).toBeInTheDocument();
    expect(
      screen.getByText(/Student View \(Test Student\)/i)
    ).toBeInTheDocument();
    expect(screen.getByTestId('student-view-reset')).toBeEnabled();
  });

  it('P6: limits help lists Inbox, groups, peer reviews', () => {
    render(<StudentViewBanner visible onLeave={vi.fn()} />);
    fireEvent.click(screen.getByTestId('student-view-limits-help'));
    expect(screen.getByTestId('student-view-limits-tooltip')).toBeInTheDocument();
    expect(screen.getByText(/Inbox messaging/i)).toBeInTheDocument();
    expect(screen.getByText(/Groups cannot include/i)).toBeInTheDocument();
    expect(screen.getByText(/Peer reviews are unavailable/i)).toBeInTheDocument();
  });

  it('P5: Reset button calls onReset when enabled', () => {
    const onReset = vi.fn();
    render(<StudentViewBanner visible onLeave={vi.fn()} onReset={onReset} />);
    fireEvent.click(screen.getByTestId('student-view-reset'));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('P5: Reset stays disabled while resetting', () => {
    render(
      <StudentViewBanner visible onLeave={vi.fn()} onReset={vi.fn()} resetting />
    );
    expect(screen.getByTestId('student-view-reset')).toBeDisabled();
  });

  it('Leave button invokes onLeave (caller clears claim via DELETE + loginWithToken)', async () => {
    const onLeave = vi.fn(async () => {
      await mockedLeave('course-1');
    });
    mockedLeave.mockResolvedValue({
      token: 'instructor-token',
      session: { courseId: 'course-1', active: false },
      instructor: {
        _id: 'i1',
        firstName: 'Teach',
        lastName: 'Er',
        email: 't@example.com',
        role: 'teacher',
      },
    });

    render(<StudentViewBanner visible onLeave={onLeave} />);
    fireEvent.click(screen.getByTestId('student-view-leave'));

    await waitFor(() => {
      expect(onLeave).toHaveBeenCalledTimes(1);
      expect(mockedLeave).toHaveBeenCalledWith('course-1');
    });
  });
});
