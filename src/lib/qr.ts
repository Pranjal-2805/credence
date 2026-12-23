import QRCode from "qrcode";

/**
 * QR code rendering with the `qrcode` package.
 *
 * One rule: the QR payload is always a ticket token or a verification URL —
 * never a name, email, phone number or roll number.
 *
 * - Ticket page: `toDataURL` gives an <img src="data:image/png;base64,…">
 * - Ticket email / certificate PDF: `toBuffer` gives PNG bytes we can attach
 *
 * Error correction "M" (~15%) keeps the code readable when a phone screen is
 * cracked or a print is slightly smudged, without making the modules too dense.
 */

const QR_RENDER_OPTIONS = {
  errorCorrectionLevel: "M" as const,
  margin: 2,
  color: { dark: "#000000", light: "#ffffff" },
};

/** QR as a PNG data URL, for pages that show a ticket directly on screen. */
export function generateQrDataUrl(text: string, size = 640): Promise<string> {
  return QRCode.toDataURL(text, { ...QR_RENDER_OPTIONS, width: size });
}

/** QR as PNG bytes, for email attachments (and later certificate PDFs). */
export function generateQrPng(text: string, size = 480): Promise<Buffer> {
  return QRCode.toBuffer(text, { ...QR_RENDER_OPTIONS, width: size, type: "png" });
}
