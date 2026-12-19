import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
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

export const auth = betterAuth({
  database: pool,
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
      ? { customRules: { "/sign-up/email": { window: 60, max: 200 } } }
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
        type: ["farmer", "manager", "admin"],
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
