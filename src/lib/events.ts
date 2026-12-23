import type { Event } from "@/db/schema";

/**
 * Event lifecycle rules that more than one page needs.
 *
 * Lifecycle: draft -> published -> closed (one way; a closed event is final).
 * Registration is possible only while published, before the deadline (or before
 * the event starts when no deadline was set). The public event page reads this
 * today; the registration endpoint in M2 will use the exact same check.
 */

export type RegistrationAvailability =
  | { open: true; reason: "open" }
  | { open: false; reason: "draft" | "closed" | "deadline_passed" | "started" };

type EventTiming = Pick<Event, "status" | "startsAt" | "registrationDeadline">;

export function registrationAvailability(
  event: EventTiming,
  now: Date = new Date(),
): RegistrationAvailability {
  if (event.status === "draft") return { open: false, reason: "draft" };
  if (event.status === "closed") return { open: false, reason: "closed" };

  if (event.registrationDeadline) {
    if (now.getTime() > event.registrationDeadline.getTime()) {
      return { open: false, reason: "deadline_passed" };
    }
    return { open: true, reason: "open" };
  }

  // No deadline set: registrations stay open until the event starts.
  if (now.getTime() > event.startsAt.getTime()) {
    return { open: false, reason: "started" };
  }

  return { open: true, reason: "open" };
}
