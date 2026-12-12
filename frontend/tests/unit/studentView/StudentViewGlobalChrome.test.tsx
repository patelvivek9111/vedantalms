import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import StudentViewGlobalChrome from '@/components/course/StudentViewGlobalChrome';

const mockNavigate = vi.fn();
const mockLoginWithToken = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => mockAuth,
}));

vi.mock('@/features/studentView/flags', () => ({
  isStudentViewUiEnabled: () => true,
}));

vi.mock('@/services/studentViewApi', () => ({
  leaveStudentView: vi.fn(),
  resetTestStudent: vi.fn(),
}));

vi.mock('react-toastify', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

let mockAuth: {
  user: any;
  loginWithToken: typeof mockLoginWithToken;
};

describe('StudentViewGlobalChrome', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth = {
      user: null,
      loginWithToken: mockLoginWithToken,
    };
  });

  it('renders nothing when not in Student View', () => {
    mockAuth.user = { _id: 't1', role: 'teacher', isTestStudent: false };
    const { container } = render(
      <MemoryRouter>
        <StudentViewGlobalChrome />
      </MemoryRouter>
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows banner when Test Student claim is active (assignment routes included)', () => {
    mockAuth.user = {
      _id: 'ts1',
      role: 'student',
      isTestStudent: true,
      studentView: { courseId: 'c1', sessionId: 's1' },
    };
    render(
      <MemoryRouter initialEntries={['/assignments/a1/view']}>
        <StudentViewGlobalChrome />
      </MemoryRouter>
    );
    expect(screen.getByTestId('student-view-banner')).toBeInTheDocument();
    expect(screen.getByTestId('student-view-leave')).toBeInTheDocument();
  });
});
