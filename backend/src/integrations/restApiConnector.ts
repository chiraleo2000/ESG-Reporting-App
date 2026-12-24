/**
 * REST API Connector
 * 
 * Fetches emission data from external REST APIs (ERP, IoT platforms, 
 * government databases, etc.) with configurable authentication,
 * retry logic, and field mapping.
 */

import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import { logger } from '../utils/logger';
import { assertAllowedOutboundUrl, assertRelativeEndpoint, assertSafeOutboundUrl } from '../utils/outboundUrl';
import type { IDataConnector } from './types';

export interface RestApiConfig {
  baseUrl: string;
  authType: 'none' | 'bearer' | 'api_key' | 'basic' | 'oauth2';
  authToken?: string;
  apiKey?: string;
  apiKeyHeader?: string;
  username?: string;
  password?: string;
  oauth2?: {
    tokenUrl: string;
    clientId: string;
    clientSecret: string;
    scope?: string;
  };
  headers?: Record<string, string>;
  endpoints: {
    activities?: string;
    emissionFactors?: string;
    custom?: string;
  };
  timeout?: number;
  retryAttempts?: number;
  retryDelayMs?: number;
  pagination?: {
    type: 'offset' | 'cursor' | 'page';
    limitParam?: string;
    offsetParam?: string;
    cursorParam?: string;
    pageParam?: string;
    defaultLimit?: number;
  };
  responseDataPath?: string; // JSONPath-like dot notation to data array in response
}

/**
 * Outbound SSRF guard: only http(s) URLs, and never the link-local range used by cloud
 * metadata services (169.254.0.0/16, fd00:ec2::254, metadata.google.internal).
 * Private/loopback hosts stay allowed because on-prem data sources are a supported use case.
 */
export function assertAllowedBaseUrl(baseUrl: string): void {
  assertAllowedOutboundUrl(baseUrl);
}

export class RestApiConnector implements IDataConnector {
  private client: AxiosInstance | null = null;
  private config: RestApiConfig | null = null;

  async connect(config: Record<string, any>): Promise<boolean> {
    try {
      this.config = config as RestApiConfig;
      await this.assertConnectTargets(this.config);
      this.client = await this.createAuthenticatedClient(this.config);
      if (!(await this.confirmHostReachable())) {
        return false;
      }
      logger.info(`REST API connected: ${this.config.baseUrl}`);
      return true;
    } catch (error: any) {
      logger.error('REST API connection failed:', error.message);
      this.client = null;
      return false;
    }
  }

  async fetchData(config: Record<string, any>): Promise<any[]> {
    if (!this.client || !this.config) {
      throw new Error('REST API connector not connected. Call connect() first.');
    }

    const endpoint = config.endpoint || this.config.endpoints?.activities || '/data';
    assertRelativeEndpoint(endpoint);
    const retryAttempts = this.config.retryAttempts || 3;
    const retryDelay = this.config.retryDelayMs || 1000;

    return this.fetchWithRetry(endpoint, config.params, 1, retryAttempts, retryDelay);
  }

  /**
   * Attempts are inherently sequential (each waits for the previous failure plus a back-off),
   * so they are expressed as tail recursion rather than `await` inside a loop.
   */
  private async fetchWithRetry(
    endpoint: string,
    params: Record<string, any> | undefined,
    attempt: number,
    retryAttempts: number,
    retryDelay: number
  ): Promise<any[]> {
    try {
      let allData: any[];
      if (this.config?.pagination) {
        allData = await this.fetchPaginated(endpoint);
      } else {
        const response = await this.client!.get(endpoint, { params });

        // Extract data from response using path
        allData = this.extractData(response.data);
      }

      logger.info(`REST API fetched ${allData.length} records from ${endpoint}`);
      return allData;
    } catch (error: any) {
      logger.warn(`REST API fetch attempt ${attempt}/${retryAttempts} failed:`, error.message);
      if (attempt >= retryAttempts) {
        throw new Error(`REST API fetch failed after ${retryAttempts} attempts: ${error.message}`);
      }
      await new Promise(resolve => setTimeout(resolve, retryDelay * attempt));
      return this.fetchWithRetry(endpoint, params, attempt + 1, retryAttempts, retryDelay);
    }
  }

  async parseData(rawData: any[], mapping?: Record<string, string>): Promise<any[]> {
    if (!mapping || Object.keys(mapping).length === 0) {
      return rawData;
    }

    return rawData.map((item, index) => {
      try {
        const mapped: Record<string, any> = {};
        for (const [targetField, sourcePath] of Object.entries(mapping)) {
          mapped[targetField] = this.getNestedValue(item, sourcePath);
        }
        return mapped;
      } catch (error: any) {
        logger.warn(`Field mapping error at row ${index}:`, error.message);
        return null;
      }
    }).filter(Boolean);
  }

