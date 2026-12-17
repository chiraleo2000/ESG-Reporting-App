import React, { useState, useEffect, useCallback } from 'react';
import { motion } from '@/lib/motion';
import {
  Download,
  FileSpreadsheet,
  FileText,
  File,
  CheckCircle,
  Clock,
  Trash,
  FolderDown,
  Archive,
  Loader2,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Input';
import { activitiesApi, auditLogsApi, emissionFactorsApi, projectsApi, reportsApi } from '@/lib/api';
import { downloadBlob, downloadCsv, downloadJson, type CsvCell } from '@/lib/download';

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05 } },
};

const item = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0 },
};

interface ExportRecord {
  id: string;
  fileName: string;
  type: string;
  format: string;
  project: string;
  size: string;
  exportedAt: string;
}

type ExportSuccess = { fileName: string; type: string; format: string; bytes: number };
type ExportOutcome = { error: string } | ExportSuccess;

const HISTORY_KEY = 'esg.exportHistory';

function loadHistory(): ExportRecord[] {
  try {
    const parsed = JSON.parse(globalThis.localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistHistory(records: ExportRecord[]) {
  try {
    globalThis.localStorage.setItem(HISTORY_KEY, JSON.stringify(records.slice(0, 50)));
  } catch {
    // Storage may be unavailable (private mode); history is a convenience only.
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function toRows(data: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(data)) return data as Array<Record<string, unknown>>;
  if (data && typeof data === 'object') {
    for (const value of Object.values(data as Record<string, unknown>)) {
      if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
    }
  }
  return [];
}

function cellValue(value: unknown): CsvCell {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return value as CsvCell;
}

/** Download an array of records as CSV or JSON. Returns the file size. */
function downloadRecords(baseName: string, format: 'csv' | 'json', rows: Array<Record<string, unknown>>): ExportSuccess {
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `${baseName}-${stamp}.${format}`;
  if (format === 'json') {
    downloadJson(fileName, rows);
    return { fileName, type: baseName, format, bytes: JSON.stringify(rows, null, 2).length };
  }
  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const matrix = [columns, ...rows.map((row) => columns.map((column) => cellValue(row[column])))];
  downloadCsv(fileName, matrix);
  return { fileName, type: baseName, format, bytes: matrix.map((r) => r.join(',')).join('\n').length };
}

function saveBlob(blob: Blob, fileName: string) {
  downloadBlob(fileName, blob);
}

async function exportReportFile(projectId: string, format: string): Promise<ExportOutcome> {
  const res = await reportsApi.getByProject(projectId);
  const reports = toRows(res.data) as Array<{ id: string }>;
  if (!res.success || reports.length === 0) {
    return { error: res.error || 'This project has no report to download.' };
  }
  const download = await reportsApi.download(reports[0].id, format);
  if (!download.ok) {
    return {
      error:
        download.status === 403
          ? 'Downloading reports requires multi-factor authentication. Enable MFA in Settings first.'
          : 'Report download failed.',
    };
  }
  const blob = await download.blob();
  const fileName = `report-${reports[0].id}.${format}`;
  saveBlob(blob, fileName);
  return { fileName, type: 'reports', format, bytes: blob.size };
}

async function exportActivityFile(projectId: string, format: string): Promise<ExportOutcome> {
  if (format === 'json') {
    const res = await activitiesApi.getByProject(projectId);
    if (!res.success) return { error: res.error || 'Activity export failed.' };
    const outcome = downloadRecords('activities', 'json', toRows(res.data));
    return outcome;
  }
  const download = await activitiesApi.export(projectId, format);
  if (!download.ok) return { error: 'Activity export failed.' };
  const blob = await download.blob();
  const fileName = `activities.${format}`;
  saveBlob(blob, fileName);
  return { fileName, type: 'activities', format, bytes: blob.size };
}

async function exportEmissionFactors(format: 'csv' | 'json'): Promise<ExportOutcome> {
  const res = await emissionFactorsApi.getAll();
  if (!res.success) return { error: res.error || 'Could not load emission factors.' };
  const outcome = downloadRecords('emission-factors', format, toRows(res.data));
  return { ...outcome, type: 'emission_factors' };
}

async function exportAuditLogs(projectId: string, format: 'csv' | 'json'): Promise<ExportOutcome> {
  const res = await auditLogsApi.getAll({ projectId, limit: 1000 });
  if (!res.success) return { error: res.error || 'Could not load the audit log.' };
  const outcome = downloadRecords('audit-log', format, toRows(res.data));
  return { ...outcome, type: 'audit_logs' };
}

// Export options. `formats` lists only formats that the export really produces.
const exportOptions = [
  {
    id: 'activities',
    name: 'Activities Data',
    description: 'All emission activities with calculations (requires a project)',
    formats: ['xlsx', 'csv', 'json'],
    icon: FileSpreadsheet,
    needsProject: true,
  },
  {
    id: 'reports',
    name: 'Generated Reports',
    description: 'Latest generated report for a project (requires a project)',
    formats: ['pdf', 'xlsx', 'docx'],
    icon: FileText,
    needsProject: true,
  },
  {
    id: 'emission_factors',
    name: 'Emission Factors',
    description: 'Export the emission factors database',
    formats: ['csv', 'json'],
    icon: File,
    needsProject: false,
  },
  {
    id: 'audit_logs',
    name: 'Audit Logs',
    description: 'Audit trail for a project (requires a project)',
    formats: ['csv', 'json'],
    icon: Archive,
    needsProject: true,
  },
];

async function runExport(typeId: string, projectId: string, requestedFormat: string): Promise<ExportOutcome> {
  const option = exportOptions.find((o) => o.id === typeId)!;
  // Fall back to the first format the export actually supports.
  const format = option.formats.includes(requestedFormat) ? requestedFormat : option.formats[0];
  switch (typeId) {
    case 'activities':
      return exportActivityFile(projectId, format);
    case 'reports':
      return exportReportFile(projectId, format);
    case 'emission_factors':
      return exportEmissionFactors(format as 'csv' | 'json');
    default:
      return exportAuditLogs(projectId, format as 'csv' | 'json');
  }
}

/** Returns a user-facing error if the selection cannot be exported, otherwise null. */
function validateExportSelection(selectedTypes: string[], selectedProject: string): string | null {
  const needsProject = selectedTypes.some((t) => exportOptions.find((o) => o.id === t)?.needsProject);
  if (needsProject && selectedProject === 'all') {
    return 'Choose one project before exporting project data.';
  }
  return null;
}

/** Runs each selected export in order, stopping at the first error. */
async function runSelectedExports(
  selectedTypes: string[],
  selectedProject: string,
  selectedFormat: string,
  projectLabel: (id: string) => string
): Promise<{ added: ExportRecord[]; error: string | null }> {
  const added: ExportRecord[] = [];
  for (const typeId of selectedTypes) {
    const outcome = await runExport(typeId, selectedProject, selectedFormat);
    if ('error' in outcome) return { added, error: outcome.error };
    added.push({
      id: `${Date.now()}-${typeId}`,
      fileName: outcome.fileName,
      type: outcome.type,
      format: outcome.format,
      project: exportOptions.find((o) => o.id === typeId)?.needsProject ? projectLabel(selectedProject) : 'Global',
      size: formatSize(outcome.bytes),
      exportedAt: new Date().toISOString(),
    });
  }
  return { added, error: null };
}

export const DataExport: React.FC = () => {
  const [selectedProject, setSelectedProject] = useState('all');
  const [selectedFormat, setSelectedFormat] = useState('xlsx');
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [history, setHistory] = useState<ExportRecord[]>(loadHistory);
  const [projects, setProjects] = useState<Array<{ value: string; label: string }>>([
    { value: 'all', label: 'All Projects' },
  ]);

  const fetchProjects = useCallback(async () => {
    try {
      const res = await projectsApi.getAll();
      const data = res?.data || res || [];
      const list = toRows(data);
      if (list.length > 0) {
        setProjects([
          { value: 'all', label: 'All Projects' },
          ...list.map((p: any) => ({
            value: p.id,
            label: p.name || p.company_name || `Project ${p.id}`,
          })),
        ]);
      }
    } catch {
      console.warn('DataExport: Could not load projects');
    }
  }, []);

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  const projectLabel = (id: string) => projects.find((p) => p.value === id)?.label || 'All Projects';

  const handleExport = async () => {
    if (selectedTypes.length === 0) return;
    const validationError = validateExportSelection(selectedTypes, selectedProject);
    if (validationError) {
      setExportResult({ ok: false, message: validationError });
      return;
    }
    setExporting(true);
    setExportResult(null);
    try {
      const { added, error } = await runSelectedExports(selectedTypes, selectedProject, selectedFormat, projectLabel);
      if (error) setExportResult({ ok: false, message: error });
      if (added.length > 0) {
        const next = [...added, ...history];
        setHistory(next);
        persistHistory(next);
        if (!error) {
          setExportResult({ ok: true, message: `Download started (${added.length} file${added.length === 1 ? '' : 's'}).` });
        }
      }
    } catch (err) {
      setExportResult({ ok: false, message: err instanceof Error ? err.message : 'Export failed.' });
    } finally {
      setExporting(false);
    }
  };

  const removeRecord = (id: string) => {
    const next = history.filter((entry) => entry.id !== id);
    setHistory(next);
    persistHistory(next);
  };

  const clearHistory = () => {
    setHistory([]);
    persistHistory([]);
  };

  const toggleType = (typeId: string) => {
    setSelectedTypes((prev) =>
      prev.includes(typeId) ? prev.filter((t) => t !== typeId) : [...prev, typeId]
    );
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getFileIcon = (format: string) => {
    if (format === 'pdf') return FileText;
    if (format === 'xlsx' || format === 'csv') return FileSpreadsheet;
    return File;
  };

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={item}>
        <h1 className="text-2xl font-bold text-earth-800 dark:text-earth-100">
          Export Center
        </h1>
        <p className="text-earth-500 dark:text-earth-400 mt-1">
          Export reports, data, and audit logs in various formats
        </p>
      </motion.div>

      {/* Quick Stats */}
      <motion.div variants={item} className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card variant="grass" className="p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-grass-200 dark:bg-earth-600 flex items-center justify-center">
              <FolderDown className="w-5 h-5 text-grass-600 dark:text-grass-400" />
            </div>
            <div>
              <p className="text-sm text-earth-500">Exports on this device</p>
              <p className="text-xl font-bold text-earth-800 dark:text-earth-100">{history.length}</p>
            </div>
          </div>
        </Card>
        <Card variant="grass" className="p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
              <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <p className="text-sm text-earth-500">Reports</p>
              <p className="text-xl font-bold text-earth-800 dark:text-earth-100">
                {history.filter((e) => e.type === 'reports').length}
              </p>
            </div>
          </div>
        </Card>
        <Card variant="grass" className="p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5 text-green-600 dark:text-green-400" />
            </div>
            <div>
              <p className="text-sm text-earth-500">Data Exports</p>
              <p className="text-xl font-bold text-earth-800 dark:text-earth-100">
                {history.filter((e) => e.type !== 'reports').length}
              </p>
            </div>
          </div>
        </Card>
      </motion.div>

      {/* Export Options */}
      <motion.div variants={item}>
        <Card variant="default">
          <CardHeader
            title="Create New Export"
            subtitle="Select data types and format for export"
          />
          <div className="space-y-6 mt-4">
            {/* Project Selection */}
            <div className="flex gap-4">
              <div className="flex-1">
                <Select
                  label="Project"
                  options={projects}
                  value={selectedProject}
                  onChange={(e) => setSelectedProject(e.target.value)}
                />
              </div>
              <div className="flex-1">
                <Select
                  label="Format"
                  options={[
                    { value: 'xlsx', label: 'Excel (.xlsx)' },
                    { value: 'csv', label: 'CSV (.csv)' },
                    { value: 'pdf', label: 'PDF (.pdf)' },
                    { value: 'json', label: 'JSON (.json)' },
                  ]}
                  value={selectedFormat}
                  onChange={(e) => setSelectedFormat(e.target.value)}
                />
              </div>
            </div>
            <p className="text-sm text-earth-500 dark:text-earth-400">
              If a data type does not support the chosen format, its first supported format is used.
            </p>

            {/* Data Type Selection */}
            <div>
              <p className="block text-sm font-medium text-earth-700 dark:text-earth-300 mb-3">
                Select Data to Export
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {exportOptions.map((option) => {
                  const Icon = option.icon;
                  const isSelected = selectedTypes.includes(option.id);
                  return (
                    <button
                      type="button"
                      key={option.id}
                      onClick={() => toggleType(option.id)}
                      aria-pressed={isSelected}
                      className={`w-full text-left p-4 rounded-xl border-2 cursor-pointer transition-all ${
                        isSelected
                          ? 'border-grass-500 bg-grass-50 dark:bg-grass-900/20'
                          : 'border-grass-100 dark:border-earth-700 hover:border-grass-300'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                          isSelected ? 'bg-grass-500 text-white' : 'bg-grass-100 dark:bg-earth-700 text-grass-600 dark:text-grass-400'
                        }`}>
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="flex-1">
                          <p className="font-medium text-earth-800 dark:text-earth-100">{option.name}</p>
                          <p className="text-sm text-earth-500 dark:text-earth-400 mt-0.5">
                            {option.description}
                          </p>
                          <div className="flex gap-2 mt-2">
                            {option.formats.map((fmt) => (
                              <Badge key={fmt} variant="default" size="sm">.{fmt}</Badge>
                            ))}
                          </div>
                        </div>
                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                          isSelected ? 'border-grass-500 bg-grass-500' : 'border-earth-300 dark:border-earth-600'
                        }`}>
                          {isSelected && <CheckCircle className="w-4 h-4 text-white" />}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end items-center gap-4">
              {exportResult?.ok && (
                <output aria-live="polite" className="text-sm text-green-700">
                  {exportResult.message}
                </output>
              )}
              {exportResult && !exportResult.ok && (
                <span role="alert" className="text-sm text-red-600">
                  {exportResult.message}
                </span>
              )}
              <Button variant="primary" disabled={selectedTypes.length === 0 || exporting} onClick={handleExport}>
                {exporting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Download className="w-4 h-4 mr-2" />}
                {exporting ? 'Exporting...' : 'Export Selected Data'}
              </Button>
            </div>
          </div>
        </Card>
      </motion.div>

      {/* Export History */}
      <motion.div variants={item}>
        <Card variant="default">
          <CardHeader
            title="Export History"
            subtitle="Exports you created on this device (files are saved to your downloads folder)"
            action={
              <Button variant="outline" size="sm" onClick={clearHistory} disabled={history.length === 0}>
                <Trash className="w-4 h-4 mr-2" />
                Clear history
              </Button>
            }
          />
          {history.length === 0 ? (
            <p className="p-6 text-center text-earth-500 dark:text-earth-400">
              No exports yet. Choose data above and click Export Selected Data.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-grass-100 dark:border-earth-700">
                    <th className="text-left p-3 text-sm font-medium text-earth-600 dark:text-earth-400">File</th>
                    <th className="text-left p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Type</th>
                    <th className="text-left p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Project</th>
                    <th className="text-left p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Size</th>
                    <th className="text-left p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Date</th>
                    <th className="text-right p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((exp) => {
                    const FileIcon = getFileIcon(exp.format);
                    return (
                      <tr
                        key={exp.id}
                        className="border-b border-grass-50 dark:border-earth-800 hover:bg-grass-50 dark:hover:bg-earth-800/50 transition-colors"
                      >
                        <td className="p-3">
                          <div className="flex items-center gap-2">
                            <FileIcon className="w-4 h-4 text-earth-400" />
                            <span className="font-medium text-earth-800 dark:text-earth-100">{exp.fileName}</span>
                          </div>
                        </td>
                        <td className="p-3">
                          <Badge variant="default" size="sm">{exp.type.replaceAll('_', ' ')}</Badge>
                        </td>
                        <td className="p-3 text-earth-600 dark:text-earth-300">{exp.project}</td>
                        <td className="p-3 text-earth-600 dark:text-earth-300">{exp.size}</td>
                        <td className="p-3 text-sm text-earth-500 dark:text-earth-400">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {formatDate(exp.exportedAt)}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove ${exp.fileName} from history`}
                            onClick={() => removeRecord(exp.id)}
                          >
                            <Trash className="w-4 h-4 text-red-500" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </motion.div>
    </motion.div>
  );
};

export default DataExport;
