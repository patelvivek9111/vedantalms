import React, { useState, useEffect } from 'react';
import { getAuthHeaders } from '../utils/authToken';
import { getImageUrl } from '../services/api';
import axios from 'axios';
import { API_URL } from '../config';
import { ASSIGNABLE_ROLES, ROLE_LABELS, isLegacyRole, isSchoolRole, roleLabel } from '../utils/roles';
import ConfirmationModal from '../components/common/ConfirmationModal';
import { MobileAppShell } from '../components/common/MobileAppShell';
import { FORM_ERROR } from '../components/common/formStyles';
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

interface User {
  _id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  status: 'active' | 'inactive' | 'suspended';
  lastLogin?: string;
  createdAt: string;
  profilePicture?: string;
  bio?: string;
}

/** Platform operators are not school-directory users. Everyone else is listed, including people who never signed in. */
export function schoolDirectoryUsers(data: User[]): User[] {
  return Array.isArray(data) ? data.filter((u) => u.role !== 'platform_admin') : [];
}

/** Suspend is offered to anyone not already suspended ("inactive" only means no recent sign-in). */
export function canSuspend(user: Pick<User, 'status'>): boolean {
  return user.status !== 'suspended';
}

const USERS_PAGE_LIMIT = 200;
const USERS_MAX_PAGES = 50;

/** Loads every page of the school's user list, not just the first one. */
export async function fetchAllSchoolUsers(
  query: { role: string; status: string; search: string },
  headers: Record<string, string>
): Promise<User[]> {
  const all: User[] = [];
  for (let page = 1; page <= USERS_MAX_PAGES; page += 1) {
    const params = new URLSearchParams();
    if (query.role !== 'all') params.append('role', query.role);
    if (query.status !== 'all') params.append('status', query.status);
    if (query.search) params.append('search', query.search);
    params.append('page', String(page));
    params.append('limit', String(USERS_PAGE_LIMIT));
    const response = await axios.get(`${API_URL}/api/admin/users?${params.toString()}`, { headers, withCredentials: true });
    if (!response.data?.success) break;
    all.push(...schoolDirectoryUsers(response.data.data));
    const totalPages = Number(response.data.pagination?.totalPages) || 1;
    if (page >= totalPages) break;
  }
  return all;
}

