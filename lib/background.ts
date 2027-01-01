/**
 * Reads made while a page is open, such as the chat list. Leaving the page,
 * signing out or losing the connection ends them, and that is normal. Only a
 * server that answers with an error is worth reporting.
 */
let leaving = false;
if (typeof window !== "undefined") {
  const leave = () => { leaving = true; };
  window.addEventListener("beforeunload", leave);
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", () => { leaving = false; });
}

export type Read<T> = { ok: true; data: T } | { ok: false; why: "cancelled" | "offline" | "signed-out" | "missing" | "failed" };

export async function readQuietly<T>(url: string, signal?: AbortSignal): Promise<Read<T>> {
  // The phone already knows, so do not try. The "online" event starts it again.
  if (navigator.onLine === false) return { ok: false, why: "offline" };
  try {
    const response = await fetch(url, { signal, cache: "no-store" });
    if (response.ok) return { ok: true, data: await response.json() as T };
    if (response.status === 401) return { ok: false, why: "signed-out" };
    if (response.status === 404) return { ok: false, why: "missing" };
    console.error(`Could not read ${url.split("?")[0]}: ${response.status}`);
    return { ok: false, why: "failed" };
  } catch {
    // The browser gives the same error for a cancelled request and a lost connection.
    return { ok: false, why: signal?.aborted || leaving ? "cancelled" : "offline" };
  }
}
