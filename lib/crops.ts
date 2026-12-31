/**
 * The one list of crops shared by the chat, the guidance editor and retrieval.
 *
 * Kept free of runtime imports so tests can load it directly. The local names
 * are drafts for fluent review. They only ever suggest a crop: a grower
 * confirms before a crop decides which guidance is used.
 */

/** The grower did not say, or is not sure. */
export const UNSPECIFIED_CROP = "plant";

type Names = Record<"English" | "Yoruba" | "Hausa" | "Igbo", string[]>;

export const CROPS: Array<{ id: string; labelKey: string; names: Names }> = [
  { id: "tomato", labelKey: "plantTomato", names: {
    English: ["tomato", "tomatoes", "tomatos"], Yoruba: ["tòmátò", "tòmátì"], Hausa: ["tumatir", "tumatur"], Igbo: ["tomato"] } },
  { id: "pepper", labelKey: "plantPepper", names: {
    English: ["pepper", "peppers"], Yoruba: ["ata"], Hausa: ["barkono", "tattasai", "attarugu"], Igbo: ["ose"] } },
  { id: "maize", labelKey: "plantMaize", names: {
    English: ["maize", "corn"], Yoruba: ["àgbàdo"], Hausa: ["masara"], Igbo: ["ọka"] } },
  { id: "cassava", labelKey: "plantCassava", names: {
    English: ["cassava"], Yoruba: ["ẹ̀gẹ́", "gbágùúdá"], Hausa: ["rogo"], Igbo: ["akpụ"] } },
  // Igbo "ji" (yam) also means "hold", so it is too common to suggest a crop.
  { id: "yam", labelKey: "plantYam", names: {
    English: ["yam", "yams"], Yoruba: ["iṣu"], Hausa: ["doya"], Igbo: [] } },
];

/** Lowercase words without accents, so "Tòmátì" and "tomati" compare equal. */
function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replaceAll("ɓ", "b").replaceAll("ƙ", "k").replaceAll("ɗ", "d")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

export function isKnownCrop(value: string): boolean {
  return CROPS.some(({ id }) => id === value);
}

export function cropLabelKey(value: string): string | undefined {
  return CROPS.find(({ id }) => id === value)?.labelKey;
}

/**
 * The stored form of a crop name: a shared ID when we know the crop, otherwise
 * the name itself in lowercase. Growers may ask about any plant.
 */
export function normalizeCrop(value: string): string {
  const name = fold(value);
  const known = CROPS.find(({ id, names }) =>
    id === name || Object.values(names).flat().some((item) => fold(item) === name));
  return known?.id ?? value.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Crops named in a message. English names count in every language. */
export function namedCrops(text: string, language: string): string[] {
  const words = ` ${fold(text)} `;
  return CROPS.filter(({ names }) =>
    [...names.English, ...(names[language as keyof Names] ?? [])]
      .some((name) => words.includes(` ${fold(name)} `))
  ).map(({ id }) => id);
}

/**
 * Crops to ask about before sending: named in the message, but different from
 * the current choice. Mentioning the chosen crop beside others is not a change.
 */
export function cropsToConfirm(text: string, language: string, current: string): string[] {
  const named = namedCrops(text, language);
  return named.includes(current) ? [] : named;
}

/**
 * Earlier turns that may inform a question about `crop`. Turns about another
 * crop are dropped with their replies. A turn saved without a crop is kept
 * unless it names only other crops.
 */
export function turnsForCrop<T extends { role: string; content: string; language: string; crop: string }>(
  turns: T[],
  crop: string
): T[] {
  let questionKept = true;
  return turns.filter((turn) => {
    const named = crop === UNSPECIFIED_CROP ? [] : namedCrops(turn.content, turn.language);
    const relevant = turn.crop === crop ||
      (turn.crop === UNSPECIFIED_CROP && (!named.length || named.includes(crop)));
    if (turn.role === "user") questionKept = relevant;
    return relevant && questionKept;
  });
}
