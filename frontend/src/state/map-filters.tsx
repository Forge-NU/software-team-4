import { createContext, useContext, useState, type ReactNode } from "react";

import { DEFAULT_FILTERS, type MapFilterState } from "@/map/map-filters";

type MapFiltersContext = {
  filters: MapFilterState;
  setFilters: (update: (current: MapFilterState) => MapFilterState) => void;
};

const Context = createContext<MapFiltersContext | null>(null);

/**
 * The one place the Explore campus filters live. It sits above the tabs, so
 * the choices stay the same when switching tabs and coming back to the map.
 */
export function MapFiltersProvider({ children }: { children: ReactNode }) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  return <Context.Provider value={{ filters, setFilters }}>{children}</Context.Provider>;
}

export function useMapFilters() {
  const context = useContext(Context);
  if (!context) throw new Error("useMapFilters must be used inside MapFiltersProvider");
  return context;
}
