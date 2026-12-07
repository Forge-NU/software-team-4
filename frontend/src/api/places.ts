import { getJson } from "./client";

// Each type matches a schema in backend/app/schemas/.

export type ApiBuilding = {
  building_id: number;
  name: string;
  abbreviation: string | null;
  address: string | null;
  description: string | null;
  latitude: number | null;
  longitude: number | null;
  number_of_floors: number | null;
  /** Category external IDs, for example "CAT_BUILDING_ACADEMIC". */
  categories: string[];
};

export type ApiDiningLocation = {
  dining_id: number;
  name: string;
  latitude: number;
  longitude: number;
  accepts_husky_dollars: boolean;
  accepts_dining_dollars: boolean;
};

export type ApiBathroom = {
  id: number;
  building_id: number | null;
  name: string;
  floor: number | null;
  room_number: string | null;
  description: string | null;
  availability_note: string | null;
  is_accessible: boolean | null;
  is_gender_neutral: boolean;
  latitude: number | null;
  longitude: number | null;
};

export const fetchBuildings = (signal?: AbortSignal) => getJson<ApiBuilding[]>("/buildings", signal);
export const fetchDining = (signal?: AbortSignal) => getJson<ApiDiningLocation[]>("/dining", signal);
export const fetchBathrooms = (signal?: AbortSignal) => getJson<ApiBathroom[]>("/bathrooms", signal);
