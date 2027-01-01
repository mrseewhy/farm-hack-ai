"use client";

import { Popover } from "@base-ui/react/popover";
import { useEffect, useRef, useState, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  Bell,
  Camera,
  Info,
  MessagesSquare,
  Plus,
  RefreshCw,
  Sprout,
  X,
} from "lucide-react";
import { Farmland } from "@/components/marketing/farmland";
import { ChatHistory } from "./chat-history";
import { ChatTranscript } from "./chat-transcript";
import type { Conversation, Message } from "./chat-types";
import { GuestContinue } from "./guest-continue";
import { CropQuestion, IntakeQuestion, useIntake } from "./intake-question";
import { CropIcon } from "./crop-icon";
import { ChatStarters, CropPicker } from "./chat-starters";
import { CompactLayout } from "@/components/marketing/compact-layout";
import { PlantIllustration } from "@/components/app/plant-illustration";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { languages, type Language, setPreferredLanguage, usePreferredLanguage } from "@/lib/preferences";
import { useDocumentLanguage } from "@/lib/preferences";
import { cropsToConfirm, UNSPECIFIED_CROP } from "@/lib/crops";
import { t } from "@/lib/i18n";
import { AcceptPolicy } from "@/components/app/accept-policy";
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
} from "@/lib/data/actions";
import { askGuest, closeGuest, deleteGuest, guestStartAgain, guestWithoutPhoto, noteRefusal, prepareGuest, retryGuest } from "@/lib/data/actions/guest";
import { readQuietly } from "@/lib/background";
import { noteAnswerSeen } from "@/lib/data/actions/timing";
import { startSendTime, takeSendTime } from "@/lib/send-time";
import type { HistoryPage } from "@/lib/data/chat-history";
import { cn } from "@/lib/utils";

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

  const asking = !gated && !messages.length && !followUp;
  const { intake, answerIntake, clearIntake } = useIntake(asking, draft);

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
    clearIntake();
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
      clearIntake();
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
        <CropQuestion boxRef={cropQuestion} crops={[...cropChoice, plant]} onChoose={confirmCrop} language={language} />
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
        <IntakeQuestion intake={draft.trim() && !cropChoice.length ? intake : null} onAnswer={answerIntake} disabled={sending} language={language} />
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
                  <ChatTranscript messages={messages} latest={latestMessage} language={language} guest={Boolean(guest)} paused={paused}
                    disabled={!hydrated || sending} onPhoto={resolvePhoto}
                    onRetry={(message) => guest ? retryAsGuest() : currentConversationId && assessMessage(currentConversationId, message.id)}
                    onFeedback={(id) => setMessages((rows) => rows.map((row) => row.id === id ? { ...row, feedbackSubmitted: true } : row))} />
                  {followUp && initialConversation && (
                    <GuestContinue chat={initialConversation.id} closesAt={guestClosesAt} language={language}
                      disabled={!hydrated || sending} onLeave={leaveGuest} onSignIn={saveFollowUp} />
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
