"use client";

import { useState } from "react";
import {
  askGuidanceExpert,
  createKnowledgeArticle,
  type getKnowledgeArticles,
  type GuidanceResult,
  publishKnowledgeArticle,
  retireKnowledgeArticle,
  setKnowledgeArticleInReview,
  updateKnowledgeArticle,
  type KnowledgeArticleInput,
} from "@/lib/data/actions/admin";
import { CROPS } from "@/lib/crops";
import { guidanceChanges, publicationWarnings } from "@/lib/guidance";
import { t } from "@/lib/i18n";
import { safeErrorMessage } from "@/lib/errors";
import { AdminShell } from "@/components/app/admin-shell";
import { useHydrated } from "@/lib/use-hydrated";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  Plus,
  Edit2,
  ChevronDown,
  FileText,
} from "lucide-react";

const editorStyle = "gap-2 overflow-y-auto [--radius:0.75rem] [&_input]:rounded-xl [&_textarea]:rounded-xl [&_input]:text-base [&_textarea]:text-base [&_select]:text-base data-[side=right]:w-full data-[side=right]:sm:max-w-lg [&_button]:min-h-11 [&_input]:h-11 [&_select]:h-11 [&_textarea]:min-h-24 [&_label]:font-semibold";

type Article = Awaited<ReturnType<typeof getKnowledgeArticles>>[number];

const cardButton = "min-h-11 rounded-[10px] px-4";
const summaryStyle = "flex min-h-11 cursor-pointer list-none items-center justify-between font-semibold text-primary";

const STATUS_CONFIG: Record<Article["status"], { label: string; variant: "default" | "outline" | "secondary" }> = {
  draft: { label: "Draft", variant: "outline" },
  in_review: { label: "In review", variant: "default" },
  published: { label: "Published", variant: "default" },
  superseded: { label: "Superseded", variant: "outline" },
  retired: { label: "Retired", variant: "secondary" },
};

const PROVENANCE_CONFIG: Record<
  "source_backed" | "expert_reviewed",
  { label: string; variant: "outline" | "secondary"; help: string }
> = {
  source_backed: {
    label: "Source-backed",
    variant: "outline",
    help: "Paraphrased from a cited public source. Not reviewed by an agricultural expert.",
  },
  expert_reviewed: {
    label: "Expert-reviewed",
    variant: "secondary",
    help: "Reviewed by a named, qualified agricultural expert. Only use this if a real expert reviewed it.",
  },
};

const EMPTY_FORM: KnowledgeArticleInput = {
  crop: "tomato",
  problem: "",
  signs: "",
  distinguishingQuestions: "",
  approvedActions: "",
  provenance: "source_backed",
  sourcePublisher: undefined,
  sourceTitle: undefined,
  sourceUrl: undefined,
  sourceAccessedAt: undefined,
  sourceLicense: undefined,
};

const TEXT_FIELDS = [
  { field: "signs", id: "guidance-signs", label: "Signs" },
  { field: "distinguishingQuestions", id: "guidance-distinguishing-questions", label: "Distinguishing questions" },
  { field: "approvedActions", id: "guidance-approved-actions", label: "Approved actions" },
] as const;

/** The same crops growers choose from, so published guidance can be found. */
function CropSelect({ value, onChange }: { value: string; onChange: (crop: string) => void }) {
  return (
    <select id="guidance-crop" required value={value} onChange={(e) => onChange(e.target.value)}
      className="flex w-full rounded-lg border border-input bg-background px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <option value="" disabled>Choose a crop</option>
      {CROPS.map(({ id, labelKey }) => <option key={id} value={id}>{t(labelKey, "English")}</option>)}
    </select>
  );
}

/** Format a nullable date for a text input (YYYY-MM-DD). */
function toDateInput(value: Date | string | null | undefined): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

/** One crop and problem, with every revision. The newest comes first. */
type Entry = { shown: Article; active?: Article; open?: Article; revisions: Article[] };

function groupRevisions(articles: Article[]): Entry[] {
  const groups = new Map<string, Article[]>();
  for (const article of articles) {
    const key = JSON.stringify([article.crop, article.problem.toLowerCase()]);
    groups.set(key, [...(groups.get(key) ?? []), article]);
  }
  return [...groups.values()].map((revisions) => {
    const active = revisions.find(({ status }) => status === "published");
    const open = revisions.find(({ status }) => status === "draft" || status === "in_review");
    return { active, open, revisions, shown: open ?? active ?? revisions[0] };
  });
}

