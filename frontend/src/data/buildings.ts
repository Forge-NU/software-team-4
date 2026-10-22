export type Building = {
  id: string;
  name: string;
  tunnelConnected: boolean;
};

// The 11 tunnel-connected buildings (per Northeastern Global News).
// Shillman Hall is confirmed NOT connected. Add other campus buildings
// here as they are verified.
export const BUILDINGS: Building[] = [
  { id: "cabot", name: "Cabot Gym", tunnelConnected: true },
  { id: "churchill", name: "Churchill Hall", tunnelConnected: true },
  { id: "curry", name: "Curry Student Center", tunnelConnected: true },
  { id: "dodge", name: "Dodge Hall", tunnelConnected: true },
  { id: "ell", name: "Ell Hall", tunnelConnected: true },
  { id: "forsyth", name: "Forsyth Hall", tunnelConnected: true },
  { id: "hayden", name: "Hayden Hall", tunnelConnected: true },
  { id: "mugar", name: "Mugar Hall", tunnelConnected: true },
  { id: "richards", name: "Richards Hall", tunnelConnected: true },
  { id: "snell-library", name: "Snell Library", tunnelConnected: true },
  { id: "snell-engineering", name: "Snell Engineering", tunnelConnected: true },
  { id: "shillman", name: "Shillman Hall", tunnelConnected: false },
];

export function searchBuildings(query: string, tunnelOnly = false): Building[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return BUILDINGS.filter(
    (b) => b.name.toLowerCase().includes(q) && (!tunnelOnly || b.tunnelConnected)
  );
}