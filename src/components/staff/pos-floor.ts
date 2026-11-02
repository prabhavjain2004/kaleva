import type { TableBoardItemView } from "@/modules/orders/client";
import { formatInr } from "@/lib/money";

/** One tile on the POS floor list: a table, or a walk-up or takeaway ticket waiting at the counter. */
export type FloorTile = {
  tableId: string;
  label: string;
  kind: TableBoardItemView["kind"];
  sessionId: string | null;
  status: TableBoardItemView["status"];
  openOrderCount: number;
  totalPaise: number;
  hasCallWaiter: boolean;
  /** Minutes since the table was left needing cleaning, when it is in that state (issue #80). */
  cleaningMinutes: number | null;
};

export type Floor = {
  /** Tables by area, in the order the board gives them. */
  areas: { name: string; tiles: FloorTile[] }[];
  /** Walk-up and takeaway tickets, oldest first as the board gives them. */
  tickets: FloorTile[];
};

function toTile(item: TableBoardItemView): FloorTile {
  // A ticket is known by its token and name, a table by its own label.
  const label = item.kind !== "table" && item.guestName ? `${item.tableLabel} · ${item.guestName}` : item.tableLabel;
  return {
    tableId: item.tableId,
    label,
    kind: item.kind,
    sessionId: item.sessionId,
    status: item.status,
    openOrderCount: item.openOrderCount,
    totalPaise: item.totalPaise,
    hasCallWaiter: item.hasCallWaiter || item.hasBillRequest,
    cleaningMinutes: item.cleaningMinutes,
  };
}

export function groupFloor(board: readonly TableBoardItemView[]): Floor {
  const areas = new Map<string, FloorTile[]>();
  const tickets: FloorTile[] = [];
  for (const item of board) {
    if (item.kind !== "table") {
      tickets.push(toTile(item));
      continue;
    }
    const list = areas.get(item.areaName) ?? [];
    list.push(toTile(item));
    areas.set(item.areaName, list);
  }
  return { areas: [...areas].map(([name, tiles]) => ({ name, tiles })), tickets };
}

export type TileNote = { text: string; tone: "late" | "busy" | "quiet" };

/** The one short line under a tile's name: what needs doing, or what is on it. */
export function tileNote(tile: FloorTile): TileNote | null {
  if (tile.status === "bill_requested") return { text: "Bill asked", tone: "late" };
  if (tile.hasCallWaiter) return { text: "Calling", tone: "late" };
  if (tile.status === "needs_cleaning") return { text: "Needs cleaning", tone: "busy" };
  if (tile.sessionId === null) return { text: "Free", tone: "quiet" };
  const total = formatInr(tile.totalPaise, { trimZeroDecimals: true });
  return { text: tile.totalPaise > 0 ? total : "Seated", tone: "busy" };
}