/** Each changed field, with its text before and after. */
function Changes({ before, after }: { before: Article; after: Article }) {
  const changes = guidanceChanges(before, after);
  if (!changes.length) return <p className="text-sm text-muted-foreground">The text is the same.</p>;
  return (
    <dl className="space-y-4 text-sm">
      {changes.map(({ field, label, before: from, after: to }) => (
        <div key={field}>
          <dt className="mb-1 font-semibold text-primary">{label}</dt>
          <dd className="space-y-1 whitespace-pre-line wrap-anywhere">
            <div className="rounded-lg bg-destructive/10 p-2"><span className="font-semibold">Before: </span>{from || "Empty"}</div>
            <div className="rounded-lg bg-primary/10 p-2"><span className="font-semibold">After: </span>{to || "Empty"}</div>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function GuidanceLibrary({ articles, people }: { articles: Article[]; people: Array<{ id: string; name: string; role: string }> }) {
  const [error, setError] = useState("");
  const [busy, setSaving] = useState(false);
  // A tap before the page is ready would do nothing, so the buttons wait.
  const hydrated = useHydrated();
  const saving = busy || !hydrated;
  const entries = groupRevisions(articles);

  // Each dialog keeps the revisions it was opened with. If someone else changes
  // them meanwhile, the server refuses the save instead of overwriting it.
  const [editing, setEditing] = useState<{ base: Article | null } | null>(null);
  const [publishing, setPublishing] = useState<{ target: Article; active?: Article } | null>(null);
  const [retiring, setRetiring] = useState<Article | null>(null);

  const [form, setForm] = useState<KnowledgeArticleInput>({ ...EMPTY_FORM });
  const [asking, setAsking] = useState<Record<number, string>>({});

  const openEditor = (base: Article | null) => {
    setError("");
    setForm(!base ? { ...EMPTY_FORM } : {
      crop: base.crop,
      problem: base.problem,
      signs: base.signs,
      distinguishingQuestions: base.distinguishingQuestions,
      approvedActions: base.approvedActions,
      provenance: base.provenance,
      sourcePublisher: base.sourcePublisher ?? undefined,
      sourceTitle: base.sourceTitle ?? undefined,
      sourceUrl: base.sourceUrl ?? undefined,
      sourceAccessedAt: toDateInput(base.sourceAccessedAt) || undefined,
      sourceLicense: base.sourceLicense ?? undefined,
    });
    setEditing({ base });
  };

  const openPublishFor = (target: Article, active?: Article) => {
    setError("");
    setPublishing({ target, active });
  };

  /** Run one change, and close its dialog only if the change was saved. */
  const save = async (change: () => Promise<GuidanceResult>, fallback: string, close?: () => void) => {
    setError("");
    setSaving(true);
    try {
      const result = await change();
      if (result.error) setError(result.error);
      else close?.();
    } catch (err: unknown) {
      setError(safeErrorMessage(err, fallback));
    } finally {
      setSaving(false);
    }
  };

  const base = editing?.base ?? null;
  const publishTarget = publishing?.target ?? null;
  const expert = publishTarget?.provenance === "expert_reviewed";

  return (
    <AdminShell
      title="Crop guidance"
      subtitle="Manage the references used in crop assessments and track their review status."
    >
      {error && !editing && !publishing && !retiring && (
        <div role="alert" className="mb-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">Reference library</h2>
        <Button className="h-11 rounded-xl px-4 font-semibold" onClick={() => openEditor(null)} disabled={saving}>
          <Plus className="size-4 mr-2" /> Create guidance article
        </Button>
      </div>

      {entries.length === 0 ? (
        <Card className="rounded-3xl shadow-sm">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <FileText className="mb-3 size-6 text-muted-foreground" />
            <h3 className="font-medium">No guidance articles yet</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Create and review crop guidance before it is used in farmer advice.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {entries.map(({ shown, active, open, revisions }) => (
            <Card key={revisions[revisions.length - 1].id} className="rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
              <CardHeader className="flex flex-col items-stretch gap-4 border-b xl:flex-row xl:items-center xl:justify-between">
                <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <CardTitle className="text-xl font-semibold tracking-tight wrap-anywhere">
                      {shown.problem}
                    </CardTitle>
                    <p className="mt-1 text-sm text-muted-foreground first-letter:uppercase">
                      {shown.crop} · Revision {shown.revision}
                    </p>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground line-clamp-2">
                      {shown.signs}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
                    {open && active && (
                      <Badge className="text-xs font-semibold">Published: revision {active.revision}</Badge>
                    )}
                    <Badge variant={STATUS_CONFIG[shown.status].variant} className="text-xs font-semibold">
                      {STATUS_CONFIG[shown.status].label}{open && active ? `: revision ${open.revision}` : ""}
                    </Badge>
                    <Badge variant={PROVENANCE_CONFIG[shown.provenance].variant} className="text-xs">
                      {PROVENANCE_CONFIG[shown.provenance].label}
                    </Badge>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 xl:max-w-72 xl:justify-end">
                  {shown.provenance === "expert_reviewed" && shown.reviewer && (
                    <span className="text-xs text-muted-foreground">Reviewed by {shown.reviewer}</span>
                  )}
                  <Button variant="outline" className={cardButton} onClick={() => openEditor(shown)} disabled={saving}>
                    <Edit2 className="size-4" /> Edit
                  </Button>
                  {open?.status === "draft" && (
                    <Button className={cardButton} disabled={saving}
                      onClick={() => save(() => setKnowledgeArticleInReview(open.id), "Failed to send article to review.")}>
                      Send to review
                    </Button>
                  )}
                  {open?.status === "in_review" && open.mine && (
                    <span className="text-sm text-muted-foreground">You wrote or submitted this, so someone else must publish it.</span>
                  )}
                  {open?.status === "in_review" && !open.mine && (
                    <Button className={cardButton} onClick={() => openPublishFor(open, active)} disabled={saving}>
                      Publish
                    </Button>
                  )}
                  {open && (
                    <Button variant="outline" className={cardButton} disabled={saving}
                      onClick={() => { setError(""); setRetiring(open); }}>
                      Discard draft
                    </Button>
                  )}
                  {active && (
                    <Button variant="outline" className={cardButton} disabled={saving}
                      onClick={() => { setError(""); setRetiring(active); }}>
                      Retire
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {open?.status === "in_review" && open.provenance === "expert_reviewed" && (
                  <div className="mb-4 space-y-3 rounded-xl bg-muted/60 p-4 text-sm">
                    <p className="font-semibold">Expert check</p>
                    <p className="wrap-anywhere">
                      {!open.expert ? "Choose the expert who will check this revision. They decide from their own account."
                        : !open.review ? `Waiting for ${open.expert}.`
                        : `${open.review.reviewerName} ${open.review.decision === "approved" ? "approved this revision" : "asked for changes"} on ${toDateInput(open.review.createdAt)}: ${open.review.notes}`}
                    </p>
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="min-w-0 flex-1 space-y-2">
                        <Label htmlFor={`expert-${open.id}`}>Expert</Label>
                        <select id={`expert-${open.id}`} value={asking[open.id] ?? open.expertId ?? ""}
                          onChange={(event) => setAsking({ ...asking, [open.id]: event.target.value })}
                          className="h-11 w-full rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <option value="" disabled>Choose a person</option>
                          {people.map(({ id, name, role }) => <option key={id} value={id}>{name}{role === "reviewer" ? " (outside reviewer)" : ""}</option>)}
                        </select>
                      </div>
                      <Button variant="outline" className={cardButton} disabled={saving || !asking[open.id] || asking[open.id] === open.expertId}
                        onClick={() => save(() => askGuidanceExpert(open.id, asking[open.id]), "Failed to ask the expert.")}>
                        Ask to check
                      </Button>
                    </div>
                  </div>
                )}
                <details className="group">
                  <summary className={summaryStyle}>
                    Guidance and sources <ChevronDown className="size-4 group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="mt-4 grid gap-5 text-sm leading-relaxed whitespace-pre-line sm:grid-cols-2">
                    <div>
                      <p className="mb-1 font-semibold text-primary">Signs</p>
                      <p>{shown.signs}</p>
                    </div>
                    <div>
                      <p className="mb-1 font-semibold text-primary">Distinguishing questions</p>
                      <p>{shown.distinguishingQuestions}</p>
                    </div>
                    <div className="sm:col-span-2">
                      <p className="mb-1 font-semibold text-primary">Safe actions</p>
                      <p>{shown.approvedActions}</p>
                    </div>
                    {shown.provenance === "source_backed" && (
                      <div className="sm:col-span-2 rounded-xl bg-muted/60 p-4">
                        <p className="mb-1 font-semibold text-primary">Reference source</p>
                        <p>
                          {shown.sourcePublisher ?? "No publisher"}
                          {shown.sourceTitle ? ` — ${shown.sourceTitle}` : ""}
                        </p>
                        {shown.sourceUrl && (
                          <p className="text-xs text-muted-foreground break-all">{shown.sourceUrl}</p>
                        )}
                        {shown.sourceLicense && (
                          <p className="text-xs text-muted-foreground mt-1">Terms: {shown.sourceLicense}</p>
                        )}
                      </div>
                    )}
                  </div>
                </details>
                {revisions.length > 1 && (
                  <details className="group mt-2 border-t pt-2">
                    <summary className={summaryStyle}>
                      Revision history <ChevronDown className="size-4 group-open:rotate-180" aria-hidden />
                    </summary>
                    <ol className="mt-4 space-y-6">
                      {revisions.map((item, index) => (
                        <li key={item.id}>
                          <p className="mb-2 text-sm font-semibold">
                            Revision {item.revision} · {STATUS_CONFIG[item.status].label} · {toDateInput(item.createdAt)}
                          </p>
                          {revisions[index + 1]
                            ? <Changes before={revisions[index + 1]} after={item} />
                            : <p className="text-sm text-muted-foreground">First revision.</p>}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create or edit. An edit is saved as the next revision. */}
      <Sheet open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <SheetContent className={editorStyle}>
          <SheetHeader className="border-b bg-muted/50">
            <SheetTitle className="pr-9 text-xl font-semibold tracking-tight">
              {base ? "Edit guidance article" : "Create guidance article"}
            </SheetTitle>
          </SheetHeader>
          <form className="space-y-4 p-4" onSubmit={(event) => {
            event.preventDefault();
            save(() => base ? updateKnowledgeArticle(base.id, form) : createKnowledgeArticle(form),
              base ? "Failed to update article." : "Failed to create article.", () => setEditing(null));
          }}>
            {base ? (
              <p className="text-sm">
                <strong className="first-letter:uppercase">{base.problem}</strong> ({base.crop}). Saving creates a new
                draft revision.{" "}
                {base.status === "published" && "The published revision stays in use until you publish the new one."}
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="guidance-crop">Crop</Label>
                  <CropSelect value={form.crop} onChange={(crop) => setForm({ ...form, crop })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="guidance-problem">Problem</Label>
                  <Input id="guidance-problem" required maxLength={200} value={form.problem}
                    onChange={(e) => setForm({ ...form, problem: e.target.value })} />
                </div>
              </>
            )}
            {TEXT_FIELDS.map(({ field, id, label }) => (
              <div key={field} className="space-y-2">
                <Label htmlFor={id}>{label}</Label>
                <Textarea id={id} required maxLength={2000} value={form[field]} className="h-32"
                  onChange={(e) => setForm({ ...form, [field]: e.target.value })} />
              </div>
            ))}
            <ProvenanceFields form={form} setForm={setForm} />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={saving} className="w-full">
              {base ? (saving ? "Saving…" : "Save changes") : (saving ? "Creating…" : "Create article")}
            </Button>
          </form>
          <div className="p-4 flex justify-end">
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={publishing !== null} onOpenChange={(open) => { if (!open) setPublishing(null); }}>
        <SheetContent className={editorStyle}>
          <SheetHeader className="border-b bg-muted/50">
            <SheetTitle className="pr-9 text-xl font-semibold tracking-tight">Publish guidance article</SheetTitle>
          </SheetHeader>
          {publishing && publishTarget && (
            <div className="space-y-4 p-4">
              {publishing.active ? (
                <section aria-label="Changes" className="space-y-3">
                  <p className="text-sm">
                    Revision {publishTarget.revision} will replace published revision {publishing.active.revision}. Check
                    what changes:
                  </p>
                  <Changes before={publishing.active} after={publishTarget} />
                </section>
              ) : (
                <p className="text-sm">Publishing makes this article available for crop assessments.</p>
              )}
              {expert ? (
                <p className="text-sm">
                  {publishTarget.review?.decision === "approved"
                    ? <>It will be labelled <strong>expert-reviewed</strong>. {publishTarget.review.reviewerName} approved this exact revision on {toDateInput(publishTarget.review.createdAt)}.</>
                    : "The assigned expert must approve this revision from their own account first."}
                </p>
              ) : (
                <>
                  <p className="text-sm">
                    This article will be labelled <strong>source-backed</strong>. Check the citation and licence before
                    publishing.
                  </p>
                  <div className="rounded-md bg-muted/50 p-3 text-sm">
                    <p className="font-medium">{publishTarget.sourcePublisher ?? "No publisher recorded"}</p>
                    {publishTarget.sourceTitle && (
                      <p className="text-muted-foreground">{publishTarget.sourceTitle}</p>
                    )}
                    {publishTarget.sourceUrl && (
                      <p className="text-xs text-muted-foreground break-all">{publishTarget.sourceUrl}</p>
                    )}
                  </div>
                  {publicationWarnings(publishTarget).map((warning) => (
                    <p key={warning} className="text-sm text-muted-foreground">{warning}</p>
                  ))}
                </>
              )}
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setPublishing(null)}>Cancel</Button>
                <Button
                  disabled={saving || (expert && publishTarget.review?.decision !== "approved")}
                  onClick={() => save(() => publishKnowledgeArticle(
                    publishTarget.id, publishing.active?.id ?? null,
                  ), "Failed to publish article.", () => setPublishing(null))}
                >
                  {saving ? "Publishing…" : "Publish"}
                </Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <Sheet open={retiring !== null} onOpenChange={(open) => { if (!open) setRetiring(null); }}>
        <SheetContent className={editorStyle}>
          <SheetHeader className="border-b bg-muted/50">
            <SheetTitle className="pr-9 text-xl font-semibold tracking-tight">
              {retiring?.status === "published" ? "Retire guidance" : "Discard draft"}
            </SheetTitle>
          </SheetHeader>
          {retiring && (
            <div className="space-y-4 p-4">
              <p className="text-sm">
                <strong>{retiring.problem}</strong> ({retiring.crop}), revision {retiring.revision}.{" "}
                {retiring.status === "published"
                  ? "The AI will stop using it for new answers straight away. It stays in the history, and you can edit it to bring it back."
                  : "It stays in the history. Any published revision remains in use."}
              </p>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setRetiring(null)}>Cancel</Button>
                <Button variant="destructive" disabled={saving}
                  onClick={() => save(() => retireKnowledgeArticle(retiring.id),
                    "Failed to retire article.", () => setRetiring(null))}>
                  {retiring.status === "published" ? "Retire guidance" : "Discard draft"}
                </Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </AdminShell>
  );
}

/**
 * Provenance + source fields, shared by the create and edit forms.
 * The fields shown depend on the chosen provenance so an admin filling in a
 * source-backed article is never asked to name an expert (which would imply a
 * review that did not happen).
 */
function ProvenanceFields({
  form,
  setForm,
}: {
  form: KnowledgeArticleInput;
  setForm: React.Dispatch<React.SetStateAction<KnowledgeArticleInput>>;
}) {
  const provenance = form.provenance ?? "source_backed";
  const isSource = provenance !== "expert_reviewed";

  return (
    <div className="space-y-3 rounded-lg border border-border/70 p-3">
      <div className="space-y-2">
        <Label htmlFor="guidance-provenance">Provenance</Label>
        <select id="guidance-provenance"
          value={provenance}
          onChange={(e) =>
            setForm({
              ...form,
              provenance: e.target.value as "source_backed" | "expert_reviewed",
            })
          }
          className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="source_backed">
            Source-backed (cited public reference)
          </option>
          <option value="expert_reviewed">
            Expert-reviewed (qualified human reviewed it)
          </option>
        </select>
        <p className="text-xs text-muted-foreground">
          {PROVENANCE_CONFIG[provenance].help}
        </p>
      </div>

      {isSource ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="guidance-source-publisher">Source publisher</Label>
            <Input id="guidance-source-publisher"
              value={form.sourcePublisher ?? ""}
              onChange={(e) =>
                setForm({ ...form, sourcePublisher: e.target.value })
              }
              placeholder="e.g. University of California Statewide IPM Program"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="guidance-source-title">Source title</Label>
            <Input id="guidance-source-title"
              value={form.sourceTitle ?? ""}
              onChange={(e) =>
                setForm({ ...form, sourceTitle: e.target.value })
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="guidance-source-url">Source URL</Label>
            <Input id="guidance-source-url"
              value={form.sourceUrl ?? ""}
              onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })}
              placeholder="https://"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="guidance-source-access-date">Source access date</Label>
            <Input id="guidance-source-access-date"
              type="date"
              value={form.sourceAccessedAt ?? ""}
              onChange={(e) =>
                setForm({ ...form, sourceAccessedAt: e.target.value })
              }
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="guidance-source-terms-licence">Source terms / licence</Label>
            <Input id="guidance-source-terms-licence"
              value={form.sourceLicense ?? ""}
              onChange={(e) =>
                setForm({ ...form, sourceLicense: e.target.value })
              }
              placeholder="e.g. educational, noncommercial use with attribution"
            />
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          After you send this to review, choose the expert. They approve it from their own account, and their name and the
          date are recorded then.
        </p>
      )}
    </div>
  );
}
