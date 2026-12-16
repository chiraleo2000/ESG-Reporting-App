import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiResponse } from '../api';

export interface ApiResourceState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  requestId?: string;
  reload: () => Promise<void>;
  /** Replace the cached value (e.g. after a successful save) without refetching. */
  setData: (value: T | null) => void;
}

/**
 * Load one API resource and expose loading / error / reload state.
 * The fetcher is read through a ref so callers can pass inline lambdas.
 */
export function useApiResource<T>(fetcher: () => Promise<ApiResponse<T>>): ApiResourceState<T> {
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const mounted = useRef(true);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    const response = await fetcherRef.current();
    if (!mounted.current) return;
    if (response.success) {
      setData((response.data ?? null) as T | null);
    } else {
      setError(response.error || 'Could not load this section');
      setRequestId(response.requestId);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    void reload();
    return () => {
      mounted.current = false;
    };
  }, [reload]);

  return { data, loading, error, requestId, reload, setData };
}

/** Map `details: [{ field, message }]` from a validation error onto field names. */
export function fieldErrorsFrom(response: Pick<ApiResponse<unknown>, 'details'>): Record<string, string> {
  const result: Record<string, string> = {};
  if (Array.isArray(response.details)) {
    for (const item of response.details) {
      const { field, message } = (item ?? {}) as { field?: unknown; message?: unknown };
      if (typeof field === 'string' && typeof message === 'string' && !(field in result)) {
        result[field] = message;
      }
    }
  }
  return result;
}
