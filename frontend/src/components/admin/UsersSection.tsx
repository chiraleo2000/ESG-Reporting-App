import React, { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Search, ShieldOff, ShieldCheck, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { Modal, ModalFooter } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { Alert, useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { adminApi, type AdminUser, type ApiPagination } from '@/lib/api';
import { fieldErrorsFrom } from '@/lib/hooks/useApiResource';
import { useAppStore } from '@/store/appStore';
import { SectionCard } from './shared';

export const ROLE_OPTIONS = [
  { value: 'viewer', label: 'Viewer' },
  { value: 'editor', label: 'Editor' },
  { value: 'auditor', label: 'Auditor' },
  { value: 'director', label: 'Director' },
  { value: 'owner', label: 'Owner' },
];

const ROLE_HELP: Record<string, string> = {
  viewer: 'Can view projects and reports.',
  editor: 'Can enter and edit activity data.',
  auditor: 'Can review data and sign reports.',
  director: 'Can manage projects and approve reports.',
  owner: 'Full access, including this administration area.',
};

/** Simple, linear-time email check: one @, no spaces, a dot inside the domain. */
function looksLikeEmail(value: string): boolean {
  if (/\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at < 1 || at !== value.lastIndexOf('@')) return false;
  const domain = value.slice(at + 1);
  const dot = domain.lastIndexOf('.');
  return dot > 0 && dot < domain.length - 1;
}

export function validateInvite(values: { email: string; name: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!looksLikeEmail(values.email.trim())) errors.email = 'Enter a valid email address.';
  if (!values.name.trim()) errors.name = 'Enter the person’s name.';
  return errors;
}

const TemporaryPassword: React.FC<{ title: string; email: string; password: string; onClose: () => void }> = ({
  title,
  email,
  password,
  onClose,
}) => {
  const { addToast } = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      addToast({ type: 'success', title: 'Copied to clipboard' });
    } catch {
      addToast({ type: 'warning', title: 'Could not copy', description: 'Select the password and copy it manually.' });
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={title} description={email} size="sm">
      <Alert type="warning" title="Shown only once">
        Share it through a secure channel. The user should change it after signing in.
      </Alert>
      <div className="mt-4 flex items-center gap-2">
        <code
          data-testid="temporary-password"
          className="flex-1 select-all break-all rounded-lg bg-earth-100 px-3 py-2.5 font-mono text-sm text-earth-900 dark:bg-earth-900 dark:text-earth-100"
        >
          {password}
        </code>
        <Button variant="outline" size="sm" icon={<Copy className="h-4 w-4" aria-hidden="true" />} onClick={() => void copy()}>
          Copy
        </Button>
      </div>
      <ModalFooter className="mt-6 p-0">
        <Button onClick={onClose}>Done</Button>
      </ModalFooter>
    </Modal>
  );
};

const InviteModal: React.FC<{ onClose: () => void; onCreated: (user: AdminUser, password: string) => void }> = ({
  onClose,
  onCreated,
}) => {
  const { addToast } = useToast();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('viewer');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});

  const errors = { ...serverErrors, ...(submitted ? validateInvite({ email, name }) : {}) };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(validateInvite({ email, name })).length > 0) return;
    setSaving(true);
    const response = await adminApi.inviteUser({ email: email.trim(), name: name.trim(), role, company: company.trim() || undefined });
    setSaving(false);
    if (!response.success || !response.data) {
      setServerErrors({ ...fieldErrorsFrom(response), ...(response.status === 409 ? { email: response.error ?? 'Already exists' } : {}) });
      addToast({ type: 'error', title: 'Could not create the user', description: response.error });
      return;
    }
    onCreated(response.data.user, response.data.temporaryPassword);
  };

  return (
    <Modal isOpen onClose={onClose} title="Add a user" description="They sign in with a temporary password you share with them." size="md">
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <Input label="Email" type="email" autoComplete="off" value={email} error={errors.email} onChange={(e) => { setEmail(e.target.value); setServerErrors({}); }} />
        <Input label="Full name" value={name} error={errors.name} onChange={(e) => setName(e.target.value)} />
        <Input label="Organization (optional)" value={company} error={errors.company} onChange={(e) => setCompany(e.target.value)} />
        <div>
          <Select label="Role" value={role} options={ROLE_OPTIONS} error={errors.role} onChange={(e) => setRole(e.target.value)} />
          <p className="mt-1.5 text-xs text-earth-500 dark:text-earth-400">{ROLE_HELP[role]}</p>
        </div>
        <ModalFooter className="p-0 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving}>Create user</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
};

