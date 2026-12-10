/**
 * Arr Client Types: system status and logs
 */

/**
 * System status response from /api/v3/system/status
 * Based on actual Radarr API response
 */
export interface ArrSystemStatus {
  appName: string;
  instanceName: string;
  version: string;
  buildTime: string;
  isDebug: boolean;
  isProduction: boolean;
  isAdmin: boolean;
  isUserInteractive: boolean;
  startupPath: string;
  appData: string;
  osName: string;
  osVersion: string;
  isNetCore: boolean;
  isLinux: boolean;
  isOsx: boolean;
  isWindows: boolean;
  isDocker: boolean;
  mode: 'console' | string;
  branch: string;
  databaseType: 'sqLite' | string;
  databaseVersion: string;
  authentication: 'none' | 'basic' | 'forms' | string;
  migrationVersion: number;
  urlBase: string;
  runtimeVersion: string;
  runtimeName: string;
  startTime: string;
  packageVersion: string;
  packageAuthor: string;
  packageUpdateMechanism: 'builtIn' | string;
  packageUpdateMechanismMessage: string;
}

/**
 * Log level for filtering
 * API accepts: Trace, Debug, Info, Warn, Error, Fatal
 */
type ArrLogLevel = 'Trace' | 'Debug' | 'Info' | 'Warn' | 'Error' | 'Fatal';

/**
 * Sort direction for log queries
 */
type ArrSortDirection = 'ascending' | 'descending' | 'default';

/**
 * Log entry from /api/v3/log
 */
interface ArrLogEntry {
  id: number;
  time: string; // ISO 8601 UTC
  level: string; // lowercase: "info", "warn", "error", "debug", "trace", "fatal"
  logger: string; // source/component: "RssSyncService", "DiskScanService"
  message: string;
  exception?: string | null;
  exceptionType?: string | null;
  method?: string | null;
}

/**
 * Paginated log response from /api/v3/log
 */
export interface ArrLogResponse {
  page: number;
  pageSize: number;
  sortKey: string;
  sortDirection: string;
  totalRecords: number;
  records: ArrLogEntry[];
}

/**
 * Log file metadata from /api/v3/log/file
 */
export interface ArrLogFile {
  id: number;
  filename: string;
  lastWriteTime: string; // ISO 8601
  contentsUrl: string;
  downloadUrl: string;
}

/**
 * Parameters for fetching logs
 */
export interface ArrLogParams {
  page?: number;
  pageSize?: number;
  sortKey?: string;
  sortDirection?: ArrSortDirection;
  level?: ArrLogLevel;
}
