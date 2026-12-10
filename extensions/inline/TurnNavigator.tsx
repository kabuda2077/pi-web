"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from "react";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import {
  buildTurnTrackItems,
  formatGroupHeader,
  formatTurnClock,
  formatTurnStamp,
  layoutTurnTrack,
  localDayKey,
  trackItemContainsTurn,
} from "@/extensions/lib/turn-groups";
import { useI18n } from "@/hooks/useI18n";
import { hasTurnRef, isHiddenCustomMessage, splitFinalAssistantBlocks } from "@/lib/message-display";
import type { AgentMessage, AssistantMessage, CustomMessage, UserMessage } from "@/lib/types";
import styles from "./TurnNavigator.module.css";

type ElementRef = RefObject<HTMLDivElement | null>;

interface TurnNavigatorProps {
  messages: AgentMessage[];
  turnAnchors: readonly boolean[];
  turnsBefore: number;
  visibleCount: number;
  scrollContainer: ElementRef;
  column: ElementRef;
  messageRefs: RefObject<(HTMLDivElement | null)[]>;
  onRevealHistory: () => void;
  getStreamingMessage: () => Partial<AgentMessage> | null;
}

interface Turn {
  prompt: UserMessage | CustomMessage;
  firstRef: number;
  pastRef: number;
  answer: string;
  timestamp?: number;
}

