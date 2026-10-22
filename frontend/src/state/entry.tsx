import { createContext, useContext, useState, type ReactNode } from "react";

type EntryState = { entered: boolean; enter: () => void };

const EntryContext = createContext<EntryState | null>(null);

export function EntryProvider({ children }: { children: ReactNode }) {
  const [entered, setEntered] = useState(false);
  return (
    <EntryContext.Provider value={{ entered, enter: () => setEntered(true) }}>
      {children}
    </EntryContext.Provider>
  );
}

export function useEntry() {
  const value = useContext(EntryContext);
  if (!value) throw new Error("useEntry must be used within EntryProvider");
  return value;
}
