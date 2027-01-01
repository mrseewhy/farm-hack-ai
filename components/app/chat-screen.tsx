"use client";

import { Popover } from "@base-ui/react/popover";
import { useEffect, useRef, useState, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowUp,
  Bell,
  Camera,
  Eye,
  Info,
  Leaf,
  ListChecks,
  MessagesSquare,
  Plus,
  RefreshCw,
  Search,
  Sprout,
  X,
} from "lucide-react";
import { Farmland } from "@/components/marketing/farmland";
import { ChatHistory } from "./chat-history";
import { CropIcon } from "./crop-icon";
import { ChatStarters, CropPicker } from "./chat-starters";
import { CompactLayout } from "@/components/marketing/compact-layout";
import { PlantIllustration } from "@/components/app/plant-illustration";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { languages, type Language, setPreferredLanguage, usePreferredLanguage } from "@/lib/preferences";
import { safetyText } from "@/lib/safety";
import { useDocumentLanguage } from "@/lib/preferences";
import { cropLabelKey, cropsToConfirm, UNSPECIFIED_CROP } from "@/lib/crops";
import { t } from "@/lib/i18n";
import { CropCheckForm } from "@/components/app/crop-check";
import { ReportAnswer } from "@/components/app/report-answer";
import { AcceptPolicy } from "@/components/app/accept-policy";
import { WithdrawalReceipt } from "@/components/app/withdrawal-receipt";
import { BASIS_LABEL, type AnswerBasis } from "@/lib/answer-basis";
import { useHydrated } from "@/lib/use-hydrated";
import { prepareCropUpload } from "@/lib/prepare-upload";
import { safeErrorMessage } from "@/lib/errors";
import {
  getConversation,
  createMessage,
  deleteMessage,
  sendWithoutPhoto,
  uploadCropImage,
  deleteConversation,
  runAssessment,
  recordFollowUp,
} from "@/lib/data/actions";
import { askGuest, closeGuest, deleteGuest, guestStartAgain, guestWithoutPhoto, noteRefusal, prepareGuest, retryGuest } from "@/lib/data/actions/guest";
import { readQuietly } from "@/lib/background";
import { noteAnswerSeen } from "@/lib/data/actions/timing";
import { startSendTime, takeSendTime } from "@/lib/send-time";
import type { HistoryPage } from "@/lib/data/chat-history";
import { chatReference } from "@/lib/public-id";
import { lagosTime } from "@/lib/clock";
import { INTAKE, nextQuestion, type IntakeKind } from "@/lib/intake";
import { cn } from "@/lib/utils";

export type Message = {
  /** Public ids. See lib/public-id.ts. */
  id: string;
  role: "user" | "assistant";
  content: string;
  language: string;
  status: "pending" | "sent" | "failed";
  createdAt: Date;
  images: Array<{
    id: string;
  }>;
  withdrawn?: boolean;
  /** What staff wrote in place of withdrawn advice. */
  correction?: string | null;
  /** The withdrawal to confirm, and whether the farmer already has. */
  noticeId?: string | null;
  noticeRead?: boolean | null;
  /** Set while staff may contact the farmer about this answer. */
  permission?: { method: "call" | "whatsapp"; ending: string } | null;
  feedbackSubmitted?: boolean;
  /** Whether to ask how the crop did, or it has been answered. */
  cropCheck?: "due" | "done" | null;
  /** Null when there is no answer to report. */
  reported?: boolean | null;
  jobStatus?: string | null;
  retry?: { nextTryAt: Date | null; canTryNow: boolean } | null;
  assessment?: {
    observedSigns: string[];
    possibleCauses: string[];
    followUpQuestions: string[];
    immediateActions: string[];
    whenToSeekHelp: string;
    uncertainty: {
      level: "low" | "medium" | "high";
      reason: string;
    };
    imageIssues?: {
      total: number;
      failed: number;
    };
    basis?: AnswerBasis | null;
    /** Read the help line before anything else. */
    urgent?: boolean;
  };
};

type Conversation = {
  id: string;
  title: string;
  crop: string;
};

/** One compact, icon-led section of an assessment. */
function AssessmentRow({
  icon,
  title,
  tone = "default",
  children,
}: {
  icon: React.ReactNode;
  title: string;
  tone?: "default" | "warn";
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex gap-3", tone === "warn" && "rounded-xl bg-amber-500/10 p-3")}>
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-lg",
          tone === "warn"
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
            : "bg-primary/10 text-primary"
        )}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-base leading-7 font-semibold text-foreground">
          {title}
        </p>
        <div className="mt-1 space-y-1 text-sm leading-6 text-foreground/90 sm:text-[0.9375rem]">
          {children}
        </div>
      </div>
    </div>
  );
}

type Reminder = { conversationId: string; messageId: string };

