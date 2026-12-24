/**
 * SSH/SFTP Connector
 *
 * Fetches emission data files from remote servers via SSH/SFTP.
 * Commands are executed with argument arrays (no local shell) and every
 * caller-supplied field is allow-listed so host / path / pattern values
 * cannot inject extra SSH options or remote shell syntax.
 */

import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../utils/logger';
import { isBlockedMetadataHost } from '../utils/outboundUrl';
import type { IDataConnector } from './types';
import { FileParser } from './fileParser';

const HOST_RE = /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*|(?:\d{1,3}\.){3}\d{1,3}|[a-fA-F0-9:]+)$/;
const USER_RE = /^[A-Za-z0-9._-]{1,64}$/;
const REMOTE_PATH_RE = /^\/[A-Za-z0-9._\/-]*$/;
const FILE_PATTERN_RE = /^[A-Za-z0-9._*?-]{1,128}$/;
const KEY_PATH_RE = /^[A-Za-z0-9._:\\\/-]+$/;
const SAFE_REMOTE_FILE_RE = /^\/[A-Za-z0-9._\/-]+$/;

export interface SshConfig {
  host: string;
  port?: number;
  username: string;
  authMethod: 'password' | 'key';
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
  remotePath: string;
  filePattern?: string;
  localPath?: string;
  knownHostsPolicy?: 'strict' | 'accept_new' | 'no_check';
  connectTimeout?: number;
}

export function assertSafeSshConfig(config: SshConfig): void {
  if (!config.host || !HOST_RE.test(config.host) || isBlockedMetadataHost(config.host)) {
    throw new Error('SSH host is invalid or not allowed');
  }
  if (!config.username || !USER_RE.test(config.username)) {
    throw new Error('SSH username is invalid');
  }
  if (config.port !== undefined) {
    const port = Number(config.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('SSH port is invalid');
    }
  }
  if (config.knownHostsPolicy === 'no_check') {
    throw new Error('SSH host-key checking cannot be disabled');
  }
  if (config.authMethod === 'key') {
    if (!config.privateKeyPath || !KEY_PATH_RE.test(config.privateKeyPath) || config.privateKeyPath.includes('..')) {
      throw new Error('Private key path is invalid');
    }
  }
  if (config.remotePath) {
    assertSafeRemotePath(config.remotePath);
  }
  if (config.filePattern) {
    assertSafeFilePattern(config.filePattern);
  }
}

export function assertSafeRemotePath(remotePath: string): void {
  if (!REMOTE_PATH_RE.test(remotePath) || remotePath.includes('..')) {
    throw new Error('Remote path is invalid');
  }
}

export function assertSafeFilePattern(filePattern: string): void {
  if (!FILE_PATTERN_RE.test(filePattern)) {
    throw new Error('File pattern is invalid');
  }
}

function runCommand(command: string, args: string[], timeoutMs: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`${command} timed out`));
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(stderr.trim() || `${command} exited with code ${code}`));
      }
    });
  });
}

export class SshConnector implements IDataConnector {
  private config: SshConfig | null = null;
  private localDownloadPath: string = '';
  private readonly fileParser: FileParser;

  constructor() {
    this.fileParser = new FileParser();
  }

  async connect(config: Record<string, any>): Promise<boolean> {
    try {
      this.config = config as SshConfig;

      if (!this.config.host || !this.config.username) {
        throw new Error('SSH host and username are required');
      }
      if (this.config.authMethod === 'key' && !this.config.privateKeyPath) {
        throw new Error('Private key path is required for key-based authentication');
      }
      if (this.config.authMethod === 'password' && !this.config.password) {
        throw new Error('Password is required for password-based authentication');
      }

      assertSafeSshConfig(this.config);

      this.localDownloadPath = this.resolveLocalDownloadPath(this.config.localPath);
      if (!fs.existsSync(this.localDownloadPath)) {
        fs.mkdirSync(this.localDownloadPath, { recursive: true });
      }

      const timeout = this.config.connectTimeout || 10000;
      await runCommand('ssh', this.buildSshArgs(['echo', 'connection_test']), timeout);

      logger.info(`SSH connected to ${this.config.host}:${this.config.port || 22}`);
      return true;
    } catch (error: any) {
      logger.error('SSH connection failed:', error.message);
      this.config = null;
      return false;
    }
  }

