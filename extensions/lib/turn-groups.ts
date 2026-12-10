import type { Locale } from "@/lib/i18n/types";

export interface TurnSummaryInput {
  index: number;
  number: number;
  timestamp?: number;
}

export interface TurnSingleTrackItem {
  kind: "turn";
  key: string;
  turnIndex: number;
  number: number;
  timestamp?: number;
}

export interface TurnGroupTrackItem {
  kind: "group";
  key: string;
  dayKey: string;
  dayTimestamp: number;
  turnIndices: number[];
  firstNumber: number;
  lastNumber: number;
  startTimestamp: number;
  endTimestamp: number;
}

export type TurnTrackItem = TurnSingleTrackItem | TurnGroupTrackItem;

export const DEFAULT_COLLAPSE_THRESHOLD = 8;

function validTimestamp(ts: unknown): number | undefined {
  return typeof ts === "number" && Number.isFinite(ts) && ts > 0 ? ts : undefined;
}

export function localDayKey(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Builds the track items for TurnNavigator:
 * - Short conversations (<= collapseThreshold) stay fully expanded turn-by-turn.
 * - Longer multi-day conversations keep the latest active day expanded turn-by-turn
 *   and fold each earlier calendar day with >= 2 turns into a single group capsule.
 */
export function buildTurnTrackItems(
  turns: readonly TurnSummaryInput[],
  collapseThreshold = DEFAULT_COLLAPSE_THRESHOLD,
): TurnTrackItem[] {
  const expandAll = (): TurnTrackItem[] =>
    turns.map((turn) => ({
      kind: "turn",
      key: `turn:${turn.number}`,
      turnIndex: turn.index,
      number: turn.number,
      timestamp: validTimestamp(turn.timestamp),
    }));

  if (turns.length <= collapseThreshold) return expandAll();

  let latestDay: string | null = null;
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const ts = validTimestamp(turns[i].timestamp);
    if (ts !== undefined) {
      latestDay = localDayKey(ts);
      break;
    }
  }
  if (!latestDay) return expandAll();

  const items: TurnTrackItem[] = [];
  let i = 0;
  while (i < turns.length) {
    const turn = turns[i];
    const ts = validTimestamp(turn.timestamp);
    const day = ts !== undefined ? localDayKey(ts) : null;

    if (!day || day === latestDay) {
      items.push({
        kind: "turn",
        key: `turn:${turn.number}`,
        turnIndex: turn.index,
        number: turn.number,
        timestamp: ts,
      });
      i += 1;
      continue;
    }

    // Collect consecutive turns belonging to this earlier calendar day.
    let end = i + 1;
    while (end < turns.length) {
      const nextTs = validTimestamp(turns[end].timestamp);
      if (nextTs === undefined || localDayKey(nextTs) !== day) break;
      end += 1;
    }

    if (end - i === 1) {
      items.push({
        kind: "turn",
        key: `turn:${turn.number}`,
        turnIndex: turn.index,
        number: turn.number,
        timestamp: ts,
      });
    } else {
      const slice = turns.slice(i, end);
      const startTs = validTimestamp(slice[0].timestamp) ?? ts!;
      const endTs = validTimestamp(slice[slice.length - 1].timestamp) ?? startTs;
      items.push({
        kind: "group",
        key: `group:${day}:${slice[0].number}`,
        dayKey: day,
        dayTimestamp: startTs,
        turnIndices: slice.map((item) => item.index),
        firstNumber: slice[0].number,
        lastNumber: slice[slice.length - 1].number,
        startTimestamp: startTs,
        endTimestamp: endTs,
      });
    }
    i = end;
  }

  return items;
}

export function trackItemContainsTurn(item: TurnTrackItem, turnNumber: number): boolean {
  return item.kind === "turn"
    ? item.number === turnNumber
    : turnNumber >= item.firstNumber && turnNumber <= item.lastNumber;
}

/** Computes vertical center offsets for a mixed list of thin turn ticks and thicker group pills. */
export function layoutTurnTrack(
  items: readonly TurnTrackItem[],
  maxSpan: number,
): { centers: number[]; totalHeight: number } {
  if (items.length === 0) return { centers: [], totalHeight: 20 };
  if (items.length === 1) return { centers: [10], totalHeight: 20 };

  const baseSteps: number[] = [];
  let rawSpan = 0;
  for (let i = 1; i < items.length; i += 1) {
    const step = 10;
    baseSteps.push(step);
    rawSpan += step;
  }

  const scale = rawSpan > maxSpan && rawSpan > 0 ? maxSpan / rawSpan : 1;
  const centers: number[] = [10];
  let y = 10;
  for (const step of baseSteps) {
    y += step * scale;
    centers.push(y);
  }
  return { centers, totalHeight: y + 10 };
}

export function formatTurnClock(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatTurnStamp(
  timestamp: number | undefined,
  referenceDayKey: string | null,
): string {
  if (timestamp === undefined) return "";
  const clock = formatTurnClock(timestamp);
  const day = localDayKey(timestamp);
  if (!referenceDayKey || day === referenceDayKey) return clock;
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${clock}`;
}

export function formatGroupHeader(
  item: TurnGroupTrackItem,
  locale: Locale,
): string {
  const d = new Date(item.dayTimestamp);
  const startClock = formatTurnClock(item.startTimestamp);
  const endClock = formatTurnClock(item.endTimestamp);
  const range = startClock === endClock ? startClock : `${startClock} – ${endClock}`;
  const isZh = locale.startsWith("zh");
  try {
    if (isZh) {
      const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" }).format(d);
      return `${d.getMonth() + 1}月${d.getDate()}日${weekday}，${range}`;
    }
    const dayLabel = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(d);
    return `${dayLabel}, ${range}`;
  } catch {
    return `${item.dayKey}, ${range}`;
  }
}
