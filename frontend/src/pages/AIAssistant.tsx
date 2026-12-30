import React, { useState, useRef, useEffect } from 'react';
import { motion } from '@/lib/motion';
import {
  Bot,
  Send,
  Sparkles,
  Lightbulb,
  HelpCircle,
  Leaf,
  TrendingUp,
  FileText,
  Calculator,
  RefreshCw,
  Copy,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select, Textarea } from '@/components/ui/Input';
import { LlmResultPanel } from '@/components/llm/LlmResultPanel';
import { agentApi, projectsApi, type AgentAnswer, type AgentStatus } from '@/lib/api';
import { downloadBlob } from '@/lib/download';
import { useAppStore } from '@/store/appStore';

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05 } },
};

const item = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0 },
};

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  meta?: AgentAnswer['meta'];
}

const suggestedQuestions = [
  { icon: Calculator, text: 'How do I calculate Scope 3 emissions for business travel?' },
  { icon: FileText, text: 'What are the reporting requirements for EU CBAM?' },
  { icon: TrendingUp, text: 'Summarize emissions trends for the selected project.' },
  { icon: Leaf, text: 'Which activities are missing emission factors?' },
];

function downloadFormatted(answer: AgentAnswer) {
  const formatted = answer.formatted;
  if (!formatted) return;
  if (formatted.encoding === 'base64') {
    const binary = atob(formatted.content);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.codePointAt(i) ?? 0;
    downloadBlob(formatted.filename, new Blob([bytes], { type: formatted.mimeType }));
    return;
  }
  downloadBlob(formatted.filename, new Blob([formatted.content], { type: formatted.mimeType }));
}

