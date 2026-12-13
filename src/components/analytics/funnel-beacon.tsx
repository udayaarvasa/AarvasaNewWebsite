"use client";

import { useEffect } from "react";
import { trackFunnelEvent, type FunnelEventName, type FunnelEventProps } from "@/lib/analytics/funnel";

/**
 * Emits one funnel event when a server-rendered page mounts (AAR-036).
 *
 * Server components cannot reach the browser collector, so pages place this
 * beacon instead. It renders nothing, carries only the allow-listed props
 * that trackFunnelEvent keeps, and never sends query text or personal data.
 */
export function FunnelBeacon({ name, props }: { name: FunnelEventName; props?: FunnelEventProps }) {
  const key = `${name}:${JSON.stringify(props ?? {})}`;
  useEffect(() => {
    trackFunnelEvent(name, props ?? {});
    // The key captures every prop value; re-fire only when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}
