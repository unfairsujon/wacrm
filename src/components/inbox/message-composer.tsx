"use client";

import { useState, useRef, useCallback, useEffect, KeyboardEvent } from "react";
import {
  Send,
  Paperclip,
  Image as ImageIcon,
  Video,
  FileText,
  Mic,
  AudioLines,
  Square,
  X,
  Loader2,
  Plus,
  MessageSquareDashed,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { GatedButton } from "@/components/ui/gated-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCan } from "@/hooks/use-can";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  uploadAccountMedia,
  deleteAccountMedia,
  MEDIA_MAX_BYTES_BY_KIND,
} from "@/lib/storage/upload-media";
import { ReplyQuote } from "./reply-quote";
import { useTranslations } from "next-intl";
import { GEMINI_LIVE_TRANSCRIPTION_SETUP } from "@/lib/ai/live-transcription-config";
import { encodeGeminiPcm } from "@/lib/ai/live-pcm";
import { decodeGeminiLiveMessageData } from "@/lib/ai/live-message";
import {
  InteractiveBuilder,
  blankButtonsPayload,
} from "@/components/interactive/interactive-builder";
import { validateInteractivePayload } from "@/lib/whatsapp/interactive";
import type { InteractiveMessagePayload, QuickReply } from "@/types";
import { QuickReplyPicker } from "./quick-reply-picker";

/** Media content types an agent can send from the composer. */
export type ComposerMediaKind = "image" | "video" | "document" | "audio";

/** Supabase Storage bucket holding agent-sent chat attachments (migration 023). */
export const CHAT_MEDIA_BUCKET = "chat-media";

/** Meta caps media captions at 1024 chars. Enforced here and in the send route. */
export const MEDIA_CAPTION_MAX = 1024;

/** Hard cap on a single voice recording so it can't blow the upload/
 *  transcode limits — auto-stops the recorder when reached. */
const MAX_RECORDING_SECONDS = 5 * 60;
const MAX_VOICE_TYPING_SECONDS = 90;
const VOICE_SILENCE_MS = 1200;
const VOICE_ACTIVITY_THRESHOLD = 0.02;
const GEMINI_LIVE_WS_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
// Live transcription timeout reduced for faster connection
const LIVE_TRANSCRIPT_FINAL_TIMEOUT_MS = 600; // Increased responsiveness

export interface SendMediaPayload {
  kind: ComposerMediaKind;
  /** Public chat-media URL Meta fetches at send time. */
  mediaUrl: string;
  /** Storage object path — lets the caller GC the object if the send fails. */
  path: string;
  /** Optional caption (image/video/document only). */
  caption?: string;
  /** Original file name — surfaced to the recipient for documents. */
  filename?: string;
  replyToId?: string;
}

interface ReplyDraft {
  /** Internal UUID of the message being replied to — sent back through onSend. */
  id: string;
  authorLabel: string;
  preview: string;
}

interface GeminiLiveMessage {
  setupComplete?: boolean;
  error?: { message?: string };
  serverContent?: {
    inputTranscription?: { text?: string };
    interimInputTranscription?: { text?: string };
  };
}

// Mirrors the chat-media bucket's allowed_mime_types (migration 023) for
// the file picker so unsupported files are rejected before upload rather
// than failing with a confusing Storage error. Audio has no picker — it's
// captured via the recorder.
const PICKER_ACCEPT: Record<"image" | "video" | "document", string> = {
  image: "image/png,image/jpeg,image/webp",
  video: "video/mp4,video/3gpp",
  document:
    "application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain",
};

interface MediaDraft {
  kind: ComposerMediaKind;
  mediaUrl: string;
  /** Storage path — used to GC the object if the draft is discarded. */
  path: string;
  filename: string;
  caption: string;
}

interface MessageComposerProps {
  sessionExpired: boolean;
  textOnly?: boolean;
  onSend: (text: string, replyToId?: string) => void;
  onSendMedia: (payload: SendMediaPayload) => void;
  onSendInteractive: (
    payload: InteractiveMessagePayload,
    replyToId?: string
  ) => void;
  replyTo?: ReplyDraft | null;
  onClearReply?: () => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** Worker that encodes mic input to Ogg/Opus entirely in the browser
 *  (vendored from opus-recorder into /public). Recording client-side in a
 *  Meta-accepted format means no server ffmpeg / transcode step. */
const OPUS_ENCODER_PATH = "/opus/encoderWorker.min.js";

export function MessageComposer({
  sessionExpired,
  textOnly = false,
  onSend,
  onSendMedia,
  onSendInteractive,
  replyTo,
  onClearReply,
}: MessageComposerProps) {
  const t = useTranslations("Inbox.composer");

  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [dictationSeconds, setDictationSeconds] = useState(0);
  const [preparingVoice, setPreparingVoice] = useState(false);
  const voiceSetupGenerationRef = useRef(0);
  const dictationRecorderRef = useRef<MediaRecorder | null>(null);
  const dictationStreamRef = useRef<MediaStream | null>(null);
  const dictationAudioContextRef = useRef<AudioContext | null>(null);
  const dictationProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const dictationSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const dictationGainRef = useRef<GainNode | null>(null);
  const dictationWebSocketRef = useRef<WebSocket | null>(null);
  const dictationChunksRef = useRef<Blob[]>([]);
  const dictationMonitorRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );
  const dictationCancelledRef = useRef(false);
  const speechDetectedRef = useRef(false);
  const dictationActiveRef = useRef(false);
  const dictationStopRequestedRef = useRef(false);
  const dictationLiveFailedRef = useRef(false);
  const dictationBaseTextRef = useRef("");
  const dictationFinalTextRef = useRef("");
  const dictationInterimTextRef = useRef("");
  const dictationAudioBlobRef = useRef<Blob | null>(null);
  const dictationAudioStoppedRef = useRef<((audio: Blob) => void) | null>(null);
  const dictationFinalResolveRef = useRef<(() => void) | null>(null);
  const dictationFinalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const dictationSetupResolveRef = useRef<(() => void) | null>(null);
  const dictationSetupRejectRef = useRef<((error: Error) => void) | null>(null);
  const dictationSetupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const lastVoiceAtRef = useRef(0);
  const voiceStartedAtRef = useRef(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Interactive-message builder dialog + quick-reply picker.
  const [interactiveOpen, setInteractiveOpen] = useState(false);
  const [interactivePayload, setInteractivePayload] =
    useState<InteractiveMessagePayload>(blankButtonsPayload);
  const [savingQuickReply, setSavingQuickReply] = useState(false);
  const [quickReplyOpen, setQuickReplyOpen] = useState(false);

  // Media attachment state. `draft` holds an uploaded-but-not-yet-sent
  // attachment; `busy` covers the upload/transcode window.
  const [draft, setDraft] = useState<MediaDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);
  // Mirror of `draft` for the unmount cleanup, which can't read render
  // state. Kept in sync below so navigating away with a staged-but-unsent
  // attachment GCs the orphaned object.
  const draftRef = useRef<MediaDraft | null>(null);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  // Best-effort GC of a staged object the user never sent. Fire-and-forget.
  const removeStaged = useCallback((path: string | undefined) => {
    if (!path) return;
    void deleteAccountMedia(CHAT_MEDIA_BUCKET, path).catch(() => {});
  }, []);

