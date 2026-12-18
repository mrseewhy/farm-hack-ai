"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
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
  Settings,
  Sprout,
  X,
} from "lucide-react";
import { ChatStarters } from "./chat-starters";
import { CompactLayout } from "@/components/marketing/compact-layout";
import { PlantIllustration } from "@/components/app/plant-illustration";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { languages, type Language, setPreferredLanguage } from "@/lib/preferences";
import { safetyText } from "@/lib/safety";
import { useDocumentLanguage } from "@/lib/preferences";
import { t } from "@/lib/i18n";
import { helpfulToOutcome } from "@/lib/follow-up";
import { useHydrated } from "@/lib/use-hydrated";
import { prepareCropUpload } from "@/lib/prepare-upload";
import { safeErrorMessage } from "@/lib/errors";
import {
  getConversations,
  getConversation,
  createMessage,
  deleteMessage,
  uploadCropImage,
  deleteConversation,
  runAssessment,
  recordFollowUp,
  getFollowUpReminders,
} from "@/lib/data/actions";
import { askGuest } from "@/lib/data/actions/guest";
import { cn } from "@/lib/utils";

export type Message = {
  id: number;
  conversationId: number;
  role: "user" | "assistant";
  content: string;
  language: string;
  status: "pending" | "sent" | "failed";
  createdAt: Date;
  images: Array<{
    id: number;
    cloudinaryPublicId: string;
    secureUrl: string;
  }>;
  withdrawn?: boolean;
  feedbackSubmitted?: boolean;
  jobStatus?: string | null;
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
  };
};

type Conversation = {
  id: number;
  userId: string;
  title: string;
  crop: string;
  createdAt: Date;
  updatedAt: Date;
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
    <div className="flex gap-2.5">
      <span
        className={cn(
          "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
          tone === "warn"
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
            : "bg-primary/10 text-primary"
        )}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground in-[.guest-assessment]:text-xs in-[.guest-assessment]:text-primary">
          {title}
        </p>
        <div className="mt-1 space-y-1 text-xs leading-5 text-foreground/85 in-[.guest-assessment]:text-sm in-[.guest-assessment]:leading-6">
          {children}
        </div>
      </div>
    </div>
  );
}

type Reminder = {
  conversationId: number;
  messageId: number;
  title: string;
};

