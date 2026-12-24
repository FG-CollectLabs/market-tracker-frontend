import { createContext } from "react";
import type { RowState, RowStates } from "../lib/rowRefresh";

// A board that can take refreshed rows in place (collectibles-hq#76): the
// ↻ on a row's pre-grade asks the server for the row as this board shows it
// (board: the URL the board fetched), and merge swaps it in, so odds, EV and
// max bid change together without reloading the board. states: rows being
// refreshed (updating) or whose refresh failed (old values kept, marked old).
export interface BoardRowsValue {
  board: string;
  merge: (rows: unknown[]) => void;
  states: RowStates;
  setState: (keys: string[], s: RowState | null) => void;
}

export const BoardRowsContext = createContext<BoardRowsValue | null>(null);
