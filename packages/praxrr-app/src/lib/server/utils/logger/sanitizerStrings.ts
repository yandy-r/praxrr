import {
  CREDENTIAL_QUERY_PATTERN,
  EMBEDDED_JSON_FIELD_PATTERN,
  EMBEDDED_SECRET_PATTERNS,
  ESCAPED_JSON_FIELD_PATTERN,
  isSensitiveKey,
  MAX_STRING_LENGTH,
  REDACTED_VALUE,
  SENSITIVE_VALUE_PATTERNS,
  TRUNCATED_SUFFIX,
  URL_USERINFO_PATTERN,
} from './sanitizerPatterns.ts';

/** Index just past the container that opens at `openIndex`, or the string end if unterminated. */
function findContainerEnd(value: string, openIndex: number): number {
  let depth = 0;
  let inString = false;
  for (let i = openIndex; i < value.length; i++) {
    const char = value[i];
    if (inString) {
      if (char === '\\') {
        i++;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      depth++;
    } else if (char === '}' || char === ']') {
      depth--;
      if (depth === 0) {
        return i + 1;
      }
    }
  }
  return value.length;
}

function redactJsonFields(value: string): string {
  const pattern = EMBEDDED_JSON_FIELD_PATTERN;
  pattern.lastIndex = 0;
  let out = '';
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(value)) !== null) {
    const [whole, key, separator, rawValue] = match;
    if (!isSensitiveKey(key)) {
      continue;
    }
    let end = match.index + whole.length;
    if (rawValue === '{' || rawValue === '[') {
      end = findContainerEnd(value, end - 1);
    }
    out += `${value.slice(last, match.index)}"${key}"${separator}"${REDACTED_VALUE}"`;
    last = end;
    pattern.lastIndex = end;
  }
  const redacted = last === 0 ? value : out + value.slice(last);
  return redacted.replace(ESCAPED_JSON_FIELD_PATTERN, (whole, key: string, separator: string) =>
    isSensitiveKey(key) ? `\\"${key}\\"${separator}\\"${REDACTED_VALUE}\\"` : whole
  );
}

const TOKEN_BOUNDARY = /[\s"',;{}[\]()]/;

/** Cap length before any regex work, dropping a trailing partial token a pattern could miss. */
function truncateString(value: string): string {
  if (value.length <= MAX_STRING_LENGTH) {
    return value;
  }
  let end = MAX_STRING_LENGTH;
  const floor = MAX_STRING_LENGTH - 512;
  while (end > floor && !TOKEN_BOUNDARY.test(value[end - 1])) {
    end--;
  }
  if (end === floor) {
    end = MAX_STRING_LENGTH;
  }
  return value.slice(0, end) + TRUNCATED_SUFFIX;
}

/** Redact embedded JSON fields, URL userinfo, known token shapes, and credential query params. */
function sanitizeEmbeddedSecrets(value: string): string {
  // JSON fields first: later token patterns must not disturb the quoting this pass relies on.
  let sanitized = redactJsonFields(value);
  sanitized = sanitized.replace(URL_USERINFO_PATTERN, `$1${REDACTED_VALUE}@`);
  for (const pattern of EMBEDDED_SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, REDACTED_VALUE);
  }

  return sanitized.replace(CREDENTIAL_QUERY_PATTERN, `$1${REDACTED_VALUE}`);
}

/** Truncate and redact a string log value. */
export function sanitizeStringValue(input: string): string {
  const value = truncateString(input);
  if (SENSITIVE_VALUE_PATTERNS.some((pattern) => pattern.test(value))) {
    return REDACTED_VALUE;
  }

  return sanitizeEmbeddedSecrets(value);
}

/** Truncate and redact secrets inside a record key while keeping dotted identifiers intact. */
export function sanitizeKeyString(input: string): string {
  return sanitizeEmbeddedSecrets(truncateString(input));
}