export const UsersSection: React.FC = () => {
  const { addToast } = useToast();
  const confirm = useConfirm();
  const currentUserId = useAppStore((state) => state.user?.id);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [pagination, setPagination] = useState<ApiPagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; requestId?: string } | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [inviting, setInviting] = useState(false);
  const [secret, setSecret] = useState<{ title: string; email: string; password: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    const response = await adminApi.users({ page, limit: 10, search: debouncedSearch, role, status });
    if (!response.success) {
      setError({ message: response.error ?? 'Could not load users', requestId: response.requestId });
    } else {
      setError(null);
      setUsers(Array.isArray(response.data) ? response.data : []);
      setPagination(response.pagination ?? null);
    }
    setLoading(false);
  }, [page, debouncedSearch, role, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeRole = async (user: AdminUser, nextRole: string) => {
    const ok = await confirm({
      title: `Change ${user.name}’s role?`,
      message: `${user.name} will become ${nextRole}. ${ROLE_HELP[nextRole] ?? ''}`,
      confirmText: 'Change role',
      variant: nextRole === 'owner' ? 'warning' : 'info',
    });
    if (!ok) return;
    setBusyId(user.id);
    const response = await adminApi.updateUser(user.id, { role: nextRole });
    setBusyId(null);
    addToast(
      response.success
        ? { type: 'success', title: `${user.name} is now ${nextRole}` }
        : { type: 'error', title: 'Could not change the role', description: response.error }
    );
    void load();
  };

  const toggleActive = async (user: AdminUser) => {
    const deactivate = user.isActive;
    const ok = await confirm({
      title: deactivate ? `Deactivate ${user.name}?` : `Reactivate ${user.name}?`,
      message: deactivate
        ? 'They are signed out and cannot sign in again until you reactivate the account. Their data is kept.'
        : 'They will be able to sign in again.',
      confirmText: deactivate ? 'Deactivate' : 'Reactivate',
      variant: deactivate ? 'danger' : 'info',
    });
    if (!ok) return;
    setBusyId(user.id);
    const response = await adminApi.updateUser(user.id, { isActive: !user.isActive });
    setBusyId(null);
    addToast(
      response.success
        ? { type: 'success', title: deactivate ? `${user.name} deactivated` : `${user.name} reactivated` }
        : { type: 'error', title: 'Could not update the account', description: response.error }
    );
    void load();
  };

  const resetPassword = async (user: AdminUser) => {
    const ok = await confirm({
      title: `Reset ${user.name}’s password?`,
      message: 'Their current password stops working and they are signed out everywhere. You will get a temporary password to share.',
      confirmText: 'Reset password',
      variant: 'danger',
    });
    if (!ok) return;
    setBusyId(user.id);
    const response = await adminApi.resetPassword(user.id);
    setBusyId(null);
    if (!response.success || !response.data) {
      addToast({ type: 'error', title: 'Could not reset the password', description: response.error });
      return;
    }
    setSecret({ title: 'Temporary password', email: user.email, password: response.data.temporaryPassword });
  };

  const filtered = debouncedSearch !== '' || role !== '' || status !== '';

  return (
    <SectionCard
      title="Users and roles"
      subtitle="Create accounts, change roles and deactivate access. Every change is recorded in the audit log."
      action={
        <Button size="sm" icon={<UserPlus className="h-4 w-4" aria-hidden="true" />} onClick={() => setInviting(true)}>
          Add user
        </Button>
      }
    >
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_10rem_10rem]">
        <Input
          label="Search"
          type="search"
          icon={<Search className="h-4 w-4" aria-hidden="true" />}
          placeholder="Name or email"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Select
          label="Role"
          value={role}
          options={[{ value: '', label: 'All roles' }, ...ROLE_OPTIONS, { value: 'admin', label: 'Admin (legacy)' }]}
          onChange={(event) => {
            setRole(event.target.value);
            setPage(1);
          }}
        />
        <Select
          label="Status"
          value={status}
          options={[
            { value: '', label: 'All' },
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Deactivated' },
          ]}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        />
      </div>

      {error && <ErrorState title="Could not load users" message={error.message} requestId={error.requestId} onRetry={() => void load()} />}

      {!error && loading && users.length === 0 && <SkeletonTable label="Loading users" columns={5} rows={5} />}

      {!error && !loading && users.length === 0 && (
        <EmptyState
          variant="minimal"
          icon={<Search className="h-8 w-8" aria-hidden="true" />}
          title={filtered ? 'No users match these filters' : 'No users yet'}
          description={filtered ? 'Try a different search or clear the filters.' : 'Add the first user to get started.'}
          action={filtered ? undefined : { label: 'Add user', onClick: () => setInviting(true) }}
        />
      )}

      {!error && users.length > 0 && (
        <div className="overflow-x-auto" aria-busy={loading}>
          <Table variant="striped">
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((user) => {
                const self = user.id === currentUserId;
                const busy = busyId === user.id;
                return (
                  <TableRow key={user.id}>
                    <TableCell>
                      <p className="font-medium text-earth-900 dark:text-earth-100">
                        {user.name} {self && <Badge size="sm" variant="grass">You</Badge>}
                      </p>
                      <p className="text-xs text-earth-500 dark:text-earth-400">{user.email}</p>
                    </TableCell>
                    <TableCell>
                      {user.role === 'admin' ? (
                        <Badge size="sm" variant="info">admin</Badge>
                      ) : (
                        <select
                          aria-label={`Role for ${user.name}`}
                          className="rounded-md border border-earth-300 bg-white px-2 py-1 text-sm dark:border-earth-700 dark:bg-earth-900"
                          value={user.role}
                          disabled={self || busy}
                          title={self ? 'You cannot change your own role' : undefined}
                          onChange={(event) => void changeRole(user, event.target.value)}
                        >
                          {ROLE_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                          ))}
                        </select>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge size="sm" variant={user.isActive ? 'success' : 'default'} dot>
                          {user.isActive ? 'Active' : 'Deactivated'}
                        </Badge>
                        {user.mfaEnabled && <Badge size="sm" variant="info">MFA</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-earth-500 dark:text-earth-400">
                      {user.lastLogin ? new Date(user.lastLogin).toLocaleString() : 'Never'}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          aria-label={`Reset password for ${user.name}`}
                          icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
                          onClick={() => void resetPassword(user)}
                        >
                          Reset
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={self || busy}
                          aria-label={`${user.isActive ? 'Deactivate' : 'Reactivate'} ${user.name}`}
                          title={self ? 'You cannot deactivate your own account' : undefined}
                          icon={user.isActive ? <ShieldOff className="h-4 w-4" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
                          onClick={() => void toggleActive(user)}
                        >
                          {user.isActive ? 'Deactivate' : 'Reactivate'}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {pagination && pagination.totalPages > 1 && (
        <nav aria-label="Users pagination" className="mt-4 flex items-center justify-between text-sm">
          <span className="text-earth-500 dark:text-earth-400">
            Page {pagination.page} of {pagination.totalPages} · {pagination.total} users
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= pagination.totalPages || loading} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        </nav>
      )}

      {inviting && (
        <InviteModal
          onClose={() => setInviting(false)}
          onCreated={(user, password) => {
            setInviting(false);
            setSecret({ title: 'User created', email: user.email, password });
            addToast({ type: 'success', title: `${user.name} was added` });
            void load();
          }}
        />
      )}
      {secret && <TemporaryPassword {...secret} onClose={() => setSecret(null)} />}
    </SectionCard>
  );
};
