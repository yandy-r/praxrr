/** Encode an arbitrary string to base64 using UTF-8, avoiding btoa's
 *  InvalidCharacterError on non-Latin-1 characters (e.g. anime titles). */
export function toBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** Decode a base64 string produced by {@link toBase64} back to UTF-8 text. */
export function fromBase64(value: string): string {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function getNonEmptyParam(searchParams: URLSearchParams, key: string): string | undefined {
  const value = searchParams.get(key);
  if (!value || value.length === 0) {
    return undefined;
  }

  return value;
}

export function createUrl(baseUrl: string, searchParams: URLSearchParams): string {
  const query = searchParams.toString();
  if (!query) {
    return baseUrl;
  }

  const separator = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${separator}${query}`;
}

export function copyUsingExecCommand(text: string): boolean {
  const textArea = document.createElement('textarea');
  textArea.value = text;
  textArea.setAttribute('readonly', '');
  textArea.style.position = 'fixed';
  textArea.style.top = '-9999px';
  textArea.style.left = '-9999px';
  document.body.appendChild(textArea);
  textArea.select();
  textArea.setSelectionRange(0, textArea.value.length);

  const copied = document.execCommand('copy');
  document.body.removeChild(textArea);
  return copied;
}
