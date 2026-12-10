import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

import type { MapFrame, RenderProof } from "./types";
import { MAP_PREVIEW } from "./preview";

export function mapApiUrl() {
  const configured = process.env.EXPO_PUBLIC_MAP_API_URL;
  if (configured === "same-origin" || configured === "/" || (!configured && MAP_PREVIEW)) {
    // An empty prefix produces root-relative URLs in the browser and during static rendering.
    return Platform.OS === "web" ? "" : null;
  }
  if (configured) return configured.replace(/\/$/, "");
  if (Platform.OS === "web" && typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  return null; // Device localhost is not the development computer.
}

async function request(url: string, options?: RequestInit) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error(`Map bridge HTTP ${response.status}`);
    return await response.json();
  } finally { clearTimeout(timeout); }
}

export function useMapSession() {
  const [frame, setFrame] = useState<MapFrame | null>(null);
  const [connected, setConnected] = useState(false);
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [visible, setVisible] = useState(true);
  const [clientId] = useState(() => `map-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  const proof = useRef<RenderProof | null>(null);
  const current = useRef<MapFrame | null>(null);
  const base = mapApiUrl();
  const session = process.env.EXPO_PUBLIC_MAP_SESSION ?? "campus";
  const endpoint = base !== null && !MAP_PREVIEW ? `${base}/map/sessions/${encodeURIComponent(session)}` : null;
  const active = focused && foreground && visible;

  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setForeground(state === "active"));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const change = () => setVisible(document.visibilityState !== "hidden");
    change();
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);

  useEffect(() => {
    if (!active || !endpoint) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const renderedRevision = proof.current?.epoch === current.current?.epoch ? proof.current?.revision ?? 0 : 0;
        const next: MapFrame = await request(`${endpoint}?client_id=${encodeURIComponent(clientId)}&rendered_revision=${renderedRevision}`);
        if (disposed) return;
        if (next.epoch !== current.current?.epoch || next.revision !== current.current?.revision) {
          current.current = next;
          proof.current = null;
          setFrame(next);
        }
        const applied = proof.current;
        if (applied && applied.epoch === next.epoch && applied.revision === next.revision) {
          await request(`${endpoint}/ack`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...applied, client_id: clientId }),
          });
        }
        if (!disposed) setConnected(true);
      } catch {
        if (!disposed) { proof.current = null; setConnected(false); }
      } finally {
        if (!disposed) timer = setTimeout(poll, 1000);
      }
    };
    void poll();
    return () => { disposed = true; proof.current = null; clearTimeout(timer); };
  }, [active, endpoint, clientId]);

  const onApplied = useCallback((value: RenderProof) => {
    if (value.epoch === current.current?.epoch && value.revision === current.current?.revision) {
      proof.current = value;
    }
  }, []);
  const onInvalidated = useCallback(() => { proof.current = null; }, []);
  return { frame, apiBase: base, connected: connected && active, active: active && connected, configured: Boolean(endpoint), session, onApplied, onInvalidated };
}