  async validate(data: any[]): Promise<{ valid: any[]; errors: any[] }> {
    const valid: any[] = [];
    const errors: any[] = [];

    for (let i = 0; i < data.length; i++) {
      const item = data[i];
      const itemErrors: string[] = [];

      // Basic validation: required fields for activity data
      if (!item.name && !item.activity_name && !item.description) {
        itemErrors.push('Missing activity name or description');
      }
      if (!item.scope && !item.emission_scope) {
        itemErrors.push('Missing emission scope');
      }
      if (item.quantity !== undefined && (typeof item.quantity !== 'number' || item.quantity < 0)) {
        itemErrors.push('Invalid quantity: must be a non-negative number');
      }

      if (itemErrors.length > 0) {
        errors.push({ row: i + 1, field: 'multiple', message: itemErrors.join('; ') });
      } else {
        valid.push(item);
      }
    }

    return { valid, errors };
  }

  async disconnect(): Promise<void> {
    this.client = null;
    this.config = null;
    logger.info('REST API connector disconnected');
  }

  // Private helpers

  private async assertConnectTargets(config: RestApiConfig): Promise<void> {
    await assertSafeOutboundUrl(config.baseUrl);
    if (config.endpoints) {
      for (const endpoint of Object.values(config.endpoints)) {
        if (endpoint) assertRelativeEndpoint(endpoint);
      }
    }
  }

  private async applyAuth(
    config: RestApiConfig,
    headers: Record<string, string>,
    axiosConfig: AxiosRequestConfig
  ): Promise<void> {
    switch (config.authType) {
      case 'bearer':
        if (config.authToken) {
          headers['Authorization'] = `Bearer ${config.authToken}`;
        }
        break;
      case 'api_key':
        if (config.apiKey) {
          const headerName = config.apiKeyHeader || 'X-API-Key';
          headers[headerName] = config.apiKey;
        }
        break;
      case 'basic':
        if (config.username && config.password) {
          axiosConfig.auth = {
            username: config.username,
            password: config.password,
          };
        }
        break;
      case 'oauth2':
        if (config.oauth2) {
          const token = await this.getOAuth2Token(config.oauth2);
          headers['Authorization'] = `Bearer ${token}`;
        }
        break;
    }
  }

  private async createAuthenticatedClient(config: RestApiConfig): Promise<AxiosInstance> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      ...config.headers,
    };

    const axiosConfig: AxiosRequestConfig = {
      baseURL: config.baseUrl,
      timeout: config.timeout || 30000,
      maxRedirects: 0,
    };

    await this.applyAuth(config, headers, axiosConfig);
    axiosConfig.headers = headers;
    return axios.create(axiosConfig);
  }

  /** HEAD `/`; 401/404/405 still prove the host answered. Network errors and 5xx do not. */
  private async confirmHostReachable(): Promise<boolean> {
    try {
      await this.client!.head('/');
      return true;
    } catch (healthError: any) {
      const status = healthError.response?.status as number | undefined;
      const reachable = status !== undefined && status < 500;
      if (!reachable) {
        logger.error('REST API health check failed:', healthError.message);
        this.client = null;
        return false;
      }
      logger.info(`REST API reachable at ${this.config!.baseUrl} (HEAD status ${status})`);
      return true;
    }
  }

  private async getOAuth2Token(oauth2Config: NonNullable<RestApiConfig['oauth2']>): Promise<string> {
    await assertSafeOutboundUrl(oauth2Config.tokenUrl);
    const response = await axios.post(oauth2Config.tokenUrl, {
      grant_type: 'client_credentials',
      client_id: oauth2Config.clientId,
      client_secret: oauth2Config.clientSecret,
      scope: oauth2Config.scope,
    }, { timeout: 15000, maxRedirects: 0 });
    return response.data.access_token;
  }

  private async fetchPaginated(endpoint: string): Promise<any[]> {
    if (!this.client || !this.config?.pagination) return [];

    return this.fetchPage(endpoint, this.config.pagination, this.config.pagination.defaultLimit || 100, 0, []);
  }

  /** Fetch one page, then (if more are expected) the next one; pages depend on each other's size. */
  private async fetchPage(
    endpoint: string,
    pagination: NonNullable<RestApiConfig['pagination']>,
    limit: number,
    offset: number,
    allData: any[]
  ): Promise<any[]> {
    const params: Record<string, any> = {};

    switch (pagination.type) {
      case 'offset':
        params[pagination.limitParam || 'limit'] = limit;
        params[pagination.offsetParam || 'offset'] = offset;
        break;
      case 'page':
        params[pagination.limitParam || 'limit'] = limit;
        params[pagination.pageParam || 'page'] = Math.floor(offset / limit) + 1;
        break;
    }

    const response = await this.client!.get(endpoint, { params });
    const data = this.extractData(response.data);

    allData.push(...data);

    // Safety limit
    if (allData.length > 10000) {
      logger.warn('REST API pagination safety limit reached (10000 records)');
      return allData;
    }

    if (data.length < limit) return allData;
    return this.fetchPage(endpoint, pagination, limit, offset + limit, allData);
  }

  private extractData(responseData: any): any[] {
    if (!this.config?.responseDataPath) {
      return Array.isArray(responseData) ? responseData : [responseData];
    }

    const value = this.getNestedValue(responseData, this.config.responseDataPath);
    return Array.isArray(value) ? value : [value];
  }

  private getNestedValue(obj: any, path: string): any {
    // Support JSONPath-like dot notation: "$.data.items" or "data.items"
    const cleanPath = path.replace(/^\$\.?/, '');
    return cleanPath.split('.').reduce((current, key) => {
      return current?.[key];
    }, obj);
  }
}