function textPreview(content: unknown): string {
  const text: string =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.find((b) => b?.type === "text" && b.text?.trim())?.text ?? ""
        : "";
  return text
    .slice(0, 650)
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/\*\*|```|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function answerOf(message: Partial<AgentMessage> | null): string {
  return message?.role === "assistant"
    ? textPreview(splitFinalAssistantBlocks(message as AssistantMessage).answerBlocks)
    : "";
}

function nearestIndex(centers: readonly number[], y: number): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < centers.length; i += 1) {
    const dist = Math.abs(centers[i] - y);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

export const TurnNavigator = memo(function TurnNavigator({
  messages,
  turnAnchors,
  turnsBefore,
  visibleCount,
  scrollContainer,
  column,
  messageRefs,
  onRevealHistory,
  getStreamingMessage,
}: TurnNavigatorProps) {
  const { t } = useI18n();
  const { locale, td } = useDesktopI18n();

  const turns = useMemo(() => {
    const result: Turn[] = [];
    let ref = 0;
    for (const [i, message] of messages.entries()) {
      if (turnAnchors[i]) {
        const prompt = message as Turn["prompt"];
        const ts = typeof prompt.timestamp === "number" && Number.isFinite(prompt.timestamp) && prompt.timestamp > 0
          ? prompt.timestamp
          : undefined;
        result.push({ prompt, firstRef: ref, pastRef: ref, answer: "", timestamp: ts });
      }
      if (hasTurnRef(message, turnAnchors[i])) ref += 1;
      const turn = result.at(-1);
      if (!turn) continue;
      turn.pastRef = ref;
      if (message.role === "assistant") turn.answer = answerOf(message) || turn.answer;
    }
    return result;
  }, [messages, turnAnchors]);

  const trackItems = useMemo(
    () =>
      buildTurnTrackItems(
        turns.map((turn, i) => ({ index: i, number: turnsBefore + i + 1, timestamp: turn.timestamp })),
      ),
    [turns, turnsBefore],
  );

  const latestDayKey = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i -= 1) {
      if (turns[i].timestamp !== undefined) return localDayKey(turns[i].timestamp!);
    }
    return null;
  }, [turns]);

  const target = useCallback(
    (turn: Turn) => {
      for (let i = turn.firstRef; i < turn.pastRef; i += 1) {
        const el = messageRefs.current[i];
        if (el) return el;
      }
      return null;
    },
    [messageRefs],
  );

  const [height, setHeight] = useState(0);
  const [active, setActive] = useState(0);
  const [previewItemIndex, setPreviewItemIndex] = useState<number | null>(null);
  const pending = useRef<{ number: number; behavior: ScrollBehavior } | null>(null);
  const pinnedActiveUntil = useRef<number>(0);
  const pressedItem = useRef<number | null>(null);
  const track = useRef<HTMLDivElement>(null);

  const scrollTo = useCallback(
    (turn: Turn, behavior: ScrollBehavior) => {
      const el = target(turn);
      const scroller = scrollContainer.current;
      if (!el || !scroller) return false;
      const top =
        scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      scroller.scrollTo({ top, behavior: reduced ? "instant" : behavior });
      return true;
    },
    [scrollContainer, target],
  );

  const jumpToTurn = useCallback(
    (turnIndex: number, behavior: ScrollBehavior = "smooth") => {
      const turn = turns[turnIndex];
      if (!turn) return;
      const number = turnsBefore + turnIndex + 1;
      setActive(number);
      pinnedActiveUntil.current = Date.now() + 650;
      pending.current = null;
      if (!scrollTo(turn, behavior)) {
        pending.current = { number, behavior };
        onRevealHistory();
      }
    },
    [onRevealHistory, scrollTo, turns, turnsBefore],
  );

  useEffect(() => {
    const el = scrollContainer.current;
    const body = column.current;
    if (!el || !body || turns.length < 2) return;
    let frame = 0;
    let offsets: { top: number; number: number }[] = [];

    const sync = () => {
      if (offsets.length === 0) return;
      if (Date.now() < pinnedActiveUntil.current) return;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      if (maxScroll <= 12 || el.scrollTop >= maxScroll - 24) {
        setActive(offsets[offsets.length - 1].number);
        return;
      }
      if (el.scrollTop <= 12) {
        setActive(offsets[0].number);
        return;
      }
      const progress = el.scrollTop / maxScroll;
      const line = el.scrollTop + progress * el.clientHeight * 0.65;
      let lo = 0;
      let hi = offsets.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (offsets[mid].top <= line) lo = mid + 1;
        else hi = mid;
      }
      setActive(offsets[Math.max(0, lo - 1)]?.number ?? turnsBefore + 1);
    };

    const clearPinOnUserScroll = () => {
      pinnedActiveUntil.current = 0;
    };

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const fits = body.getBoundingClientRect().left - rect.left >= 64 && el.clientHeight >= 180;
      setHeight(fits ? el.clientHeight : 0);
      if (!fits) {
        setPreviewItemIndex(null);
        return;
      }
      const origin = rect.top - el.scrollTop;
      offsets = turns.flatMap((turn, i) => {
        const node = target(turn);
        return node ? [{ top: node.getBoundingClientRect().top - origin, number: turnsBefore + i + 1 }] : [];
      });
      const request = pending.current;
      const deferred = request && turns[request.number - turnsBefore - 1];
      if (deferred && scrollTo(deferred, request.behavior)) pending.current = null;
      sync();
    };

    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    observer.observe(body);
    schedule();
    el.addEventListener("scroll", sync, { passive: true });
    el.addEventListener("wheel", clearPinOnUserScroll, { passive: true });
    el.addEventListener("touchstart", clearPinOnUserScroll, { passive: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", sync);
      el.removeEventListener("wheel", clearPinOnUserScroll);
      el.removeEventListener("touchstart", clearPinOnUserScroll);
    };
  }, [column, scrollContainer, scrollTo, target, turns, turnsBefore, visibleCount]);

  if (!height || turns.length < 2 || trackItems.length === 0) return null;

  const first = turnsBefore + 1;
  const last = turnsBefore + turns.length;
  const activeNumber = Math.max(first, Math.min(last, active || first));
  const activeItemIndex = Math.max(
    0,
    trackItems.findIndex((item) => trackItemContainsTurn(item, activeNumber)),
  );
  const clampedPreviewIndex =
    previewItemIndex === null ? null : Math.max(0, Math.min(trackItems.length - 1, previewItemIndex));
  const focusedItemIndex = clampedPreviewIndex ?? activeItemIndex;
  const previewItem = clampedPreviewIndex === null ? null : trackItems[clampedPreviewIndex];

  const { centers, totalHeight } = layoutTurnTrack(trackItems, Math.max(40, height - 150));

  const pointerItemIndex = (e: PointerEvent<HTMLDivElement>) =>
    nearestIndex(centers, e.clientY - e.currentTarget.getBoundingClientRect().top);

  const promptTitleOf = (turn: Turn) =>
    isHiddenCustomMessage(turn.prompt)
      ? t("chatMinimap.extensionTurn", { type: (turn.prompt as CustomMessage).customType })
      : textPreview(turn.prompt.content) || t("chat.previewImage");

  // Clamp card vertical center inside the visible scroll pane bounds so tall group cards never clip.
  const navTopInViewport = (height - totalHeight) / 2;
  const estimatedCardHalf = previewItem?.kind === "group" ? Math.min(160, (height - 24) / 2) : 64;
  const minCardY = 12 - navTopInViewport + estimatedCardHalf;
  const maxCardY = height - 12 - navTopInViewport - estimatedCardHalf;
  const rawCardY = clampedPreviewIndex === null ? 10 : centers[clampedPreviewIndex];
  const cardY = minCardY <= maxCardY ? Math.max(minCardY, Math.min(maxCardY, rawCardY)) : totalHeight / 2;

  const focusedItem = trackItems[focusedItemIndex];
  const currentAriaValue = focusedItem.kind === "turn" ? focusedItem.number : focusedItem.firstNumber;
  const currentAriaText =
    focusedItem.kind === "turn"
      ? td("turnNavigator.turn", { number: focusedItem.number, total: last })
      : `${formatGroupHeader(focusedItem, locale)} (${td("turnNavigator.groupTurns", { count: focusedItem.turnIndices.length })})`;

  return (
    <div
      className={styles.navigator}
      style={{ height: totalHeight }}
      onPointerLeave={(e) => {
        if (!track.current?.hasPointerCapture(e.pointerId)) setPreviewItemIndex(null);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPreviewItemIndex(null);
      }}
    >
      <div
        className={styles.track}
        ref={track}
        role="slider"
        data-turn-navigator=""
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={td("turnNavigator.label")}
        aria-valuemin={first}
        aria-valuemax={last}
        aria-valuenow={currentAriaValue}
        aria-valuetext={currentAriaText}
        onFocus={() => setPreviewItemIndex(activeItemIndex)}
        onPointerMove={(e) => {
          const i = pointerItemIndex(e);
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
            setPreviewItemIndex(i);
          } else if (pressedItem.current !== i) {
            pressedItem.current = i;
            setPreviewItemIndex(i);
            const item = trackItems[i];
            if (item.kind === "turn") jumpToTurn(item.turnIndex, "instant");
          }
        }}
        onPointerEnter={(e) => setPreviewItemIndex(pointerItemIndex(e))}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const i = pointerItemIndex(e);
          pressedItem.current = i;
          setPreviewItemIndex(i);
          const item = trackItems[i];
          if (item.kind === "turn") {
            e.currentTarget.setPointerCapture(e.pointerId);
            jumpToTurn(item.turnIndex);
          } else {
            jumpToTurn(item.turnIndices[0]);
          }
        }}
        onLostPointerCapture={() => {
          pressedItem.current = null;
        }}
        onPointerCancel={() => setPreviewItemIndex(null)}
        onKeyDown={(e) => {
          const next = (
            {
              ArrowDown: focusedItemIndex + 1,
              ArrowUp: focusedItemIndex - 1,
              Home: 0,
              End: trackItems.length - 1,
            } as Record<string, number>
          )[e.key];
          if (next !== undefined) {
            e.preventDefault();
            const clamped = Math.max(0, Math.min(trackItems.length - 1, next));
            setPreviewItemIndex(clamped);
            const item = trackItems[clamped];
            jumpToTurn(item.kind === "turn" ? item.turnIndex : item.turnIndices[0]);
          } else if (e.key === "Escape" && previewItemIndex !== null) {
            e.stopPropagation();
            setPreviewItemIndex(null);
          }
        }}
      >
        {trackItems.map((item, i) => (
          <span
            key={item.key}
            className={styles.tick}
            data-kind={item.kind}
            data-distance={clampedPreviewIndex === null ? undefined : Math.min(3, Math.abs(clampedPreviewIndex - i))}
            data-current={trackItemContainsTurn(item, activeNumber) || undefined}
            style={{ top: centers[i] }}
          />
        ))}
      </div>

      {previewItem && (
        <div className={styles.cardBridge} style={{ top: cardY }}>
          {previewItem.kind === "turn" ? (() => {
            const turn = turns[previewItem.turnIndex];
            const answer =
              previewItem.turnIndex === turns.length - 1
                ? answerOf(getStreamingMessage()) || turn.answer
                : turn.answer;
            const stamp = formatTurnStamp(turn.timestamp, latestDayKey);
            return (
              <button
                type="button"
                data-turn-preview=""
                className={styles.card}
                onClick={() => jumpToTurn(previewItem.turnIndex)}
              >
                <strong>{promptTitleOf(turn)}</strong>
                {answer && <span>{answer}</span>}
                <div className={styles.cardFooter}>
                  <small>{`${previewItem.number} / ${last}`}</small>
                  {stamp && <small>{stamp}</small>}
                </div>
              </button>
            );
          })() : (
            <div data-turn-group-preview="" className={styles.groupCard}>
              <div className={styles.groupHeader}>
                <strong>{formatGroupHeader(previewItem, locale)}</strong>
                <small>{td("turnNavigator.groupTurns", { count: previewItem.turnIndices.length })}</small>
              </div>
              <ul className={styles.groupList}>
                {previewItem.turnIndices.map((turnIndex) => {
                  const turn = turns[turnIndex];
                  const turnNumber = turnsBefore + turnIndex + 1;
                  const isCurrent = turnNumber === activeNumber;
                  const clock = turn.timestamp !== undefined ? formatTurnClock(turn.timestamp) : "";
                  return (
                    <li key={turnNumber}>
                      <button
                        type="button"
                        className={`${styles.groupItem}${isCurrent ? ` ${styles.groupItemCurrent}` : ""}`}
                        aria-current={isCurrent ? "true" : undefined}
                        onClick={() => jumpToTurn(turnIndex)}
                      >
                        {clock && <span className={styles.groupTime}>{clock}</span>}
                        <span className={styles.groupPrompt}>{promptTitleOf(turn)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