  // Voice recording state. The recorder encodes Ogg/Opus in-browser
  // (opus-recorder) so there's no server-side transcode.
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<import("opus-recorder").default | null>(null);
  const cancelledRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Viewers (read-only role) can browse the inbox but never send.
  // For solo users this is always true — single-owner accounts pass
  // every capability — so the disabled branch is a no-op there.
  const canSend = useCan("send-messages");
  const readOnly = !canSend;
  // Media (like free-form text) is only allowed inside the 24h window.
  const inputsDisabled = readOnly || sessionExpired;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const clearDictationCapture = useCallback(() => {
    if (dictationMonitorRef.current !== null) {
      clearInterval(dictationMonitorRef.current);
      dictationMonitorRef.current = null;
    }
    if (dictationFinalTimerRef.current !== null) {
      clearTimeout(dictationFinalTimerRef.current);
      dictationFinalTimerRef.current = null;
    }
    if (dictationSetupTimerRef.current !== null) {
      clearTimeout(dictationSetupTimerRef.current);
      dictationSetupTimerRef.current = null;
    }
    dictationFinalResolveRef.current?.();
    dictationFinalResolveRef.current = null;
    dictationSetupRejectRef.current?.(
      new Error("Voice session was closed before setup completed.")
    );
    dictationSetupResolveRef.current = null;
    dictationSetupRejectRef.current = null;

    const processor = dictationProcessorRef.current;
    if (processor) {
      processor.onaudioprocess = null;
      processor.disconnect();
      dictationProcessorRef.current = null;
    }
    dictationSourceRef.current?.disconnect();
    dictationSourceRef.current = null;
    dictationGainRef.current?.disconnect();
    dictationGainRef.current = null;
    dictationStreamRef.current?.getTracks().forEach((track) => track.stop());
    dictationStreamRef.current = null;
    const socket = dictationWebSocketRef.current;
    dictationWebSocketRef.current = null;
    if (
      socket &&
      (socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING)
    ) {
      socket.close(1000, "Voice dictation finished");
    }
    const audioContext = dictationAudioContextRef.current;
    dictationAudioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") {
      void audioContext
        .close()
        .catch((error) =>
          console.error("[voice typing] audio context close failed:", error)
        );
    }
    dictationActiveRef.current = false;
  }, []);

  // Tear down any live recording + timer on unmount so a mid-record
  // navigation doesn't leak the mic, and GC a staged-but-unsent
  // attachment so it doesn't orphan in the bucket.
  useEffect(() => {
    return () => {
      clearTimer();
      cancelledRef.current = true;
      // stop() releases the mic stream + audio context inside opus-recorder.
      void recorderRef.current?.stop().catch(() => {});
      voiceSetupGenerationRef.current += 1;
      dictationCancelledRef.current = true;
      const dictationRecorder = dictationRecorderRef.current;
      if (dictationRecorder && dictationRecorder.state !== "inactive") {
        dictationRecorder.onstop = null;
        dictationRecorder.stop();
      }
      dictationRecorderRef.current = null;
      clearDictationCapture();
      removeStaged(draftRef.current?.path);
    };
  }, [clearTimer, clearDictationCapture, removeStaged]);

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    // Max 4 lines (~96px)
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, []);

  const updateLiveDictationDraft = useCallback(() => {
    const spokenText = [
      dictationFinalTextRef.current.trim(),
      dictationInterimTextRef.current.trim(),
    ]
      .filter(Boolean)
      .join(" ");
    setText(
      [dictationBaseTextRef.current.trimEnd(), spokenText]
        .filter(Boolean)
        .join(" ")
    );
    requestAnimationFrame(adjustHeight);
  }, [adjustHeight]);

  const markLiveTranscriptionFailed = useCallback(
    (reason: string) => {
      if (dictationLiveFailedRef.current) return;
      dictationLiveFailedRef.current = true;
      console.error("[voice typing] live transcription failed:", reason);
      toast.warning(t("voiceTypingLiveFallback"));
    },
    [t]
  );

  const switchToVoiceTranscriptionFallback = useCallback(
    (reason: string) => {
      if (dictationCancelledRef.current || dictationStopRequestedRef.current) {
        return;
      }

      if (dictationSetupTimerRef.current !== null) {
        clearTimeout(dictationSetupTimerRef.current);
        dictationSetupTimerRef.current = null;
      }

      const resolveSetup = dictationSetupResolveRef.current;
      dictationSetupResolveRef.current = null;
      dictationSetupRejectRef.current = null;
      markLiveTranscriptionFailed(reason);

      const socket = dictationWebSocketRef.current;
      if (socket && socket.readyState < WebSocket.CLOSING) {
        socket.close(1000, "Switching to standard transcription");
      }
      resolveSetup?.();
    },
    [markLiveTranscriptionFailed]
  );

  const handleGeminiLiveMessage = useCallback(
    (raw: string) => {
      let message: GeminiLiveMessage;
      try {
        message = JSON.parse(raw) as GeminiLiveMessage;
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : "Invalid JSON response";
        switchToVoiceTranscriptionFallback(reason);
        return;
      }

      if (message.error) {
        switchToVoiceTranscriptionFallback(
          message.error.message || "Gemini rejected the live transcription."
        );
        return;
      }

      if (message.setupComplete) {
        if (dictationSetupTimerRef.current !== null) {
          clearTimeout(dictationSetupTimerRef.current);
          dictationSetupTimerRef.current = null;
        }
        const resolve = dictationSetupResolveRef.current;
        dictationSetupResolveRef.current = null;
        dictationSetupRejectRef.current = null;
        resolve?.();
        return;
      }

      const finalText = message.serverContent?.inputTranscription?.text?.trim();
      if (finalText) {
        speechDetectedRef.current = true;
        lastVoiceAtRef.current = Date.now();
        dictationFinalTextRef.current = [
          dictationFinalTextRef.current.trim(),
          finalText,
        ]
          .filter(Boolean)
          .join(" ");
        dictationInterimTextRef.current = "";
        updateLiveDictationDraft();
        const resolveFinal = dictationFinalResolveRef.current;
        dictationFinalResolveRef.current = null;
        if (dictationFinalTimerRef.current !== null) {
          clearTimeout(dictationFinalTimerRef.current);
          dictationFinalTimerRef.current = null;
        }
        resolveFinal?.();
        return;
      }

      const interimText =
        message.serverContent?.interimInputTranscription?.text?.trim();
      if (interimText) {
        speechDetectedRef.current = true;
        lastVoiceAtRef.current = Date.now();
        dictationInterimTextRef.current = interimText;
        updateLiveDictationDraft();
      }
    },
    [
      switchToVoiceTranscriptionFallback,
      updateLiveDictationDraft,
    ]
  );

  const handleSend = useCallback(async () => {
    const trimmed = text.trim();
    if (!trimmed || sending || sessionExpired) return;

    setSending(true);
    try {
      onSend(trimmed, replyTo?.id);
      setText("");
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    } finally {
      setSending(false);
    }
  }, [text, sending, sessionExpired, onSend, replyTo?.id]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      setText(e.target.value);
      adjustHeight();
    },
    [adjustHeight]
  );

  const transcribeVoiceAudio = useCallback(
    async (audio: Blob, replaceLiveTranscript = false) => {
      if (audio.size === 0) {
        toast.error(t("voiceTypingNoSpeech"));
        return;
      }

      setTranscribing(true);
      try {
        const formData = new FormData();
        const mimeType = audio.type || "audio/webm";
        const extension = mimeType.includes("ogg")
          ? "ogg"
          : mimeType.includes("mp4")
            ? "m4a"
            : "webm";
        formData.append("audio", audio, `voice.${extension}`);
        const response = await fetch("/api/ai/transcribe", {
          method: "POST",
          body: formData,
        });
        let data: unknown;
        try {
          data = await response.json();
        } catch {
          toast.error(t("voiceTypingFailed"));
          return;
        }
        if (!response.ok) {
          toast.error(
            data &&
              typeof data === "object" &&
              "error" in data &&
              typeof data.error === "string"
              ? data.error
              : t("voiceTypingFailed")
          );
          return;
        }

        const transcript =
          data &&
          typeof data === "object" &&
          "text" in data &&
          typeof data.text === "string"
            ? data.text.trim()
            : "";
        if (!transcript) {
          toast.error(t("voiceTypingNoSpeech"));
          return;
        }
        if (replaceLiveTranscript) {
          setText(
            [dictationBaseTextRef.current.trimEnd(), transcript]
              .filter(Boolean)
              .join(" ")
          );
        } else {
          setText((current) =>
            [current.trimEnd(), transcript].filter(Boolean).join(" ")
          );
        }
        requestAnimationFrame(adjustHeight);
        textareaRef.current?.focus();
      } catch {
        toast.error(t("voiceTypingFailed"));
      } finally {
        setTranscribing(false);
      }
    },
    [adjustHeight, t]
  );

  const finishVoiceTyping = useCallback(async () => {
    if (!dictationActiveRef.current || dictationStopRequestedRef.current)
      return;
    dictationStopRequestedRef.current = true;
    dictationActiveRef.current = false;
    setDictating(false);
    setTranscribing(true);
    setDictationSeconds(0);

    if (dictationMonitorRef.current !== null) {
      clearInterval(dictationMonitorRef.current);
      dictationMonitorRef.current = null;
    }

    const processor = dictationProcessorRef.current;
    if (processor) {
      processor.onaudioprocess = null;
      processor.disconnect();
      dictationProcessorRef.current = null;
    }
    dictationSourceRef.current?.disconnect();
    dictationSourceRef.current = null;
    dictationGainRef.current?.disconnect();
    dictationGainRef.current = null;

    const socket = dictationWebSocketRef.current;
    if (
      !dictationLiveFailedRef.current &&
      socket?.readyState === WebSocket.OPEN
    ) {
      try {
        socket.send(
          JSON.stringify({ realtimeInput: { audioStreamEnd: true } })
        );
      } catch (error) {
        markLiveTranscriptionFailed(
          error instanceof Error ? error.message : "Could not finish live audio"
        );
      }
    } else if (!dictationLiveFailedRef.current) {
      markLiveTranscriptionFailed("Live transcription disconnected.");
    }

    const recorder = dictationRecorderRef.current;
    const recordedAudioPromise = new Promise<Blob>((resolve) => {
      if (!recorder || recorder.state !== "recording") {
        resolve(dictationAudioBlobRef.current ?? new Blob());
        return;
      }
      dictationAudioStoppedRef.current = resolve;
      recorder.stop();
    });

    try {
      if (
        !dictationLiveFailedRef.current &&
        (!dictationFinalTextRef.current.trim() ||
          dictationInterimTextRef.current.trim())
      ) {
        await new Promise<void>((resolve) => {
          dictationFinalResolveRef.current = resolve;
          dictationFinalTimerRef.current = setTimeout(() => {
            dictationFinalTimerRef.current = null;
            dictationFinalResolveRef.current = null;
            resolve();
          }, LIVE_TRANSCRIPT_FINAL_TIMEOUT_MS);
        });
      }

      const audio = await recordedAudioPromise;
      const liveTranscript = dictationFinalTextRef.current.trim();
      const needsFallback =
        dictationLiveFailedRef.current ||
        !liveTranscript ||
        Boolean(dictationInterimTextRef.current.trim());
      clearDictationCapture();

      if (needsFallback) {
        await transcribeVoiceAudio(audio, true);
      } else {
        setText(
          [dictationBaseTextRef.current.trimEnd(), liveTranscript]
            .filter(Boolean)
            .join(" ")
        );
        textareaRef.current?.focus();
      }
    } catch (error) {
      console.error("[voice typing] could not finish transcription:", error);
      toast.error(t("voiceTypingFailed"));
      clearDictationCapture();
    } finally {
      setTranscribing(false);
    }
  }, [
    clearDictationCapture,
    markLiveTranscriptionFailed,
    transcribeVoiceAudio,
    t,
  ]);

  const cancelVoiceTyping = useCallback(() => {
    dictationCancelledRef.current = true;
    dictationStopRequestedRef.current = true;
    dictationActiveRef.current = false;
    voiceSetupGenerationRef.current += 1;
    setPreparingVoice(false);
    setDictating(false);
    setTranscribing(false);
    setDictationSeconds(0);
    setText(dictationBaseTextRef.current);

    const recorder = dictationRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    dictationRecorderRef.current = null;
    clearDictationCapture();
  }, [clearDictationCapture]);

  const handleVoiceTyping = useCallback(async () => {
    if (dictationActiveRef.current) {
      void finishVoiceTyping();
      return;
    }
    if (preparingVoice || transcribing) return;
    if (
      typeof MediaRecorder === "undefined" ||
      typeof WebSocket === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.AudioContext
    ) {
      toast.error(t("voiceTypingUnsupported"));
      return;
    }

    const setupGeneration = ++voiceSetupGenerationRef.current;
    dictationCancelledRef.current = false;
    dictationStopRequestedRef.current = false;
    dictationLiveFailedRef.current = false;
    dictationFinalTextRef.current = "";
    dictationInterimTextRef.current = "";
    dictationAudioBlobRef.current = null;
    dictationBaseTextRef.current = text.trimEnd();
    dictationChunksRef.current = [];
    speechDetectedRef.current = false;
    setDictationSeconds(0);
    setPreparingVoice(true);

    try {
      let audioContext: AudioContext;
      try {
        audioContext = new AudioContext({ sampleRate: 16_000 });
      } catch {
        audioContext = new AudioContext();
      }
      dictationAudioContextRef.current = audioContext;
      const audioContextResume = audioContext.resume().then(
        () => null,
        (error) =>
          error instanceof Error
            ? error
            : new Error("Could not start the audio processor.")
      );

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (setupGeneration !== voiceSetupGenerationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      dictationStreamRef.current = stream;

      const tokenResponse = await fetch("/api/ai/transcribe/token", {
        method: "POST",
      });
      let tokenData: unknown;
      try {
        tokenData = await tokenResponse.json();
      } catch {
        throw new Error(t("voiceTypingFailed"));
      }
      if (!tokenResponse.ok) {
        throw new Error(
          tokenData &&
            typeof tokenData === "object" &&
            "error" in tokenData &&
            typeof tokenData.error === "string"
            ? tokenData.error
            : t("voiceTypingFailed")
        );
      }
      if (
        !tokenData ||
        typeof tokenData !== "object" ||
        !("token" in tokenData) ||
        typeof tokenData.token !== "string"
      ) {
        throw new Error(t("voiceTypingFailed"));
      }

      const socket = new WebSocket(
        `${GEMINI_LIVE_WS_URL}?access_token=${encodeURIComponent(tokenData.token)}`
      );
      socket.binaryType = "arraybuffer";
      dictationWebSocketRef.current = socket;
      const setupPromise = new Promise<void>((resolve, reject) => {
        dictationSetupResolveRef.current = resolve;
        dictationSetupRejectRef.current = reject;
        dictationSetupTimerRef.current = setTimeout(() => {
          dictationSetupTimerRef.current = null;
          switchToVoiceTranscriptionFallback(
            "Gemini live connection timed out."
          );
        }, 12_000);
      });
      socket.onopen = () => {
        try {
          socket.send(
            JSON.stringify({ setup: GEMINI_LIVE_TRANSCRIPTION_SETUP })
          );
        } catch (error) {
          switchToVoiceTranscriptionFallback(
            error instanceof Error ? error.message : "Gemini setup failed."
          );
        }
      };
      socket.onmessage = (event) => {
        void decodeGeminiLiveMessageData(event.data)
          .then(handleGeminiLiveMessage)
          .catch((error: unknown) => {
            const failure =
              error instanceof Error
                ? error
                : new Error("Gemini returned an unreadable message.");
            switchToVoiceTranscriptionFallback(failure.message);
          });
      };
      socket.onerror = () => {
        switchToVoiceTranscriptionFallback(
          "Could not connect to Gemini live transcription."
        );
      };
      socket.onclose = (event) => {
        if (
          dictationStopRequestedRef.current ||
          dictationCancelledRef.current
        ) {
          return;
        }
        const reason = event.reason || `Connection closed (${event.code}).`;
        switchToVoiceTranscriptionFallback(reason);
      };
      await setupPromise;
      if (setupGeneration !== voiceSetupGenerationRef.current) {
        clearDictationCapture();
        return;
      }

      const audioContextError = await audioContextResume;
      if (audioContextError) throw audioContextError;

      const source = audioContext.createMediaStreamSource(stream);
      const processor = audioContext.createScriptProcessor(2048, 1, 1);
      const silentGain = audioContext.createGain();
      silentGain.gain.value = 0;
      dictationSourceRef.current = source;
      dictationProcessorRef.current = processor;
      dictationGainRef.current = silentGain;
      processor.onaudioprocess = (event) => {
        if (!dictationActiveRef.current) return;
        const samples = event.inputBuffer.getChannelData(0);
        const meanSquare =
          samples.reduce((sum, sample) => sum + sample * sample, 0) /
          samples.length;
        const now = Date.now();
        if (Math.sqrt(meanSquare) >= VOICE_ACTIVITY_THRESHOLD) {
          speechDetectedRef.current = true;
          lastVoiceAtRef.current = now;
        }

        if (dictationLiveFailedRef.current) return;

        const activeSocket = dictationWebSocketRef.current;
        if (activeSocket?.readyState !== WebSocket.OPEN) {
          markLiveTranscriptionFailed(
            "Live transcription socket is no longer connected."
          );
          return;
        }
        try {
          const data = encodeGeminiPcm(samples, audioContext.sampleRate);
          if (data) {
            activeSocket.send(
              JSON.stringify({
                realtimeInput: {
                  audio: { data, mimeType: "audio/pcm;rate=16000" },
                },
              })
            );
          }
        } catch (error) {
          markLiveTranscriptionFailed(
            error instanceof Error ? error.message : "Could not stream audio."
          );
        }
      };
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioContext.destination);

      const supportedMimeType = [
        "audio/webm;codecs=opus",
        "audio/ogg;codecs=opus",
        "audio/mp4",
      ].find((mimeType) => MediaRecorder.isTypeSupported(mimeType));
      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: 32_000,
        ...(supportedMimeType ? { mimeType: supportedMimeType } : {}),
      };
      const recorder = new MediaRecorder(stream, recorderOptions);
      dictationRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) dictationChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        markLiveTranscriptionFailed("Backup audio recording failed.");
      };
      recorder.onstop = () => {
        const chunks = dictationChunksRef.current;
        const audio = new Blob(chunks, {
          type: recorder.mimeType || chunks[0]?.type || "audio/webm",
        });
        dictationAudioBlobRef.current = audio;
        dictationRecorderRef.current = null;
        dictationChunksRef.current = [];
        dictationAudioStoppedRef.current?.(audio);
        dictationAudioStoppedRef.current = null;
      };
      recorder.start();

      dictationActiveRef.current = true;
      voiceStartedAtRef.current = Date.now();
      lastVoiceAtRef.current = voiceStartedAtRef.current;
      setDictating(true);
      dictationMonitorRef.current = setInterval(() => {
        const now = Date.now();
        const elapsedMs = now - voiceStartedAtRef.current;
        setDictationSeconds(Math.floor(elapsedMs / 1000));

        if (elapsedMs >= MAX_VOICE_TYPING_SECONDS * 1000) {
          void finishVoiceTyping();
        } else if (
          speechDetectedRef.current &&
          now - lastVoiceAtRef.current >= VOICE_SILENCE_MS
        ) {
          void finishVoiceTyping();
        } else if (!speechDetectedRef.current && elapsedMs >= 10_000) {
          toast.error(t("voiceTypingNoSpeech"));
          cancelVoiceTyping();
        }
      }, 100);
    } catch (error) {
      const cancelled = setupGeneration !== voiceSetupGenerationRef.current;
      dictationStopRequestedRef.current = true;
      const recorder = dictationRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      dictationRecorderRef.current = null;
      clearDictationCapture();
      setDictating(false);

      if (!cancelled) {
        const reason = error instanceof Error ? error.name : "unknown";
        if (reason === "NotAllowedError" || reason === "SecurityError") {
          toast.error(t("voiceTypingPermissionDenied"));
        } else if (
          reason === "NotFoundError" ||
          reason === "DevicesNotFoundError"
        ) {
          toast.error(t("voiceTypingNoMicrophone"));
        } else {
          toast.error(
            error instanceof Error && error.message !== "Failed to fetch"
              ? error.message
              : t("voiceTypingFailed")
          );
        }
      }
    } finally {
      if (setupGeneration === voiceSetupGenerationRef.current) {
        setPreparingVoice(false);
      }
    }
  }, [
    preparingVoice,
    transcribing,
    finishVoiceTyping,
    cancelVoiceTyping,
    clearDictationCapture,
    handleGeminiLiveMessage,
    markLiveTranscriptionFailed,
    switchToVoiceTranscriptionFallback,
    t,
    text,
  ]);

  // ---- Interactive message + quick replies --------------------------

  const openInteractiveBuilder = useCallback(
    (seed?: InteractiveMessagePayload) => {
      setInteractivePayload(seed ?? blankButtonsPayload());
      setInteractiveOpen(true);
    },
    []
  );

  const sendInteractive = useCallback(() => {
    const result = validateInteractivePayload(interactivePayload);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    onSendInteractive(interactivePayload, replyTo?.id);
    setInteractiveOpen(false);
    onClearReply?.();
  }, [interactivePayload, onSendInteractive, replyTo?.id, onClearReply]);

  // Persist the current builder payload as a reusable interactive snippet.
  const saveAsQuickReply = useCallback(async () => {
    const result = validateInteractivePayload(interactivePayload);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    const title = window.prompt(t("quickReplyNamePrompt"))?.trim();
    if (!title) return;
    setSavingQuickReply(true);
    try {
      const res = await fetch("/api/quick-replies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          kind: "interactive",
          interactive_payload: interactivePayload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? t("quickReplySaveError"));
        return;
      }
      toast.success(t("quickReplySaved"));
    } catch {
      toast.error(t("quickReplySaveError"));
    } finally {
      setSavingQuickReply(false);
    }
  }, [interactivePayload, t]);

  // A picked quick reply: text fills the composer; interactive opens the
  // builder pre-filled so the agent can tweak before sending.
  const handlePickQuickReply = useCallback(
    (qr: QuickReply) => {
      setQuickReplyOpen(false);
      if (qr.kind === "interactive" && qr.interactive_payload) {
        openInteractiveBuilder(qr.interactive_payload);
        return;
      }
      const body = qr.content_text ?? "";
      // Separate the snippet from any existing draft with a newline so the
      // words don't run together ("Thanks" + "we'll…" → "Thankswe'll…").
      setText((prev) =>
        prev && !/\s$/.test(prev) ? `${prev}\n${body}` : `${prev}${body}`
      );
      requestAnimationFrame(() => {
        adjustHeight();
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      });
    },
    [openInteractiveBuilder, adjustHeight]
  );

  // Upload a captured file to chat-media and stage it as a draft.
  const stageUpload = useCallback(
    async (kind: ComposerMediaKind, file: File) => {
      // Per-kind ceiling mirrors Meta's caps (image 5 MB, etc.) so we
      // reject before upload rather than orphaning an object that Meta
      // would then refuse at send.
      const max = MEDIA_MAX_BYTES_BY_KIND[kind];
      if (file.size > max) {
        toast.error(
          `File is ${(file.size / 1024 / 1024).toFixed(1)} MB — ${kind} limit is ${Math.round(
            max / 1024 / 1024
          )} MB.`
        );
        return;
      }
      setBusy(true);
      try {
        const { publicUrl, path } = await uploadAccountMedia(
          CHAT_MEDIA_BUCKET,
          file
        );
        // Replacing an existing draft? GC the previous object first.
        removeStaged(draftRef.current?.path);
        setDraft({
          kind,
          mediaUrl: publicUrl,
          path,
          filename: file.name,
          caption: "",
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Upload failed.");
      } finally {
        setBusy(false);
      }
    },
    [removeStaged]
  );

  const handlePicked = useCallback(
    (kind: "image" | "video" | "document", file: File | undefined) => {
      if (file) void stageUpload(kind, file);
    },
    [stageUpload]
  );

  // ---- Voice recording (client-side Ogg/Opus, no server transcode) ---

  // The encoded Ogg/Opus file from opus-recorder → upload as an audio
  // draft. WhatsApp renders Ogg/Opus as a playable voice note.
  const finalizeRecording = useCallback(
    async (bytes: Uint8Array) => {
      // Uint8Array is a valid BlobPart at runtime; the cast sidesteps the
      // lib.dom ArrayBufferLike-vs-ArrayBuffer generic mismatch.
      const file = new File(
        [bytes as unknown as BlobPart],
        `voice-${Date.now()}.ogg`,
        {
          type: "audio/ogg",
        }
      );
      if (file.size === 0) return; // cancelled / empty take
      if (file.size > MEDIA_MAX_BYTES_BY_KIND.audio) {
        toast.error("Recording is too long (over 16 MB).");
        return;
      }
      setBusy(true);
      try {
        const { publicUrl, path } = await uploadAccountMedia(
          CHAT_MEDIA_BUCKET,
          file
        );
        removeStaged(draftRef.current?.path);
        setDraft({
          kind: "audio",
          mediaUrl: publicUrl,
          path,
          filename: file.name,
          caption: "",
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Upload failed.");
      } finally {
        setBusy(false);
      }
    },
    [removeStaged]
  );

  const startRecording = useCallback(async () => {
    if (inputsDisabled || busy || recording) return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof AudioContext === "undefined"
    ) {
      toast.error("Voice recording isn't supported in this browser.");
      return;
    }
    try {
      // Lazy-load the encoder (≈400 KB worker) only when the user records,
      // keeping it out of the main bundle.
      const { default: Recorder } = await import("opus-recorder");
      const recorder = new Recorder({
        encoderPath: OPUS_ENCODER_PATH,
        numberOfChannels: 1,
        encoderApplication: 2048, // VOIP — tuned for speech
        encoderSampleRate: 48000,
        streamPages: false, // one callback with the complete file on stop
      });
      cancelledRef.current = false;
      recorder.ondataavailable = (bytes) => {
        if (cancelledRef.current) return;
        void finalizeRecording(bytes);
      };
      recorderRef.current = recorder;
      await recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      timerRef.current = setInterval(
        () => setRecordSeconds((s) => s + 1),
        1000
      );
    } catch {
      void recorderRef.current?.stop().catch(() => {});
      recorderRef.current = null;
      toast.error("Microphone access denied or unavailable.");
    }
  }, [inputsDisabled, busy, recording, finalizeRecording]);

  const stopRecording = useCallback(() => {
    clearTimer();
    setRecording(false);
    void recorderRef.current?.stop().catch(() => {});
  }, [clearTimer]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    clearTimer();
    setRecording(false);
    void recorderRef.current?.stop().catch(() => {});
  }, [clearTimer]);

  // Auto-stop at the cap so a forgotten recording can't blow the
  // upload size limit.
  useEffect(() => {
    if (recording && recordSeconds >= MAX_RECORDING_SECONDS) {
      stopRecording();
    }
  }, [recording, recordSeconds, stopRecording]);

  // ---- Draft send / discard -----------------------------------------

  const sendDraft = useCallback(() => {
    if (!draft || busy) return;
    onSendMedia({
      kind: draft.kind,
      mediaUrl: draft.mediaUrl,
      path: draft.path,
      // Audio takes no caption (Meta rejects it). Everything else: the
      // trimmed caption, or undefined when blank.
      caption:
        draft.kind === "audio" ? undefined : draft.caption.trim() || undefined,
      filename: draft.kind === "document" ? draft.filename : undefined,
      replyToId: replyTo?.id,
    });
    // The object is now owned by the sent message — clear without GC.
    setDraft(null);
    onClearReply?.();
  }, [draft, busy, onSendMedia, replyTo?.id, onClearReply]);

  // Discard GCs the staged object — it was uploaded but never sent.
  const discardDraft = useCallback(() => {
    removeStaged(draft?.path);
    setDraft(null);
  }, [draft?.path, removeStaged]);

  const setCaption = useCallback((caption: string) => {
    setDraft((d) => (d ? { ...d, caption } : d));
  }, []);

  // ---- Render --------------------------------------------------------

  return (
    <div className="border-border bg-card border-t p-3">
      {replyTo && (
        <div className="mb-2">
          <ReplyQuote
            authorLabel={replyTo.authorLabel}
            preview={replyTo.preview}
            onDismiss={onClearReply}
          />
        </div>
      )}
      {sessionExpired && (
        <div className="mb-2 flex items-center justify-between rounded-lg bg-amber-500/10 px-3 py-2">
          <p className="text-xs text-amber-400">{t("sessionExpiredHint")}</p>
        </div>
      )}

      {/* Hidden file inputs driven by the attach menu. */}
      <input
        ref={imageInputRef}
        type="file"
        accept={PICKER_ACCEPT.image}
        className="hidden"
        onChange={(e) => {
          handlePicked("image", e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept={PICKER_ACCEPT.video}
        className="hidden"
        onChange={(e) => {
          handlePicked("video", e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={documentInputRef}
        type="file"
        accept={PICKER_ACCEPT.document}
        className="hidden"
        onChange={(e) => {
          handlePicked("document", e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {draft ? (
        <MediaDraftPreview
          draft={draft}
          busy={busy}
          readOnly={readOnly}
          onCaptionChange={setCaption}
          onDiscard={discardDraft}
          onSend={sendDraft}
          t={t}
        />
      ) : recording ? (
        // Recording bar — replaces the composer while the mic is live.
        <div className="border-border bg-muted flex items-center gap-3 rounded-xl border px-4 py-2.5">
          <span className="flex h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-red-500" />
          <span className="text-foreground flex-1 text-sm">
            {t("recording", {
              current: formatDuration(recordSeconds),
              max: formatDuration(MAX_RECORDING_SECONDS),
            })}
          </span>
          <button
            type="button"
            onClick={cancelRecording}
            className="text-muted-foreground hover:bg-card hover:text-foreground rounded-md px-2 py-1 text-xs"
          >
            {t("cancel")}
          </button>
          <Button
            size="sm"
            onClick={stopRecording}
            className="bg-primary hover:bg-primary/90 h-9 w-9 shrink-0 p-0"
            title={t("stopAndAttach")}
          >
            <Square className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <div className="flex items-end gap-2">
          {/* Voice recording button — moved to main composer UI. */}
          {!textOnly && (
            <Button
              variant="ghost"
              size="sm"
              disabled={inputsDisabled || busy || recording}
              onClick={() => void startRecording()}
              className="text-muted-foreground hover:text-foreground h-9 w-9 shrink-0 p-0 disabled:cursor-not-allowed disabled:opacity-50"
              title={t("voiceNote")}
            >
              <Mic className="h-4 w-4" />
            </Button>
          )}

          {/* Attach menu — photo / video / document. */}
          {!textOnly && <DropdownMenu>
            <DropdownMenuTrigger
              disabled={inputsDisabled || busy}
              title={
                readOnly
                  ? t("readOnlyTitle")
                  : inputsDisabled
                    ? undefined
                    : t("attachMedia")
              }
              className="text-muted-foreground hover:text-foreground inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md p-0 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Paperclip className="h-4 w-4" />
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="border-border bg-popover"
            >
              <DropdownMenuItem onClick={() => imageInputRef.current?.click()}>
                <ImageIcon className="mr-2 h-4 w-4" />
                {t("photo")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => videoInputRef.current?.click()}>
                <Video className="mr-2 h-4 w-4" />
                {t("video")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => documentInputRef.current?.click()}
              >
                <FileText className="mr-2 h-4 w-4" />
                {t("document")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}

          {/* + menu — interactive messages + quick replies. Gated on the
              24h window like free-form text (interactive requires it). */}
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={inputsDisabled}
              title={
                readOnly
                  ? t("readOnlyTitle")
                  : inputsDisabled
                    ? undefined
                    : t("moreActions")
              }
              className="text-muted-foreground hover:text-foreground inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md p-0 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="border-border bg-popover"
            >
              {!textOnly && (
                <DropdownMenuItem onClick={() => openInteractiveBuilder()}>
                  <MessageSquareDashed className="mr-2 h-4 w-4" />
                  {t("interactiveMessage")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => setQuickReplyOpen(true)}>
                <Zap className="mr-2 h-4 w-4" />
                {t("quickReplies")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={
              !dictating &&
              (inputsDisabled || busy || preparingVoice || transcribing)
            }
            aria-label={dictating ? t("stopVoiceTyping") : t("voiceTyping")}
            aria-pressed={dictating}
            title={dictating ? t("stopVoiceTyping") : t("voiceTyping")}
            className={cn(
              "text-muted-foreground hover:text-primary h-9 w-9 shrink-0 p-0",
              dictating && "text-primary animate-pulse"
            )}
            onClick={handleVoiceTyping}
          >
            {preparingVoice || transcribing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : dictating ? (
              <Square className="h-4 w-4" />
            ) : (
              <AudioLines className="h-4 w-4" />
            )}
          </Button>
          {dictating && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t("cancelVoiceTyping")}
              title={t("cancelVoiceTyping")}
              className="text-muted-foreground hover:text-destructive h-9 w-9 shrink-0 p-0"
              onClick={cancelVoiceTyping}
            >
              <X className="h-4 w-4" />
            </Button>
          )}

          <textarea
            ref={textareaRef}
            value={text}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder={
              readOnly
                ? t("readOnlyPlaceholder")
                : sessionExpired
                  ? t("sessionExpiredPlaceholder")
                  : t("typeMessagePlaceholder")
            }
            disabled={sessionExpired || readOnly || dictating || transcribing}
            rows={1}
            // Textarea keeps its own inline title — the GatedButton
            // wrapping pattern doesn't apply to non-button inputs.
            // The placeholder text also surfaces the read-only state.
            title={readOnly ? t("readOnlyTitle") : undefined}
            className={cn(
              "border-border bg-muted text-foreground placeholder-muted-foreground focus:border-primary/50 flex-1 resize-none rounded-xl border px-4 py-2.5 text-sm transition-colors outline-none",
              (sessionExpired || readOnly) && "cursor-not-allowed opacity-50"
            )}
          />

          <GatedButton
            size="sm"
            canAct={!readOnly}
            gateReason="send messages"
            disabled={
              !text.trim() ||
              sessionExpired ||
              sending ||
              dictating ||
              transcribing
            }
            onClick={handleSend}
            className="bg-primary hover:bg-primary/90 h-9 w-9 shrink-0 p-0 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </GatedButton>
        </div>
      )}

      {/* Hint sits outside the flex row so its height doesn't push
          `items-end` buttons below the textarea. Indented to line up
          under the textarea left edge. */}
      {!draft && !recording && (
        <p className="text-muted-foreground mt-1 pl-[5.5rem] text-[10px]">
          {preparingVoice
            ? t("voiceTypingPreparing")
            : dictating
              ? t("voiceTypingRecording", {
                  seconds: dictationSeconds,
                  maxSeconds: MAX_VOICE_TYPING_SECONDS,
                })
              : transcribing
                ? t("voiceTypingTranscribing")
                : t("voiceTypingHint")}
        </p>
      )}

      {/* Interactive-message builder dialog. */}
      <Dialog open={interactiveOpen} onOpenChange={setInteractiveOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("interactiveMessage")}</DialogTitle>
          </DialogHeader>
          <div className="max-h-[70vh] overflow-y-auto">
            <InteractiveBuilder
              value={interactivePayload}
              onChange={setInteractivePayload}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={savingQuickReply}
              onClick={saveAsQuickReply}
            >
              {savingQuickReply ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Zap className="mr-1 h-4 w-4" />
              )}
              {t("saveAsQuickReply")}
            </Button>
            <Button onClick={sendInteractive}>
              <Send className="mr-1 h-4 w-4" />
              {t("send")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quick-reply picker. */}
      <QuickReplyPicker
        open={quickReplyOpen}
        onOpenChange={setQuickReplyOpen}
        onPick={handlePickQuickReply}
      />
    </div>
  );
}

/**
 * Staged-attachment preview with caption + send/discard. Declared at
 * module scope (not nested in MessageComposer) so React keeps it mounted
 * across the parent's re-renders — a nested component would remount the
 * caption input on every keystroke and drop focus.
 */
function MediaDraftPreview({
  draft,
  busy,
  readOnly,
  onCaptionChange,
  onDiscard,
  onSend,
  t,
}: {
  draft: MediaDraft;
  busy: boolean;
  readOnly: boolean;
  onCaptionChange: (caption: string) => void;
  onDiscard: () => void;
  onSend: () => void;
  t: ReturnType<typeof useTranslations>;
}) {
  return (
    <div className="border-border bg-muted/40 rounded-xl border p-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {draft.kind === "image" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={draft.mediaUrl}
              alt={draft.filename}
              className="max-h-40 rounded-lg object-cover"
            />
          )}
          {draft.kind === "video" && (
            <video
              src={draft.mediaUrl}
              controls
              className="max-h-40 rounded-lg"
            />
          )}
          {draft.kind === "audio" && (
            <audio src={draft.mediaUrl} controls className="w-full" />
          )}
          {draft.kind === "document" && (
            <div className="text-foreground flex items-center gap-2 text-sm">
              <FileText className="text-muted-foreground h-5 w-5 shrink-0" />
              <span className="truncate">{draft.filename}</span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onDiscard}
          aria-label={t("removeAttachment")}
          className="text-muted-foreground hover:bg-muted hover:text-foreground rounded p-1"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2 flex items-end gap-2">
        {draft.kind !== "audio" && (
          <input
            value={draft.caption}
            maxLength={MEDIA_CAPTION_MAX}
            onChange={(e) => onCaptionChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSend();
              }
            }}
            placeholder={t("addCaption")}
            className="border-border bg-muted text-foreground placeholder-muted-foreground focus:border-primary/50 flex-1 rounded-xl border px-4 py-2.5 text-sm transition-colors outline-none"
          />
        )}
        <GatedButton
          size="sm"
          canAct={!readOnly}
          gateReason="send messages"
          disabled={busy}
          onClick={onSend}
          className={cn(
            "bg-primary hover:bg-primary/90 h-9 w-9 shrink-0 p-0 disabled:opacity-40",
            draft.kind === "audio" && "ml-auto"
          )}
        >
          <Send className="h-4 w-4" />
        </GatedButton>
      </div>
    </div>
  );
}
