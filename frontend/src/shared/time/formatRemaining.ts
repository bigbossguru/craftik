const pad = (n: number) => String(n).padStart(2, "0");

/** "59:59", "0:05", "1:00:00"; partial seconds round up; "истёк" when time is up. */
export function formatRemaining(ms: number): string {
  if (ms <= 0) return "истёк";
  const total = Math.ceil(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${minutes}:${pad(seconds)}`;
}
