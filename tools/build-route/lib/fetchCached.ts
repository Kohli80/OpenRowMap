import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const USER_AGENT = 'OpenRowMap-route-build/0.1';
const ATTEMPTS_PER_URL = 3;

/**
 * Fetches a URL (GET, or POST with a form body) and caches the bytes on disk.
 * `urls` are equivalent mirrors tried in order; the cache key uses the first one,
 * so a response from any mirror is reused on the next run. alid rejects answers that report an error
 * with status 200 (some Overpass mirrors do), so they are neither cached nor returned.
 */
export async function fetchCached(
  cacheDir: string,
  urls: string | string[],
  form?: Record<string, string>,
  valid: (bytes: Buffer) => boolean = () => true,
): Promise<Buffer> {
  const list = Array.isArray(urls) ? urls : [urls];
  mkdirSync(cacheDir, { recursive: true });
  const key = createHash('sha1').update(list[0]).update(JSON.stringify(form ?? null)).digest('hex');
  const file = join(cacheDir, key);
  if (existsSync(file)) return readFileSync(file);

  const errors: string[] = [];
  for (const url of list) {
    for (let attempt = 1; attempt <= ATTEMPTS_PER_URL; attempt++) {
      try {
        const res = await fetch(url, {
          method: form ? 'POST' : 'GET',
          headers: { 'User-Agent': USER_AGENT },
          body: form ? new URLSearchParams(form) : undefined,
        });
        if (res.ok) {
          const bytes = Buffer.from(await res.arrayBuffer());
          if (valid(bytes)) {
            writeFileSync(file, bytes);
            return bytes;
          }
          errors.push(`${url}: invalid response`);
          break;
        }
        errors.push(`${url}: ${res.status} ${res.statusText}`);
        // Overloaded servers answer 429/5xx: back off and retry. Other errors will not improve.
        if (res.status !== 429 && res.status < 500) break;
      } catch (err) {
        errors.push(`${url}: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (attempt < ATTEMPTS_PER_URL) await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
    if (list.length > 1) console.log(`  ${url} unavailable, trying next mirror`);
  }
  throw new Error(`Download failed:\n  ${errors.join('\n  ')}`);
}
