"use client";

import { useEffect, useRef } from "react";

/**
 * Re-run `callback` every `intervalMs` while the tab is visible, and again
 * whenever the tab regains focus. Keeps screens on several devices in sync
 * without a page reload. Overlapping runs are skipped.
 */
export function usePolling(callback: () => Promise<unknown> | void, intervalMs = 8000) {
  const cbRef = useRef(callback);
  cbRef.current = callback;

  useEffect(() => {
    let busy = false;
    const run = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        await cbRef.current();
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(run, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") void run();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [intervalMs]);
}
