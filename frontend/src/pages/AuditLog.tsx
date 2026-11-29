import React, { useEffect, useState } from 'react';
import { auditLogsApi } from '@/lib/api';
import { useAppStore } from '@/store/appStore';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';

interface AuditRow {
  id: string;
  userName?: string;
  action: string;
  entityType?: string;
  createdAt?: string;
}

export const AuditLog: React.FC = () => {
  const currentProject = useAppStore((state) => state.currentProject);
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!currentProject?.id) {
      setRows([]);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void auditLogsApi
      .getByProject(currentProject.id)
      .then((response) => {
        if (cancelled) return;
        if (!response.success) {
          setRows([]);
          setError(response.error || 'Could not load the audit log');
        } else {
          setError(null);
          setRows(Array.isArray(response.data) ? (response.data as AuditRow[]) : []);
        }
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setRows([]);
        setError('Could not load the audit log');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentProject?.id]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-earth-900 dark:text-earth-100">Audit log</h1>
        <p className="text-sm text-earth-500 dark:text-earth-400">
          Changes recorded for the project selected in the header.
        </p>
      </div>
      {error && (
        <div role="alert" className="rounded-lg border border-error-500 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-error-600 dark:text-red-300">
          {error}
        </div>
      )}
      <Card>
        <CardHeader
          eyebrow="ISO 14064 Verification Trail"
          title="Immutable Activity & Calculation Audit"
          subtitle={currentProject ? `Boundary: ${currentProject.name}` : 'No project boundary selected'}
          action={
            rows.length > 0 ? (
              <Badge variant="default" size="sm">
                <span className="font-mono">{rows.length}</span> events
              </Badge>
            ) : undefined
          }
        />
        {loading && <p className="text-sm font-mono text-earth-500">Loading audit log…</p>}
        {!currentProject && <p className="text-sm text-earth-500">Select a project to load its audit log.</p>}
        {currentProject && !loading && rows.length === 0 && !error && (
          <p className="text-sm text-earth-500">No audit entries for this project yet.</p>
        )}
        {rows.length > 0 && (
          <div className="table-container mt-2">
            <table className="table">
              <thead>
                <tr>
                  <th>Timestamp (UTC/Local)</th>
                  <th>Action</th>
                  <th>Entity Type</th>
                  <th>Actor</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="font-mono tabular-nums text-xs text-earth-500 dark:text-earth-400">
                      {row.createdAt ? new Date(row.createdAt).toLocaleString() : '—'}
                    </td>
                    <td>
                      <Badge variant="grass" size="sm">
                        {row.action}
                      </Badge>
                    </td>
                    <td className="font-mono text-xs text-earth-700 dark:text-earth-300">
                      {row.entityType || '—'}
                    </td>
                    <td className="text-sm text-earth-800 dark:text-earth-200">
                      {row.userName || 'Unknown user'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
