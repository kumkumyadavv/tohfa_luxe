import { HttpsError } from "firebase-functions/v2/https";
import type { ShippingRateStatus } from "@tohfa-luxe/shared";
import { db } from "./admin";
import { parseAedToFils } from "./money";

const rateStatuses: ShippingRateStatus[] = ["active", "inactive"];
const idPattern = /^[A-Za-z0-9_-]{1,128}$/;

function invalid(message: string): never {
  throw new HttpsError("invalid-argument", message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, message: string): Record<string, unknown> {
  if (!isRecord(value)) invalid(message);
  return value;
}

function assertOnlyKeys(
  value: Record<string, unknown>,
  allowed: string[],
  message: string,
) {
  if (Object.keys(value).some((key) => !allowed.includes(key))) invalid(message);
}

function requireText(value: unknown, label: string, maxLength: number): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > maxLength
  ) {
    invalid(`${label} is invalid.`);
  }
  return value.trim();
}

function parseTaxRateBps(value: unknown): number {
  if (typeof value !== "string") invalid("Tax rate must be entered as a percentage.");
  const match = /^(0|[1-9]\d{0,2})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) invalid("Tax rate can have at most two decimal places.");
  const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(bps) || bps > 10000) {
    invalid("Tax rate must be between 0 and 100 percent.");
  }
  return bps;
}

export async function saveShippingRateRecord(value: unknown) {
  const input = requireRecord(value, "Shipping rate data must be an object.");
  assertOnlyKeys(
    input,
    ["rateId", "title", "status", "priceAed"],
    "Shipping rate contains unknown fields.",
  );
  const suppliedId =
    typeof input.rateId === "string" ? input.rateId.trim() : invalid("Rate ID is invalid.");
  if (suppliedId !== "" && !idPattern.test(suppliedId)) invalid("Rate ID is invalid.");
  const ref =
    suppliedId === ""
      ? db.collection("shippingRates").doc()
      : db.collection("shippingRates").doc(suppliedId);
  const title = requireText(input.title, "Shipping rate title", 120);
  if (!rateStatuses.includes(input.status as ShippingRateStatus)) {
    invalid("Shipping rate status is invalid.");
  }
  const priceFils = parseAedToFils(input.priceAed, "Shipping price");
  const now = Date.now();

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (suppliedId === "" && snapshot.exists) {
      throw new HttpsError("already-exists", "Shipping rate ID already exists.");
    }
    if (suppliedId !== "" && !snapshot.exists) {
      throw new HttpsError("not-found", "Shipping rate was not found.");
    }
    const existing = snapshot.data();
    if (
      snapshot.exists &&
      (existing === undefined ||
        Object.keys(existing).some(
          (key) =>
            ![
              "id",
              "title",
              "status",
              "priceFils",
              "freeShippingThresholdFils",
              "createdAt",
              "updatedAt",
            ].includes(key),
        ) ||
        existing.id !== ref.id ||
        typeof existing.title !== "string" ||
        !rateStatuses.includes(existing.status as ShippingRateStatus) ||
        !Number.isSafeInteger(existing.priceFils) ||
        Number(existing.priceFils) < 0 ||
        !Number.isSafeInteger(existing.createdAt) ||
        Number(existing.createdAt) <= 0 ||
        (existing.updatedAt !== undefined &&
          (!Number.isSafeInteger(existing.updatedAt) ||
            Number(existing.updatedAt) <= 0)) ||
        (existing.freeShippingThresholdFils !== undefined &&
          (!Number.isSafeInteger(existing.freeShippingThresholdFils) ||
            Number(existing.freeShippingThresholdFils) < 0)))
    ) {
      throw new HttpsError("failed-precondition", "Stored shipping rate is invalid.");
    }
    const rate = {
      id: ref.id,
      title,
      status: input.status as ShippingRateStatus,
      priceFils,
      ...(existing?.freeShippingThresholdFils === undefined
        ? {}
        : { freeShippingThresholdFils: existing.freeShippingThresholdFils }),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    transaction.set(ref, rate);
  });
  return { rateId: ref.id };
}

export async function saveStoreSettingsRecord(value: unknown) {
  const input = requireRecord(value, "Store settings must be an object.");
  assertOnlyKeys(
    input,
    ["storeName", "taxEnabled", "taxRatePercent", "freeShippingThresholdAed"],
    "Store settings contain unknown fields.",
  );
  const storeName = requireText(input.storeName, "Store name", 120);
  if (typeof input.taxEnabled !== "boolean") {
    invalid("Tax enabled must be true or false.");
  }
  const taxRateBps = parseTaxRateBps(input.taxRatePercent);
  const thresholdInput =
    typeof input.freeShippingThresholdAed === "string"
      ? input.freeShippingThresholdAed.trim()
      : invalid("Free shipping threshold must be entered in AED.");
  const freeShippingThresholdFils =
    thresholdInput === ""
      ? 0
      : parseAedToFils(thresholdInput, "Free shipping threshold");
  const ref = db.collection("settings").doc("store");
  const now = Date.now();

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const existing = snapshot.data();
    transaction.set(ref, {
      ...(existing ?? {}),
      storeName,
      currency: "AED",
      taxEnabled: input.taxEnabled,
      taxRateBps,
      freeShippingThresholdFils,
      updatedAt: now,
    });
  });
  return {
    storeName,
    currency: "AED",
    taxEnabled: input.taxEnabled,
    taxRateBps,
    freeShippingThresholdFils,
  };
}
