import { createAdminClient } from '@/lib/supabase/admin';
import { ApiError } from '@/lib/api';

export type VaultBucket = 'book-files' | 'book-covers';

/**
 * Download a remote file with a timeout and a hard size cap (streaming, so
 * oversized sources are aborted mid-flight instead of buffered first).
 */
export async function downloadExternalFile(
  url: string,
  maxBytes: number,
  timeoutMs = 20_000
): Promise<{ buffer: Buffer; contentType: string | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    if (!response.ok) {
      throw new ApiError(502, `The source responded with HTTP ${response.status}.`, 'download_failed');
    }

    const declaredLength = Number(response.headers.get('content-length') ?? 0);
    if (declaredLength > maxBytes) {
      throw new ApiError(413, 'The file is too large to import.', 'file_too_large');
    }

    const reader = response.body?.getReader();
    if (!reader) throw new ApiError(502, 'The download stream was empty.', 'download_failed');

    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        controller.abort();
        throw new ApiError(413, 'The file is too large to import.', 'file_too_large');
      }
      chunks.push(Buffer.from(value));
    }
    return { buffer: Buffer.concat(chunks), contentType: response.headers.get('content-type') };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(502, 'Could not download from the source. It may be offline or blocking requests.', 'download_failed');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Server-side upload into a user-owned folder. Called only from server code
 * (discovery imports) after the target path was derived from the verified
 * user id; the service-role key never reaches the browser.
 */
export async function uploadToUserBucket(
  bucket: VaultBucket,
  path: string,
  buffer: Buffer,
  contentType: string
): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.storage.from(bucket).upload(path, buffer, {
    contentType,
    upsert: true,
  });
  if (error) {
    throw new ApiError(502, `Storage upload failed: ${error.message}`, 'upload_failed');
  }
}

export function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