export const AIAssistant: React.FC = () => {
  const currentProject = useAppStore((state) => state.currentProject);
  const storeProjects = useAppStore((state) => state.projects);
  const [projectId, setProjectId] = useState(currentProject?.id || '');
  const [projects, setProjects] = useState(storeProjects);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      role: 'assistant',
      content:
        'Hello. I can chat about ESG reporting and, when a project is selected, ground answers in that project\'s calculated totals. Model output is advisory and never signs or submits a report.',
      timestamp: new Date(),
    },
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [analysis, setAnalysis] = useState<AgentAnswer | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [tone, setTone] = useState<'executive' | 'auditor' | 'operations' | 'technical'>('executive');
  const [language, setLanguage] = useState('English');
  const [wording, setWording] = useState('');
  const [format, setFormat] = useState<'markdown' | 'text' | 'json' | 'csv' | 'pdf' | 'excel'>('markdown');
  const [report, setReport] = useState<AgentAnswer | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (currentProject?.id && !projectId) setProjectId(currentProject.id);
  }, [currentProject?.id, projectId]);

  useEffect(() => {
    if (storeProjects.length > 0) setProjects(storeProjects);
    void projectsApi.getAll({ limit: 100 }).then((res) => {
      const list = (res.data as { projects?: Array<{ id: string; name: string }> } | Array<{ id: string; name: string }> | undefined);
      const rows = Array.isArray(list) ? list : list?.projects;
      if (Array.isArray(rows) && rows.length > 0) setProjects(rows as typeof storeProjects);
    });
  }, [storeProjects]);

  useEffect(() => {
    let cancelled = false;
    void agentApi.status().then((res) => {
      if (cancelled) return;
      if (res.success && res.data) {
        setStatus(res.data);
        setStatusError(null);
      } else {
        setStatusError(res.error || 'Could not load LLM status.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSend = async () => {
    if (!inputValue.trim() || isTyping) return;
    const text = inputValue.trim();
    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: text,
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, userMessage]);
    setInputValue('');
    setIsTyping(true);
    setChatError(null);

    const history = messages
      .filter((m) => m.id !== '1')
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));

    const res = await agentApi.chat({
      message: text,
      projectId: projectId || undefined,
      sessionId,
      history,
    });
    setIsTyping(false);
    if (!res.success || !res.data) {
      setChatError(res.error || 'The assistant could not answer.');
      return;
    }
    if (res.data.sessionId) setSessionId(res.data.sessionId);
    setMessages((prev) => [
      ...prev,
      {
        id: `${Date.now()}-assistant`,
        role: 'assistant',
        content: res.data!.content,
        timestamp: new Date(),
        meta: res.data!.meta,
      },
    ]);
  };

  const runAnalysis = async (kind: 'trends' | 'analyze') => {
    if (!projectId) {
      setAnalysisError('Select a project to analyze stored activity data.');
      return;
    }
    setAnalysisLoading(true);
    setAnalysisError(null);
    const res = kind === 'trends'
      ? await agentApi.trends({ projectId })
      : await agentApi.analyze({ projectId });
    setAnalysisLoading(false);
    if (!res.success || !res.data) {
      setAnalysisError(res.error || 'Analysis failed.');
      setAnalysis(null);
      return;
    }
    setAnalysis(res.data);
  };

  const runReport = async () => {
    if (!projectId) {
      setReportError('Select a project to generate a narrative report.');
      return;
    }
    setReportLoading(true);
    setReportError(null);
    const res = await agentApi.generateReport({ projectId, tone, language, wording, format });
    setReportLoading(false);
    if (!res.success || !res.data) {
      setReportError(res.error || 'Report generation failed.');
      setReport(null);
      return;
    }
    setReport(res.data);
  };

  const copyToClipboard = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const projectOptions = [
    { value: '', label: 'No project (general questions)' },
    ...projects.map((p) => ({ value: p.id, label: p.name })),
  ];

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={item} className="flex flex-col gap-4 lg:flex-row lg:justify-between lg:items-start">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-earth-800 dark:text-earth-100">AI Assistant</h1>
            <Badge variant="grass">
              <Sparkles className="w-3 h-3 mr-1" />
              Live
            </Badge>
          </div>
          <p className="text-earth-500 dark:text-earth-400 mt-1">
            Chat, analyze project data, and draft custom narrative reports. GHG totals stay on the calculated ledger.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setMessages([messages[0]]);
            setSessionId(undefined);
            setChatError(null);
          }}
        >
          <RefreshCw className="w-4 h-4 mr-2" />
          New Chat
        </Button>
      </motion.div>

      {statusError && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-900/20 text-red-700 text-sm">{statusError}</div>
      )}
      {status && !status.configured && (
        <div className="flex items-start gap-2 p-4 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-sm">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            No LLM provider is configured. Chat still works for project summaries labeled as non-LLM.
            An administrator can connect OpenAI, Azure, Ollama, LM Studio, or a custom endpoint in Settings → Administration → AI model.
          </span>
        </div>
      )}
      {status?.configured && (
        <p className="text-sm text-earth-500">
          Provider: {status.provider}
          {status.model ? ` · ${status.model}` : ''} ({status.source})
        </p>
      )}

      <div className="max-w-md">
        <Select
          label="Project context"
          aria-label="Project context"
          options={projectOptions}
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
        />
      </div>

      <motion.div variants={item} className="flex flex-col xl:flex-row gap-6 min-h-[28rem]">
        <Card variant="default" className="flex-1 flex flex-col overflow-hidden min-h-[28rem]">
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((message) => (
              <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[80%] rounded-2xl p-4 ${
                    message.role === 'user'
                      ? 'bg-grass-500 text-white'
                      : 'bg-grass-50 dark:bg-earth-800 text-earth-800 dark:text-earth-100'
                  }`}
                >
                  {message.role === 'assistant' && (
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-6 h-6 rounded-full bg-grass-200 dark:bg-earth-700 flex items-center justify-center">
                        <Bot className="w-4 h-4 text-grass-600 dark:text-grass-400" />
                      </div>
                      <span className="text-sm font-medium">ESG Assistant</span>
                      {message.meta && (
                        <Badge variant={message.meta.llmUsed ? 'grass' : 'default'} size="sm">
                          {message.meta.llmUsed ? 'LLM' : 'Non-LLM'}
                        </Badge>
                      )}
                    </div>
                  )}
                  <div className="whitespace-pre-wrap text-sm">{message.content}</div>
                  {message.meta?.reason && (
                    <p className="text-xs mt-2 opacity-80">{message.meta.reason}</p>
                  )}
                  {message.role === 'assistant' && (
                    <div className="flex justify-end mt-2">
                      <button
                        type="button"
                        aria-label="Copy response"
                        onClick={() => copyToClipboard(message.content, message.id)}
                        className="text-earth-400 hover:text-earth-600 dark:hover:text-earth-300 transition-colors"
                      >
                        {copiedId === message.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {isTyping && (
              <div className="flex justify-start">
                <div className="bg-grass-50 dark:bg-earth-800 rounded-2xl p-4 text-sm text-earth-500">
                  Waiting for the assistant…
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {chatError && (
            <div className="px-4 pb-2 text-sm text-red-600">{chatError}</div>
          )}

          <div className="border-t border-grass-100 dark:border-earth-700 p-4">
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Message"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSend()}
                placeholder="Ask about emissions, reporting, or this project's data..."
                className="flex-1 px-4 py-3 rounded-xl border border-grass-200 dark:border-earth-700 bg-white dark:bg-earth-800 text-earth-800 dark:text-earth-100 placeholder-earth-400 focus:outline-none focus:ring-2 focus:ring-grass-500"
              />
              <Button variant="primary" aria-label="Send message" onClick={() => void handleSend()} disabled={!inputValue.trim() || isTyping}>
                <Send className="w-5 h-5" />
              </Button>
            </div>
          </div>
        </Card>

        <div className="w-full xl:w-80 space-y-4">
          <Card variant="grass">
            <CardHeader title="Suggested Questions" subtitle="Click to ask" />
            <div className="space-y-2 mt-4">
              {suggestedQuestions.map((q) => {
                const Icon = q.icon;
                return (
                  <button
                    key={q.text}
                    onClick={() => setInputValue(q.text)}
                    className="w-full flex items-start gap-3 p-3 rounded-xl bg-white dark:bg-earth-800 hover:bg-grass-50 dark:hover:bg-earth-700 text-left transition-colors"
                  >
                    <Icon className="w-5 h-5 text-grass-500 shrink-0 mt-0.5" />
                    <span className="text-sm text-earth-700 dark:text-earth-300">{q.text}</span>
                  </button>
                );
              })}
            </div>
          </Card>
          <Card variant="default">
            <CardHeader title="Capabilities" subtitle="Advisory only" />
            <div className="space-y-3 mt-4 text-sm text-earth-600 dark:text-earth-300">
              <div className="flex items-center gap-2"><Calculator className="w-4 h-4 text-grass-600" /> Grounded project chat</div>
              <div className="flex items-center gap-2"><TrendingUp className="w-4 h-4 text-grass-600" /> Trend analysis</div>
              <div className="flex items-center gap-2"><Lightbulb className="w-4 h-4 text-amber-600" /> Data-quality gaps</div>
              <div className="flex items-center gap-2"><HelpCircle className="w-4 h-4 text-purple-600" /> Custom narrative reports</div>
            </div>
          </Card>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card variant="default">
          <CardHeader title="Trends and data analysis" subtitle="Uses calculated project data" />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" loading={analysisLoading} onClick={() => void runAnalysis('trends')}>
              Analyze trends
            </Button>
            <Button variant="outline" size="sm" loading={analysisLoading} onClick={() => void runAnalysis('analyze')}>
              Analyze data quality
            </Button>
          </div>
          {analysisError && <p className="text-sm text-red-600 mt-3">{analysisError}</p>}
          <div className="mt-4">
            <LlmResultPanel result={analysis} emptyText="Select a project and run trend or data-quality analysis." />
          </div>
        </Card>

        <Card variant="default">
          <CardHeader title="Custom narrative report" subtitle="Does not sign or submit reports" />
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Tone"
              value={tone}
              onChange={(e) => setTone(e.target.value as typeof tone)}
              options={[
                { value: 'executive', label: 'Executive' },
                { value: 'auditor', label: 'Auditor' },
                { value: 'operations', label: 'Operations' },
                { value: 'technical', label: 'Technical' },
              ]}
            />
            <Select
              label="Format"
              value={format}
              onChange={(e) => setFormat(e.target.value as typeof format)}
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
            <label className="block text-xs font-semibold uppercase tracking-wider text-earth-600 mb-1.5" htmlFor="llm-language">
              Language
            </label>
            <input
              id="llm-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-earth-300 bg-white dark:bg-earth-900 text-sm"
            />
          </div>
          <div className="mt-3">
            <Textarea
              label="Wording instructions"
              value={wording}
              onChange={(e) => setWording(e.target.value)}
              placeholder="Optional: shorter sentences, include methodology caveats, etc."
            />
          </div>
          <div className="mt-3 flex gap-2">
            <Button variant="primary" size="sm" loading={reportLoading} onClick={() => void runReport()}>
              Generate narrative
            </Button>
            {report?.formatted && (
              <Button variant="outline" size="sm" onClick={() => downloadFormatted(report)}>
                Download
              </Button>
            )}
          </div>
          {reportError && <p className="text-sm text-red-600 mt-3">{reportError}</p>}
          <div className="mt-4">
            <LlmResultPanel result={report} emptyText="Generate a narrative from the selected project's official metrics." />
          </div>
        </Card>
      </div>
    </motion.div>
  );
};

export default AIAssistant;
