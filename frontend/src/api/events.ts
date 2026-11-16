import { getJson } from "./client";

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

// GET /events returns upcoming events (ones that haven't ended), sorted by start time.
export function fetchEvents(signal?: AbortSignal): Promise<CampusEvent[]> {
  return getJson<CampusEvent[]>("/events", signal);
}
