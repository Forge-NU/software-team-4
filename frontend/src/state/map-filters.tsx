import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { DEFAULT_FILTERS, type MapFilterState } from "@/map/map-filters";

function withDefaults(state: MapFilterState): MapFilterState {
  return { ...state, categories: { ...DEFAULT_FILTERS.categories, ...state.categories } };
}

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
  const [filters, setStored] = useState(DEFAULT_FILTERS);
  const value = useMemo(() => ({
    filters: withDefaults(filters),
    setFilters: (update: (current: MapFilterState) => MapFilterState) =>
      setStored((current) => update(withDefaults(current))),
  }), [filters]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useMapFilters() {
  const context = useContext(Context);
  if (!context) throw new Error("useMapFilters must be used inside MapFiltersProvider");
  return context;
}
