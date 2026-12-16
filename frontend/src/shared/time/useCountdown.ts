"use client";

import { useEffect, useState } from "react";

/** Milliseconds left until `expiresAt` (ISO string), refreshed every second. */
export function useCountdown(expiresAt: string): number {
  const deadline = Date.parse(expiresAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return deadline - now;
}
