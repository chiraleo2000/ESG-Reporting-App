import React, { useState, useEffect, useCallback } from 'react';
import { motion } from '@/lib/motion';
import {
  FileText,
  Download,
  Calendar,
  Building2,
  Clock,
  CheckCircle,
  AlertCircle,
  FileSpreadsheet,
  FileBadge,
  Eye,
  Trash2,
  Plus,
  Leaf,
  Globe,
  Loader2,
  RefreshCw,
  MapPin,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button, IconButton } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal, ModalFooter } from '@/components/ui/Modal';
import { EmptyReports } from '@/components/ui/EmptyState';
import { Input, Select, Checkbox, Textarea } from '@/components/ui/Input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs';
import { Progress } from '@/components/ui/Progress';
import { projectsApi, reportsApi, agentApi, type AgentAnswer } from '@/lib/api';
import { LlmResultPanel } from '@/components/llm/LlmResultPanel';
import { downloadBlob } from '@/lib/download';

import { useConfirm } from '@/components/ui/ConfirmProvider';

// Reporting standards
const reportingStandards = [
  { id: 'eu_cbam', name: 'EU CBAM', description: 'European Union Carbon Border Adjustment Mechanism', region: 'Europe', color: 'blue' },
  { id: 'uk_cbam', name: 'UK CBAM', description: 'United Kingdom Carbon Border Adjustment Mechanism', region: 'United Kingdom', color: 'red' },
  { id: 'china_carbon_market', name: 'China Carbon Market', description: 'China National Carbon Trading Market', region: 'China', color: 'yellow' },
  { id: 'k_esg', name: 'K-ESG', description: 'Korea ESG Disclosure Standards', region: 'South Korea', color: 'green' },
  { id: 'maff_esg', name: 'MAFF ESG', description: 'Japan Ministry of Agriculture ESG Guidelines', region: 'Japan', color: 'purple' },
  { id: 'thai_esg', name: 'Thai ESG', description: 'Thailand ESG Reporting Standards', region: 'Thailand', color: 'orange' },
];

const reportTypes = [
  { id: 'ghg', name: 'GHG Inventory Report', icon: Leaf, description: 'Complete greenhouse gas emissions inventory' },
  { id: 'cfp', name: 'Carbon Footprint Product', icon: FileSpreadsheet, description: 'Product-level carbon footprint analysis' },
  { id: 'cfo', name: 'Carbon Footprint Organization', icon: Building2, description: 'Organization-level carbon footprint' },
  { id: 'scope3', name: 'Scope 3 Analysis', icon: Globe, description: 'Detailed supply chain emissions report' },
  { id: 'compliance', name: 'Compliance Report', icon: FileBadge, description: 'Standard-specific compliance report' },
];

const container = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.05 },
  },
};

const item = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0 },
};

type ReportStatus = 'completed' | 'generating' | 'pending' | 'error';

