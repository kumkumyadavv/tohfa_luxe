import { HttpsError } from "firebase-functions/v2/https";

export function parseAedToFils(
  value: unknown,
  label: string,
  allowZero = true,
): number {
  if (typeof value !== "string") {
    throw new HttpsError("invalid-argument", `${label} must be entered in AED.`);
  }
  const match = /^(0|[1-9]\d{0,8})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) {
    throw new HttpsError(
      "invalid-argument",
      `${label} must have at most two decimal places.`,
    );
  }
  const fils = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(fils) || (!allowZero && fils <= 0)) {
    throw new HttpsError("invalid-argument", `${label} is out of range.`);
  }
  return fils;
}
