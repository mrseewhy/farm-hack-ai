import { Resend } from "resend";
import { isE2eMode } from "@/lib/e2e";

export const authMailEnabled =
  isE2eMode() ||
  Boolean(
    process.env.RESEND_API_KEY &&
      process.env.EMAIL_FROM &&
      process.env.BETTER_AUTH_URL
  );

type AccountLink = { user: { email: string }; url: string };

async function deliverLink(
  { user, url }: AccountLink,
  subject: string,
  instruction: string
) {
  // Browser tests use the real single-use tokens with a private local mailbox.
  if (isE2eMode()) {
    const { appendFile } = await import("node:fs/promises");
    await appendFile(
      ".next/test-mail.jsonl",
      JSON.stringify({ email: user.email, url }) + "\n",
      { mode: 0o600 }
    );
    return;
  }
  if (!authMailEnabled) throw new Error("Account email is not configured");
  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: process.env.EMAIL_FROM!,
    to: user.email,
    subject,
    text: [instruction, url, "If you did not request this, ignore this email."].join(
      "\n\n"
    ),
  });
  if (error) throw new Error("Account email could not be delivered");
}

export function sendVerificationEmail(link: AccountLink) {
  return deliverLink(
    link,
    "Verify your FarmHack AI account",
    "Confirm your email address using this link."
  );
}

export function sendResetPassword(link: AccountLink) {
  return deliverLink(
    link,
    "Reset your FarmHack AI password",
    "Choose a new password using this one-time link."
  );
}