export function ChatScreen({
  guest,
  guestRetentionDays,
  guestClosesAt,
  name = "",
  initialLanguage,
  conversationId,
  initialConversation,
  policyAccepted = true,
  answersPaused = false,
}: {
  /** False when this farmer has not accepted the current Privacy Policy. */
  policyAccepted?: boolean;
  answersPaused?: boolean;
  name?: string;
  guestRetentionDays?: number;
  guestClosesAt?: Date;
  guest?: "ready" | "answered" | "used" | "network" | "full" | "unavailable";
  initialLanguage: Language | null | undefined;
  conversationId?: string;
  initialConversation?: Conversation & {
    version: string | null;
    messages: Message[];
  };
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [guestBlocked, setGuestBlocked] = useState<"used" | "network" | "full" | null>(null);
  const [needsPolicy, setNeedsPolicy] = useState(!policyAccepted);
  // The server decides on every send. This only shows the notice.
  const [paused, setPaused] = useState(answersPaused);
  const refused = guestBlocked ?? (guest === "used" || guest === "network" || guest === "full" ? guest : null);
  const gated = refused !== null || guest === "unavailable";
  const followUp = guest === "answered";
  // An account or a saved guest chat has its own language. Before that, a guest
  // gets the one last chosen in this browser.
  const [savedLanguage, setLanguage] = useState<Language | null>(initialLanguage ?? null);
  const preferredLanguage = usePreferredLanguage();
  const language = savedLanguage ?? (guest ? preferredLanguage : "English");
  const [savedMessages, setMessages] = useState<Message[]>(initialConversation?.messages ?? []);
  // Guest replies are server-rendered again on refresh, including safety withdrawals.
  const messages = guest ? initialConversation?.messages ?? [] : savedMessages;
  const [conversations, setConversations] = useState<HistoryPage["chats"]>([]);
  // Where the next page of older chats starts. Null when there are no more.
  const [olderFrom, setOlderFrom] = useState<string | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const signingOut = useRef(false);
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(conversationId ?? null);
  // This tab alone keeps an unsent follow-up. Restore it only when the
  // server returns the matching private or claimed conversation.
  const draftKey = initialConversation ? `farmhack:reply:${initialConversation.id}` : null;
  const [draft, setDraft] = useState(() => {
    if (!draftKey || typeof window === "undefined") return "";
    try {
      return sessionStorage.getItem(draftKey) ?? "";
    } catch {
      return "";
    }
  });

  function saveFollowUp() {
    if (!draftKey) return;
    try {
      if (draft.trim()) sessionStorage.setItem(draftKey, draft);
      else sessionStorage.removeItem(draftKey);
    } catch {
      // Account access still works when browser storage is disabled.
    }
  }

  useEffect(() => {
    if (!guest && draftKey) {
      try {
        sessionStorage.removeItem(draftKey);
      } catch {
        // Storage may be unavailable in private browsing.
      }
    }
  }, [guest, draftKey]);
  const [uploadingFile, setUploadingFile] = useState<File | null>(null);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedbackStage, setFeedbackStage] = useState<{
    messageId: string;
    helpful: string;
  } | null>(null);
  const [observation, setObservation] = useState("");
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  useDocumentLanguage(language);
  const [progress, setProgress] = useState("");
  const waiting = messages.some(m => ["queued", "running", "uploading"].includes(m.jobStatus ?? ""));
  const latestMessage = useRef<HTMLElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(initialConversation ?? null);
  const [plant, setPlant] = useState<string>(initialConversation?.crop ?? UNSPECIFIED_CROP);
  // Crops named in the draft that the grower has not chosen. Sending waits.
  const [cropChoice, setCropChoice] = useState<string[]>([]);
  const cropQuestion = useRef<HTMLDivElement>(null);
  // One optional question before the first message. The answer is an i18n key.
  const [intake, setIntake] = useState<{ kind: IntakeKind; answer: string | null } | null>(null);
  const [declinedCrops, setDeclinedCrops] = useState<string[]>([]);
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const [reminderDismissed, setReminderDismissed] = useState(false);

  useEffect(() => {
    if (guest) return;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    // Begin at the first suggested action even when a reply is taller than the screen.
    latestMessage.current?.scrollIntoView({
      block: "start",
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [guest, messages.length]);

  // Ask once the farmer pauses. An answered question stays while they edit.
  const asking = !gated && !messages.length && !followUp;
  useEffect(() => {
    if (!asking || intake?.answer) return;
    const timer = window.setTimeout(() => {
      const kind = draft.trim().length < 8 ? null : nextQuestion(draft);
      setIntake(kind && { kind, answer: null });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [asking, draft, intake?.answer]);

  useEffect(() => {
    if (cropChoice.length) cropQuestion.current?.focus();
  }, [cropChoice]);

  // How long the last question took, from Send to the answer on this screen.
  const answeredCount = messages.filter((message) => message.assessment).length;
  useEffect(() => {
    if (!answeredCount) return;
    const ms = takeSendTime(answeredCount);
    if (ms !== null) noteAnswerSeen(guest ? null : currentConversationId, ms).catch(() => {});
  }, [answeredCount, guest, currentConversationId]);

  // The version of the chat on screen. See chatVersion in lib/data/chat-history.ts.
  const shown = useRef(initialConversation?.version ?? null);
  const showSaved = useCallback((saved: Awaited<ReturnType<typeof getConversation>>) => {
    if (!saved) return;
    shown.current = saved.version;
    setMessages(saved.messages as Message[]);
  }, []);
  useEffect(() => {
    if (guest) shown.current = initialConversation?.version ?? null;
  }, [guest, initialConversation?.version]);

  // While the chat is open, ask whether anything changed, and load it only if so.
  // Never overwrite a send in progress.
  const following = guest ? (guest === "answered" && messages.length > 0) : Boolean(currentConversationId) && !sending;
  useEffect(() => {
    if (!following) return;
    const controller = new AbortController();
    const { signal } = controller;
    let busy = false;
    async function sync() {
      if (busy || document.hidden || signingOut.current) return;
      busy = true;
      try {
        const status = await readQuietly<{ version: string }>(
          guest ? "/api/chat/status" : `/api/chat/status?id=${currentConversationId}`, signal);
        if (signal.aborted || signingOut.current) return;
        if (!status.ok) {
          // A guest's 24 hours are over, or this account was signed out elsewhere.
          if (status.why === "signed-out") {
            if (guest) router.refresh();
            else window.location.replace("/login");
          }
          return;
        }
        if (status.data.version === shown.current) return;
        if (guest) {
          router.refresh();
        } else {
          const saved = await getConversation(currentConversationId!);
          if (!signal.aborted) showSaved(saved);
        }
      } catch {
        // The connection went while the chat was loading. The next check tries again.
      } finally {
        busy = false;
      }
    }
    const timer = window.setInterval(sync, waiting ? 15000 : 60000);
    window.addEventListener("focus", sync);
    window.addEventListener("online", sync);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
      window.removeEventListener("online", sync);
    };
  }, [following, guest, currentConversationId, waiting, router, showSaved]);

  useEffect(() => {
    if (uploadPreview) {
      return () => URL.revokeObjectURL(uploadPreview);
    }
  }, [uploadPreview]);

  /** The newest chats, or the page after those already listed. Returns the first chat it added. */
  const loadHistory = useCallback(async (before: string | null = null, signal?: AbortSignal) => {
    const page = await readQuietly<HistoryPage>(`/api/chat/list${before ? `?before=${encodeURIComponent(before)}` : ""}`, signal);
    if (!page.ok) {
      if (page.why === "failed" || page.why === "offline") setHistoryFailed(true);
      return null;
    }
    const { chats, next } = page.data;
    setHistoryFailed(false);
    setConversations((rows) => {
      // A chat used since moves to the top, so it can appear on two pages.
      const fresh = new Set(chats.map(({ id }) => id));
      const kept = rows.filter(({ id }) => !fresh.has(id));
      return before ? [...kept, ...chats] : [...chats, ...kept];
    });
    // Reading the top again must not lose the place further down.
    setOlderFrom((from) => before ? next : from ?? next);
    return chats[0]?.id ?? null;
  }, []);

  useEffect(() => {
    if (guest) return;
    const controller = new AbortController();
    const load = () => loadHistory(null, controller.signal);
    load();
    // Back after losing the connection.
    window.addEventListener("online", load);
    return () => {
      controller.abort();
      window.removeEventListener("online", load);
    };
  }, [guest, loadHistory]);

  // Count guests who were turned away, once for each tab, so the limits can be reviewed.
  useEffect(() => {
    if (!refused) return;
    try {
      if (sessionStorage.getItem("farmhack:refused") === refused) return;
      sessionStorage.setItem("farmhack:refused", refused);
    } catch {
      // Without storage it may be counted again after a reload.
    }
    noteRefusal().catch(() => {});
  }, [refused]);

  // Ask whether any answer is old enough to follow up on. A reminder is only
  // guidance, so the chat works the same without it.
  useEffect(() => {
    if (guest) return;
    const controller = new AbortController();
    readQuietly<{ reminder: Reminder | null }>("/api/chat/reminder", controller.signal).then((result) => {
      if (!controller.signal.aborted && result.ok) setReminder(result.data.reminder);
    });
    return () => controller.abort();
  }, [guest]);

  async function newChat() {
    setMobileDrawerOpen(false);
    setPlant(UNSPECIFIED_CROP);
    setCropChoice([]);
    setDeclinedCrops([]);
    setIntake(null);
    setFeedbackStage(null);
    setMessages([]);
    setCurrentConversationId(null);
    setActiveConversation(null);
    setDraft("");
    setUploadingFile(null);
    setUploadPreview(null);
    setError(null);
    router.push("/chat");
  }

  function selectConversation(id: string) {
    if (sending) return;
    setMobileDrawerOpen(false);
    // The saved-chat route loads the messages. Rendering a second copy here
    // would discard feedback or a draft started before navigation finished.
    if (currentConversationId !== id) router.push(`/chat/${id}`);
  }

  /** Go to the answer the reminder is about, in this chat or another. */
  function openCheck({ conversationId: chat, messageId }: Reminder) {
    setReminderDismissed(true);
    if (currentConversationId !== chat) return router.push(`/chat/${chat}#check-${messageId}`);
    document.getElementById(`check-${messageId}`)?.scrollIntoView({ block: "center" });
    document.getElementById(`check-${messageId}`)?.focus();
  }

  async function handleFileSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    // Validate file type
    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      setError(t("errorInvalidImage", language));
      return;
    }

    // Validate file size (10MB)
    if (file.size > 10 * 1024 * 1024) {
      setError(t("errorImageTooLarge", language));
      return;
    }

    // Validate image count per conversation (max 5)
    const existingImageCount = messages.reduce(
      (count, m) => count + m.images.length,
      0
    );
    if (existingImageCount >= 5) {
      setError(t("errorMaxImages", language));
      return;
    }

    setUploadingFile(file);
    setUploadPreview(URL.createObjectURL(file));
    setError(null);
  }

  function removeUpload() {
    if (uploadPreview) URL.revokeObjectURL(uploadPreview);
    setUploadingFile(null);
    setUploadPreview(null);
    setError(null);
  }

  /**
   * Guided intake: append a chosen sign to the draft without duplicating one
   * the farmer already added. The draft remains fully editable afterwards.
   */
  function addSymptom(label: string) {
    setDraft((prev) => {
      if (prev.toLowerCase().includes(label.toLowerCase())) return prev;
      const trimmed = prev.trim();
      return trimmed ? `${trimmed}; ${label}` : label;
    });
  }

  /** Answer "Which plant is it?" and send the waiting question. */
  function confirmCrop(crop: string) {
    if (!cropChoice.includes(crop)) setDeclinedCrops((prev) => [...prev, ...cropChoice]);
    setPlant(crop);
    setCropChoice([]);
    sendMessage(crop);
  }

  // State updates too late to stop a second tap in the same moment.
  const locked = useRef(false);
  // The press of Send that is not finished. Sending the same thing again reuses
  // its ID, so the server finds the first one.
  const submission = useRef<{ id: string; of: string } | null>(null);

  function submissionId(crop: string) {
    const of = JSON.stringify([messageText(), crop, language, uploadingFile?.name, uploadingFile?.size, uploadingFile?.lastModified]);
    if (submission.current?.of !== of) submission.current = { id: crypto.randomUUID(), of };
    return submission.current.id;
  }

  /** What is sent: the farmer's words, then their answer to the optional question. */
  function messageText() {
    const answer = asking && draft.trim() && intake?.answer;
    return answer ? `${draft.trim()}\n${t(answer, language)}.` : draft.trim();
  }

  async function sendMessage(confirmedCrop?: string) {
    if (locked.current) return;
    locked.current = true;
    try {
      await send(confirmedCrop);
    } finally {
      locked.current = false;
    }
  }

  async function send(confirmedCrop?: string) {
    if (gated || needsPolicy || sending || (!draft.trim() && !uploadingFile)) return;
    if (guest === "answered") {
      saveFollowUp();
      router.push("/login?from=chat");
      return;
    }
    const crop = confirmedCrop ?? plant;
    if (!confirmedCrop) {
      const named = cropsToConfirm(draft, language, plant)
        .filter((id) => !declinedCrops.includes(id));
      if (named.length) {
        setCropChoice(named);
        return;
      }
    }
    startSendTime(answeredCount);
    setProgress("saving");
    setSending(true);
    setError(null);

    try {
      let photo: File | null = null;
      if (uploadingFile) {
        try {
          photo = await prepareCropUpload(uploadingFile);
        } catch {
          setError(t("photoPrepareFailed", language));
          return;
        }
      }

      if (guest) {
        const form = new FormData();
        form.set("content", messageText());
        form.set("crop", crop);
        form.set("language", language);
        if (photo) form.set("file", photo);
        setProgress("analyzing");
        await prepareGuest();
        const result = await askGuest(form).catch(() => "lost" as const);
        if (result === "used" || result === "network" || result === "full") {
          setGuestBlocked(result);
          setDraft("");
          removeUpload();
          router.refresh();
        } else if (result === "saved") {
          // An earlier press arrived. Open that chat.
          router.refresh();
        } else if (result === "lost") {
          // It may have arrived even though the reply did not.
          setError(t("errorSendFailed", language));
          router.refresh();
        } else if (result === "paused") {
          setPaused(true);
        } else {
          setError(t(result === "photo" ? "photoPrepareFailed" : "errorSendFailed", language));
        }
        return;
      }

      const text = messageText();
      const result = await createMessage({
        conversationId: currentConversationId,
        crop,
        role: "user",
        content: text,
        language,
        submissionId: submissionId(crop),
        awaitingPhoto: Boolean(photo),
      });
      if ("policy" in result) {
        // Keep the draft and photo while they read and accept.
        setNeedsPolicy(true);
        return;
      }
      if ("paused" in result) {
        // Keep the draft and photo for later.
        setPaused(true);
        return;
      }
      setPaused(false);
      if ("limited" in result) {
        setError(t("promptLimit", language));
        return;
      }
      const { conversation, message: userMessage } = result;
      const convId = conversation.id;
      if (!currentConversationId) {
        setCurrentConversationId(convId);
        window.history.replaceState(null, "", `/chat/${convId}`);
        setActiveConversation(conversation);
        await loadHistory();
      }

      // Upload image if present. The upload and its binding to the message
      // happen server-side; the caller never supplies Cloudinary IDs directly.
      let imageId: string | null = null;
      // False when an earlier press already delivered the photo.
      if (photo && userMessage.awaitingPhoto) {
        setProgress("uploading");
        const formData = new FormData();
        formData.append("file", photo);

        const uploadResult = await uploadCropImage(formData, userMessage.id)
          .catch(() => ({error: t("errorSendFailed", language)}));
        if ("error" in uploadResult) {
          // Take the question back, so nothing is answered without its photo.
          // If that fails too, the draft stays here and Send picks up this one.
          const undo = await deleteMessage(userMessage.id).catch(() => null);
          if (undo?.removedConversation) {
            setCurrentConversationId(null);
            setActiveConversation(null);
            setConversations((rows) => rows.filter((row) => row.id !== convId));
            window.history.replaceState(null, "", "/chat");
          }
          // Not removed means the photo did arrive and only the reply was lost.
          if (!undo || undo.success) {
            setError(
              "unreadable" in uploadResult ? t("photoPrepareFailed", language)
                : safeErrorMessage(uploadResult.error, t("errorInvalidImage", language))
            );
            return;
          }
        } else {
          imageId = uploadResult.imageId;
        }
      }

      // Add user message to local state
      const newMessage: Message = {
        id: userMessage.id,
        role: "user",
        content: text,
        language,
        status: "sent",
        createdAt: new Date(),
        images: imageId ? [{ id: imageId }] : [],
      };

      submission.current = null;
      setIntake(null);
      setMessages((prev) => [...prev.filter((m) => m.id !== newMessage.id), newMessage]);
      setDraft("");
      setUploadingFile(null);
      setUploadPreview(null);

      await assessMessage(convId, userMessage.id);
    } catch (err) {
      setError(safeErrorMessage(err, t("errorSendFailed", language)));
    } finally {
      setSending(false);
      setProgress("");
    }
  }

  async function assessMessage(convId: string, messageId: string) {
    setSending(true);
    setProgress("analyzing");
    setError(null);
    try {
      const result = await runAssessment(messageId);
      if ("unavailable" in result) {
        if (result.unavailable === "policy") setNeedsPolicy(true);
        if (result.unavailable === "exhausted") {
          // An old page still showed Retry. Show how the question really stands.
          const current = await getConversation(convId);
          showSaved(current);
          return;
        }
        setMessages(prev => prev.map(m => m.id === messageId
          ? {...m, jobStatus: result.unavailable} : m));
        return;
      }
      const saved = await getConversation(convId);
      showSaved(saved);
      if (!result.queued) await loadHistory();
    } catch {
      // The reply was lost, but the question is saved and queued. Keep checking.
      setMessages(prev => prev.map(m => m.id === messageId
        ? {...m, jobStatus: "queued"} : m));
    } finally {
      setSending(false);
      setProgress("");
    }
  }

  /** The photo never arrived. Go on without it, or take the question back. */
  async function resolvePhoto(message: Message, keep: boolean) {
    setSending(true);
    setError(null);
    const chat = currentConversationId;
    try {
      if (guest) {
        await (keep ? guestWithoutPhoto() : guestStartAgain());
        router.refresh();
      } else if (keep) {
        await sendWithoutPhoto(message.id);
        if (chat) await assessMessage(chat, message.id);
      } else {
        const { success, removedConversation } = await deleteMessage(message.id);
        if (success) {
          setMessages((prev) => prev.filter((m) => m.id !== message.id));
          setDraft((current) => current || message.content);
        }
        if (removedConversation) {
          setCurrentConversationId(null);
          setActiveConversation(null);
          window.history.replaceState(null, "", "/chat");
          setConversations((rows) => rows.filter((row) => row.id !== chat));
        }
      }
    } catch {
      setError(t("errorSendFailed", language));
    } finally {
      setSending(false);
    }
  }

  /** Either way this browser can no longer open the chat. Only one deletes it. */
  async function leaveGuest(forGood: boolean) {
    if (!window.confirm(t(forGood ? "deleteConfirm" : "closeHereConfirm", language))) return;
    setSending(true);
    setError(null);
    try {
      await (forGood ? deleteGuest() : closeGuest());
      if (draftKey) try { sessionStorage.removeItem(draftKey); } catch {}
      router.refresh();
    } catch {
      setError(t("errorDeleteConversation", language));
    } finally {
      setSending(false);
    }
  }

  async function retryAsGuest() {
    setSending(true);
    setProgress("analyzing");
    setError(null);
    try {
      const result = await retryGuest();
      if (result !== "done") setError(t(result === "wait" ? "retryLater" : "retryFailed", language));
      router.refresh();
    } catch {
      setError(t("retryFailed", language));
    } finally {
      setSending(false);
      setProgress("");
    }
  }

  async function handleDeleteConversation(id: string) {
    if (!window.confirm(t("deleteConfirm", language))) return;
    try {
      await deleteConversation(id);
      setConversations((rows) => rows.filter((row) => row.id !== id));
      if (currentConversationId === id) {
        newChat();
      }
    } catch {
      setError(t("errorDeleteConversation", language));
    }
  }

  function openFeedback(messageId: string) {
    setFeedbackStage({ messageId, helpful: "" });
    setObservation("");
  }

  function submitFollowUp(messageId: string, helpful: string) {
    setFeedbackStage({ messageId, helpful });
  }

  async function finalizeFollowUp() {
    if (!feedbackStage || !currentConversationId || !feedbackStage.helpful) {
      return;
    }
    setSubmittingFeedback(true);
    setError(null);
    try {
      await recordFollowUp({
        messageId: feedbackStage.messageId,
        farmerObservation: observation.trim(),
        helpful: feedbackStage.helpful,
      });
      setMessages((rows) => rows.map((row) =>
        row.id === feedbackStage.messageId ? { ...row, feedbackSubmitted: true } : row
      ));
      setFeedbackStage(null);
      setObservation("");
    } catch (err: unknown) {
      setError(safeErrorMessage(err, t("errorFeedbackFailed", language)));
    } finally {
      setSubmittingFeedback(false);
    }
  }

  const sidebar = !guest && (
    <ChatHistory
      name={name}
      language={language}
      conversations={conversations}
      currentId={currentConversationId}
      busy={!hydrated || sending}
      onNew={newChat}
      onSelect={selectConversation}
      onDelete={handleDeleteConversation}
      failed={historyFailed}
      onMore={olderFrom ? () => loadHistory(olderFrom) : null}
      onRetry={() => loadHistory()}
      onSignOut={async () => {
        signingOut.current = true;
        try {
          // Loaded when needed, because a guest never needs it.
          await (await import("@/lib/auth-client")).authClient.signOut();
        } catch {
          signingOut.current = false;
          setError(t("errorConnection", language));
          return;
        }
        router.push("/login");
        router.refresh();
      }}
    />
  );

  const historyDrawer = !guest && (
    <Sheet open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen}>
      <SheetTrigger render={
        <Button disabled={!hydrated} className="h-11 gap-2 rounded-[10px] px-3 font-semibold md:hidden" aria-label={t("yourConversations", language)} />
      }>
        <MessagesSquare className="size-4" />
        <span className="max-w-20 truncate max-[360px]:sr-only">{t("chats", language)}</span>
      </SheetTrigger>
      <SheetContent side="left" className="data-[side=left]:w-[min(90vw,20rem)] bg-card [--radius:0.75rem] p-0 [&_[data-slot=sheet-close]]:top-4 [&_[data-slot=sheet-close]]:size-10">
        <SheetTitle className="sr-only">{t("yourConversations", language)}</SheetTitle>
        {sidebar}
      </SheetContent>
    </Sheet>
  );

  const transcript = (
    <div className="space-y-6" aria-live="polite">
      {messages.map((message, index) => (
        <article
          key={message.id}
          ref={index === messages.length - 1 ? latestMessage : undefined}
          className={cn(
            "flex scroll-mt-4",
            message.role === "user" ? "justify-end" : "justify-start"
          )}
        >
          <div
            className={cn(
              "max-w-[85%] wrap-anywhere rounded-2xl px-4 py-3 text-sm leading-6",
              message.role === "user"
                ? "rounded-tr-sm bg-primary text-primary-foreground"
                : "w-full max-w-full rounded-3xl border border-black/5 bg-card p-5 text-card-foreground shadow-sm sm:p-7 dark:border-white/10"
            )}
          >
            {message.images.length > 0 && (
              <div className="mb-3 flex gap-2">
                {message.images.map((img) => (
                  <Image
                    key={img.id}
                    src={`/api/photos/${img.id}`}
                    unoptimized
                    alt={t("cropPhoto", language)}
                    width={128}
                    height={96}
                    className="h-24 w-32 rounded-lg object-cover"
                  />
                ))}
              </div>
            )}
            {/* Assistant messages with structured assessments render the
                cards below; the stored markdown summary would duplicate
                the same advice verbatim. */}
            {message.withdrawn ? (
              <>
                <p role="alert" className="font-medium text-destructive">
                  {safetyText(language).withheld}
                </p>
                {message.correction && (
                  <section className="mt-4 rounded-2xl border border-primary/25 bg-primary/5 p-4">
                    <h3 className="font-heading font-semibold">{t("correctionTitle", language)}</h3>
                    <p className="mt-1 whitespace-pre-wrap">{message.correction}</p>
                  </section>
                )}
                {message.noticeId != null && (
                  <WithdrawalReceipt key={message.noticeId} messageId={message.id} reviewId={message.noticeId}
                    read={message.noticeRead === true} language={language} />
                )}
              </>
            ) : !message.assessment && message.content}
            {message.role === "user" && message.jobStatus && message.jobStatus !== "succeeded" && (
              <div role="status" className="mt-2 border-t border-current/25 pt-2">
                <p>{t(message.jobStatus === "queued" ? (message.retry?.nextTryAt ? "queuedUntil" : "queuedWaiting") :
                  message.jobStatus === "cooldown" ? "retryLater" :
                  message.jobStatus === "running" ? "analyzing" :
                  message.jobStatus === "uploading" ? "uploading" :
                  message.jobStatus === "photo" ? "photoMissing" :
                  message.jobStatus === "policy" ? "policyNeeded" :
                  message.jobStatus === "limited" ? "limitReached" : guest ? "guestFailed" :
                  message.retry?.canTryNow === false && !paused ? "noMoreTries" : "errorAssessmentFailed", language)
                  .replace("{time}", message.retry?.nextTryAt ? lagosTime(message.retry.nextTryAt, t("tomorrow", language)) : "")}</p>
                {message.jobStatus === "photo" && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {[...(message.content.trim() ? [true] : []), false].map((keep) => (
                      <Button key={String(keep)} size="sm" variant="secondary" className="min-h-11" disabled={!hydrated || sending}
                        onClick={() => resolvePhoto(message, keep)}>{t(keep ? "sendWithoutPhoto" : "startAgain", language)}</Button>
                    ))}
                  </div>
                )}
                {!["photo", "uploading"].includes(message.jobStatus) && (guest ? message.jobStatus === "queued" && message.retry?.canTryNow : message.jobStatus !== "running" && message.retry?.canTryNow !== false) && (
                  <Button size="sm" variant="secondary" className="mt-2"
                    onClick={() => guest ? retryAsGuest() : currentConversationId && assessMessage(currentConversationId, message.id)}
                    disabled={!hydrated || sending}>
                    <RefreshCw className="size-3.5" />{t("retry", language)}
                  </Button>
                )}
              </div>
            )}
            {message.role === "assistant" && message.assessment && (
              <div>
                {message.assessment.imageIssues &&
                  message.assessment.imageIssues.failed > 0 && (
                    <div
                      role="status"
                      className="mb-2 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
                    >
                      {t("imageNotExamined", language)}
                    </div>
                  )}
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b pb-4">
                  <span className="inline-flex items-center gap-2 font-heading text-lg font-semibold">
                    <Image src="/brand/icon-192.png" alt="" width={28} height={28} className="rounded-lg" />
                    Vunata
                  </span>
                  <span className={cn("rounded-lg px-2 py-1 text-xs font-semibold",
                    message.assessment.uncertainty.level === "low" ? "bg-muted text-foreground" : "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100"
                  )}>
                    {t("uncertainty", language)} · {t(message.assessment.uncertainty.level, language)}
                  </span>
                </div>
                {message.assessment.urgent && (
                  <section aria-labelledby={`urgent-${message.id}`} className="mb-5 rounded-xl border-2 border-destructive bg-destructive/5 p-4">
                    <h3 id={`urgent-${message.id}`} className="flex items-center gap-2 font-heading text-lg leading-snug font-semibold text-destructive">
                      <AlertTriangle aria-hidden className="size-5 shrink-0" />{t("urgentHelp", language)}
                    </h3>
                    <p className="mt-1 text-base leading-7 font-medium wrap-anywhere">{message.assessment.whenToSeekHelp}</p>
                  </section>
                )}
                <div className="space-y-5">
                  {message.assessment.observedSigns.length > 0 && (
                    <AssessmentRow
                      icon={<Eye className="size-3.5" />}
                      title={t("observedSigns", language)}
                    >
                      <ul className="space-y-1">
                        {message.assessment.observedSigns.map(
                          (sign) => (
                            <li key={sign} className="flex gap-2">
                              <Leaf className="mt-0.5 size-3 shrink-0 text-primary/70" />
                              <span>{sign}</span>
                            </li>
                          )
                        )}
                      </ul>
                    </AssessmentRow>
                  )}
                  {message.assessment.possibleCauses.length > 0 && (
                    <AssessmentRow
                      icon={<Info className="size-3.5" />}
                      title={t("possibleCauses", language)}
                    >
                      <ul className="space-y-1">
                        {message.assessment.possibleCauses.map(
                          (cause) => (
                            <li key={cause}>{cause}</li>
                          )
                        )}
                      </ul>
                    </AssessmentRow>
                  )}
                  {message.assessment.immediateActions.length > 0 && (
                    <AssessmentRow
                      icon={<ListChecks className="size-3.5" />}
                      title={t("suggestedActions", language)}
                    >
                      <ol className="space-y-1">
                        {message.assessment.immediateActions.map(
                          (action, index) => (
                            <li key={action} className="flex gap-2">
                              <span className="shrink-0 whitespace-nowrap font-semibold text-primary">
                                {index + 1}.
                              </span>
                              <span>{action}</span>
                            </li>
                          )
                        )}
                      </ol>
                    </AssessmentRow>
                  )}
                  {message.assessment.followUpQuestions.length > 0 && (
                    <AssessmentRow
                      icon={<Search className="size-3.5" />}
                      title={t("thingsToCheck", language)}
                    >
                      <ul className="space-y-1">
                        {message.assessment.followUpQuestions.map(
                          (question) => (
                            <li key={question}>{question}</li>
                          )
                        )}
                      </ul>
                    </AssessmentRow>
                  )}
                </div>
                {message.assessment.whenToSeekHelp && !message.assessment.urgent && (
                  <div className="mt-3">
                    <AssessmentRow
                      icon={<AlertTriangle className="size-3.5" />}
                      title={t("whenToSeekHelp", language)}
                      tone="warn"
                    >
                      <p>{message.assessment.whenToSeekHelp}</p>
                    </AssessmentRow>
                  </div>
                )}
                {message.assessment.uncertainty.reason && (
                  <div className="mt-2">
                    <AssessmentRow
                      icon={<Info className="size-3.5" />}
                      title={t("uncertainty", language)}
                      tone={message.assessment.uncertainty.level === "low" ? "default" : "warn"}
                    >
                      <p>{message.assessment.uncertainty.reason}</p>
                    </AssessmentRow>
                  </div>
                )}
                <div className="mt-5 space-y-2 border-t pt-4 text-sm leading-6 text-muted-foreground">
                  {message.assessment.basis && (
                    <p className="font-medium text-foreground">{t(BASIS_LABEL[message.assessment.basis], language)}</p>
                  )}
                  <p>{t("limitationsNotice", language)}</p>
                </div>
                {!guest && !message.feedbackSubmitted &&
                  (feedbackStage?.messageId === message.id ? (
                    <div className="mt-3 pt-3 border-t border-border/50">
                      <p className="text-xs font-semibold text-primary mb-2">
                        {t("feedbackQuestion", language)}
                      </p>
                      <div className="mb-3 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant={
                            feedbackStage.helpful === "yes"
                              ? "default"
                              : "outline"
                          }
                          onClick={() => submitFollowUp(message.id, "yes")}
                        >
                          {t("outcomeHelped", language)}
                        </Button>
                        <Button
                          size="sm"
                          variant={
                            feedbackStage.helpful === "no"
                              ? "default"
                              : "outline"
                          }
                          onClick={() => submitFollowUp(message.id, "no")}
                        >
                          {t("outcomeNotHelped", language)}
                        </Button>
                        <Button
                          size="sm"
                          variant={
                            feedbackStage.helpful === "unsure"
                              ? "default"
                              : "outline"
                          }
                          onClick={() => submitFollowUp(message.id, "unsure")}
                        >
                          {t("outcomeUnsure", language)}
                        </Button>
                      </div>
                      <Label htmlFor={`follow-up-observation-${message.id}`}>
                        {t("observationLabel", language)}
                      </Label>
                      <Textarea
                        id={`follow-up-observation-${message.id}`}
                        value={observation}
                        onChange={(e) => setObservation(e.target.value)}
                        placeholder={t("observationPlaceholder", language)}
                        className="mt-2 h-24"
                        disabled={submittingFeedback}
                      />
                      <Button
                        onClick={finalizeFollowUp}
                        disabled={
                          submittingFeedback ||
                          !feedbackStage.helpful
                        }
                        className="mt-2 w-full"
                      >
                        {submittingFeedback
                          ? t("submitting", language)
                          : t("submitFeedback", language)}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="mt-3 h-auto min-h-10 whitespace-normal rounded-xl bg-muted px-3 font-semibold text-primary"
                      disabled={!hydrated}
                      onClick={() => openFeedback(message.id)}
                    >
                      {t("feedbackTitle", language)}
                    </Button>
                  ))}
                {message.feedbackSubmitted && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t("thankYouFeedback", language)}
                  </p>
                )}
              </div>
            )}
            {!guest && message.assessment && message.cropCheck && (
              <CropCheckForm messageId={message.id} done={message.cropCheck === "done"} language={language} />
            )}
            {message.role === "assistant" && !message.assessment && !message.withdrawn && (
              <p className="mt-2 text-xs text-muted-foreground">
                {t("cropAssessment", language)} · {message.language}
              </p>
            )}
            {message.role === "assistant" && message.reported != null && (
              <ReportAnswer messageId={message.id} reported={message.reported} withdrawn={message.withdrawn === true}
                permission={message.permission ?? null} language={language} />
            )}
          </div>
        </article>
      ))}
    </div>
  );

  const starting = !gated && !messages.length;
  const activeChat = !guest && !starting;
  const title = activeConversation?.title;
  // Generated titles may be shortened. Use the original question
  // when available so the heading can truncate naturally at the screen edge.
  const heading = title && messages[0]?.content.startsWith(title.replace(/…$/, ""))
    ? messages[0].content.split("\n")[0] : title || t("conversationTitle", language);
  const composer = needsPolicy ? (
    <AcceptPolicy language={language} onAccepted={() => setNeedsPolicy(false)} />
  ) : (
    <div className={cn(
      "border bg-card p-3 shadow-[0_12px_40px_-14px_rgba(18,65,37,0.2)] focus-within:border-primary/70 focus-within:ring-2 focus-within:ring-primary/10",
      starting ? "rounded-3xl border-primary/20 sm:p-4" : "rounded-2xl",
      followUp && "flex items-center gap-2 p-2",
      activeChat && "rounded-3xl border-primary/25 p-2 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-2"
    )}>
      {progress && <p role="status" className="col-span-full mb-2 flex items-center gap-2 text-sm">
        <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" />{t(progress, language)}
      </p>}
      {paused && (
        <p role="status" className="col-span-full mb-2 w-full rounded-xl bg-amber-500/10 p-3 text-sm leading-6">
          {t("answersPaused", language)}
        </p>
      )}
      {uploadingFile && (
        <div className="col-span-full mb-2 flex items-center gap-2 rounded-lg bg-muted p-2 text-xs">
          {uploadPreview && <Image src={uploadPreview} alt={t("cropPhoto", language)}
            unoptimized width={48} height={48} className="size-12 rounded object-cover" />}
          <span className="min-w-0 flex-1 truncate">{uploadingFile.name}</span>
          <button disabled={sending} aria-label={t("removePhoto", language)} onClick={removeUpload}>
            <X className="size-4" />
          </button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="col-span-full mb-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
        >
          <p>{error}</p>
        </div>
      )}
      {cropChoice.length > 0 && (
        <div
          ref={cropQuestion}
          tabIndex={-1}
          role="group"
          aria-labelledby="crop-question"
          className="col-span-full mb-2 rounded-xl bg-muted p-3 outline-none"
        >
          <p id="crop-question" className="mb-2 text-sm font-semibold">{t("plantQuestion", language)}</p>
          <div className="flex flex-wrap gap-2">
            {[...cropChoice, plant].map((crop) => (
              <Button key={crop} variant="outline" className="min-h-11 rounded-xl bg-card"
                onClick={() => confirmCrop(crop)}>
                <CropIcon crop={crop} className="size-5" />
                {crop === UNSPECIFIED_CROP ? t("plantOther", language)
                  : cropLabelKey(crop) ? t(cropLabelKey(crop)!, language) : crop}
              </Button>
            ))}
          </div>
        </div>
      )}
      <Textarea
        aria-label={t("messageLabel", language)}
        maxLength={10000}
        value={hydrated ? draft : ""}
        onChange={(event) => {
          setDraft(event.target.value);
          setCropChoice([]);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            sendMessage();
          }
        }}
        placeholder={t(!starting ? "followUpPlaceholder" : "placeholderMessage", language)}
        className={cn(
          "min-h-12 max-h-32 resize-none border-0 bg-transparent px-1.5 text-foreground shadow-none focus-visible:ring-0 dark:bg-transparent",
          starting && "md:min-h-18 md:text-base",
          followUp && "min-h-10 md:text-base",
          activeChat && "min-h-10 px-3 md:text-base"
        )}
        disabled={!hydrated || sending}
      />
      {asking && (
        // Always here, so a screen reader announces the question when it appears.
        <div aria-live="polite">
          {intake && draft.trim() && !cropChoice.length && (
            <div role="group" aria-labelledby="intake-question" className="mb-2 rounded-xl bg-muted p-3">
              <p id="intake-question" className="text-sm leading-5 font-semibold">
                {t(INTAKE[intake.kind].question, language)} <span className="font-normal text-muted-foreground">{t("optional", language)}</span>
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {[...INTAKE[intake.kind].answers, INTAKE[intake.kind].unsure].map((key) => (
                  <button key={key} type="button" disabled={sending} aria-pressed={intake.answer === key}
                    onClick={() => setIntake({ ...intake, answer: intake.answer === key ? null : key })}
                    className="min-h-11 rounded-xl border bg-card px-3 py-2 text-left text-sm leading-5 font-medium hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">
                    {t(key === INTAKE[intake.kind].unsure ? "notSure" : key, language)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        {!followUp && (
          <div className="flex items-center gap-1">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleFileSelect}
              disabled={!hydrated || sending || !!uploadingFile}
            />
            <Button
              variant="ghost"
              size="icon"
              className={starting ? "h-11 w-auto gap-2 rounded-xl bg-muted px-3 text-primary" : "size-11 rounded-full bg-muted text-primary"}
              aria-label={t("attachPhoto", language)}
              title={t("attachPhoto", language)}
              onClick={() => fileRef.current?.click()}
              disabled={!hydrated || sending || !!uploadingFile}
            >
              <Camera className="size-4" />
              {starting && <>
                <span className="sm:hidden">{t("photoLabel", language)}</span>
                <span className="hidden sm:inline">{t("attachPhoto", language)}</span>
              </>}
            </Button>
            <select
              aria-label={t("conversationLanguage", language)}
              value={language}
              onChange={async (event) => {
                const next = event.target.value as Language;
                if (guest) {
                  setLanguage(next);
                  setPreferredLanguage(next);
                  return;
                }
                const { authClient } = await import("@/lib/auth-client");
                const result = await authClient.updateUser({
                  preferredLanguage: next,
                });
                if (!result.error) {
                  setLanguage(next);
                  setPreferredLanguage(next);
                }
              }}
              className={cn(
                "min-h-11 rounded-lg bg-card px-1.5 py-2 text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:pointer-events-none",
                sending && "disabled:opacity-50 disabled:pointer-events-none"
              )}
              disabled={!hydrated || sending}
            >
              {languages.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}
        <Button
          size="icon"
          aria-label={t("sendMessage", language)}
          disabled={!hydrated || (!draft.trim() && !uploadingFile) || sending}
          onClick={() => sendMessage()}
          className="size-11 rounded-full"
        >
          <ArrowUp className="size-5" />
        </Button>
      </div>
    </div>
  );

  return (
    <CompactLayout chat showSaved={Boolean(guest)} navigationAction={historyDrawer}>
      <div className={cn("relative isolate flex min-w-0 flex-1", starting ? "field-sky" : "bg-sidebar dark:bg-background")}>
        {starting && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 overflow-hidden">
            <Farmland behindChat />
          </div>
        )}
        <div className={cn("flex min-w-0 flex-1", !guest && "mx-auto max-w-7xl md:gap-4 md:px-6 lg:gap-8 lg:px-8")}>
          {!guest && (
            <aside className="my-6 hidden w-60 shrink-0 flex-col rounded-3xl border border-black/5 bg-card shadow-[0_14px_42px_rgba(12,54,32,0.07)] md:flex lg:w-[272px] dark:border-white/10">
              {sidebar}
            </aside>
          )}

          <div className="flex min-w-0 flex-1 flex-col">
            {activeChat && (
              <div className="mx-auto flex min-h-14 w-full max-w-3xl shrink-0 items-center gap-3 border-b px-4 sm:min-h-18 sm:px-6">
                <Sprout aria-hidden className="size-5 shrink-0 text-primary" />
                <h1 className="min-w-0 flex-1 line-clamp-2 py-1 text-base leading-tight font-semibold tracking-tight wrap-anywhere sm:text-xl [@media(max-height:575px)]:line-clamp-1" title={heading}>
                  {heading}
                </h1>
                <CropPicker language={language} plant={plant} disabled={!hydrated || sending}
                  setPlant={(crop) => { setPlant(crop); setCropChoice([]); }} />
                <Button onClick={newChat} disabled={!hydrated || sending} size="icon" variant="outline"
                  className="size-11 rounded-xl bg-card text-primary md:hidden" aria-label={t("newChat", language)}>
                  <Plus className="size-5" />
                </Button>
              </div>
            )}

            {reminder && !reminderDismissed && (
              <div className="max-h-[25dvh] shrink-0 overflow-y-auto border-b bg-card px-4 py-3 md:px-7">
                <div className="mx-auto flex w-full max-w-3xl flex-wrap items-start gap-3">
                  <Bell className="mt-0.5 size-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {t("reminderTitle", language)}
                    </p>
                    <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                      {t("reminderBody", language)}
                    </p>
                  </div>
                  <div className="ml-auto flex flex-wrap items-center gap-1">
                    <Button
                      size="sm"
                      disabled={!hydrated}
                      onClick={() => openCheck(reminder)}
                    >
                      {t("reminderAction", language)}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setReminderDismissed(true)}
                    >
                      {t("reminderDismiss", language)}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            <main
              id="main"
              className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
            >
              {starting ? (
                <div className={cn(
                  "mx-auto my-auto w-full max-w-3xl shrink-0 px-4 py-3 sm:px-6 [@media(max-height:575px)]:py-1",
                  "[@media(min-height:640px)]:pb-[clamp(3rem,11dvh,7rem)]"
                )}>
                  <header className="mb-[clamp(1rem,3.5dvh,2rem)] [@media(max-height:575px)]:mb-3 text-center">
                    <div aria-hidden className="mx-auto mb-4 hidden items-end justify-center -space-x-1 [@media(min-height:760px)]:flex">
                      <CropIcon crop="tomato" className="size-10 -rotate-12" />
                      <CropIcon crop="maize" className="size-14 -rotate-12" />
                      <CropIcon crop="pepper" className="size-10 rotate-12" />
                    </div>
                    <h1 className={cn(
                      "font-semibold tracking-[-0.04em] text-balance [@media(max-height:575px)]:text-2xl",
                      "text-[clamp(1.875rem,3.5vw,3rem)] text-[#103b29] dark:text-white",
                      "leading-[1.12]"
                    )}>
                      {t("whatIsHappening", language)}
                    </h1>
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 text-sm text-[#375445] sm:text-base dark:text-[#d4e9dc]">
                      {/* The message box says the same. Very short screens need the room. */}
                      <p className="[@media(max-height:575px)]:hidden">{t("describeSigns", language)}</p>
                      {guest && guestRetentionDays !== undefined && (
                        <Popover.Root>
                          <Popover.Trigger className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-primary underline underline-offset-4">
                            <Info className="size-4" aria-hidden />{t("privacy", language)}
                          </Popover.Trigger>
                          <Popover.Portal>
                            <Popover.Positioner collisionPadding={12} sideOffset={6} className="z-50">
                              <Popover.Popup className="max-h-(--available-height) w-96 max-w-[calc(100vw-1.5rem)] space-y-3 overflow-y-auto rounded-2xl border bg-popover p-5 text-sm leading-relaxed text-popover-foreground shadow-xl">
                                <Popover.Title className="text-lg font-semibold">{t("privacyGuest", language)}</Popover.Title>
                                <p>{t("guestPrivacy", language).replace("{chat}", String(guestRetentionDays))}</p>
                                <Link href="/privacy" target="_blank" rel="noopener" className="font-semibold text-primary underline">{t("privacy", language)}</Link>
                              </Popover.Popup>
                            </Popover.Positioner>
                          </Popover.Portal>
                        </Popover.Root>
                      )}
                    </div>
                  </header>
                  {composer}
                  {guest && <p className="mt-2 px-2 text-center text-xs leading-5 text-[#375445] dark:text-[#d4e9dc]">{t("guestLimit", language)}</p>}
                  <ChatStarters
                    language={language}
                    plant={plant}
                    setPlant={setPlant}
                    addSymptom={addSymptom}
                    disabled={!hydrated || sending || needsPolicy}
                  />
                </div>
              ) : gated ? (
                <header className="m-auto max-w-md px-4 py-5 text-center">
                  <PlantIllustration className="mx-auto mb-6 hidden h-24 w-36 [@media(min-height:680px)]:block" />
                  <h1 className="text-2xl font-semibold tracking-tight text-balance [@media(min-height:680px)]:text-3xl">
                    {t(guest === "unavailable" ? "appName" : "guestInvitation", language)}
                  </h1>
                  <p className="mt-3 text-pretty text-muted-foreground">
                    {t(refused ? ({ used: "guestUsed", network: "guestNetworkFull", full: "guestDayFull" })[refused] : "guestUnavailable", language)}
                  </p>
                  {guest !== "unavailable" && (
                    <Link href="/contact?topic=privacy" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-4">
                      {t("askToDelete", language)}
                    </Link>
                  )}
                </header>
              ) : (
                <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6">
                  {followUp && (
                    <h1 className="mb-5 text-2xl font-semibold tracking-tight sm:text-3xl">
                      {t("guestQuestionTitle", language)}
                    </h1>
                  )}
                  {transcript}
                  {followUp && (
                    <section aria-labelledby="continue-chat" className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#e9f3e4] p-4 sm:p-5 dark:bg-[#123526]">
                      <div className="min-w-0 flex-1 basis-56">
                        <h2 id="continue-chat" className="text-lg leading-snug font-semibold tracking-tight text-balance">
                          {t("guestInvitation", language)}
                        </h2>
                        {guestClosesAt && <p className="mt-1 text-sm leading-6">
                          {t("guestOpenUntil", language).replace("{time}", lagosTime(guestClosesAt, t("tomorrow", language)))}
                        </p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold">
                        <Link href="/login?from=chat" onClick={saveFollowUp} className="inline-flex min-h-11 items-center rounded-[10px] bg-primary px-4 text-primary-foreground hover:bg-primary/90">
                          {t("signIn", language)}
                        </Link>
                        <Link href="/signup?from=chat" onClick={saveFollowUp} className="inline-flex min-h-11 items-center text-primary hover:underline">
                          {t("createAccountLink", language)}
                        </Link>
                      </div>
                    </section>
                  )}
                  {followUp && initialConversation && (
                    <details className="mt-3 rounded-2xl border bg-card px-4 py-1 text-sm leading-6 sm:px-5">
                      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">{t("sharedPhone", language)}</summary>
                      <div className="grid gap-4 pt-1 pb-3 sm:grid-cols-2">
                        {[false, true].map((forGood) => (
                          <div key={String(forGood)}>
                            <p>{t(forGood ? "deleteHereInfo" : "closeHereInfo", language)}</p>
                            <Button variant={forGood ? "destructive" : "outline"} className="mt-2 min-h-11" disabled={!hydrated || sending}
                              onClick={() => leaveGuest(forGood)}>{t(forGood ? "deleteConversation" : "closeHere", language)}</Button>
                          </div>
                        ))}
                        <p className="text-muted-foreground sm:col-span-2">{t("chatNumber", language).replace("{id}", chatReference(initialConversation.id))}</p>
                      </div>
                    </details>
                  )}
                </div>
              )}
            </main>

            {guest === "unavailable" ? (
              <Button className="mx-auto mb-6" onClick={() => router.refresh()}>
                <RefreshCw className="size-4" /> {t("tryAgain", language)}
              </Button>
            ) : gated ? (
              <div className="shrink-0 border-t bg-sidebar px-4 py-4 text-center sm:py-6">
                <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm font-semibold">
                  <Link href="/signup" className="rounded-xl bg-primary px-5 py-3 text-primary-foreground hover:bg-primary/90">{t("createAccount", language)}</Link>
                  <Link href="/login" className="py-3 text-primary hover:underline">{t("signIn", language)}</Link>
                </div>
              </div>
            ) : (
              !starting && (
                <div className={cn("mx-auto max-h-[55dvh] w-full max-w-3xl shrink-0 overflow-y-auto px-4 py-3 sm:px-6", guest && "border-t")}>
                  {composer}
                </div>
              )
            )}
          </div>
        </div>
      </div>
    </CompactLayout>
  );
}
