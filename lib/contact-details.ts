/** Public ways to reach the team, from the settings. */
export function contactDetails() {
  const email = process.env.FARMHACK_CONTACT_EMAIL?.trim() || undefined;
  const number = process.env.FARMHACK_WHATSAPP_NUMBER?.replace(/[+\s()-]/g, "");
  const whatsappUrl = number && /^[1-9]\d{6,14}$/.test(number)
    ? "/whatsapp" : undefined; // Counts the tap, then opens WhatsApp: app/whatsapp/route.ts
  return { email, whatsappUrl, whatsappNumber: whatsappUrl && number };
}