export function ChatScreen({
  guest,
  initialLanguage,
  conversationId,
  initialConversation,
}: {
  guest?: "ready" | "answered" | "used" | "unavailable";
  initialLanguage: Language | null | undefined;
  conversationId?: number;
  initialConversation?: Conversation & {
    messages: Message[];
  };
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [guestBlocked, setGuestBlocked] = useState(false);
  const gated = guestBlocked || guest === "used" || guest === "unavailable";
  const [language, setLanguage] = useState<Language>(initialLanguage ?? "English");
  const [savedMessages, setMessages] = useState<Message[]>(initialConversation?.messages ?? []);
  // Guest replies are server-rendered again on refresh, including safety withdrawals.
  const messages = guest ? initialConversation?.messages ?? [] : savedMessages;
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [currentConversationId, setCurrentConversationId] = useState<number | null>(conversationId ?? null);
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
    messageId: number;
    helpful: string;
  } | null>(null);
  const [observation, setObservation] = useState("");
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  useDocumentLanguage(language);
  const [progress, setProgress] = useState("");
  const waiting = messages.some(m => m.jobStatus === "queued" || m.jobStatus === "running");
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(initialConversation ?? null);
  const [plant, setPlant] = useState<string>(initialConversation?.crop ?? "plant");
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const [reminderDismissed, setReminderDismissed] = useState(false);

  useEffect(() => {
    if (guest) return;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    endRef.current?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [guest, messages.length]);

  // Rehydrate on return and while waiting. Never overwrite a send in progress.
  useEffect(() => {
    if (!currentConversationId || sending) return;
    let cancelled = false;
    let busy = false;
    async function sync() {
      if (busy || document.hidden || !currentConversationId) return;
      busy = true;
      try {
        const saved = await getConversation(currentConversationId);
        if (!cancelled && saved) setMessages(saved.messages as Message[]);
      } catch {
        // An offline tab can retry on focus.
      } finally {
        busy = false;
      }
    }
    const timer = window.setInterval(sync, waiting ? 15000 : 60000);
    window.addEventListener("focus", sync);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
    };
  }, [currentConversationId, sending, waiting]);

  useEffect(() => {
    if (uploadPreview) {
      return () => URL.revokeObjectURL(uploadPreview);
    }
  }, [uploadPreview]);

  // Load conversation list on mount
  useEffect(() => {
    if (!guest) loadConversations();
  }, [guest]);

  useEffect(() => {
    if (guest !== "answered" || !messages.length) return;
    const sync = () => {
      if (!document.hidden) router.refresh();
    };
    const timer = window.setInterval(sync, waiting ? 30000 : 60000);
    window.addEventListener("focus", sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
    };
  }, [guest, messages.length, waiting, router]);

  // Ask the server whether any assessment is old enough to follow up on.
  // Reminders are guidance, not critical path, so a failure is only logged.
  useEffect(() => {
    if (guest) return;
    let cancelled = false;
    (async () => {
      try {
        const next = await getFollowUpReminders();
        if (!cancelled && next && next.messageId != null) {
          setReminder({
            conversationId: next.conversationId,
            messageId: next.messageId,
            title: next.conversationTitle,
          });
        }
      } catch (err) {
        console.error("Failed to load follow-up reminders:", err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [guest]);

  async function loadConversations() {
    try {
      const list = await getConversations({ limit: 50 });
      setConversations(list);
    } catch (err) {
      console.error("Failed to load conversations:", err);
    }
  }

  async function newChat() {
    setMobileDrawerOpen(false);
    setPlant("plant");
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

  function selectConversation(id: number) {
    if (sending) return;
    setMobileDrawerOpen(false);
    // The saved-chat route loads the messages. Rendering a second copy here
    // would discard feedback or a draft started before navigation finished.
    if (currentConversationId !== id) router.push(`/chat/${id}`);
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

  async function sendMessage() {
    if (gated || sending || (!draft.trim() && !uploadingFile)) return;
    if (guest === "answered") {
      saveFollowUp();
      router.push("/login?from=chat");
      return;
    }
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
        form.set("content", draft.trim());
        form.set("crop", plant);
        form.set("language", language);
        if (photo) form.set("file", photo);
        setProgress("analyzing");
        const result = await askGuest(form);
        if (result === "used") {
          setGuestBlocked(true);
          setDraft("");
          removeUpload();
          router.refresh();
        } else {
          setError(t(result === "photo" ? "photoPrepareFailed" : "errorSendFailed", language));
        }
        return;
      }

      const result = await createMessage({
        conversationId: currentConversationId,
        crop: plant,
        role: "user",
        content: draft.trim(),
        language,
      });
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
        await loadConversations();
      }

      // Upload image if present. The upload and its binding to the message
      // happen server-side; the caller never supplies Cloudinary IDs directly.
      let imageUrl: string | null = null;
      if (photo) {
        setProgress("uploading");
        const formData = new FormData();
        formData.append("file", photo);
        formData.append("conversationId", String(convId));

        const uploadResult = await uploadCropImage(formData, userMessage.id)
          .catch(() => ({error: t("errorSendFailed", language)}));
        if ("error" in uploadResult) {
          // Roll back the message saved before the upload so a retry does not
          // leave a duplicate text-only message behind. Keep the draft and photo
          // so the user can retry the attachment.
          try {
            const rollback = await deleteMessage({
              messageId: userMessage.id,
              conversationId: convId,
            });
            if (rollback.removedConversation) {
              setCurrentConversationId(null);
              setActiveConversation(null);
              setConversations((rows) => rows.filter((row) => row.id !== convId));
              window.history.replaceState(null, "", "/chat");
            }
          } catch {
            // Ignore rollback failures; the upload error is the primary signal.
          }
          setError(
            safeErrorMessage(uploadResult.error, t("errorInvalidImage", language))
          );
          // Do not assess a photo message without its photo — a photo-only
          // message would otherwise be assessed against empty evidence.
          return;
        } else {
          imageUrl = uploadResult.secureUrl;
        }
      }

      // Add user message to local state
      const newMessage: Message = {
        id: userMessage.id,
        conversationId: convId,
        role: "user",
        content: draft.trim(),
        language,
        status: "sent",
        createdAt: new Date(),
        images: imageUrl ? [{ id: -1, cloudinaryPublicId: "", secureUrl: imageUrl }] : [],
      };

      setMessages((prev) => [...prev, newMessage]);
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

  async function assessMessage(convId: number, messageId: number) {
    setSending(true);
    setProgress("analyzing");
    setError(null);
    try {
      const result = await runAssessment({conversationId: convId, messageId, language});
      if ("unavailable" in result) {
        setMessages(prev => prev.map(m => m.id === messageId
          ? {...m, jobStatus: result.unavailable} : m));
        return;
      }
      const saved = await getConversation(convId);
      if (saved) setMessages(saved.messages as Message[]);
      if (!result.queued) await loadConversations();
    } catch {
      setMessages(prev => prev.map(m => m.id === messageId
        ? {...m, jobStatus: "failed"} : m));
    } finally {
      setSending(false);
      setProgress("");
    }
  }

  async function handleDeleteConversation(id: number) {
    if (!window.confirm(t("deleteConfirm", language))) return;
    try {
      const result = await deleteConversation(id);
      if (!result.success) {
        setMobileDrawerOpen(false);
        setError(t("photoDeleteFailed", language));
        return;
      }
      await loadConversations();
      if (currentConversationId === id) {
        newChat();
      }
    } catch {
      setError(t("errorDeleteConversation", language));
    }
  }

  function openFeedback(messageId: number) {
    setFeedbackStage({ messageId, helpful: "" });
    setObservation("");
  }

  function submitFollowUp(messageId: number, helpful: string) {
    setFeedbackStage({ messageId, helpful });
  }

  async function finalizeFollowUp() {
    if (!feedbackStage || !currentConversationId || !feedbackStage.helpful) {
      return;
    }
    setSubmittingFeedback(true);
    setError(null);
    try {
      // The UI choice is yes | no | unsure, while the persisted `outcome`
      // column expects helped | not_helped | unsure.
      const outcome = helpfulToOutcome(feedbackStage.helpful);
      await recordFollowUp({
        conversationId: currentConversationId,
        messageId: feedbackStage.messageId,
        farmerObservation: observation.trim(),
        outcome,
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

  const isNewChat = !currentConversationId;

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="px-3 pt-4 max-md:pr-13">
        <Button
          variant="outline"
          className="w-full justify-start gap-2 bg-background"
          onClick={newChat}
          disabled={sending}
        >
          <Plus className="size-4" /> {t("newChat", language)}
        </Button>
      </div>
      <nav aria-label={t("yourConversations", language)} className="mt-7 flex-1 overflow-y-auto px-5 pb-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("yourConversations", language)}
        </p>
        {conversations.length === 0 ? (
          <p className="mt-5 text-sm leading-6 text-muted-foreground">
            {t("conversationsWillAppear", language)}
          </p>
        ) : (
          conversations.map((conv) => (
            <div
              key={conv.id}
              className={cn(
                "group flex items-center rounded-lg transition-colors",
                currentConversationId === conv.id
                  ? "bg-sidebar-accent"
                  : "hover:bg-sidebar-accent"
              )}
            >
              <button
                type="button"
                onClick={() => selectConversation(conv.id)}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  currentConversationId === conv.id
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Sprout className="size-4" />
                <span className="truncate">{conv.title}</span>
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => handleDeleteConversation(conv.id)}
                className="mr-1 rounded-md p-1 text-destructive/60 md:opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
                aria-label={t("deleteConversation", language)}
              >
                <X className="size-4" />
              </button>
            </div>
          ))
        )}
      </nav>
      <div className="border-t px-3 py-3">
        <Link
          href="/profile"
          className={cn(
            "flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-sidebar-accent",
            sending ? "opacity-50 pointer-events-none" : ""
          )}
        >
          <Settings className="size-4" /> {t("profileSettings", language)}
        </Link>
        <div className="mt-1">
          <button
            type="button"
            onClick={async () => {
              await authClient.signOut();
              router.push("/login");
              router.refresh();
            }}
            className={cn(
              "rounded-lg px-2 py-2 text-sm text-muted-foreground hover:text-foreground disabled:opacity-50 disabled:pointer-events-none",
              sending && "disabled:opacity-50 disabled:pointer-events-none"
            )}
            disabled={sending}
          >
            {t("signOut", language)}
          </button>
        </div>
      </div>
    </div>
  );

  const transcript = (
    <div className="space-y-6" aria-live="polite">
      {messages.map((message) => (
        <article
          key={message.id}
          className={cn(
            "flex",
            message.role === "user" ? "justify-end" : "justify-start"
          )}
        >
          <div
            className={cn(
              "max-w-[85%] wrap-anywhere rounded-2xl px-4 py-3 text-sm leading-6",
              message.role === "user"
                ? "rounded-tr-sm bg-primary text-primary-foreground"
                : guest
                  ? "w-full max-w-full rounded-3xl border border-black/5 bg-card p-5 text-card-foreground shadow-sm sm:p-7 dark:border-white/10"
                  : "rounded-tl-sm bg-muted text-muted-foreground"
            )}
          >
            {message.images.length > 0 && (
              <div className="mb-3 flex gap-2">
                {message.images.map((img) => (
                  <Image
                    key={img.id}
                    src={img.secureUrl}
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
              <p role="alert" className="font-medium text-destructive">
                {safetyText(language).withheld}
              </p>
            ) : !message.assessment && message.content}
            {message.role === "user" && message.jobStatus && message.jobStatus !== "succeeded" && (
              <div role="status" className="mt-2 border-t border-current/25 pt-2">
                <p>{t(message.jobStatus === "queued" ? (guest ? "guestQueued" : "assessmentQueued") :
                  message.jobStatus === "cooldown" ? "retryLater" :
                  message.jobStatus === "running" ? "analyzing" :
                  message.jobStatus === "limited" ? "limitReached" : "errorAssessmentFailed", language)}</p>
                {!guest && message.jobStatus !== "running" && (
                  <Button size="sm" variant="secondary" className="mt-2"
                    onClick={() => assessMessage(message.conversationId, message.id)}
                    disabled={sending}>
                    <RefreshCw className="size-3.5" />{t("retry", language)}
                  </Button>
                )}
              </div>
            )}
            {message.role === "assistant" && message.assessment && (
              <div className={guest ? "guest-assessment" : "mt-3 border-t border-border/50 pt-3"}>
                {message.assessment.imageIssues &&
                  message.assessment.imageIssues.failed > 0 && (
                    <div
                      role="status"
                      className="mb-2 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
                    >
                      {t("imageNotExamined", language)}
                    </div>
                  )}
                <div className="space-y-3">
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
                {message.assessment.whenToSeekHelp && (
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
                {message.assessment.uncertainty.level !== "low" && (
                  <div className="mt-2">
                    <AssessmentRow
                      icon={<Info className="size-3.5" />}
                      title={t("uncertainty", language)}
                      tone="warn"
                    >
                      <p>
                        {t(message.assessment.uncertainty.level, language)} —{" "}
                        {message.assessment.uncertainty.reason}
                      </p>
                    </AssessmentRow>
                  </div>
                )}
                <p className={guest ? "mt-5 border-t pt-4 text-xs leading-5 text-muted-foreground" : "mt-3 text-[11px] leading-4 text-muted-foreground/80"}>
                  {t("limitationsNotice", language)}
                </p>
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
                          !feedbackStage.helpful ||
                          !observation.trim()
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
                      className="mt-3"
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
            {message.role === "assistant" && !message.assessment && !message.withdrawn && (
              <p className="mt-2 text-xs text-muted-foreground">
                {t("cropAssessment", language)} · {message.language}
              </p>
            )}
          </div>
        </article>
      ))}
      <div ref={endRef} />
    </div>
  );

  const starting = !gated && !messages.length;
  const followUp = guest === "answered";
  const composer = (
    <div className={cn(
      "border bg-card p-3 shadow-[0_8px_32px_-12px_rgba(18,65,37,0.17)] focus-within:border-primary/70 focus-within:ring-2 focus-within:ring-primary/10",
      starting ? "rounded-3xl border-primary/25 sm:p-4" : "rounded-2xl",
      followUp && "flex items-center gap-2 p-2"
    )}>
      {progress && <p role="status" className="mb-2 flex items-center gap-2 text-sm">
        <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" />{t(progress, language)}
      </p>}
      {uploadingFile && (
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-muted p-2 text-xs">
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
          className="mb-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
        >
          <p>{error}</p>
        </div>
      )}
      <Textarea
        aria-label={t("messageLabel", language)}
        maxLength={10000}
        value={hydrated ? draft : ""}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            sendMessage();
          }
        }}
        placeholder={t(followUp ? "followUpPlaceholder" : "placeholderMessage", language)}
        className={cn(
          "min-h-12 max-h-32 resize-none border-0 bg-transparent px-1.5 text-foreground shadow-none focus-visible:ring-0 dark:bg-transparent",
          starting && "md:min-h-18 md:text-base",
          followUp && "min-h-10 md:text-base"
        )}
        disabled={!hydrated || sending}
      />
      <div className="flex items-center justify-between">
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
              className={starting ? "h-10 w-auto gap-2 rounded-full bg-muted px-3 text-primary" : undefined}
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
                const result = await authClient.updateUser({
                  preferredLanguage: next,
                });
                if (!result.error) {
                  setLanguage(next);
                  setPreferredLanguage(next);
                }
              }}
              className={cn(
                "rounded-lg bg-transparent px-2 py-2 text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:pointer-events-none",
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
          onClick={sendMessage}
          className={starting || followUp ? "size-10 rounded-full" : "rounded-xl"}
        >
          <ArrowUp className="size-5" />
        </Button>
      </div>
    </div>
  );

  return (
    <CompactLayout chat>
      {!guest && <aside className="hidden w-[272px] shrink-0 border-r bg-sidebar md:block">{sidebar}</aside>}

      <div className="flex min-w-0 flex-1 flex-col">
        {!guest && (
          <div className={cn("flex h-14 shrink-0 items-center justify-between border-b px-4 md:px-7", starting && "h-11 md:hidden")}>
            <div className="flex min-w-0 items-center gap-2">
              <Sheet open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen}>
                <SheetTrigger render={<Button variant="ghost" size="icon" className="md:hidden" aria-label={t("yourConversations", language)} />}>
                  <MessagesSquare className="size-5" />
                </SheetTrigger>
                <SheetContent side="left" className="w-[280px] p-0">
                  <SheetTitle className="sr-only">{t("yourConversations", language)}</SheetTitle>
                  {sidebar}
                </SheetContent>
              </Sheet>
              {isNewChat || !messages.length ? (
                <span className="font-medium">{t("newConversationTitle", language)}</span>
              ) : (
                <div className="min-w-0">
                  <h1 className="truncate font-semibold">{activeConversation?.title || t("conversationTitle", language)}</h1>
                  <p className="truncate text-xs text-muted-foreground">{t("tagline", language)}</p>
                </div>
              )}
            </div>
            {sending && (
              <RefreshCw className="size-4 animate-spin md:hidden" aria-label={t("pleaseWait", language)} />
            )}
          </div>
        )}

        {reminder && !reminderDismissed && (
          <div className="shrink-0 border-b bg-primary/5 px-4 py-3 md:px-7">
            <div className="mx-auto flex w-full max-w-3xl items-start gap-3">
              <Bell className="mt-0.5 size-4 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {t("reminderTitle", language)}
                </p>
                <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                  {t("reminderBody", language)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  size="sm"
                  onClick={() => selectConversation(reminder.conversationId)}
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
            <div className="mx-auto my-auto w-full max-w-3xl shrink-0 px-4 py-3 sm:px-6 [@media(max-height:575px)]:py-1">
              <header className="mb-[clamp(1rem,3.5dvh,2rem)] [@media(max-height:575px)]:mb-3 text-center">
                <PlantIllustration className="mx-auto mb-4 hidden h-20 w-28 [@media(min-height:760px)]:block" />
                <h1 className="text-[clamp(1.625rem,4vw,2.75rem)] [@media(max-height:575px)]:text-2xl leading-[1.12] font-semibold tracking-[-0.04em] text-balance">
                  {t("whatIsHappening", language)}
                </h1>
                <p className="mt-2 text-sm text-balance text-muted-foreground sm:mt-3 sm:text-base">
                  {t(guest ? "guestTrial" : "describeSigns", language)}
                </p>
              </header>
              {composer}
              <ChatStarters
                language={language}
                plant={plant}
                setPlant={setPlant}
                addSymptom={addSymptom}
                disabled={!hydrated || sending}
              />
            </div>
          ) : gated ? (
            <header className="m-auto max-w-md px-4 py-5 text-center">
              <PlantIllustration className="mx-auto mb-6 h-24 w-36" />
              <h1 className="text-3xl font-semibold tracking-tight">
                {t(guest === "unavailable" ? "appName" : "guestGate", language)}
              </h1>
              <p className="mt-3 text-pretty text-muted-foreground">
                {t(guest === "unavailable" ? "guestUnavailable" : "guestUsed", language)}
              </p>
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
                  <h2 id="continue-chat" className="min-w-0 flex-1 basis-56 text-lg leading-snug font-semibold tracking-tight text-balance">
                    {t("guestInvitation", language)}
                  </h2>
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
            <div className="mx-auto max-h-[55dvh] w-full max-w-3xl shrink-0 overflow-y-auto border-t px-4 py-3 sm:px-6">
              {composer}
            </div>
          )
        )}
      </div>
    </CompactLayout>
  );
}
