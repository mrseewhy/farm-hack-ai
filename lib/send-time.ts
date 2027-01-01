/**
 * When Send was last pressed in this tab. Kept in the tab's storage because a
 * guest's page is replaced while they wait. `answers` is how many answers were
 * already on screen, so an old one is not mistaken for the new one.
 */
const KEY = "farmhack:send-time";

export function startSendTime(answers: number) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), answers }));
  } catch {
    // Without storage this question is not timed.
  }
}

/** Milliseconds since Send, once, when a new answer has appeared. */
export function takeSendTime(answers: number): number | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    if (!saved || answers <= saved.answers) return null;
    sessionStorage.removeItem(KEY);
    return Math.max(0, Date.now() - saved.at);
  } catch {
    return null;
  }
}