  async fetchData(config: Record<string, any>): Promise<any[]> {
    if (!this.config) {
      throw new Error('SSH connector not connected. Call connect() first.');
    }

    const remotePath = config.remotePath || this.config.remotePath;
    const filePattern = config.filePattern || this.config.filePattern || '*';
    assertSafeRemotePath(remotePath);
    assertSafeFilePattern(filePattern);

    try {
      const timeout = this.config.connectTimeout || 10000;
      const { stdout } = await runCommand(
        'ssh',
        this.buildSshArgs(['find', remotePath, '-maxdepth', '1', '-type', 'f', '-name', filePattern]),
        Math.max(timeout, 30000)
      );
      const remoteFiles = stdout
        .trim()
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => SAFE_REMOTE_FILE_RE.test(line) && !line.includes('..') && line.startsWith(remotePath));

      if (remoteFiles.length === 0) {
        logger.warn(`No files matching pattern "${filePattern}" found at ${remotePath}`);
        return [];
      }

      logger.info(`Found ${remoteFiles.length} files to download from ${this.config.host}`);

      const allData: any[] = [];
      for (const remoteFile of remoteFiles) {
        const fileName = path.basename(remoteFile);
        if (!fileName || fileName === '.' || fileName === '..') continue;
        const localFile = path.join(this.localDownloadPath, fileName);

        try {
          await runCommand('scp', this.buildScpArgs(remoteFile, localFile), Math.max(timeout, 30000));
          logger.info(`Downloaded: ${fileName}`);
          const fileData = await this.fileParser.fetchData({ filePath: localFile });
          allData.push(...fileData);
        } catch (err: any) {
          logger.error(`Failed to download ${fileName}:`, err.message);
        }
      }

      return allData;
    } catch (error: any) {
      throw new Error(`SSH fetch failed: ${error.message}`);
    }
  }

  async parseData(rawData: any[], mapping?: Record<string, string>): Promise<any[]> {
    return this.fileParser.parseData(rawData, mapping);
  }

  async validate(data: any[]): Promise<{ valid: any[]; errors: any[] }> {
    return this.fileParser.validate(data);
  }

  async disconnect(): Promise<void> {
    if (this.localDownloadPath && fs.existsSync(this.localDownloadPath)) {
      try {
        const files = fs.readdirSync(this.localDownloadPath);
        for (const file of files) {
          fs.unlinkSync(path.join(this.localDownloadPath, file));
        }
        fs.rmdirSync(this.localDownloadPath);
      } catch (err: any) {
        logger.warn('Failed to clean up download directory:', err.message);
      }
    }
    this.config = null;
    logger.info('SSH connector disconnected');
  }

  private resolveLocalDownloadPath(requested?: string): string {
    const root = path.resolve(process.cwd(), 'uploads', 'sync');
    const fallback = path.join(root, Date.now().toString());
    if (!requested) return fallback;
    const resolved = path.resolve(requested);
    const relative = path.relative(root, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('Local download path must stay inside the uploads directory');
    }
    return resolved;
  }

  private hostKeyArgs(): string[] {
    if (this.config?.knownHostsPolicy === 'accept_new') {
      return ['-o', 'StrictHostKeyChecking=accept-new'];
    }
    return ['-o', 'StrictHostKeyChecking=yes'];
  }

  private buildSshArgs(remoteCommand: string[]): string[] {
    if (!this.config) throw new Error('No SSH config');

    const timeout = Math.floor((this.config.connectTimeout || 10000) / 1000);
    const args = [
      '-o', 'BatchMode=yes',
      ...this.hostKeyArgs(),
      '-o', `ConnectTimeout=${timeout}`,
    ];

    if (this.config.port && this.config.port !== 22) {
      args.push('-p', String(this.config.port));
    }
    if (this.config.authMethod === 'key' && this.config.privateKeyPath) {
      args.push('-i', this.config.privateKeyPath);
    }

    args.push(`${this.config.username}@${this.config.host}`, '--', ...remoteCommand);
    return args;
  }

  private buildScpArgs(remotePath: string, localPath: string): string[] {
    if (!this.config) throw new Error('No SSH config');

    const args = [
      '-o', 'BatchMode=yes',
      ...this.hostKeyArgs(),
    ];

    if (this.config.port && this.config.port !== 22) {
      args.push('-P', String(this.config.port));
    }
    if (this.config.authMethod === 'key' && this.config.privateKeyPath) {
      args.push('-i', this.config.privateKeyPath);
    }

    args.push(`${this.config.username}@${this.config.host}:${remotePath}`, localPath);
    return args;
  }
}
