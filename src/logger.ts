import * as fs from 'fs';
import * as path from 'path';

type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'DEBUG' | 'SUCCESS';

const LOG_FILE = path.join(process.cwd(), 'logs', `scraper_${new Date().toISOString().replace(/[:.]/g, '-')}.log`);

function formatMessage(level: LogLevel, message: string): string {
  const timestamp = new Date().toISOString();
  return `[${timestamp}] [${level}] ${message}`;
}

function writeToFile(line: string): void {
  try {
    fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
  } catch {
  }
}

const colors: Record<LogLevel, string> = {
  INFO: '\x1b[36m',
  WARN: '\x1b[33m',
  ERROR: '\x1b[31m',
  DEBUG: '\x1b[90m',
  SUCCESS: '\x1b[32m',
};
const reset = '\x1b[0m';

function log(level: LogLevel, message: string): void {
  const line = formatMessage(level, message);
  const color = colors[level] ?? '';
  console.log(`${color}${line}${reset}`);
  writeToFile(line);
}

export const logger = {
  info: (msg: string) => log('INFO', msg),
  warn: (msg: string) => log('WARN', msg),
  error: (msg: string) => log('ERROR', msg),
  debug: (msg: string) => log('DEBUG', msg),
  success: (msg: string) => log('SUCCESS', msg),
  logFilePath: LOG_FILE,
};
