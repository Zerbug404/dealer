import { townsByDistrict } from "./town-list";

// Finds a Sri Lankan town from what someone types, also when it is misspelt (client-safe).

export type Town = { name: string; district: string };

type Entry = Town & { spellings: string[]; searches: { plain: string; sound: string }[] };

const mostSuggestions = 50;
/** Guesses are added only when fewer towns than this match what was typed. */
const enoughMatches = 3;

/** Only letters and digits, in lower case: "Ja-Ela" and "ja ela" are the same. */
function plainForm(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Spellings that sound alike become the same: "Kaluthara" and "Kalutara", "Kandi" and "Kandy". */
function soundForm(text: string): string {
  return plainForm(text)
    .replace(/w/g, "v")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/y/g, "i")
    .replace(/h/g, "")
    .replace(/c/g, "k")
    .replace(/(.)\1+/g, "$1");
}

const entries: Entry[] = Object.entries(townsByDistrict)
  .flatMap(([district, list]) =>
    list.split(";").map((item) => {
      const [name = "", ...others] = item.trim().replace(/\s+/g, " ").split("|");
      const names = [name, ...others.map((other) => other.replace("~", ""))];
      return {
        name,
        district,
        spellings: [name, ...others.filter((other) => !other.startsWith("~"))].map(plainForm),
        searches: names.map((text) => ({ plain: plainForm(text), sound: soundForm(text) })),
      };
    }),
  )
  .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));

export const towns: readonly Town[] = entries.map(({ name, district }) => ({ name, district }));

/** How many letters to add, drop, change or swap to get from one word to the other. */
function editDistance(from: string, to: string): number {
  let beforeLast: number[] = [];
  let last = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let i = 1; i <= from.length; i++) {
    const row = [i];
    for (let j = 1; j <= to.length; j++) {
      const change = from[i - 1] === to[j - 1] ? 0 : 1;
      let cost = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + change);
      if (i > 1 && j > 1 && from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1]) {
        cost = Math.min(cost, beforeLast[j - 2]! + 1);
      }
      row.push(cost);
    }
    beforeLast = last;
    last = row;
  }
  return last[to.length]!;
}

/** How well a town matches, 0 best; null when it does not. */
function matchRank({ searches }: Entry, plain: string, sound: string): number | null {
  const ranks = searches.map((search) => {
    if (search.plain === plain) return 0;
    if (search.plain.startsWith(plain)) return 1;
    if (search.sound === sound) return 2;
    if (sound.length > 2 && search.sound.startsWith(sound)) return 3;
    return plain.length > 2 && search.plain.includes(plain) ? 4 : 9;
  });
  const best = Math.min(...ranks);
  return best === 9 ? null : best;
}

function sharedStart(a: string, b: string): number {
  let length = 0;
  while (length < a.length && a[length] === b[length]) length += 1;
  return length;
}

/** How far off a misspelling is, also of a name that is not finished; null when too far. */
function guessRank({ searches }: Entry, sound: string): number | null {
  if (sound.length < 4) return null;
  const allowed = sound.length < 6 ? 1 : 2;
  const best = Math.min(
    ...searches.flatMap((search) => [
      editDistance(sound, search.sound),
      // A whole name is a better guess than the start of a longer one.
      editDistance(sound, search.sound.slice(0, sound.length)) + 0.5,
    ]),
  );
  if (best > allowed + 0.5) return null;
  // People get the start of a name right more often, so it decides between equal guesses.
  const start = Math.max(...searches.map((search) => sharedStart(sound, search.sound)));
  return best - Math.min(start, 9) / 20;
}

function ranked(list: readonly Entry[], rank: (entry: Entry) => number | null): Entry[] {
  return list
    .flatMap((entry) => {
      const value = rank(entry);
      return value === null ? [] : [{ entry, value }];
    })
    .sort((a, b) => a.value - b.value)
    .map(({ entry }) => entry);
}

/**
 * Towns for what was typed, best first. Nothing typed gives every town, and the name of a
 * district adds all its towns.
 */
export function findTowns(text: string): Town[] {
  if (text.trim() === "") return [...towns];
  const plain = plainForm(text);
  if (plain === "") return [];
  const sound = soundForm(text);
  const matches = ranked(entries, (entry) => matchRank(entry, plain, sound)).slice(
    0,
    mostSuggestions,
  );
  const inDistrict = entries.filter((entry) => soundForm(entry.district) === sound);
  const guesses =
    matches.length + inDistrict.length < enoughMatches
      ? ranked(entries, (entry) => guessRank(entry, sound)).slice(0, mostSuggestions)
      : [];
  return [...new Set([...matches, ...inDistrict, ...guesses])].map(({ name, district }) => ({
    name,
    district,
  }));
}

const bySpelling = new Map(
  entries.flatMap((entry) => entry.spellings.map((spelling) => [spelling, entry.name] as const)),
);

/** The standard spelling of a known town ("kattankudi" is Kattankudy); other text as typed. */
export function standardTown(text: string): string {
  const plain = plainForm(text);
  // Text with letters of another script is left alone: only part of it would be compared.
  if (/[^\u0000-\u007f]/.test(text)) return text;
  return bySpelling.get(plain) ?? text;
}
