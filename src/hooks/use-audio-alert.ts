"use client";

import { useCallback } from "react";

export function useAudioAlert() {
  const playAlert = useCallback(() => {
    try {
      const audio = new Audio("/sounds/notification.mp3");
      audio.volume = 0.5;
      audio.play().catch(() => {});
    } catch (e) {
      console.error("Failed to play notification sound", e);
    }
  }, []);

  return { playAlert };
}
