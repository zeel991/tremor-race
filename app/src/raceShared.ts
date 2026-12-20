import type { HistoryPoint, RaceView } from "./useDerby";
import type { Phase } from "./ui";

export interface RaceFrame { race: RaceView; ppm: number[]; history: HistoryPoint[]; phase: Phase }

/** Seconds the photo-finish print stays up after the line, before the winner is called. */
export const PHOTO_HOLD = 4.6;
