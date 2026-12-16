import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { adminApi, type ApiPagination, type SystemAuditEntry } from '@/lib/api';
import { SectionCard } from './shared';

const ENTITY_OPTIONS = [
  { value: '', label: 'All areas' },
  { value: 'system_settings', label: 'Settings' },
  { value: 'user', label: 'Users' },
  { value: 'cache', label: 'Cache' },
  { value: 'database_connection', label: 'Database tests' },
  { value: 'llm_connection', label: 'LLM tests' },
  { value: 'project', label: 'Projects' },
  { value: 'report', label: 'Reports' },
];

const actionVariant = (action: string): 'success' | 'warning' | 'error' | 'info' | 'default' => {
  const upper = action.toUpperCase();
  if (upper.includes('DELETE')) return 'error';
  if (upper.includes('CREATE')) return 'success';
  if (upper.includes('UPDATE')) return 'warning';
  if (upper.includes('LOGIN') || upper.includes('AUTH')) return 'info';
  return 'default';
};

/** One-line, secret-free summary of an audit entry's details. */
export function summarizeDetails(details: Record<string, unknown> | null | undefined): string {
  if (!details) return '';
  if (Array.isArray(details.changed)) return `Changed: ${(details.changed as string[]).join(', ') || 'nothing'}`;
  if (details.changes && typeof details.changes === 'object') {
    return Object.entries(details.changes as Record<string, { from: unknown; to: unknown }>)
      .map(([key, value]) => `${key}: ${String(value.from)} → ${String(value.to)}`)
      .join(', ');
  }
  if (typeof details.deleted === 'number') return `${details.deleted} entries removed`;
  if (typeof details.ok === 'boolean') return details.ok ? 'Succeeded' : 'Failed';
  if (typeof details.email === 'string') return details.email;
  return '';
}

export const AuditSection: React.FC = () => {
  const [rows, setRows] = useState<SystemAuditEntry[]>([]);
  const [pagination, setPagination] = useState<ApiPagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; requestId?: string } | null>(null);
  const [page, setPage] = useState(1);
  const [entityType, setEntityType] = useState('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    const response = await adminApi.auditLogs({ page, limit: 15, entityType, search: debouncedSearch });
    if (!response.success) {
      setError({ message: response.error ?? 'Could not load the audit log', requestId: response.requestId });
    } else {
      setError(null);
      setRows(Array.isArray(response.data) ? response.data : []);
      setPagination(response.pagination ?? null);
    }
    setLoading(false);
  }, [page, entityType, debouncedSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SectionCard
      title="Audit log"
      subtitle="Who changed what across the whole system, newest first."
      action={
        <Button variant="outline" size="sm" onClick={() => void load()} loading={loading} icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}>
          Refresh
        </Button>
      }
    >
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_14rem]">
        <Input
          label="Search by person or entity id"
          type="search"
          icon={<Search className="h-4 w-4" aria-hidden="true" />}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Select
          label="Area"
          value={entityType}
          options={ENTITY_OPTIONS}
          onChange={(event) => {
            setEntityType(event.target.value);
            setPage(1);
          }}
        />
      </div>

      {error && <ErrorState title="Could not load the audit log" message={error.message} requestId={error.requestId} onRetry={() => void load()} />}
      {!error && loading && rows.length === 0 && <SkeletonTable label="Loading audit log" columns={4} rows={6} />}
      {!error && !loading && rows.length === 0 && (
        <EmptyState variant="minimal" title="No audit entries found" description="Entries appear here as people change settings and data." />
      )}

      {!error && rows.length > 0 && (
        <div className="overflow-x-auto" aria-busy={loading}>
          <Table variant="striped">
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap text-xs text-earth-500 dark:text-earth-400">
                    {new Date(row.createdAt).toLocaleString()}
                  </TableCell>
                  <TableCell>
                    <p className="text-sm font-medium text-earth-900 dark:text-earth-100">{row.userName ?? 'System'}</p>
                    {row.userEmail && <p className="text-xs text-earth-500 dark:text-earth-400">{row.userEmail}</p>}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge size="sm" variant={actionVariant(row.action)}>{row.action}</Badge>
                      <span className="text-xs text-earth-600 dark:text-earth-300">{row.entityType}</span>
                    </div>
                  </TableCell>
                  <TableCell className="max-w-xs break-words text-xs text-earth-600 dark:text-earth-300">
                    {summarizeDetails(row.details) || '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {pagination && pagination.totalPages > 1 && (
        <nav aria-label="Audit log pagination" className="mt-4 flex items-center justify-between text-sm">
          <span className="text-earth-500 dark:text-earth-400">
            Page {pagination.page} of {pagination.totalPages}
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
    </SectionCard>
  );
};
