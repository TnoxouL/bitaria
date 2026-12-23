import { useEffect, useRef, useState } from "react";
import type { NavView } from "../types";

const TAB_ORDER: Partial<Record<NavView, number>> = {
  home: 0,
  recommend: 1,
  toplists: 1,
  podcast: 1,
  playlists: 2,
  downloads: 3,
  local: 3,
  cloud: 3,
  search: 4,
};

export function useRouteMotionClass(activeView: NavView, historyDepth: number): string {
  const prevRef = useRef<{ view: NavView; depth: number }>({
    view: activeView,
    depth: historyDepth,
  });
  const [motionCls, setMotionCls] = useState("ba-route-surface");

  useEffect(() => {
    const prev = prevRef.current;
    if (prev.view === activeView && prev.depth === historyDepth) return;
    const isSurface =
      activeView === "settings" || activeView === "comments" || activeView === "together";
    if (isSurface) {
      setMotionCls("ba-route-surface");
    } else if (historyDepth < prev.depth) {
      setMotionCls("ba-route-back");
    } else if (
      TAB_ORDER[prev.view] !== undefined &&
      TAB_ORDER[activeView] !== undefined &&
      TAB_ORDER[activeView]! < TAB_ORDER[prev.view]!
    ) {
      setMotionCls("ba-route-back");
    } else {
      setMotionCls("ba-route-forward");
    }
    prevRef.current = { view: activeView, depth: historyDepth };
  }, [activeView, historyDepth]);

  return motionCls;
}

export function usePresenceExit(open: boolean, exitMs: number): { mounted: boolean; exiting: boolean } {
  const [mounted, setMounted] = useState(open);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setExiting(false);
      return undefined;
    }
    if (!mounted) return undefined;
    setExiting(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setExiting(false);
    }, exitMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, exitMs]);

  return { mounted, exiting };
}
