'use strict';

/**
 * Creates an authenticated transport for the synchronization endpoints.
 * HTTP error statuses are returned to the caller rather than thrown; malformed
 * JSON, network failures, and invalid endpoint or token values throw.
 *
 * @param {object} options - Static or dynamic base URL and request providers.
 * @param {string} [options.baseUrl] - Static API base URL.
 * @param {Function} [options.getBaseUrl] - Provides a static or asynchronous
 *   API base URL.
 * @param {Function} options.getAccessToken - Provides an access token.
 * @param {Function} [options.fetchImpl] - Fetch-compatible HTTP implementation.
 * @returns A transport exposing pushChanges and pullChanges.
 * @throws {TypeError} If the endpoint or required providers are missing.
 */
function createSyncApi({
  baseUrl, getBaseUrl, getAccessToken, fetchImpl = globalThis.fetch,
} = {}) {
  if (
    (typeof baseUrl !== 'string' || baseUrl.trim().length === 0)
    && typeof getBaseUrl !== 'function'
  ) {
    throw new TypeError('Sync API requires a nonblank base URL.');
  }
  if (typeof getAccessToken !== 'function') {
    throw new TypeError('Sync API requires an access-token provider.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('Sync API requires a fetch implementation.');
  }
  async function request(path, options = {}) {
    const configuredBaseUrl = typeof getBaseUrl === 'function' ? await getBaseUrl() : baseUrl;
    if (typeof configuredBaseUrl !== 'string' || configuredBaseUrl.trim().length === 0) {
      throw new Error('Synchronization requires a configured API base URL.');
    }
    const token = await getAccessToken();
    if (typeof token !== 'string' || token.trim().length === 0) {
      throw new Error('Synchronization requires a valid access token.');
    }
    const root = configuredBaseUrl.replace(/\/+$/, '');
    const response = await fetchImpl(`${root}/api/v1/sync/${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });
    const text = await response.text();
    let body = null;
    if (text.length > 0) {
      try {
        body = JSON.parse(text);
      } catch (error) {
        throw new Error(`Sync API returned invalid JSON: ${error.message}`);
      }
    }
    return { status: response.status, body };
  }

  return {
    /**
     * Sends a JSON change batch with a caller-provided idempotency key.
     * @param payload - Batch body to serialize.
     * @param options - Object containing a nonblank idempotencyKey.
     * @returns The HTTP status and parsed response body, including error statuses.
     * @throws {TypeError} If the idempotency key is missing.
     */
    async pushChanges(payload, { idempotencyKey } = {}) {
      if (typeof idempotencyKey !== 'string' || idempotencyKey.trim().length === 0) {
        throw new TypeError('Push changes requires an idempotency key.');
      }
      return request('push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(payload),
      });
    },
    /**
     * Requests changes after a cursor, or the initial page when it is nullish.
     * @param cursor - Optional opaque server cursor.
     * @returns The HTTP status and parsed response body, including error statuses.
     */
    async pullChanges(cursor) {
      const query = cursor === null || cursor === undefined
        ? ''
        : `?cursor=${encodeURIComponent(cursor)}`;
      return request(`pull${query}`, { method: 'GET' });
    },
  };
}

module.exports = {
  createSyncApi,
};
