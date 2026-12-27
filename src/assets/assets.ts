import { unpack } from './packFormat';

/** Published names by source name, for example `models/waves.bin` → `models/waves-1a2b3c4d.bin`; empty in development. */
declare const __ASSET_NAMES__: Record<string, string>;
const names: Record<string, string> = typeof __ASSET_NAMES__ === 'undefined' ? {} : __ASSET_NAMES__;

/** Published address of a file in `public/`. The name carries a checksum, so browsers may keep the file for good. */
export function assetUrl(url: string, baseUrl = import.meta.env.BASE_URL, published = names): string {
  const name = url.startsWith(baseUrl) ? published[url.slice(baseUrl.length)] : undefined;
  return name ? baseUrl + name : url;
}

/** Time limit for files that are loaded during the ride, ms; the ride goes on without them. */
export const RIDE_TIMEOUT = 45_000;

const primed = new Map<string, Promise<Response>>();

/** Starts a download that `fetchAsset` picks up later, so that files do not wait for each other. */
export function primeAsset(url: string): void {
  if (primed.has(url)) return;
  const response = fetch(assetUrl(url));
  response.catch(() => {}); // reported by fetchAsset
  primed.set(url, response);
}

/** With `timeout`, a download that takes longer than this many milliseconds fails, so that it can be tried again. */
export async function fetchAsset(url: string, timeout?: number): Promise<Response> {
  const early = primed.get(url);
  primed.delete(url);
  const res = await (early ?? fetch(assetUrl(url), timeout ? { signal: AbortSignal.timeout(timeout) } : undefined));
  if (!res.ok) throw new Error(`Loading ${url} failed: ${res.status}`);
  return res;
}

export async function fetchBinary(url: string, timeout?: number): Promise<ArrayBuffer> {
  return unpack(await (await fetchAsset(url, timeout)).arrayBuffer());
}
