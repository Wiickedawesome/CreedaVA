"use client";

import { useEffect, useState } from "react";

/**
 * Clock for relative-time text shared between server HTML and the hydrated client.
 *
 * `initialNow` is the server's render time, passed as a prop. The first client
 * render returns it unchanged, so the text matches the server HTML. After mount
 * the hook switches to the browser's clock (and keeps it fresh) so cached pages
 * do not keep showing stale relative times.
 */
export function useHydratedNow(initialNow: number): number {
  const [now, setNow] = useState(initialNow);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timeout = setTimeout(tick, 0);
    const interval = setInterval(tick, 60_000);
    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, []);

  return now;
}