const statusConfig: Record<ReportStatus, { label: string; color: string; icon: React.ElementType }> = {
  completed: { label: 'Completed', color: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400', icon: CheckCircle },
  generating: { label: 'Generating', color: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400', icon: Clock },
  pending: { label: 'Pending', color: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400', icon: Clock },
  error: { label: 'Error', color: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400', icon: AlertCircle },
};

interface Report {
  id: string;
  name: string;
  type: string;
  standard?: string;
  projectId: string;
  projectName?: string;
  format: string;
  status: ReportStatus;
  createdAt: string;
  completedAt?: string;
  size?: string;
  emissions?: number;
  pages?: number;
}

interface Project {
  id: string;
  name: string;
  organization?: string;
}

export const Reports: React.FC = () => {

  // State
  const [reports, setReports] = useState<Report[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [selectedReportType, setSelectedReportType] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('all');
  const [viewReport, setViewReport] = useState<Report | null>(null);
  const [viewDetail, setViewDetail] = useState<{
    emissions?: { scope1?: number; scope2?: number; scope3?: number; total?: number };
    warnings: string[];
  } | null>(null);
  const [viewLoading, setViewLoading] = useState(false);

  // Form state
  const [formData, setFormData] = useState({
    projectId: '',
    standard: '',
    format: 'pdf',
    startDate: '',
    endDate: '',
    includeSections: {
      executiveSummary: true,
      scopeBreakdown: true,
      categoryAnalysis: true,
      trendAnalysis: true,
      methodology: false,
      dataTables: false,
    },
  });
  const [narrativeProjectId, setNarrativeProjectId] = useState('');
  const [narrativeTone, setNarrativeTone] = useState<'executive' | 'auditor' | 'operations' | 'technical'>('executive');
  const [narrativeLanguage, setNarrativeLanguage] = useState('English');
  const [narrativeWording, setNarrativeWording] = useState('');
  const [narrativeFormat, setNarrativeFormat] = useState<'markdown' | 'text' | 'json' | 'csv' | 'pdf' | 'excel'>('markdown');
  const [narrativeLoading, setNarrativeLoading] = useState(false);
  const [narrativeError, setNarrativeError] = useState<string | null>(null);
  const [narrative, setNarrative] = useState<AgentAnswer | null>(null);

  const mapReportStatus = (status: string): ReportStatus => {
    switch (status?.toLowerCase()) {
      case 'generated':
      case 'pending_review':
      case 'approved':
      case 'signed':
      case 'completed':
        return 'completed';
      case 'generating':
      case 'processing':
        return 'generating';
      case 'draft':
      case 'pending':
        return 'pending';
      case 'error':
      case 'failed':
        return 'error';
      default:
        return 'completed';
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      // Load projects
      const projectsResponse = await projectsApi.getAll({ limit: 100 });
      if (projectsResponse.success && projectsResponse.data) {
        const projectList = projectsResponse.data as Project[];
        setProjects(projectList);

        // Load reports from all projects via backend API
        // Per-project requests are independent, so fetch them concurrently (order is preserved).
        const perProject = await Promise.all(projectList.map(async (project): Promise<Report[]> => {
          try {
            const reportsResponse = await reportsApi.getByProject(project.id);
            if (reportsResponse.success && reportsResponse.data) {
              const projectReports = (reportsResponse.data as any[]).map((r: any) => ({
                id: r.id,
                name: r.name || `${r.standard?.toUpperCase() || 'GHG'} Report - ${project.name}`,
                type: r.standard || 'GHG Inventory Report',
                standard: r.standard,
                projectId: project.id,
                projectName: project.name,
                format: r.format?.toUpperCase() || 'PDF',
                status: mapReportStatus(r.status),
                createdAt: r.createdAt,
                completedAt: r.signedAt,
                emissions: r.emissionsTotal ?? r.reportData?.emissions?.total ?? undefined,
              }));
              return projectReports;
            }
          } catch (projErr) {
            console.warn(`Failed to load reports for project ${project.id}:`, projErr);
          }
          return [];
        }));
        const allReports: Report[] = perProject.flat();
        setReports(allReports.toSorted((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      }
    } catch (err) {
      setError('Failed to load data');
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load data on mount
  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleGenerateReport = async () => {
    if (!formData.projectId || !selectedReportType) {
      setError('Please select a project and report type');
      return;
    }

    setGenerating(true);
    setError(null);

    try {
      // Get project details
      const project = projects.find(p => p.id === formData.projectId);

      // Generate report via API
      const response = await reportsApi.generate({
        projectId: formData.projectId,
        type: selectedReportType,
        standard: formData.standard || undefined,
        format: formData.format,
        startDate: formData.startDate || undefined,
        endDate: formData.endDate || undefined,
        options: formData.includeSections,
      });

      if (response.success && response.data) {
        const data = response.data as any;
        // Add new report to list
        const newReport: Report = {
          id: data.id || `report-${Date.now()}`,
          name: `${getReportTypeName(selectedReportType)} - ${project?.name || 'Project'}`,
          type: getReportTypeName(selectedReportType),
          standard: formData.standard,
          projectId: formData.projectId,
          projectName: project?.name,
          format: formData.format.toUpperCase(),
          status: mapReportStatus(data.status || 'completed'),
          createdAt: data.createdAt || new Date().toISOString(),
          completedAt: data.completedAt || new Date().toISOString(),
          emissions: data.totals?.total || 0,
        };

        // Add to reports list (will be refreshed from backend on next load)
        setReports(prev => [newReport, ...prev]);

        // Close modal and reset form
        setShowGenerateModal(false);
        setSelectedReportType(null);
        resetForm();
      } else {
        setError(response.error || 'Failed to generate report');
      }
    } catch (err) {
      setError('Failed to generate report');
      console.error(err);
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadReport = async (report: Report) => {
    setError(null);
    try {
      const response = await reportsApi.download(report.id, report.format.toLowerCase());
      if (!response.ok) {
        let message = `Download failed (HTTP ${response.status})`;
        try {
          const body = await response.json();
          const apiMessage = body?.error?.message ?? body?.error ?? body?.message;
          if (typeof apiMessage === 'string') message = apiMessage;
          if (response.status === 403 && /MFA/i.test(message)) {
            message =
              'Downloading reports requires two-factor authentication. Enable MFA under Security, sign in again, and retry.';
          }
        } catch {
          /* non-JSON error body */
        }
        setError(message);
        return;
      }
      const blob = await response.blob();
      const url = globalThis.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${report.name}.${report.format.toLowerCase()}`;
      document.body.appendChild(a);
      a.click();
      globalThis.URL.revokeObjectURL(url);
      a.remove();
    } catch (err) {
      console.error('Failed to download report:', err);
      setError('Failed to download the report. Check your connection and try again.');
    }
  };

  const handleViewReport = async (report: Report) => {
    setViewReport(report);
    setViewDetail(null);
    setViewLoading(true);
    try {
      const response = await reportsApi.getById(report.id);
      if (response.success && response.data) {
        const data = response.data as any;
        const warnings: unknown[] = Array.isArray(data.validationWarnings) ? data.validationWarnings : [];
        setViewDetail({
          emissions: data.reportData?.emissions,
          warnings: warnings.map((w: any) => (typeof w === 'string' ? w : (w?.message ?? JSON.stringify(w)))),
        });
      }
    } catch (err) {
      console.error('Failed to load report details:', err);
    } finally {
      setViewLoading(false);
    }
  };

  const confirm = useConfirm();
  const handleDeleteReport = async (reportId: string) => {
    if (!(await confirm({ title: 'Delete report?', message: 'The generated report file will be permanently removed.', confirmText: 'Delete', variant: 'danger' }))) return;

    try {
      const response = await reportsApi.delete(reportId);
      if (response.success) {
        // Remove from local state
        setReports(prev => prev.filter(r => r.id !== reportId));
      } else {
        setError(response.error || 'Failed to delete report');
      }
    } catch (err) {
      // Do not pretend the report was removed: it still exists on the server.
      setError('Failed to delete report');
      console.error('Failed to delete report:', err);
    }
  };

  const resetForm = () => {
    setFormData({
      projectId: '',
      standard: '',
      format: 'pdf',
      startDate: '',
      endDate: '',
      includeSections: {
        executiveSummary: true,
        scopeBreakdown: true,
        categoryAnalysis: true,
        trendAnalysis: true,
        methodology: false,
        dataTables: false,
      },
    });
  };

  const getReportTypeName = (typeId: string): string => {
    const type = reportTypes.find(t => t.id === typeId);
    return type?.name || 'Report';
  };

  const filteredReports = reports.filter((report) => {
    if (activeTab === 'all') return true;
    return report.status === activeTab;
  });

  const getFormatIcon = (format: string) => {
    switch (format.toUpperCase()) {
      case 'PDF':
        return FileText;
      case 'EXCEL':
      case 'XLSX':
        return FileSpreadsheet;
      default:
        return FileText;
    }
  };

  const reportCounts = {
    all: reports.length,
    completed: reports.filter(r => r.status === 'completed').length,
    generating: reports.filter(r => r.status === 'generating').length,
    pending: reports.filter(r => r.status === 'pending').length,
  };

  return (
    <motion.div
      variants={container}
      initial="hidden"
      animate="show"
      className="space-y-6"
    >
      {/* Page Header */}
      <motion.div variants={item} className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-earth-900 dark:text-earth-100">
            Compliance & ESG Reports
          </h1>
          <p className="text-sm text-earth-500 dark:text-earth-400 mt-1">
            Generate regulatory carbon disclosures under international standards
          </p>
        </div>
        <div className="flex items-center gap-3">
          <IconButton
            icon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
            variant="outline"
            tooltip="Refresh reports"
            onClick={() => void loadData()}
            disabled={loading}
          />
          <Button variant="primary" onClick={() => setShowGenerateModal(true)}>
            <Plus className="w-4 h-4" />
            Generate Report
          </Button>
        </div>
      </motion.div>

      <motion.div variants={item}>
        <Card variant="default">
          <CardHeader
            title="Custom narrative report"
            subtitle="Advisory wording from official calculated metrics. Does not sign or submit a report."
          />
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <Select
              label="Project"
              value={narrativeProjectId}
              onChange={(e) => setNarrativeProjectId(e.target.value)}
              options={[
                { value: '', label: 'Select project...' },
                ...projects.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
            <Select
              label="Tone"
              value={narrativeTone}
              onChange={(e) => setNarrativeTone(e.target.value as typeof narrativeTone)}
              options={[
                { value: 'executive', label: 'Executive' },
                { value: 'auditor', label: 'Auditor' },
                { value: 'operations', label: 'Operations' },
                { value: 'technical', label: 'Technical' },
              ]}
            />
            <Input
              label="Language"
              value={narrativeLanguage}
              onChange={(e) => setNarrativeLanguage(e.target.value)}
            />
            <Select
              label="Format"
              value={narrativeFormat}
              onChange={(e) => setNarrativeFormat(e.target.value as typeof narrativeFormat)}
              options={[
                { value: 'markdown', label: 'Markdown' },
                { value: 'text', label: 'Text' },
                { value: 'json', label: 'JSON' },
                { value: 'csv', label: 'CSV' },
                { value: 'pdf', label: 'PDF' },
                { value: 'excel', label: 'Excel' },
              ]}
            />
          </div>
          <div className="mt-3">
            <Textarea
              label="Wording instructions"
              value={narrativeWording}
              onChange={(e) => setNarrativeWording(e.target.value)}
              placeholder="Optional custom wording, audience notes, or language instructions"
            />
          </div>
          <div className="mt-3 flex gap-2">
            <Button
              variant="primary"
              size="sm"
              loading={narrativeLoading}
              onClick={() => {
                void (async () => {
                  if (!narrativeProjectId) {
                    setNarrativeError('Select a project to generate a narrative.');
                    return;
                  }
                  setNarrativeLoading(true);
                  setNarrativeError(null);
                  const res = await agentApi.generateReport({
                    projectId: narrativeProjectId,
                    tone: narrativeTone,
                    language: narrativeLanguage,
                    wording: narrativeWording,
                    format: narrativeFormat,
                  });
                  setNarrativeLoading(false);
                  if (!res.success || !res.data) {
                    setNarrativeError(res.error || 'Narrative generation failed.');
                    setNarrative(null);
                    return;
                  }
                  setNarrative(res.data);
                })();
              }}
            >
              Generate narrative
            </Button>
            {narrative?.formatted && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const formatted = narrative.formatted!;
                  if (formatted.encoding === 'base64') {
                    const binary = atob(formatted.content);
                    const bytes = new Uint8Array(binary.length);
                    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.codePointAt(i) ?? 0;
                    downloadBlob(formatted.filename, new Blob([bytes], { type: formatted.mimeType }));
                    return;
                  }
                  downloadBlob(formatted.filename, new Blob([formatted.content], { type: formatted.mimeType }));
                }}
              >
                Download narrative
              </Button>
            )}
          </div>
          {narrativeError && <p className="text-sm text-red-600 mt-3">{narrativeError}</p>}
          <div className="mt-4">
            <LlmResultPanel
              result={narrative}
              emptyText="Choose a project and generate a custom narrative. Existing PDF/Excel/CSV/JSON report exports are unchanged."
            />
          </div>
        </Card>
      </motion.div>

      {/* Error Alert */}
      {error && (
        <motion.div variants={item} className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl">
          <div className="flex items-center gap-2 text-red-700 dark:text-red-400">
            <AlertCircle className="w-5 h-5" />
            <span>{error}</span>
            <button onClick={() => setError(null)} className="ml-auto text-red-500 hover:text-red-700">×</button>
          </div>
        </motion.div>
      )}

      {/* Reporting Standards */}
      <motion.div variants={item}>
        <h2 className="text-lg font-semibold text-earth-800 dark:text-earth-100 mb-4">
          Supported Reporting Standards
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {reportingStandards.map((standard) => (
            <Card
              key={standard.id}
              variant="default"
              padding="sm"
              hover
              className="cursor-pointer"
              ariaLabel={`Generate a ${standard.name} report`}
              onClick={() => {
                setFormData(prev => ({ ...prev, standard: standard.id }));
                setSelectedReportType('compliance');
                setShowGenerateModal(true);
              }}
            >
              <div className="text-center py-2">
                <div className={`w-10 h-10 mx-auto rounded-xl bg-${standard.color}-100 dark:bg-${standard.color}-900/30 flex items-center justify-center mb-2`}>
                  <MapPin className={`w-5 h-5 text-${standard.color}-600`} />
                </div>
                <h3 className="font-medium text-earth-800 dark:text-earth-100 text-sm">
                  {standard.name}
                </h3>
                <p className="text-xs text-earth-500 dark:text-earth-400 mt-0.5">
                  {standard.region}
                </p>
              </div>
            </Card>
          ))}
        </div>
      </motion.div>

      {/* Report Type Cards */}
      <motion.div variants={item}>
        <h2 className="text-lg font-semibold text-earth-800 dark:text-earth-100 mb-4">
          Report Types
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {reportTypes.map((type) => {
            const Icon = type.icon;
            const count = reports.filter((r) => r.type.toLowerCase().includes(type.name.toLowerCase().split(' ')[0])).length;
            return (
              <Card
                key={type.id}
                variant="default"
                padding="sm"
                hover
                className="cursor-pointer"
                onClick={() => {
                  setSelectedReportType(type.id);
                  setShowGenerateModal(true);
                }}
              >
                <div className="flex flex-col items-center text-center py-2">
                  <div className="w-12 h-12 rounded-xl bg-grass-100 dark:bg-earth-700 flex items-center justify-center mb-3">
                    <Icon className="w-6 h-6 text-grass-600 dark:text-grass-400" />
                  </div>
                  <h3 className="font-medium text-earth-800 dark:text-earth-100 text-sm">
                    {type.name}
                  </h3>
                  <p className="text-xs text-earth-500 dark:text-earth-400 mt-1">
                    {count} report{count !== 1 ? 's' : ''}
                  </p>
                </div>
              </Card>
            );
          })}
        </div>
      </motion.div>

      {/* Reports List */}
      <motion.div variants={item}>
        <Card variant="default">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <CardHeader
              title="Generated Reports"
              subtitle="View and download your reports"
              action={
                <TabsList variant="pills">
                  <TabsTrigger value="all" variant="pills">All ({reportCounts.all})</TabsTrigger>
                  <TabsTrigger value="completed" variant="pills">Completed ({reportCounts.completed})</TabsTrigger>
                  <TabsTrigger value="generating" variant="pills">In Progress ({reportCounts.generating})</TabsTrigger>
                </TabsList>
              }
            />

            <TabsContent value={activeTab} forceMount className="mt-0">
              {loading && (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-8 h-8 animate-spin text-grass-600" />
                  <span className="ml-2 text-earth-500">Loading reports...</span>
                </div>
              )}
              {!loading && filteredReports.length === 0 && (
                <EmptyReports onGenerate={() => setShowGenerateModal(true)} />
              )}
              {!loading && filteredReports.length > 0 && (
                <div className="divide-y divide-earth-200 dark:divide-earth-700">
                  {filteredReports.map((report) => {
                    const status = statusConfig[report.status];
                    const StatusIcon = status.icon;
                    const FormatIcon = getFormatIcon(report.format);

                    return (
                      <div
                        key={report.id}
                        className="flex items-center justify-between py-4 first:pt-0 last:pb-0"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 rounded-lg bg-earth-100 dark:bg-earth-800 border border-earth-200 dark:border-earth-700 flex items-center justify-center">
                            <FormatIcon className="w-5 h-5 text-teal-600 dark:text-teal-400" />
                          </div>
                          <div>
                            <h3 className="font-medium text-earth-900 dark:text-earth-100">
                              {report.name}
                            </h3>
                            <div className="flex items-center gap-3 mt-1">
                              <span className="text-xs font-mono text-earth-500 dark:text-earth-400">
                                {report.type}
                              </span>
                              {report.standard && (
                                <>
                                  <span className="text-earth-300 dark:text-earth-600">•</span>
                                  <Badge variant="default" size="sm">
                                    {reportingStandards.find(s => s.id === report.standard)?.name || report.standard}
                                  </Badge>
                                </>
                              )}
                              <span className="text-earth-300 dark:text-earth-600">•</span>
                              <span className="text-xs font-mono text-earth-500 dark:text-earth-400 flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                {new Date(report.createdAt).toLocaleDateString()}
                              </span>
                              {report.emissions !== undefined && (
                                <>
                                  <span className="text-earth-300 dark:text-earth-600">•</span>
                                  <span className="text-xs font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-300">
                                    {(report.emissions / 1000).toFixed(2)} tCO₂e
                                  </span>
                                </>
                              )}
                            </div>
                            {report.status === 'generating' && (
                              <div className="mt-2 w-48">
                                <Progress value={65} size="sm" variant="grass" />
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-4">
                          <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${status.color}`}>
                            <StatusIcon className="w-3.5 h-3.5" />
                            {status.label}
                          </div>

                          <div className="flex items-center gap-1">
                            {/* Drafts (required fields missing) can be opened to read the validation notes. */}
                            {(report.status === 'completed' || report.status === 'pending') && (
                              <IconButton
                                icon={<Eye className="w-4 h-4" />}
                                variant="ghost"
                                size="sm"
                                tooltip={`View ${report.name}`}
                                onClick={() => void handleViewReport(report)}
                              />
                            )}
                            {report.status === 'completed' && (
                              <IconButton
                                icon={<Download className="w-4 h-4" />}
                                variant="ghost"
                                size="sm"
                                tooltip={`Download ${report.name}`}
                                onClick={() => void handleDownloadReport(report)}
                              />
                            )}
                            <IconButton
                              icon={<Trash2 className="w-4 h-4" />}
                              variant="ghost"
                              size="sm"
                              tooltip={`Delete ${report.name}`}
                              onClick={() => void handleDeleteReport(report.id)}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </Card>
      </motion.div>

      {/* View Report Modal */}
      <Modal
        isOpen={Boolean(viewReport)}
        onClose={() => setViewReport(null)}
        title={viewReport?.name ?? 'Report'}
        size="lg"
      >
        {viewReport && (
          <div className="space-y-5" data-testid="report-details">
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-earth-500 dark:text-earth-400">Project</dt>
                <dd className="font-medium text-earth-800 dark:text-earth-100">{viewReport.projectName ?? 'Unknown'}</dd>
              </div>
              <div>
                <dt className="text-xs text-earth-500 dark:text-earth-400">Standard</dt>
                <dd className="font-medium text-earth-800 dark:text-earth-100">
                  {reportingStandards.find((s) => s.id === viewReport.standard)?.name ?? viewReport.standard ?? 'GHG Protocol'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-earth-500 dark:text-earth-400">Format</dt>
                <dd className="font-medium text-earth-800 dark:text-earth-100">{viewReport.format}</dd>
              </div>
              <div>
                <dt className="text-xs text-earth-500 dark:text-earth-400">Generated</dt>
                <dd className="font-medium text-earth-800 dark:text-earth-100">
                  {new Date(viewReport.createdAt).toLocaleString()}
                </dd>
              </div>
              {viewReport.emissions !== undefined && (
                <div>
                  <dt className="text-xs text-earth-500 dark:text-earth-400">Total emissions</dt>
                  <dd className="font-medium text-earth-800 dark:text-earth-100">
                    {(viewReport.emissions / 1000).toFixed(2)} tCO₂e
                  </dd>
                </div>
              )}
            </dl>
            {viewLoading && (
              <p className="flex items-center gap-2 text-sm text-earth-500 dark:text-earth-400">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading report details...
              </p>
            )}
            {viewDetail && (
              <>
                <div className="grid grid-cols-3 gap-3 text-center">
                  {(['scope1', 'scope2', 'scope3'] as const).map((scope) => (
                    <div key={scope} className="rounded-lg bg-earth-50 dark:bg-earth-800 p-3">
                      <p className="text-xs text-earth-500 dark:text-earth-400">Scope {scope.slice(-1)}</p>
                      <p className="text-lg font-semibold tabular-nums text-earth-800 dark:text-earth-100">
                        {((viewDetail.emissions?.[scope] ?? 0) / 1000).toFixed(2)}
                        <span className="ml-1 text-xs font-normal text-earth-500 dark:text-earth-400">tCO₂e</span>
                      </p>
                    </div>
                  ))}
                </div>
                {viewDetail.warnings.length > 0 && (
                  <div>
                    <p className="text-sm font-medium text-earth-800 dark:text-earth-100 mb-1">
                      Validation notes ({viewDetail.warnings.length})
                    </p>
                    <ul className="list-disc pl-5 text-sm text-earth-600 dark:text-earth-300 space-y-0.5">
                      {viewDetail.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        )}
        <ModalFooter>
          <Button variant="outline" onClick={() => setViewReport(null)}>
            Close
          </Button>
          {viewReport?.status === 'completed' && (
            <Button variant="primary" onClick={() => void handleDownloadReport(viewReport)}>
              <Download className="w-4 h-4" />
              Download
            </Button>
          )}
        </ModalFooter>
      </Modal>

      {/* Generate Report Modal */}
      <Modal
        isOpen={showGenerateModal}
        onClose={() => {
          setShowGenerateModal(false);
          setSelectedReportType(null);
          resetForm();
        }}
        title="Generate Report"
        size="lg"
      >
        <div className="space-y-6">
          {/* Report Type Selection */}
          <div>
            <p className="block text-sm font-medium text-earth-700 dark:text-earth-300 mb-3">
              Report Type
            </p>
            <div className="grid grid-cols-2 gap-3">
              {reportTypes.map((type) => {
                const Icon = type.icon;
                const isSelected = selectedReportType === type.id;
                return (
                  <button
                    key={type.id}
                    onClick={() => setSelectedReportType(type.id)}
                    className={`flex items-start gap-3 p-4 rounded-xl border-2 transition-all text-left ${
                      isSelected
                        ? 'border-grass-500 bg-grass-50 dark:bg-grass-900/20'
                        : 'border-grass-200 dark:border-earth-700 hover:border-grass-300 dark:hover:border-earth-600'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                      isSelected ? 'bg-grass-500 text-white' : 'bg-grass-100 dark:bg-earth-700 text-grass-600 dark:text-grass-400'
                    }`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-medium text-earth-800 dark:text-earth-100">
                        {type.name}
                      </h4>
                      <p className="text-xs text-earth-500 dark:text-earth-400 mt-0.5">
                        {type.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Configuration */}
          <div className="space-y-4">
            <Select
              label="Project"
              required
              value={formData.projectId}
              onChange={(e) => setFormData(prev => ({ ...prev, projectId: e.target.value }))}
              options={[
                { value: '', label: 'Select project...' },
                ...projects.map(p => ({ value: p.id, label: p.name })),
              ]}
            />

            <Select
              label="Reporting Standard (Optional)"
              value={formData.standard}
              onChange={(e) => setFormData(prev => ({ ...prev, standard: e.target.value }))}
              options={[
                { value: '', label: 'Select standard...' },
                ...reportingStandards.map(s => ({ value: s.id, label: `${s.name} - ${s.description}` })),
              ]}
            />

            <div className="grid grid-cols-2 gap-4">
              <Input
                label="Start Date (Optional)"
                type="date"
                value={formData.startDate}
                onChange={(e) => setFormData(prev => ({ ...prev, startDate: e.target.value }))}
              />
              <Input
                label="End Date (Optional)"
                type="date"
                value={formData.endDate}
                onChange={(e) => setFormData(prev => ({ ...prev, endDate: e.target.value }))}
              />
            </div>

            <Select
              label="Output Format"
              value={formData.format}
              onChange={(e) => setFormData(prev => ({ ...prev, format: e.target.value }))}
              options={[
                { value: 'pdf', label: 'PDF Document' },
                { value: 'excel', label: 'Excel Spreadsheet' },
                { value: 'csv', label: 'CSV Data' },
                { value: 'json', label: 'JSON Data' },
              ]}
            />

            {/* Report Options */}
            <div>
              <p className="block text-sm font-medium text-earth-700 dark:text-earth-300 mb-3">
                Include Sections
              </p>
              <div className="space-y-2">
                <Checkbox
                  label="Executive Summary"
                  checked={formData.includeSections.executiveSummary}
                  onChange={(e) => setFormData(prev => ({
                    ...prev,
                    includeSections: { ...prev.includeSections, executiveSummary: e.target.checked }
                  }))}
                />
                <Checkbox
                  label="Emissions Breakdown by Scope"
                  checked={formData.includeSections.scopeBreakdown}
                  onChange={(e) => setFormData(prev => ({
                    ...prev,
                    includeSections: { ...prev.includeSections, scopeBreakdown: e.target.checked }
                  }))}
                />
                <Checkbox
                  label="Category Analysis"
                  checked={formData.includeSections.categoryAnalysis}
                  onChange={(e) => setFormData(prev => ({
                    ...prev,
                    includeSections: { ...prev.includeSections, categoryAnalysis: e.target.checked }
                  }))}
                />
                <Checkbox
                  label="Trend Analysis & Charts"
                  checked={formData.includeSections.trendAnalysis}
                  onChange={(e) => setFormData(prev => ({
                    ...prev,
                    includeSections: { ...prev.includeSections, trendAnalysis: e.target.checked }
                  }))}
                />
                <Checkbox
                  label="Methodology Notes"
                  checked={formData.includeSections.methodology}
                  onChange={(e) => setFormData(prev => ({
                    ...prev,
                    includeSections: { ...prev.includeSections, methodology: e.target.checked }
                  }))}
                />
                <Checkbox
                  label="Data Tables (Appendix)"
                  checked={formData.includeSections.dataTables}
                  onChange={(e) => setFormData(prev => ({
                    ...prev,
                    includeSections: { ...prev.includeSections, dataTables: e.target.checked }
                  }))}
                />
              </div>
            </div>
          </div>
        </div>
        <ModalFooter>
          <Button
            variant="outline"
            onClick={() => {
              setShowGenerateModal(false);
              setSelectedReportType(null);
              resetForm();
            }}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleGenerateReport()}
            disabled={!selectedReportType || !formData.projectId || generating}
          >
            {generating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            Generate Report
          </Button>
        </ModalFooter>
      </Modal>
    </motion.div>
  );
};

export default Reports;
