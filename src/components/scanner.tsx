"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type QrScannerType from "qr-scanner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatEventDateTime } from "@/lib/datetime";

/**
 * The door scanner (client component).
 *
 * Two ways to check someone in:
 *   1. Camera — `qr-scanner` reads the QR, decodes the raw ticket token, and
 *      POSTs it to /api/scan. The camera is stopped after each ticket so the
 *      same QR is not sent again and again while it is still in frame; the
 *      "Start camera" button resumes it for the next person.
 *   2. Manual code — the `TICKET-123456` printed under the QR, for a dirty
 *      camera, a denied permission or a flat phone. The server rate-limits
 *      manual attempts per staff account.
 *
 * The result banner is driven by the server's `code`, never by a local guess:
 *   green  checked_in          amber already_checked_in
 *   red    wrong_event / invalid_ticket / event_closed
 * It always states the outcome in words (not colour only), and the page is
 * refreshed after every attempt so the SQL counts and recent list stay live.
 *
 * The camera stream is only opened after a click ("Start camera") and is
 * always released on unmount.
 */

export type ScannerEvent = {
  id: string;
  name: string;
  slug: string;
  status: "published" | "closed";
  /** ISO timestamp. */
  startsAt: string;
  venue: string;
  registered: number;
  attended: number;
  /** Same one-decimal percentage that GET /api/events/[id]/metrics returns. */
  attendancePct: number;
};

export type RecentScan = {
  id: string;
  name: string;
  ticketCode: string;
  method: "qr" | "manual";
  /** ISO timestamp. */
  scannedAt: string;
  scannedBy: string | null;
};

type ResultTone = "green" | "amber" | "red";

type ScanResultState = {
  tone: ResultTone;
  title: string;
  message: string;
  participant?: {
    name: string;
    participantType: "student" | "external";
    ticketCode: string;
    college: string;
    rollNumber: string | null;
    department: string | null;
    organization: string | null;
  };
  checkIn?: {
    scannedAt: string;
    method: "qr" | "manual";
    scannedBy: string | null;
  };
};

type ScanApiPayload = {
  ok?: boolean;
  code?: string;
  message?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
  participant?: ScanResultState["participant"];
  checkIn?: ScanResultState["checkIn"];
};

type ScanRequest =
  | { method: "qr"; token: string }
  | { method: "manual"; ticketCode: string };

type CameraState = "idle" | "starting" | "active" | "error";

const MANUAL_CODE_PATTERN = /^TICKET-\d{6}$/;

const TONE_STYLES: Record<
  ResultTone,
  { wrapper: string; symbol: string; glyph: string }
> = {
  green: {
    wrapper: "border-emerald-400 bg-emerald-50 text-emerald-950",
    symbol: "bg-emerald-600 text-white",
    glyph: "✓",
  },
  amber: {
    wrapper: "border-amber-400 bg-amber-50 text-amber-950",
    symbol: "bg-amber-500 text-white",
    glyph: "!",
  },
  red: {
    wrapper: "border-red-400 bg-red-50 text-red-950",
    symbol: "bg-red-600 text-white",
    glyph: "×",
  },
};

function buildResult(data: ScanApiPayload, httpStatus: number): ScanResultState {
  switch (data.code) {
    case "checked_in":
      return {
        tone: "green",
        title: "Checked in",
        message: data.message ?? "Checked in.",
        participant: data.participant,
        checkIn: data.checkIn,
      };

    case "already_checked_in":
      return {
        tone: "amber",
        title: "Already checked in",
        message: data.message ?? "This ticket has already been used.",
        participant: data.participant,
        checkIn: data.checkIn,
      };

    case "wrong_event":
      return {
        tone: "red",
        title: "Wrong event",
        message: data.message ?? "This ticket belongs to another event.",
      };

    case "invalid_ticket":
      return {
        tone: "red",
        title: "Invalid ticket",
        message: data.message ?? "No registration matches this ticket.",
      };

    case "event_closed":
      return {
        tone: "red",
        title: "Event closed",
        message: data.message ?? "Check-in is not available for this event.",
      };

    case "rate_limited":
      return {
        tone: "amber",
        title: "Too many attempts",
        message: data.error ?? "Wait a minute and try again.",
      };

    case "invalid_request":
      return {
        tone: "red",
        title: "Check the code",
        message:
          data.fieldErrors?.ticketCode ?? data.error ?? "Enter a ticket code like TICKET-123456.",
      };

    default:
      return {
        tone: "red",
        title: "Check-in failed",
        message:
          data.error ?? data.message ?? `The server answered ${httpStatus}. Please try again.`,
      };
  }
}

