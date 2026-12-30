import React from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import type { AgentAnswer } from '@/lib/api';

interface LlmResultPanelProps {
  result: AgentAnswer | null;
  emptyText?: string;
}

export const LlmResultPanel: React.FC<LlmResultPanelProps> = ({
  result,
  emptyText = 'Run an analysis to see grounded results.',
}) => {
  if (!result) {
    return <p className="text-sm text-earth-500">{emptyText}</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={result.meta.llmUsed ? 'grass' : 'default'}>
          {result.meta.llmUsed ? 'LLM narrative' : 'Non-LLM summary'}
        </Badge>
        {result.meta.provider && (
          <span className="text-xs text-earth-500">
            {result.meta.provider}
            {result.meta.model ? ` · ${result.meta.model}` : ''}
          </span>
        )}
        <Badge variant="default">Advisory</Badge>
      </div>
      {result.meta.reason && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-200 text-sm">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{result.meta.reason}</span>
        </div>
      )}
      {result.metrics && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-grass-50 dark:bg-earth-800 text-sm text-earth-700 dark:text-earth-300">
          <Info className="w-4 h-4 mt-0.5 shrink-0 text-grass-600" />
          <span>
            Official calculated total: <strong>{result.metrics.totalEmissionsKg} kgCO2e</strong>
            {' '}from {result.metrics.calculatedCount} calculated activities.
          </span>
        </div>
      )}
      <div className="whitespace-pre-wrap text-sm text-earth-700 dark:text-earth-200">{result.content}</div>
    </div>
  );
};

export default LlmResultPanel;
