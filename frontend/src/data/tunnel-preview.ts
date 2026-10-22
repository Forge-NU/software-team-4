import rawMap from "./tunnel-map.json";

type TunnelMap = {
  imageWidth: number;
  imageHeight: number;
  buildings: Record<string, [number, number]>;
  nodes: Record<string, [number, number]>;
  edges: [string, string][];
};

const map = rawMap as unknown as TunnelMap;

export type Point = { x: number; y: number };

export const MAP_SIZE = { width: map.imageWidth, height: map.imageHeight };

const coords: Record<string, [number, number]> = {
  ...map.buildings,
  ...map.nodes,
};
export function hasAnchor(buildingId: string): boolean {
  return buildingId in map.buildings;
}

export function anchorOf(buildingId: string): Point {
  const [x, y] = coords[buildingId];
  return { x, y };
}

const dist = (a: string, b: string) =>
  Math.hypot(coords[a][0] - coords[b][0], coords[a][1] - coords[b][1]);

export function previewPath(startId: string, endId: string): Point[] {
  const adj: Record<string, string[]> = {};
  for (const [a, b] of map.edges as [string, string][]) {
    (adj[a] ||= []).push(b);
    (adj[b] ||= []).push(a);
  }
  const best: Record<string, number> = { [startId]: 0 };
  const prev: Record<string, string> = {};
  const open = new Set<string>([startId]);
  while (open.size) {
    let cur = "";
    for (const id of open) if (cur === "" || best[id] < best[cur]) cur = id;
    open.delete(cur);
    if (cur === endId) break;
    for (const nb of adj[cur] ?? []) {
      const d = best[cur] + dist(cur, nb);
      if (best[nb] === undefined || d < best[nb]) {
        best[nb] = d;
        prev[nb] = cur;
        open.add(nb);
      }
    }
  }
  if (best[endId] === undefined) {
    return [anchorOf(startId), anchorOf(endId)];
  }
  const ids = [endId];
  while (ids[0] !== startId) ids.unshift(prev[ids[0]]);
  return ids.map((id) => anchorOf(id));
}