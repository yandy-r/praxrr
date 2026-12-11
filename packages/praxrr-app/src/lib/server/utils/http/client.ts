import type { HttpClientOptions, RequestOptions } from './types.ts';
import { HttpError, parseRetryAfter } from './types.ts';

/**
 * Base HTTP client with connection pooling and generic request capabilities
 */
export class BaseHttpClient {
  protected baseUrl: string;
  protected defaultHeaders: Record<string, string>;
  protected timeout: number;
  protected retries: number;
  protected retryDelay: number;
  protected retryStatusCodes: number[];

  constructor(baseUrl: string, options?: HttpClientOptions) {
    // Ensure baseUrl doesn't have trailing slash
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeout = options?.timeout ?? 30000;
    this.retries = options?.retries ?? 3;
    this.retryDelay = options?.retryDelay ?? 500;
    this.retryStatusCodes = options?.retryStatusCodes ?? [500, 502, 503, 504];
    this.defaultHeaders = {
      'Content-Type': 'application/json',
      ...options?.headers,
    };
  }

  /**
   * Host (and port) this client talks to, for diagnostics. Never includes credentials or path.
   */
  get targetHost(): string {
    try {
      return new URL(this.baseUrl).host;
    } catch {
      return '';
    }
  }

  /**
   * Sleep for specified milliseconds
   */
  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Delay before retry `attempt + 1` after a retryable `error`. Exponential
   * backoff: delay * (2 ^ attempt). Subclasses may honor `error.retryAfterMs`.
   */
  protected getRetryDelayMs(attempt: number, _error: HttpError): number {
    return this.retryDelay * Math.pow(2, attempt);
  }

  /**
   * Whether the failed `attempt` should be retried. Subclasses may decline a retry the
   * server asked to defer for too long (see `error.retryAfterMs`).
   */
  protected shouldRetry(attempt: number, error: HttpError): boolean {
    return this.retryStatusCodes.includes(error.status) && attempt < this.retries;
  }

  /**
   * Make an HTTP request with retry logic
   */
  protected async request<T>(
    method: string,
    path: string,
    /** `bodyText` is sent verbatim (pre-serialized); otherwise `body` is JSON-stringified */
    options?: RequestOptions & { body?: unknown; bodyText?: string }
  ): Promise<T> {
    let lastError: HttpError | undefined;

    // Retry loop
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        const url = `${this.baseUrl}${path}`;
        const timeout = options?.timeout ?? this.timeout;

        // Create abort controller for timeout
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeout);

        try {
          const headers = {
            ...this.defaultHeaders,
            ...options?.headers,
          };

          const response = await fetch(url, {
            method,
            headers,
            body: options?.bodyText ?? (options?.body ? JSON.stringify(options.body) : undefined),
            signal: options?.signal ?? controller.signal,
            // Never auto-follow redirects: a malicious/compromised target could
            // redirect to an internal address, bypassing SSRF checks on the
            // original URL.
            redirect: 'manual',
          });

          clearTimeout(timeoutId);

          // Parse response based on responseType
          const text = await response.text();
          const responseType = options?.responseType ?? 'json';
          let data: unknown = null;
          if (responseType === 'text') {
            data = text;
          } else if (text) {
            try {
              data = JSON.parse(text);
            } catch {
              data = text;
            }
          }

          // Check for HTTP errors
          if (!response.ok) {
            const details = typeof data === 'string' ? data : data === null ? '' : JSON.stringify(data);
            const errorMessage =
              details.length > 0
                ? `HTTP ${response.status}: ${response.statusText} | ${details}`
                : `HTTP ${response.status}: ${response.statusText}`;

            const error = new HttpError(
              errorMessage,
              response.status,
              data,
              parseRetryAfter(response.headers.get('retry-after'))
            );

            // Retry on specific status codes
            if (this.shouldRetry(attempt, error)) {
              lastError = error;
              await this.sleep(this.getRetryDelayMs(attempt, error));
              continue;
            }

            throw error;
          }

          return data as T;
        } catch (error) {
          clearTimeout(timeoutId);

          // Handle abort/timeout
          if (error instanceof Error && error.name === 'AbortError') {
            throw new HttpError('Request timeout', 408);
          }

          // Re-throw HttpError (might be retryable)
          if (error instanceof HttpError) {
            throw error;
          }

          // Wrap other errors
          throw new HttpError(error instanceof Error ? error.message : 'Unknown error', 0, undefined, undefined, {
            cause: error,
          });
        }
      } catch (error) {
        // If it's not an HttpError or not retryable, throw immediately
        if (error instanceof HttpError) {
          if (this.shouldRetry(attempt, error)) {
            lastError = error;
            await this.sleep(this.getRetryDelayMs(attempt, error));
            continue;
          }
        }
        throw error;
      }
    }

    // If we exhausted retries, throw the last error
    throw lastError ?? new HttpError('Request failed after retries', 0);
  }

  /**
   * GET request
   */
  get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('GET', path, options);
  }

  /**
   * POST request
   */
  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('POST', path, { ...options, body });
  }

  /**
   * PUT request
   */
  put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('PUT', path, { ...options, body });
  }

  /**
   * DELETE request
   */
  delete<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('DELETE', path, options);
  }

  /**
   * PATCH request
   */
  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('PATCH', path, { ...options, body });
  }

  /**
   * Close the HTTP client and cleanup resources
   */
  close(): void {
    // Retained for backwards compatibility with existing lifecycle hooks.
  }
}
