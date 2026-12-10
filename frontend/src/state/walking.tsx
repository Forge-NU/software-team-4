import { createContext, useContext, useState, type ReactNode } from "react";

// Keep the same preference when returning by gesture, device back, or browser back.
const WalkingContext = createContext<[boolean, (value: boolean) => void] | null>(null);

export function WalkingProvider({ children }: { children: ReactNode }) {
  const preference = useState(false);
  return <WalkingContext.Provider value={preference}>{children}</WalkingContext.Provider>;
}

export function useAvoidSteps() {
  const value = useContext(WalkingContext);
  if (!value) throw new Error("useAvoidSteps must be used within WalkingProvider");
  return value;
}