export function AdminUserManagement() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [showUserModal, setShowUserModal] = useState(false);
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUser, setNewUser] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    role: 'student' as string
  });
  const [createUserLoading, setCreateUserLoading] = useState(false);
  const [createUserError, setCreateUserError] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [userToDelete, setUserToDelete] = useState<User | null>(null);
  const [deleteUserLoading, setDeleteUserLoading] = useState(false);
  const [deleteUserError, setDeleteUserError] = useState('');
  const [actionError, setActionError] = useState('');
  const [editForm, setEditForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    role: 'student' as string,
  });
  const [editUserLoading, setEditUserLoading] = useState(false);
  const [editUserError, setEditUserError] = useState('');

  useEffect(() => {
    const fetchUsers = async () => {
      try {
        const headers = getAuthHeaders();
        
        setUsers(
          await fetchAllSchoolUsers({ role: roleFilter, status: statusFilter, search: searchTerm }, headers)
        );
      } catch (error) {
        } finally {
        setLoading(false);
      }
    };

    fetchUsers();
  }, [roleFilter, statusFilter, searchTerm]);

  const statusLabel = (status: string) => status.charAt(0).toUpperCase() + status.slice(1);

  const formatDate = (dateString: string | null | undefined) => {
    if (!dateString) return 'Never';
    try {
      return new Date(dateString).toLocaleDateString();
    } catch {
      return 'Never';
    }
  };
  
  const formatRelativeDate = (dateString: string | null | undefined) => {
    if (!dateString) return 'Never';
    try {
      const date = new Date(dateString);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMs / 3600000);
      const diffDays = Math.floor(diffMs / 86400000);
      
      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
      if (diffHours < 24) return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
      if (diffDays < 7) return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
      return date.toLocaleDateString();
    } catch {
      return 'Never';
    }
  };

  const handleUserAction = (action: string, user: User) => {
    switch (action) {
      case 'edit':
        setSelectedUser(user);
        setEditForm({
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          // Keep the account's current role (including a retired one) unless the admin changes it.
          role: isSchoolRole(user.role) || isLegacyRole(user.role) ? user.role : 'student',
        });
        setEditUserError('');
        setShowUserModal(true);
        break;
      case 'delete':
        setDeleteUserError('');
        setUserToDelete(user);
        setShowDeleteConfirm(true);
        break;
      case 'suspend':
        updateUserStatus(user, 'suspended');
        break;
      case 'activate':
        updateUserStatus(user, 'active');
        break;
    }
  };

  const updateUserStatus = async (user: User, status: 'active' | 'suspended') => {
    const previousStatus = user.status;
    // Optimistic update so the row reflects the change immediately.
    setUsers((prev) =>
      prev.map((u) => (u._id === user._id ? { ...u, status } : u))
    );
    setActionError('');
    try {
      await axios.patch(
        `${API_URL}/api/admin/users/${user._id}/status`,
        { status },
        { headers: getAuthHeaders(), withCredentials: true }
      );
    } catch (err: unknown) {
      // Revert on failure and surface the reason.
      setUsers((prev) =>
        prev.map((u) => (u._id === user._id ? { ...u, status: previousStatus } : u))
      );
      const ax = err as { response?: { data?: { message?: string } } };
      setActionError(
        ax.response?.data?.message ||
          `Failed to ${status === 'suspended' ? 'suspend' : 'reactivate'} user.`
      );
    }
  };

  const saveUserEdit = async () => {
    if (!selectedUser) return;
    setEditUserLoading(true);
    setEditUserError('');
    try {
      const response = await axios.put(
        `${API_URL}/api/admin/users/${selectedUser._id}`,
        {
          firstName: editForm.firstName,
          lastName: editForm.lastName,
          email: editForm.email,
          role: editForm.role,
        },
        { headers: getAuthHeaders(), withCredentials: true }
      );
      const updated = response.data?.data;
      setUsers((prev) =>
        prev.map((u) =>
          u._id === selectedUser._id
            ? {
                ...u,
                firstName: updated?.firstName ?? editForm.firstName,
                lastName: updated?.lastName ?? editForm.lastName,
                email: updated?.email ?? editForm.email,
                role: updated?.role ?? editForm.role,
              }
            : u
        )
      );
      setShowUserModal(false);
      setSelectedUser(null);
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } } };
      setEditUserError(ax.response?.data?.message || 'Failed to update user. Please try again.');
    } finally {
      setEditUserLoading(false);
    }
  };

  const confirmDeleteUser = async () => {
    if (!userToDelete) return;
    setDeleteUserLoading(true);
    setDeleteUserError('');
    try {
      await axios.delete(`${API_URL}/api/admin/users/${userToDelete._id}`, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      setUsers((prev) => prev.filter((u) => u._id !== userToDelete._id));
      setShowDeleteConfirm(false);
      setUserToDelete(null);
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string } } };
      setDeleteUserError(ax.response?.data?.message || 'Failed to delete user. Please try again.');
    } finally {
      setDeleteUserLoading(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateUserError('');
    setCreateUserLoading(true);

    try {
      const headers = getAuthHeaders();

      // Provision inside this institution — does not replace the admin session
      const response = await axios.post(`${API_URL}/api/admin/users`, {
        firstName: newUser.firstName,
        lastName: newUser.lastName,
        email: newUser.email,
        password: newUser.password,
        role: newUser.role
      }, { headers, withCredentials: true });

      if (response.data.success) {
        // Reset form
        setNewUser({
          firstName: '',
          lastName: '',
          email: '',
          password: '',
          role: 'student'
        });
        setShowAddUserModal(false);
        
        // Refresh users list
        setUsers(
          await fetchAllSchoolUsers({ role: roleFilter, status: statusFilter, search: searchTerm }, headers)
        );
      }
    } catch (error: any) {
      setCreateUserError(
        error.response?.data?.message || 
        error.response?.data?.errors?.map((e: any) => e.message).join(', ') ||
        'Failed to create user'
      );
    } finally {
      setCreateUserLoading(false);
    }
  };

  if (loading) {
    return (
      <MobileAppShell title="Users" backButtonPath="/dashboard">
        <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page px-4 pt-[88px] text-ms-ink lg:px-10 lg:pt-10">
          <p role="status" className="text-[16px] text-ms-muted">
            Loading users…
          </p>
        </div>
      </MobileAppShell>
    );
  }

  const actionClass = 'min-h-[40px] px-2 text-[15px] font-medium text-ms-accent hover:underline';
  const dangerClass = 'min-h-[40px] px-2 text-[15px] font-medium text-red-700 hover:underline';

  return (
    <MobileAppShell title="Users" backButtonPath="/dashboard">
      <div className="ms-theme ms-app ms-app-page min-h-screen bg-ms-page text-ms-ink">
        <div className="mx-auto w-full max-w-[1440px] px-4 pb-28 pt-[88px] sm:px-6 lg:px-10 lg:pt-10">
          <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-[68ch]">
              <h1 className="ms-display hidden text-[44px] leading-none text-ms-ink lg:block">User Management</h1>
              <p className="text-[17px] text-ms-muted lg:mt-3">People at this school, their roles, and whether they can sign in.</p>
            </div>
            <p className="text-[16px] tabular-nums text-ms-ink">
              {users.length} {users.length === 1 ? 'user' : 'users'}
            </p>
          </header>

          <section className={`${ms.sheet} mt-8`} aria-label="User directory">
            <div className="grid gap-3 border-b border-ms-line p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end lg:p-5">
              <div>
                <label htmlFor="userSearch" className={ms.label}>
                  Search
                </label>
                <input
                  id="userSearch"
                  name="userSearch"
                  type="search"
                  placeholder="Search users..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className={`${ms.input} h-11`}
                />
              </div>
              <div>
                <label htmlFor="roleFilter" className={ms.label}>
                  Role
                </label>
                <select
                  id="roleFilter"
                  name="roleFilter"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className={`${ms.input} h-11`}
                >
                  <option value="all">All roles</option>
                  {ASSIGNABLE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="statusFilter" className={ms.label}>
                  Status
                </label>
                <select
                  id="statusFilter"
                  name="statusFilter"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className={`${ms.input} h-11`}
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
              <button type="button" onClick={() => setShowAddUserModal(true)} className={`${ms.btnPrimary} h-11 w-full lg:w-auto`}>
                Add User
              </button>
            </div>

            {actionError && (
              <div className={`${FORM_ERROR} m-4 flex items-start justify-between gap-3`} role="alert">
                <p>{actionError}</p>
                <button type="button" onClick={() => setActionError('')} aria-label="Dismiss error" className="text-[15px] font-medium">
                  Dismiss
                </button>
              </div>
            )}

            {users.length === 0 ? (
              <p className="px-5 py-8 text-[16px] text-ms-muted">No users match this search.</p>
            ) : (
              <>
                <ul className="divide-y divide-ms-line lg:hidden">
                  {users.map((user) => (
                    <li key={user._id} className="px-4 py-4">
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-ms-sunk text-[15px] font-semibold text-ms-ink">
                          {user.profilePicture ? (
                            <img
                              className="h-10 w-10 object-cover"
                              src={user.profilePicture.startsWith('http') ? user.profilePicture : getImageUrl(user.profilePicture)}
                              alt=""
                            />
                          ) : (
                            <>
                              {user.firstName.charAt(0)}
                              {user.lastName.charAt(0)}
                            </>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[17px] font-medium text-ms-ink">
                            {user.firstName} {user.lastName}
                          </p>
                          <p className="truncate text-[15px] text-ms-muted">{user.email}</p>
                          <p className="mt-1 text-[15px] text-ms-ink">
                            {roleLabel(user.role)}
                            <span className={user.status === 'suspended' ? 'text-red-700' : 'text-ms-muted'}>
                              {' '}
                              · {statusLabel(user.status)}
                            </span>
                          </p>
                          <p className="mt-1 text-[15px] text-ms-muted">
                            Last login {formatRelativeDate(user.lastLogin)} · Added {formatDate(user.createdAt)}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap justify-end gap-1">
                        <button type="button" onClick={() => handleUserAction('edit', user)} className={actionClass} aria-label="Edit user">
                          Edit
                        </button>
                        {canSuspend(user) ? (
                          <button
                            type="button"
                            onClick={() => handleUserAction('suspend', user)}
                            className={actionClass}
                            aria-label="Suspend user"
                          >
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleUserAction('activate', user)}
                            className={actionClass}
                            aria-label="Activate user"
                          >
                            Activate
                          </button>
                        )}
                        <button type="button" onClick={() => handleUserAction('delete', user)} className={dangerClass} aria-label="Delete user">
                          Delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-ms-line text-[15px] text-ms-muted">
                        <th className="px-5 py-3 font-medium">User</th>
                        <th className="px-4 py-3 font-medium">Role</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Last login</th>
                        <th className="px-4 py-3 font-medium">Created</th>
                        <th className="px-5 py-3 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((user) => (
                        <tr key={user._id} className="border-b border-ms-line last:border-b-0 hover:bg-ms-sunk">
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-3">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-ms-sunk text-[15px] font-semibold">
                                {user.profilePicture ? (
                                  <img
                                    className="h-10 w-10 object-cover"
                                    src={user.profilePicture.startsWith('http') ? user.profilePicture : getImageUrl(user.profilePicture)}
                                    alt=""
                                  />
                                ) : (
                                  <>
                                    {user.firstName.charAt(0)}
                                    {user.lastName.charAt(0)}
                                  </>
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-[16px] font-medium text-ms-ink">
                                  {user.firstName} {user.lastName}
                                </p>
                                <p className="text-[15px] text-ms-muted">{user.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[16px] text-ms-ink">{roleLabel(user.role)}</td>
                          <td className={`px-4 py-3 text-[16px] ${user.status === 'suspended' ? 'text-red-700' : 'text-ms-ink'}`}>
                            {statusLabel(user.status)}
                          </td>
                          <td className="px-4 py-3 text-[15px] text-ms-muted">{formatRelativeDate(user.lastLogin)}</td>
                          <td className="px-4 py-3 text-[15px] tabular-nums text-ms-muted">{formatDate(user.createdAt)}</td>
                          <td className="px-5 py-3">
                            <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleUserAction('edit', user)}
                                aria-label={`Edit ${user.firstName} ${user.lastName}`}
                                className={actionClass}
                              >
                                Edit
                              </button>
                              {canSuspend(user) ? (
                                <button
                                  type="button"
                                  onClick={() => handleUserAction('suspend', user)}
                                  aria-label={`Suspend ${user.firstName} ${user.lastName}`}
                                  className={actionClass}
                                >
                                  Suspend
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleUserAction('activate', user)}
                                  aria-label={`Activate ${user.firstName} ${user.lastName}`}
                                  className={actionClass}
                                >
                                  Activate
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleUserAction('delete', user)}
                                aria-label={`Delete ${user.firstName} ${user.lastName}`}
                                data-regression-id="admin-delete-user"
                                className={dangerClass}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>

        {showAddUserModal && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
            <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-lg border border-ms-line bg-ms-page p-5 text-ms-ink sm:max-w-md sm:rounded-lg sm:p-6" role="dialog" aria-labelledby="create-user-title">
              <h2 id="create-user-title" className="text-[21px] font-semibold">
                Create New User
              </h2>
              <form onSubmit={handleCreateUser} className="mt-4">
                {createUserError && (
                  <div className={`${FORM_ERROR} mb-4`} role="alert">
                    <p>{createUserError}</p>
                  </div>
                )}
                <div className="space-y-4">
                  <div>
                    <label htmlFor="newUserFirstName" className={ms.label}>
                      First name
                    </label>
                    <input
                      id="newUserFirstName"
                      name="firstName"
                      autoComplete="given-name"
                      type="text"
                      required
                      value={newUser.firstName}
                      onChange={(e) => setNewUser({ ...newUser, firstName: e.target.value })}
                      className={ms.input}
                    />
                  </div>
                  <div>
                    <label htmlFor="newUserLastName" className={ms.label}>
                      Last name
                    </label>
                    <input
                      id="newUserLastName"
                      name="lastName"
                      autoComplete="family-name"
                      type="text"
                      required
                      value={newUser.lastName}
                      onChange={(e) => setNewUser({ ...newUser, lastName: e.target.value })}
                      className={ms.input}
                    />
                  </div>
                  <div>
                    <label htmlFor="newUserEmail" className={ms.label}>
                      Email
                    </label>
                    <input
                      id="newUserEmail"
                      name="email"
                      autoComplete="email"
                      type="email"
                      required
                      value={newUser.email}
                      onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                      className={ms.input}
                    />
                  </div>
                  <div>
                    <label htmlFor="newUserPassword" className={ms.label}>
                      Password
                    </label>
                    <input
                      id="newUserPassword"
                      name="newPassword"
                      autoComplete="new-password"
                      type="password"
                      required
                      minLength={8}
                      value={newUser.password}
                      onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                      className={ms.input}
                      placeholder="At least 8 characters, with a letter and a number"
                    />
                  </div>
                  <div>
                    <label htmlFor="newUserRole" className={ms.label}>
                      Role
                    </label>
                    <select
                      id="newUserRole"
                      name="role"
                      required
                      value={newUser.role}
                      onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                      className={ms.input}
                    >
                      {ASSIGNABLE_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="mt-6 flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddUserModal(false);
                      setCreateUserError('');
                      setNewUser({ firstName: '', lastName: '', email: '', password: '', role: 'student' });
                    }}
                    className={ms.btnSecondary}
                  >
                    Cancel
                  </button>
                  <button type="submit" disabled={createUserLoading} className={ms.btnPrimary}>
                    {createUserLoading ? 'Creating...' : 'Create User'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {showUserModal && selectedUser && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
            <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-lg border border-ms-line bg-ms-page p-5 text-ms-ink sm:max-w-md sm:rounded-lg sm:p-6" role="dialog" aria-labelledby="edit-user-title">
              <h2 id="edit-user-title" className="text-[21px] font-semibold">
                Edit User
              </h2>
              <div className="mt-4 space-y-4">
                <div>
                  <label htmlFor="editUserFirstName" className={ms.label}>
                    First name
                  </label>
                  <input
                    id="editUserFirstName"
                    name="firstName"
                    autoComplete="given-name"
                    type="text"
                    aria-label="First Name"
                    value={editForm.firstName}
                    onChange={(e) => setEditForm((f) => ({ ...f, firstName: e.target.value }))}
                    className={ms.input}
                  />
                </div>
                <div>
                  <label htmlFor="editUserLastName" className={ms.label}>
                    Last name
                  </label>
                  <input
                    id="editUserLastName"
                    name="lastName"
                    autoComplete="family-name"
                    type="text"
                    aria-label="Last Name"
                    value={editForm.lastName}
                    onChange={(e) => setEditForm((f) => ({ ...f, lastName: e.target.value }))}
                    className={ms.input}
                  />
                </div>
                <div>
                  <label htmlFor="editUserEmail" className={ms.label}>
                    Email
                  </label>
                  <input
                    id="editUserEmail"
                    name="email"
                    autoComplete="email"
                    type="email"
                    aria-label="Email"
                    value={editForm.email}
                    onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                    className={ms.input}
                  />
                </div>
                <div>
                  <label htmlFor="editUserRole" className={ms.label}>
                    Role
                  </label>
                  <select
                    id="editUserRole"
                    name="role"
                    aria-label="Role"
                    value={editForm.role}
                    onChange={(e) => setEditForm((f) => ({ ...f, role: e.target.value }))}
                    className={ms.input}
                  >
                    {!(ASSIGNABLE_ROLES as readonly string[]).includes(editForm.role) && (
                      <option value={editForm.role}>
                        {roleLabel(editForm.role)}
                        {isLegacyRole(editForm.role) ? ' (old role, unchanged)' : ''}
                      </option>
                    )}
                    {ASSIGNABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-[15px] text-ms-muted">Suspend or restore sign-in from the user list.</p>
              </div>
              {editUserError && (
                <p className="mt-3 text-[16px] text-red-700" role="alert">
                  {editUserError}
                </p>
              )}
              <div className="mt-6 flex justify-end gap-3">
                <button type="button" onClick={() => setShowUserModal(false)} disabled={editUserLoading} className={ms.btnSecondary}>
                  Cancel
                </button>
                <button type="button" onClick={saveUserEdit} disabled={editUserLoading} className={ms.btnPrimary}>
                  {editUserLoading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        )}

        <ConfirmationModal
          isOpen={showDeleteConfirm}
          onClose={() => {
            if (deleteUserLoading) return;
            setShowDeleteConfirm(false);
            setUserToDelete(null);
            setDeleteUserError('');
          }}
          onConfirm={confirmDeleteUser}
          title="Delete User"
          message={
            deleteUserError
              ? `${deleteUserError}`
              : `Are you sure you want to delete ${userToDelete?.firstName} ${userToDelete?.lastName}? This action cannot be undone.`
          }
          confirmText="Delete"
          cancelText="Cancel"
          variant="danger"
          isLoading={deleteUserLoading}
        />
      </div>
    </MobileAppShell>
  );
}
