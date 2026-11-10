const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000").replace(
  /\/$/,
  "",
);

export type EventCategory = "career" | "clubs" | "social" | "sports";

// Matches the Event schema in backend/app/schemas/event.py.
export type CampusEvent = {
  id: number;
  title: string;
  description: string;
  location_name: string;
  building_id: number | null;
  start_time: string;
  end_time: string;
  category: EventCategory;
};

const TIMEOUT_MS = 8000;

// GET /events returns upcoming events (ones that haven't ended), sorted by start time.
export async function fetchEvents(): Promise<CampusEvent[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${API_URL}/events`, { signal: controller.signal });
    if (!response.ok) throw new Error(`GET /events failed with HTTP ${response.status}`);
    return (await response.json()) as CampusEvent[];
  } finally {
    clearTimeout(timeout);
  }
}
