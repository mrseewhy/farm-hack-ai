import type { AnswerBasis } from "@/lib/answer-basis";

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

export type Conversation = {
  id: string;
  title: string;
  crop: string;
};
