import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { twoFactor } from "better-auth/plugins/two-factor";
import { Pool } from "pg";
import {
  CONSENT_HEADER,
  CONSENT_POLICY_VERSION,
  isAcceptedConsentVersion,
} from "@/lib/consent";
import {
  authMailEnabled,
  sendVerificationEmail,
  sendResetPassword,
} from "@/lib/email";
import { isE2eMode } from "@/lib/e2e";

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Legacy timestamp columns store UTC wall time. Align database defaults and comparisons.
  options: "-c timezone=UTC",
  // Fail predictably instead of holding a request open forever when the
  // database is unreachable or a query stalls. Serverless instances are
  // short-lived, so a small pool is enough.
  max: 10,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  statement_timeout: 30_000,
  query_timeout: 30_000,
});
// The database may close a connection nobody is using. Without this, Node
// treats that as a fatal error. The pool opens a new one for the next query.
pool.on("error", (error) => console.error("Idle database connection closed:", error.message));

export const auth = betterAuth({
  database: pool,
  // An authenticator app is the second step for everyone who works in /admin.
  // lib/roles.ts keeps an account out until it is set up. Setting it up ends
  // every session opened with the password alone (migration 0022). Ten wrong
  // codes in a row lock the second step for 15 minutes.
  plugins: [twoFactor({ issuer: "Vunata" })],
  emailAndPassword: {
    enabled: true,
    revokeSessionsOnPasswordReset: true,
    ...(authMailEnabled ? { sendResetPassword } : {}),
  },
  ...(authMailEnabled
    ? {
        emailVerification: { sendVerificationEmail, sendOnSignUp: true },
      }
    : {}),
  // IP-based rate limiting to prevent auth endpoint spam. Better Auth applies
  // its own 3-per-10s rule to /sign-up, which the global max cannot raise, so
  // the local E2E suite (several accounts from one IP) gets an explicit rule.
  // `isE2eMode()` is false outside local development/E2E.
  rateLimit: {
    enabled: true,
    window: 60,
    max: isE2eMode() ? 200 : 30,
    ...(isE2eMode()
      ? { customRules: { "/sign-up/email": { window: 60, max: 200 }, "/sign-in/email": { window: 60, max: 200 }, "/two-factor/*": { window: 60, max: 200 } } }
      : {}),
  },
  databaseHooks: {
    session: {
      create: {
        before: async ({ userId }, ctx) => {
          // A fresh signup is still inside its creation transaction. The
          // database also checks every session insert under a row lock.
          if (ctx?.path === "/sign-up/email") return;
          const result = await pool.query('SELECT 1 FROM "user" WHERE id=$1 AND NOT banned', [userId]);
          if (!result.rowCount) throw new APIError("FORBIDDEN", { message: "This account is unavailable." });
        },
      },
    },
    user: {
      create: {
        before: async (user, ctx) => {
          if (ctx?.path !== "/sign-up/email") return;
          // The validated version is written only on a real insert. The database
          // trigger records NEW.id in the same transaction, including rollback.
          return {
            data: {
              ...user,
              signupPolicyVersion: CONSENT_POLICY_VERSION,
              ...(isE2eMode() && user.email.endsWith("@admin.e2e.test")
                ? { role: "admin" }
                : {}),
            },
          };
        },
      },
    },
  },
  user: {
    additionalFields: {
      signupPolicyVersion: {
        type: "string",
        input: false,
        required: false,
        returned: false,
      },
      role: {
        type: ["farmer", "reviewer", "manager", "admin"],
        required: false,
        defaultValue: "farmer",
        input: false,
      },
      preferredLanguage: {
        type: ["English", "Yoruba", "Hausa", "Igbo"],
        required: false,
        defaultValue: "English",
        input: true,
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // A stolen session and password must not be able to remove the second
      // step. A lost device is handled by a recovery code or an administrator.
      if (ctx.path === "/two-factor/disable") {
        throw new APIError("FORBIDDEN", { message: "The second step cannot be turned off." });
      }
      // The app never offers to remember a device, so a request cannot ask for it.
      if (ctx.path?.startsWith("/two-factor/verify-") && (ctx.body as { trustDevice?: unknown } | undefined)?.trustDevice) {
        throw new APIError("BAD_REQUEST", { message: "Enter a code each time you sign in." });
      }
      if (ctx.path !== "/sign-up/email") return;

      // Consent is enforced server-side: a signup without the current policy
      // version is rejected before an account is created.
      const headerValue = ctx.headers?.get?.(CONSENT_HEADER) ?? null;
      const bodyValue =
        (ctx.body as { consentPolicyVersion?: string } | undefined)
          ?.consentPolicyVersion ?? null;

      if (!isAcceptedConsentVersion(headerValue ?? bodyValue)) {
        throw new APIError("BAD_REQUEST", {
          message:
            "Please accept the privacy and data-processing notice to create an account.",
        });
      }
    }),
  },
});
