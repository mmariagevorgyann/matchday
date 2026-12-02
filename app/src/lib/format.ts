/** 123456 -> "1,234.56" */
export function credits(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString('en-US');
  return `${sign}${whole}.${String(abs % 100).padStart(2, '0')}`;
}

/** 185 -> "1.85" */
export function odds(hundredths: number): string {
  return (hundredths / 100).toFixed(2);
}

/** "1.00" / "12.5" / "abc" -> cents, or null when it isn't a valid amount. */
export function parseCredits(input: string): number | null {
  const clean = input.trim().replace(',', '.');
  if (!/^\d{1,6}(\.\d{0,2})?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "Today", "Tomorrow", "Yesterday" or "Sat 5 Dec" in the viewer's time zone. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(d) - startOfDay(now)) / DAY);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function pickLabel(pick: 'home' | 'draw' | 'away', home: string, away: string): string {
  return pick === 'home' ? home : pick === 'away' ? away : 'Draw';
}
