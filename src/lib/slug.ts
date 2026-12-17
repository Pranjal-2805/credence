/**
 * Turns an event name into a URL-safe slug: "TechFest 2027" -> "techfest-2027".
 * Used by the event form to pre-fill the public link as the organizer types.
 *
 * The slug is only a suggestion — the organizer can edit it, and the server
 * always re-validates it with Zod before saving.
 */
export function slugify(input: string): string {
  return input
    .normalize("NFKD") // split accented letters: "é" -> "e" + accent mark
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-") // anything that isn't a letter/digit becomes a dash
    .replace(/^-+|-+$/g, "") // no leading/trailing dashes
    .slice(0, 80)
    .replace(/-+$/g, ""); // slicing at 80 may leave a trailing dash
}
