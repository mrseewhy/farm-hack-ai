"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Ban, Check, Copy, History, KeyRound, Link2, Pencil, Search, Trash2, UserPlus, Users, X } from "lucide-react";
import { manageAccount } from "@/lib/data/actions/accounts";
import type { readAccounts, Invited, Member } from "@/lib/data/accounts";
import { useHydrated } from "@/lib/use-hydrated";
import { AdminShell } from "./admin-shell";
import { AccountAvatar } from "./account-avatar";
import { field } from "./account-panel";

type Command = "invite" | "renew" | "cancel" | "edit" | "ban" | "unban" | "delete" | "recover";
type Data = Awaited<ReturnType<typeof readAccounts>>;
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60";
const primary = button + " bg-primary text-primary-foreground hover:bg-primary/90";
const secondary = button + " border bg-card hover:bg-muted";
const actionLink = "inline-flex min-h-11 items-center gap-1.5 font-semibold text-sm text-primary hover:underline";
const choiceLabels = {pilot:"Field trial",research:"Research use",follow_up:"Follow-up by email"};
const invitationStates = {waiting:"Waiting to join",expired:"Expired",locked:"Locked after wrong codes",stopped:"Sender can no longer invite"};
const date = new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeZone:"Africa/Lagos"});

export function AccountDirectory({data}: {data: Data}) {
  const {directory, invited, members, q, status, me, admin, page, more} = data;
  const staff = directory === "admins";
  const path = "/admin/" + directory;
  const list = (n:number) => path + "?" + new URLSearchParams({q,status,page:String(n)});
  const router = useRouter();
  // A tap before the page is ready would do nothing, so the buttons wait.
  const hydrated = useHydrated();
  const modal = useRef<HTMLDialogElement>(null);
  const [member, setMember] = useState<Member | Invited>();
  const [command, setCommand] = useState<Command>("invite");
  const [pending, setPending] = useState(false);
  const [invitation, setInvitation] = useState<{link:string; code:string}>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const resetting = command === "recover" || Boolean(member && "recovery" in member && member.recovery);
  const labels = {
    invite:staff ? "Invite staff member" : "Invite farmer", renew:"New link", cancel:"Cancel invitation",
    edit:"Edit account", ban:"Ban account", unban:"Lift ban", delete:"Delete account", recover:"Reset sign-in",
  };

  function show(next: Command, target?: Member | Invited) {
    modal.current?.querySelector("form")?.reset();
    setMember(target);
    setCommand(next);
    setError("");
    setNotice("");
    setCopied(false);
    setInvitation(undefined);
    modal.current?.showModal();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    form.set("action",command);
    form.set("directory",directory);
    if (member) {
      form.set("id",member.id);
      form.set("version",member.version);
    }
    setError("");
    setPending(true);
    try {
      const result = await manageAccount(form);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      if (result.invitation) setInvitation({link:`${window.location.origin}/join?token=${result.invitation.token}`,code:result.invitation.code});
      else modal.current?.close();
      setNotice(({invite:"Invitation created.",renew:"New link created. The earlier link no longer works.",cancel:"Invitation cancelled.",edit:"Changes saved.",ban:"Account banned.",unban:"Ban lifted.",delete:"Account deleted.",recover:"Reset link created. They have been signed out."})[command]);
      router.refresh();
    } catch {
      setError("Couldn’t confirm this change. Refresh the page before trying again.");
    } finally { setPending(false); }
  }
  return (
    <AdminShell title={staff ? "Admins" : "Farmers"} subtitle={staff
      ? "Manage administrators, managers and outside reviewers. Only administrators can change staff access."
      : "Find a farmer, update their details or manage access to Vunata."}>
      <section className="min-w-0 rounded-3xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-6 sm:px-7">
          <h2 className="text-2xl font-semibold tracking-tight">{staff ? "Staff accounts" : "Farmer accounts"}</h2>
          <button className={primary} disabled={!hydrated} onClick={()=>show("invite")}><UserPlus aria-hidden className="size-4" />{labels.invite}</button>
        </div>
        <form key={list(page)} action={path} method="get" className="grid gap-3 border-b px-5 py-6 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:px-7">
          <label className="relative flex min-w-0 items-center">
            <Search className="absolute left-3.5 size-4 text-muted-foreground" aria-hidden />
            <input aria-label="Search by name or email" type="search" name="q" defaultValue={q} maxLength={140} placeholder="Search by name or email" className={field+" pl-10"} />
          </label>
          <select name="status" className={field} aria-label="Account status" defaultValue={status}>
            <option value="all">All accounts</option><option value="active">Active</option><option value="banned">Banned</option>
          </select>
          <button className={secondary}>Search</button>
          {(status !== "all" || q || page > 1) && <Link href={path} className={actionLink}>Clear filters</Link>}
        </form>
        {notice && <p role="status" className="bg-muted px-5 py-3 font-semibold text-primary sm:px-7">{notice}</p>}
        {invited.length > 0 && <section aria-labelledby="invited-title" className="border-b bg-muted/40 px-5 py-5 sm:px-7">
          <h3 id="invited-title" className="font-semibold">Invitations</h3>
          <ul className="divide-y">
            {invited.map(row => (
              <li key={row.id} className="grid min-w-0 items-center gap-x-4 gap-y-1 py-4 xl:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0 wrap-anywhere text-sm text-muted-foreground">
                  <p className="font-semibold text-foreground">{row.name}{staff && <span className="font-normal capitalize"> · {row.role}</span>}</p>
                  <p>{row.email}</p>
                  <p>{row.recovery && row.state === "waiting" ? "Waiting to reset their sign-in" : invitationStates[row.state]}{row.state === "waiting" && ` · Link works until ${date.format(new Date(row.expires))}`}</p>
                </div>
                <div className="flex flex-wrap items-center gap-x-4">
                  <button className={actionLink} disabled={!hydrated} onClick={()=>show("renew",row)}><Link2 className="size-4" />New link</button>
                  <button className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-destructive hover:underline" disabled={!hydrated} onClick={()=>show("cancel",row)}><X className="size-4" />Cancel</button>
                </div>
              </li>
            ))}
          </ul>
        </section>}
        {!members.length && <div className="px-6 py-14 text-center">
          <Users aria-hidden className="mx-auto mb-3 size-8 text-primary" />
          <h3 className="text-xl font-semibold">No accounts found</h3>
          <p className="mt-2 text-muted-foreground">{q || status !== "all" ? "Try a different name, email address or status." : "Use the button above to invite someone."}</p>
        </div>}
        <ul className="divide-y">
          {members.map(row => (
            <li key={row.id} className="grid min-w-0 items-center gap-x-4 gap-y-2 px-5 py-5 sm:px-7 xl:grid-cols-[minmax(0,1fr)_auto]">
              <div className="flex min-w-0 items-start gap-3">
                <span className="hidden sm:block"><AccountAvatar name={row.name} /></span>
                <div className="min-w-0 wrap-anywhere">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{row.name}{row.id === me && " (you)"}</h3>
                    <span className={"rounded-full px-2 py-0.5 text-xs font-semibold "+(row.banned?"bg-destructive/10 text-destructive":"bg-muted text-primary")}>{row.banned ? "Banned" : "Active"}</span>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{row.email}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{staff && <span className="capitalize">{row.role} · </span>}Joined {date.format(new Date(row.created))}{staff && (row.secondStep ? " · Two-step sign-in on" : " · Two-step sign-in not set up")}</p>
                  {!staff && <p className="mt-1 text-sm text-muted-foreground">
                    {row.accepted ? "Accepted the current privacy policy" : "Has not accepted the current privacy policy"}
                    {" · "}{row.choices.length ? "Agreed to: "+row.choices.map(c=>choiceLabels[c]).join(", ") : "No optional choices"}
                  </p>}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 sm:flex sm:flex-wrap sm:items-center sm:gap-x-4">
                {admin && <Link href={"/admin/activity?user="+encodeURIComponent(row.id)} className={actionLink}>
                  <History className="size-4" />View activity
                </Link>}
                {row.id === me ? <Link href="/profile" className={actionLink}>My profile</Link> : <>
                  <button className={actionLink} disabled={!hydrated} onClick={()=>show("edit",row)}><Pencil className="size-4" />Edit</button>
                  <button className={actionLink} disabled={!hydrated} onClick={()=>show(row.banned?"unban":"ban",row)}>
                    <Ban className="size-4" />{row.banned?"Unban":"Ban"}
                  </button>
                  {staff && !row.banned && <button className={actionLink} disabled={!hydrated} onClick={()=>show("recover",row)}><KeyRound className="size-4" />Reset sign-in</button>}
                  <button className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-destructive hover:underline" disabled={!hydrated} onClick={()=>show("delete",row)}><Trash2 className="size-4" />Delete</button>
                </>}
              </div>
            </li>
          ))}
        </ul>
        {(more || page > 1) && <nav className="flex items-center justify-between gap-2 border-t px-5 py-3">
          {page > 1 && <Link className={actionLink} href={list(page-1)}><ArrowLeft className="size-4" />Previous</Link>}
          {more && <Link className={actionLink+" ml-auto"} href={list(page+1)}>Next<ArrowRight className="size-4" /></Link>}
        </nav>}
      </section>
      <dialog ref={modal} onCancel={event=>{if(pending) event.preventDefault()}} onClose={()=>setInvitation(undefined)}
        aria-labelledby="manage-title" className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md rounded-3xl border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/50 sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <h2 id="manage-title" className="text-2xl font-semibold tracking-tight">{invitation ? resetting ? "Send the reset link" : "Send the invitation" : labels[command]}</h2>
          <button className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-muted" disabled={pending} aria-label="Close" onClick={()=>modal.current?.close()}><X className="size-5" /></button>
        </div>
        {invitation ? <div className="mt-4 space-y-4 text-sm leading-relaxed">
          <p>Send this link to {member?.name ?? "the person"} however you normally reach them. It works once, for 7 days.</p>
          <code aria-label="Invitation link" className="block rounded-xl bg-muted p-4 wrap-anywhere">{invitation.link}</code>
          <p>Give them this code separately, in person or on a call, once you are sure who you are talking to. Do not send it with the link.</p>
          <code aria-label="Invitation code" className="block rounded-xl bg-muted p-4 text-center text-2xl font-semibold tracking-[0.3em]">{invitation.code}</code>
          <p className="text-muted-foreground">Neither will be shown again. Vunata does not send them for you. They choose their own password, so never ask for it.{staff && !resetting && " They will also need an authenticator app on their phone."}</p>
          <div className="flex flex-wrap justify-end gap-3">
            <button className={secondary} onClick={async()=>{try {await navigator.clipboard.writeText(invitation.link); setCopied(true)} catch {setError("Select and copy the link above.")}}}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}{copied?"Copied":"Copy link"}
            </button>
            <button className={primary} onClick={()=>modal.current?.close()}>Done</button>
          </div>
          {error && <p role="alert">{error}</p>}
        </div> :
        <form key={command+(member?.id ?? "")+(member?.version ?? "")} method="post" onSubmit={submit} className="mt-4 space-y-5 text-sm">
          {(command==="invite" || command==="edit") ? <>
            <label className="block font-semibold">Full name<input required name="name" maxLength={90} defaultValue={member?.name} className={field+" mt-2 font-normal"} /></label>
            <label className="block font-semibold">Email address<input required name="email" type="email" maxLength={254} defaultValue={member?.email} autoComplete="off" className={field+" mt-2 font-normal"} /></label>
            {staff ? <label className="block font-semibold">Role
              <select name="role" defaultValue={member?.role ?? "manager"} className={field+" mt-2 font-normal"}>
                <option value="manager">Manager</option><option value="admin">Admin</option><option value="reviewer">Outside reviewer</option>
              </select>
              <span className="mt-2 block font-normal leading-relaxed text-muted-foreground">An outside reviewer sees only the cases and guidance assigned to them.</span>
            </label> : <input type="hidden" name="role" value="farmer" />}
            <p className="leading-relaxed text-muted-foreground">{command==="invite"?"You will get a link and a code to pass on. They use this email address to sign in, but they do not need to open an email to join.":"Changing the email address or role will sign this person out."}</p>
          </> : <div className="space-y-4 leading-relaxed wrap-anywhere">
            <p className="font-semibold">{member?.name} · {member?.email}</p>
            {command==="delete" ? <>
              <p>This permanently deletes the account, chats and photos. Activity records remain subject to the retention policy.</p>
              <label className="block font-semibold">Type the account email to confirm<input required type="email" name="confirmation" autoComplete="off" className={field+" mt-2 font-normal"} /></label>
            </> : <p>{command==="renew" ? "This creates a new link and code. The earlier ones stop working."
              : command==="recover" ? "They will be signed out now. You will get a link and a code to pass on, so they can choose a new password and connect a new phone. Make sure you are really talking to them first."
              : command==="cancel" ? member && "recovery" in member && member.recovery ? "The reset link will stop working. Their password and second step stay as they were." : "Their link will stop working and their name and email address will be deleted."
              : command==="ban" ? "This person will be signed out and cannot sign in until you lift the ban." : "This person will be able to sign in again."}</p>}
          </div>}
          {error && <p role="alert" className="font-semibold text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-3 border-t pt-5">
            <button type="button" disabled={pending} className={secondary} onClick={()=>modal.current?.close()}>{command==="cancel" ? "Keep it" : "Cancel"}</button>
            <button type="submit" disabled={pending} className={command==="delete"||command==="ban"||command==="cancel" ? button+" bg-destructive text-white":primary}>
              {pending ? "Saving…" : command==="edit"?"Save changes":labels[command]}
            </button>
          </div>
        </form>}
      </dialog>
    </AdminShell>
  );
}