function describeCameraError(error: unknown): string {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name?: unknown }).name)
      : "";
  const message =
    error instanceof Error ? error.message : typeof error === "string" ? error : "";

  if (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    /permission|denied/i.test(message)
  ) {
    return "Camera permission was denied. Allow camera access in your browser settings, or use the manual ticket code below.";
  }

  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError" ||
    /no camera|not found/i.test(message)
  ) {
    return "No camera was found on this device. Use the manual ticket code below.";
  }

  if (name === "NotReadableError" || name === "TrackStartError") {
    return "The camera is busy or could not be started. Close other apps using it, or use the manual ticket code below.";
  }

  if (/secure|https/i.test(message)) {
    return "Camera access needs HTTPS (or localhost while developing). Use the manual ticket code below.";
  }

  return "Could not start the camera. Use the manual ticket code below.";
}

export function Scanner({
  events,
  initialEventId,
  recentScans,
}: {
  events: ScannerEvent[];
  initialEventId: string | null;
  recentScans: RecentScan[];
}) {
  const router = useRouter();

  const [selectedId, setSelectedId] = useState(initialEventId ?? events[0]?.id ?? "");
  const selectedEvent = events.find((event) => event.id === selectedId) ?? events[0] ?? null;
  const activeEventId = selectedEvent?.id ?? "";
  const isSelectedOpen = selectedEvent?.status === "published";

  const [manualCode, setManualCode] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResultState | null>(null);
  const [pending, setPending] = useState(false);

  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [cameraError, setCameraError] = useState<string | null>(null);
  // null during SSR so the server and first client render agree; afterwards
  // true/false depending on secure context + camera API. useSyncExternalStore
  // reads the browser value without a setState-in-effect cascade.
  const cameraSupported = useSyncExternalStore<boolean | null>(
    () => () => {},
    () => window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia),
    () => null,
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerRef = useRef<QrScannerType | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);
  const selectedIdRef = useRef(activeEventId);
  const scanPayloadRef = useRef<(payload: string) => void>(() => {});

  // If the selected event closes (another tab), stop the stream and show the
  // idle overlay. No state update needed: effectiveCameraState handles the UI.
  const effectiveCameraState: CameraState = isSelectedOpen ? cameraState : "idle";

  useEffect(() => {
    selectedIdRef.current = activeEventId;
  }, [activeEventId]);

  useEffect(() => {
    if (!isSelectedOpen) {
      scannerRef.current?.stop();
    }
  }, [isSelectedOpen]);

  // Release the camera and worker when leaving the page.
  useEffect(() => {
    return () => {
      scannerRef.current?.destroy();
      scannerRef.current = null;
    };
  }, []);

  // Refresh the server-rendered counts and recent list every 15 seconds while
  // the page is visible (other staff may be scanning at another door).
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !busyRef.current) {
        router.refresh();
      }
    }, 15_000);

    return () => window.clearInterval(timer);
  }, [router]);

  async function performScan(request: ScanRequest, eventId: string): Promise<void> {
    if (busyRef.current) return;
    if (!eventId) return;

    busyRef.current = true;
    setPending(true);
    setFieldError(null);
    setResult(null);

    try {
      const response = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId, ...request }),
      });

      const data = (await response.json().catch(() => ({}))) as ScanApiPayload;
      setResult(buildResult(data, response.status));

      if (data.fieldErrors?.ticketCode) setFieldError(data.fieldErrors.ticketCode);

      if (data.code === "checked_in" || data.code === "already_checked_in") {
        setManualCode("");
      }

      // Ask the server for fresh counts + recent check-ins.
      router.refresh();

      // On a phone the manual form is below the fold of the result banner;
      // bring the outcome into view without stealing focus from the input.
      window.setTimeout(() => {
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 50);
    } catch {
      setResult({
        tone: "red",
        title: "Network error",
        message: "Could not reach the server. Check the connection and try again.",
      });
    } finally {
      busyRef.current = false;
      setPending(false);
    }
  }

  // A decoded QR comes from a callback created once when the scanner starts, so
  // it reads the latest handler through a ref instead of a stale closure.
  useEffect(() => {
    scanPayloadRef.current = (payload: string) => {
      if (busyRef.current) return;

      // Stop scanning immediately so the same QR is not decoded again while
      // the request is in flight.
      scannerRef.current?.stop();
      setCameraState("idle");

      const eventId = selectedIdRef.current;
      const event = events.find((candidate) => candidate.id === eventId);
      if (!event || event.status !== "published") {
        setResult({
          tone: "red",
          title: "Event closed",
          message: "Check-in is not available for this event.",
        });
        return;
      }

      void performScan({ method: "qr", token: payload }, eventId);
    };
  });

  async function startCamera() {
    if (!selectedEvent || !isSelectedOpen || busyRef.current) return;

    const video = videoRef.current;
    if (!video) return;

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraState("error");
      setCameraError(
        "Camera access needs HTTPS (or localhost while developing). Use the manual ticket code below.",
      );
      return;
    }

    setCameraError(null);
    setCameraState("starting");
    setResult(null);
    setFieldError(null);

    try {
      let scanner = scannerRef.current;

      if (!scanner) {
        const { default: QrScanner } = await import("qr-scanner");
        scanner = new QrScanner(
          video,
          (scanResult) => {
            scanPayloadRef.current(scanResult.data);
          },
          {
            preferredCamera: "environment",
            maxScansPerSecond: 5,
            highlightScanRegion: true,
            highlightCodeOutline: true,
            returnDetailedScanResult: true,
          },
        );
        scannerRef.current = scanner;
      }

      await scanner.start();
      setCameraState("active");
    } catch (error) {
      setCameraState("error");
      setCameraError(describeCameraError(error));
      // A failed start (e.g. permission denied) leaves nothing useful behind;
      // the next click builds a fresh scanner.
      scannerRef.current?.destroy();
      scannerRef.current = null;
    }
  }

  function stopCamera() {
    scannerRef.current?.stop();
    setCameraState("idle");
  }

  function changeEvent(nextId: string) {
    if (nextId === activeEventId) return;

    scannerRef.current?.stop();
    selectedIdRef.current = nextId;
    setSelectedId(nextId);
    setCameraState("idle");
    setCameraError(null);
    setResult(null);
    setFieldError(null);
    setManualCode("");

    // Re-render the server page for the new event so "Recent check-ins" shows
    // this event's scans instead of the previous event's.
    router.replace(`/scan?event=${encodeURIComponent(nextId)}`, { scroll: false });
  }

  function submitManual(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedEvent || !isSelectedOpen || busyRef.current) return;

    const code = manualCode.trim().toUpperCase();

    if (!code) {
      setResult(null);
      setFieldError("Enter the ticket code printed under the QR.");
      return;
    }

    if (!MANUAL_CODE_PATTERN.test(code)) {
      setResult(null);
      setFieldError("Enter a ticket code like TICKET-123456.");
      return;
    }

    setFieldError(null);

    if (effectiveCameraState === "active") {
      scannerRef.current?.stop();
      setCameraState("idle");
    }

    void performScan({ method: "manual", ticketCode: code }, selectedEvent.id);
  }

  // The server computed this in SQL (one decimal) so the scanner, the attendance
  // page and the metrics API all show the same figure.
  const attendanceLabel = selectedEvent
    ? `${Number.isInteger(selectedEvent.attendancePct) ? selectedEvent.attendancePct : selectedEvent.attendancePct.toFixed(1)}%`
    : "0%";

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Event picker + live counters */}
      <Card>
        <CardContent className="space-y-4 pt-0">
          <div className="space-y-2">
            <Label htmlFor="scan-event">Event</Label>
            <select
              id="scan-event"
              value={activeEventId}
              onChange={(change) => changeEvent(change.target.value)}
              className="h-12 w-full rounded-lg border border-input bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                  {event.status === "closed" ? " (closed)" : ""}
                </option>
              ))}
            </select>
          </div>

          {selectedEvent ? (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-muted/50 px-3 py-2.5 text-sm">
              <div className="text-muted-foreground">
                {formatEventDateTime(new Date(selectedEvent.startsAt))}
                {selectedEvent.venue ? ` · ${selectedEvent.venue}` : ""}
              </div>
              <div className="font-medium tabular-nums">
                {selectedEvent.attended} of {selectedEvent.registered} checked in ({attendanceLabel})
              </div>
            </div>
          ) : null}

          {!isSelectedOpen ? (
            <p
              role="status"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
            >
              This event is closed — check-in is off. Pick another event to keep scanning.
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* Result banner — words + symbol, never colour alone */}
      {result ? (
        <div
          ref={resultRef}
          role={result.tone === "red" ? "alert" : "status"}
          aria-live={result.tone === "red" ? "assertive" : "polite"}
          className={`rounded-xl border-2 px-4 py-4 shadow-sm ${TONE_STYLES[result.tone].wrapper}`}
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={`flex size-10 shrink-0 items-center justify-center rounded-full text-xl font-bold ${TONE_STYLES[result.tone].symbol}`}
            >
              {TONE_STYLES[result.tone].glyph}
            </span>

            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-xs font-semibold tracking-wide uppercase opacity-75">
                Scan result
              </p>
              <p className="text-2xl font-semibold leading-tight">{result.title}</p>
              <p className="text-base">{result.message}</p>

              {result.participant ? (
                <dl className="mt-3 grid gap-x-6 gap-y-2 rounded-lg bg-white/60 px-3 py-2.5 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs opacity-70">Name</dt>
                    <dd className="font-semibold">{result.participant.name}</dd>
                  </div>
                  <div>
                    <dt className="text-xs opacity-70">Ticket code</dt>
                    <dd className="font-mono font-semibold">{result.participant.ticketCode}</dd>
                  </div>
                  <div>
                    <dt className="text-xs opacity-70">Participant</dt>
                    <dd>
                      {result.participant.participantType === "student"
                        ? "Student"
                        : "External participant"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs opacity-70">College / details</dt>
                    <dd>
                      {result.participant.college}
                      <span className="block text-xs opacity-80">
                        {result.participant.participantType === "student"
                          ? [result.participant.rollNumber, result.participant.department]
                              .filter(Boolean)
                              .join(" · ")
                          : result.participant.organization}
                      </span>
                    </dd>
                  </div>
                </dl>
              ) : null}

              {result.checkIn ? (
                <p className="text-xs opacity-80">
                  {result.checkIn.method === "manual" ? "Manual code" : "QR scan"} ·{" "}
                  {formatEventDateTime(new Date(result.checkIn.scannedAt))}
                  {result.checkIn.scannedBy ? ` · by ${result.checkIn.scannedBy}` : ""}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Camera */}
      <Card>
        <CardHeader>
          <CardTitle>Scan ticket QR</CardTitle>
          <CardDescription>
            Hold the participant&apos;s ticket QR inside the frame. The camera pauses after each
            ticket so you can read the result before the next person.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative mx-auto aspect-square w-full max-w-xs overflow-hidden rounded-xl border bg-black sm:max-w-sm">
            <video
              ref={videoRef}
              className="h-full w-full object-cover"
              muted
              playsInline
              aria-label="Camera preview for scanning ticket QR codes"
            />
            {effectiveCameraState !== "active" ? (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-muted px-6 text-center text-sm text-muted-foreground">
                {effectiveCameraState === "starting" ? (
                  <p>Requesting camera permission…</p>
                ) : effectiveCameraState === "error" ? (
                  <>
                    <p className="font-medium text-foreground">Camera is not running</p>
                    <p>Use the manual ticket code below, or try the camera again.</p>
                  </>
                ) : result ? (
                  <>
                    <p className="font-medium text-foreground">Camera paused</p>
                    <p>Read the result above, then scan the next ticket.</p>
                  </>
                ) : (
                  <>
                    <p className="font-medium text-foreground">Camera is off</p>
                    <p>Start the camera when you are ready to scan a ticket.</p>
                  </>
                )}
              </div>
            ) : null}
          </div>

          {cameraError ? (
            <p
              role="alert"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
            >
              {cameraError}
            </p>
          ) : null}

          {cameraSupported === false && effectiveCameraState !== "error" ? (
            <p className="text-sm text-muted-foreground">
              Camera access is not available here (it needs HTTPS, or localhost while developing).
              Use the manual ticket code below.
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            {effectiveCameraState === "active" ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 px-5 text-base"
                  onClick={stopCamera}
                  disabled={pending}
                >
                  Stop camera
                </Button>
                <p className="text-sm text-muted-foreground">Camera on — scanning…</p>
              </>
            ) : (
              <Button
                type="button"
                className="h-12 px-5 text-base"
                onClick={startCamera}
                disabled={
                  pending ||
                  effectiveCameraState === "starting" ||
                  !isSelectedOpen ||
                  cameraSupported === false
                }
              >
                {effectiveCameraState === "starting"
                  ? "Starting camera…"
                  : effectiveCameraState === "error"
                    ? "Try camera again"
                    : result
                      ? "Scan next ticket"
                      : "Start camera"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Manual fallback */}
      <Card>
        <CardHeader>
          <CardTitle>Or type the ticket code</CardTitle>
          <CardDescription>
            Printed under the QR on every ticket, e.g. TICKET-839214. Use this when the camera is
            unavailable or will not focus.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitManual} className="space-y-2" noValidate>
            <Label htmlFor="ticket-code">Ticket code</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="ticket-code"
                name="ticketCode"
                value={manualCode}
                onChange={(changeEvent) => {
                  setManualCode(changeEvent.target.value.toUpperCase());
                  setFieldError(null);
                  setResult(null);
                }}
                placeholder="TICKET-123456"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                inputMode="text"
                maxLength={20}
                disabled={!isSelectedOpen || pending}
                aria-invalid={Boolean(fieldError)}
                aria-describedby={fieldError ? "ticket-code-error" : "ticket-code-hint"}
                className="h-12 font-mono text-base tracking-wide sm:flex-1"
              />
              <Button
                type="submit"
                className="h-12 px-5 text-base"
                disabled={!isSelectedOpen || pending}
              >
                {pending ? "Checking…" : "Check in"}
              </Button>
            </div>
            {fieldError ? (
              <p id="ticket-code-error" className="text-sm text-destructive">
                {fieldError}
              </p>
            ) : (
              <p id="ticket-code-hint" className="text-xs text-muted-foreground">
                Up to 10 manual code attempts per minute. Each ticket can be checked in only once.
              </p>
            )}
          </form>
        </CardContent>
      </Card>

      {/* Recent check-ins (server-rendered; refreshed after every scan and every 15s) */}
      <Card>
        <CardHeader>
          <CardTitle>Recent check-ins</CardTitle>
          <CardDescription>Latest first. Updates after each scan and every 15 seconds.</CardDescription>
        </CardHeader>
        <CardContent>
          {recentScans.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              No one has checked in for this event yet.
            </p>
          ) : (
            <ul className="divide-y">
              {recentScans.map((scan) => (
                <li
                  key={scan.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 text-sm"
                >
                  <div>
                    <span className="font-medium">{scan.name}</span>{" "}
                    <span className="font-mono text-xs text-muted-foreground">
                      {scan.ticketCode}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {formatEventDateTime(new Date(scan.scannedAt))} ·{" "}
                    {scan.method === "qr" ? "QR scan" : "Manual code"} ·{" "}
                    {scan.scannedBy ?? "Staff"}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
