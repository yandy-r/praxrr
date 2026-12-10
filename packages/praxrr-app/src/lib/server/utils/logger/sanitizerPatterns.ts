export const REDACTED_VALUE = '[REDACTED]';
export const CIRCULAR_VALUE = '[Circular]';
export const UNSERIALIZABLE_VALUE = '[Unserializable]';
export const TRUNCATED_VALUE = '[Truncated]';
export const MAX_DEPTH = 32;
export const MAX_STRING_LENGTH = 8192;
export const MAX_COLLECTION_ENTRIES = 1000;
export const TRUNCATED_SUFFIX = '…[Truncated]';

const SENSITIVE_KEY_PATTERNS = [
  /api[-_]?key/i,
  /secret/i,
  /password/i,
  /authorization/i,
  /token/i,
  /credential/i,
  /x[-_]api[-_]key/i,
  /client[-_]secret/i,
  /cookie/i,
];

// Identifier-style suffixes need a word boundary (snake/kebab separator, or camelCase after a
// lowercase letter/digit) so keys like `passwordValid` or `apiKeyAndroid` stay sensitive.
const NON_SECRET_KEY_SEPARATED_SUFFIX = /[-_](?:name|id|fingerprint|prefix|count|version|revision)$/i;
const NON_SECRET_KEY_CAMEL_SUFFIX = /[a-z0-9](?:Name|Id|ID|Fingerprint|Prefix|Count|Version|Revision)$/;
const NON_SECRET_KEY_PREFIX = /^(?:has|is)[A-Z_]/;
// A secret identifier (e.g. Vault AppRole `secret_id`) is itself a credential.
const SECRET_ID_KEY = /secret[-_]?id$/i;

export function isSensitiveKey(key: string): boolean {
  if (SECRET_ID_KEY.test(key)) {
    return true;
  }
  if (
    NON_SECRET_KEY_SEPARATED_SUFFIX.test(key) ||
    NON_SECRET_KEY_CAMEL_SUFFIX.test(key) ||
    NON_SECRET_KEY_PREFIX.test(key)
  ) {
    return false;
  }
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

export const SENSITIVE_VALUE_PATTERNS = [
  /^[a-f0-9]{32}$/i,
  /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/,
  /^sk-[A-Za-z0-9]{20,}$/,
  /^prx_[a-f0-9]{8,}$/,
];

export const EMBEDDED_SECRET_PATTERNS = [
  /\b[a-f0-9]{32}\b/gi,
  /\beyJ[A-Za-z0-9-_]{5,}\.[A-Za-z0-9-_]{5,}\.[A-Za-z0-9-_]{5,}\b/g,
  /\bsk-[A-Za-z0-9]{20,}\b/g,
  /\bprx_[a-f0-9]{8,}\b/g,
  /\bBearer\s+[^\s,;"']+/gi,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
];

export const CREDENTIAL_QUERY_PATTERN = /([?&](?:api[-_]?key|token|access[-_]?token|password|secret)=)[^&#\s]+/gi;
// The lookbehind anchors the scheme to the start of a token so long alphanumeric runs stay linear.
export const URL_USERINFO_PATTERN = /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/)[^\s/@:"]+(?::[^\s/@"]*)?@/gi;
// Every match starts at a literal quote and the alternatives are disjoint, so scanning is linear.
// A scalar value never starts with a bracket or quote: brackets are matched on their own so the
// scan continues into nested objects/arrays, and sensitive containers are skipped as a whole.
export const EMBEDDED_JSON_FIELD_PATTERN = /"([^"\\]+)"(\s*:\s*)("(?:[^"\\]|\\.)*"?|[{[]|[^\s,{}[\]"][^,}\]]*)/g;
export const ESCAPED_JSON_FIELD_PATTERN = /\\"([^"\\]+)\\"(\s*:\s*)(\\"[^"\\]*\\"|[^\s,{}[\]"\\][^,}\]"\\]*)/g;
