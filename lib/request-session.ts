import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";

// Share only within this React render. Each new request checks the session again.
export const getRequestSession = cache(async () =>
  auth.api.getSession({ headers: await headers() })
);
