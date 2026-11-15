// Number and address formatting for amounts that arrive as decimal strings in base units.

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export function formatUnits(raw: string | bigint, decimals: number, maxFraction = 6): string {
  let v = typeof raw === 'bigint' ? raw : BigInt(raw);
  const negative = v < 0n;
  if (negative) v = -v;
  const base = 10n ** BigInt(decimals);
  const whole = v / base;
  const rest = v % base;
  let fraction = decimals > 0 ? rest.toString().padStart(decimals, '0').slice(0, maxFraction).replace(/0+$/, '') : '';
  let tiny = false;
  if (whole === 0n && rest !== 0n && fraction === '') {
    tiny = true;
    fraction = '0'.repeat(Math.max(0, maxFraction - 1)) + '1';
  }
  const sign = negative ? '−' : '';
  return sign + (tiny ? '<' : '') + group(whole.toString()) + (fraction ? '.' + fraction : '');
}

export function signed(raw: string, decimals: number, maxFraction = 6): string {
  const s = formatUnits(raw, decimals, maxFraction);
  return BigInt(raw) > 0n ? '+' + s : s;
}

export function shortAddress(a: string): string {
  return a.length > 14 ? a.slice(0, 6) + '…' + a.slice(-4) : a;
}

export const bpsToPercent = (bps: number) => (bps / 100).toFixed(2);

export const groupInt = (n: number) => group(Math.trunc(n).toString());

export function usd(n: number): string {
  if (!Number.isFinite(n)) return '';
  const abs = Math.abs(n);
  const digits = abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6;
  const [w = '0', f] = abs.toFixed(digits).split('.');
  return (n < 0 ? '−' : '') + '$' + group(w) + (f ? '.' + f : '');
}

/** Largest whole unit of an age in seconds: days, else hours, else minutes (at least 1). */
export function ageParts(seconds: number): { unit: 'days' | 'hours' | 'minutes'; n: number } {
  if (seconds >= 86_400) return { unit: 'days', n: Math.floor(seconds / 86_400) };
  if (seconds >= 3_600) return { unit: 'hours', n: Math.floor(seconds / 3_600) };
  return { unit: 'minutes', n: Math.max(1, Math.floor(seconds / 60)) };
}
