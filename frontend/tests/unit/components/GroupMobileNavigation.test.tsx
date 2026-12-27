import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import GroupMobileNavigation from '@/components/groups/GroupMobileNavigation';

const baseProps = {
  isMobileDevice: true,
  groupSetName: 'Alpha 2',
  groupName: 'Group 1',
  groupsInSet: [
    { _id: 'g1', name: 'Group 1' },
    { _id: 'g2', name: 'Group 2' },
  ],
  groupId: 'g1',
  showGroupDropdown: false,
  setShowGroupDropdown: vi.fn(),
  isMobileMenuOpen: false,
  setIsMobileMenuOpen: vi.fn(),
};

describe('GroupMobileNavigation', () => {
  it('shows the group title without a switcher for students', () => {
    render(
      <MemoryRouter>
        <GroupMobileNavigation {...baseProps} canSwitchGroup={false} />
      </MemoryRouter>
    );

    expect(screen.getByText('Alpha 2 / Group 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select group' })).not.toBeInTheDocument();
  });

  it('keeps the group switcher for teachers', () => {
    render(
      <MemoryRouter>
        <GroupMobileNavigation {...baseProps} canSwitchGroup />
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: 'Select group' })).toBeInTheDocument();
  });
});
