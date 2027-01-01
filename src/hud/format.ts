import { locale } from '../i18n';

/** Shown instead of a value the rower does not provide (never a misleading zero). */
export const PLACEHOLDER = '–';

/** Pace in seconds per 500 m as "m:ss". 0 or missing (boat not moving) shows a placeholder. */
export function formatPace(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return `${PLACEHOLDER}:${PLACEHOLDER}${PLACEHOLDER}`;
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Duration as "m:ss", or "h:mm:ss" from one hour. */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Strokes per minute as a whole number, or a placeholder. */
export function formatStrokeRate(spm: number | undefined): string {
  return spm === undefined || !Number.isFinite(spm) ? PLACEHOLDER : String(Math.round(spm));
}

/** Beats per minute; 0 means the pulse has been lost. */
export function formatPulse(bpm: number): string {
  return bpm > 0 ? String(Math.round(bpm)) : PLACEHOLDER;
}

/** One format for each language, made when it is first needed. */
function formats(options: Intl.NumberFormatOptions): () => Intl.NumberFormat {
  const made = new Map<string, Intl.NumberFormat>();
  return () => {
    let format = made.get(locale());
    if (!format) made.set(locale(), (format = new Intl.NumberFormat(locale(), options)));
    return format;
  };
}
const km = formats({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
const metres = formats({ maximumFractionDigits: 0 });

/** Rowed distance in whole metres with thousands separators (de-AT: "2 345 m", English: "2,345 m"). */
export function formatMetres(m: number): string {
  return `${formatMetreNumber(m)} m`;
}

/** Whole metres without the unit, for tiles that show the unit in their label. */
export function formatMetreNumber(m: number): string {
  return metres().format(Math.floor(Math.max(0, m)));
}

/** Remaining distance in kilometres with one decimal, e.g. "9,0 km" (de-AT) or "9.0 km". */
export function formatKm(m: number): string {
  return `${km().format(Math.max(0, m) / 1000)} km`;
}
