import { useEffect, useRef } from "react";

const MIN_INTERVAL_MS = 180000; // 3 minutes
const MAX_INTERVAL_MS = 240000; // 4 minutes

const pickNextDelayMs = () =>
  MIN_INTERVAL_MS + Math.floor(Math.random() * (MAX_INTERVAL_MS - MIN_INTERVAL_MS));

/**
 * Schedules natural proactive check-ins every 3–4 minutes while a session is active.
 * Resets the cooldown timer whenever lastInteractionAt updates so FlowOS never
 * interrupts an active conversation.
 */
export const useProactiveLoop = ({
  isActive,
  isSpeaking,
  isThinking,
  lastInteractionAt,
  onTrigger,
}) => {
  const timerRef = useRef(null);
  const triggerRef = useRef(onTrigger);
  triggerRef.current = onTrigger;

  useEffect(() => {
    const clear = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    if (!isActive || isSpeaking || isThinking) {
      clear();
      return clear;
    }

    const delayMs = pickNextDelayMs();
    timerRef.current = setTimeout(() => {
      triggerRef.current?.();
    }, delayMs);

    return clear;
  }, [isActive, isSpeaking, isThinking, lastInteractionAt]);
};
