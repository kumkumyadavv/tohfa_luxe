import { HttpsError } from "firebase-functions/v2/https";
import type { Discount, DiscountStatus } from "@tohfa-luxe/shared";
import { db } from "./admin";
import { parseAedToFils } from "./money";

const statuses: DiscountStatus[] = ["active", "draft", "expired", "archived"];
const codePattern = /^[A-Z0-9][A-Z0-9_-]{0,63}$/;

type StoredDiscount = Discount & { usageCount: number; updatedAt?: number };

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

export function normalizeDiscountCode(value: unknown): string | undefined {
  if (value === undefined || value === "") return undefined;
  const code = requireText(value, "Discount code", 64).toUpperCase();
  if (!codePattern.test(code)) {
    invalid("Discount code can only contain letters, numbers, hyphens and underscores.");
  }
  return code;
}

function optionalTimestamp(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (!Number.isSafeInteger(value) || Number(value) <= 0) {
    invalid(`${label} is invalid.`);
  }
  return Number(value);
}

function optionalUsageLimit(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const parsed =
    typeof value === "string" && /^\d{1,9}$/.test(value)
      ? Number(value)
      : value;
  if (!Number.isSafeInteger(parsed) || Number(parsed) < 0) {
    invalid("Usage limit must be a non-negative whole number.");
  }
  return Number(parsed);
}

export function validateStoredDiscount(
  code: string,
  value: unknown,
): StoredDiscount {
  if (!isRecord(value)) {
    throw new HttpsError("failed-precondition", "Stored discount is invalid.");
  }
  const allowed = [
    "id",
    "code",
    "status",
    "type",
    "valueFils",
    "percentage",
    "usageLimit",
    "usageCount",
    "startsAt",
    "endsAt",
    "createdAt",
    "updatedAt",
  ];
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new HttpsError("failed-precondition", "Stored discount has unknown fields.");
  }
  if (
    value.id !== code ||
    value.code !== code ||
    !statuses.includes(value.status as DiscountStatus) ||
    !Number.isSafeInteger(value.createdAt) ||
    Number(value.createdAt) <= 0 ||
    (value.updatedAt !== undefined &&
      (!Number.isSafeInteger(value.updatedAt) || Number(value.updatedAt) <= 0))
  ) {
    throw new HttpsError("failed-precondition", "Stored discount fields are invalid.");
  }
  const usageCount = value.usageCount === undefined ? 0 : value.usageCount;
  if (!Number.isSafeInteger(usageCount) || Number(usageCount) < 0) {
    throw new HttpsError("failed-precondition", "Discount usage count is invalid.");
  }
  let usageLimit: number | undefined;
  if (value.usageLimit !== undefined) {
    if (!Number.isSafeInteger(value.usageLimit) || Number(value.usageLimit) < 0) {
      throw new HttpsError("failed-precondition", "Discount usage limit is invalid.");
    }
    usageLimit = Number(value.usageLimit);
  }
  let startsAt: number | undefined;
  let endsAt: number | undefined;
  for (const [field, current] of [
    ["startsAt", value.startsAt],
    ["endsAt", value.endsAt],
  ] as const) {
    if (current !== undefined) {
      if (!Number.isSafeInteger(current) || Number(current) <= 0) {
        throw new HttpsError("failed-precondition", `Discount ${field} is invalid.`);
      }
      if (field === "startsAt") startsAt = Number(current);
      else endsAt = Number(current);
    }
  }
  if (startsAt !== undefined && endsAt !== undefined && endsAt <= startsAt) {
    throw new HttpsError("failed-precondition", "Discount date range is invalid.");
  }

  const common = {
    id: code,
    code,
    status: value.status as DiscountStatus,
    ...(usageLimit === undefined ? {} : { usageLimit }),
    ...(startsAt === undefined ? {} : { startsAt }),
    ...(endsAt === undefined ? {} : { endsAt }),
    createdAt: Number(value.createdAt),
    ...(value.updatedAt === undefined ? {} : { updatedAt: Number(value.updatedAt) }),
    usageCount: Number(usageCount),
  };
  if (value.type === "fixed_amount") {
    if (
      !Number.isSafeInteger(value.valueFils) ||
      Number(value.valueFils) <= 0 ||
      value.percentage !== undefined
    ) {
      throw new HttpsError("failed-precondition", "Fixed discount value is invalid.");
    }
    return { ...common, type: "fixed_amount", valueFils: Number(value.valueFils) };
  }
  if (value.type === "percentage") {
    if (
      !Number.isSafeInteger(value.percentage) ||
      Number(value.percentage) < 1 ||
      Number(value.percentage) > 100 ||
      value.valueFils !== undefined
    ) {
      throw new HttpsError("failed-precondition", "Percentage discount value is invalid.");
    }
    return {
      ...common,
      type: "percentage",
      percentage: Number(value.percentage),
    };
  }
  throw new HttpsError("failed-precondition", "Discount type is invalid.");
}

export function assertDiscountAvailable(discount: StoredDiscount, now: number) {
  if (discount.status !== "active") {
    throw new HttpsError("failed-precondition", "Discount code is not active.");
  }
  if (discount.startsAt !== undefined && now < discount.startsAt) {
    throw new HttpsError("failed-precondition", "Discount code is not active yet.");
  }
  if (discount.endsAt !== undefined && now >= discount.endsAt) {
    throw new HttpsError("failed-precondition", "Discount code has expired.");
  }
  if (
    discount.usageLimit !== undefined &&
    discount.usageCount >= discount.usageLimit
  ) {
    throw new HttpsError("failed-precondition", "Discount usage limit has been reached.");
  }
}

export function calculateDiscountFils(
  discount: StoredDiscount,
  subtotalFils: number,
): number {
  const amount =
    discount.type === "fixed_amount"
      ? discount.valueFils
      : Number(
          (BigInt(subtotalFils) * BigInt(discount.percentage) + 50n) / 100n,
        );
  if (!Number.isSafeInteger(amount) || amount > subtotalFils) {
    invalid("Discount cannot exceed the item subtotal.");
  }
  return amount;
}

export async function saveDiscountRecord(value: unknown) {
  const input = requireRecord(value, "Discount data must be an object.");
  assertOnlyKeys(
    input,
    [
      "discountId",
      "code",
      "status",
      "type",
      "valueAed",
      "percentage",
      "usageLimit",
      "startsAt",
      "endsAt",
    ],
    "Discount data contains unknown fields.",
  );
  const code = normalizeDiscountCode(input.code);
  if (code === undefined) invalid("Discount code is required.");
  const discountId = requireText(input.discountId, "Discount ID", 64);
  if (discountId !== code && discountId !== "new") {
    invalid("Discount codes cannot be changed after creation.");
  }
  if (!statuses.includes(input.status as DiscountStatus)) {
    invalid("Discount status is invalid.");
  }
  if (!["fixed_amount", "percentage"].includes(String(input.type))) {
    invalid("Discount type is invalid.");
  }
  const type = input.type as "fixed_amount" | "percentage";
  let valueFils: number | undefined;
  let percentage: number | undefined;
  if (type === "fixed_amount") {
    valueFils = parseAedToFils(input.valueAed, "Discount value", false);
    if (input.percentage !== undefined && input.percentage !== "") {
      invalid("Fixed amount discounts cannot include a percentage.");
    }
  } else {
    if (input.valueAed !== undefined && input.valueAed !== "") {
      invalid("Percentage discounts cannot include a fixed amount.");
    }
    const parsed =
      typeof input.percentage === "string" && /^\d{1,3}$/.test(input.percentage)
        ? Number(input.percentage)
        : input.percentage;
    if (
      !Number.isSafeInteger(parsed) ||
      Number(parsed) < 1 ||
      Number(parsed) > 100
    ) {
      invalid("Percentage must be a whole number from 1 to 100.");
    }
    percentage = Number(parsed);
  }
  const usageLimit = optionalUsageLimit(input.usageLimit);
  const startsAt = optionalTimestamp(input.startsAt, "Start date");
  const endsAt = optionalTimestamp(input.endsAt, "End date");
  if (startsAt !== undefined && endsAt !== undefined && endsAt <= startsAt) {
    invalid("End date must be later than start date.");
  }
  const ref = db.collection("discounts").doc(code);
  const now = Date.now();
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (discountId === "new" && snapshot.exists) {
      throw new HttpsError("already-exists", "Discount code already exists.");
    }
    if (discountId !== "new" && !snapshot.exists) {
      throw new HttpsError("not-found", "Discount code was not found.");
    }
    const existing = snapshot.exists
      ? validateStoredDiscount(code, snapshot.data())
      : undefined;
    const discount = {
      id: code,
      code,
      status: input.status as DiscountStatus,
      type,
      ...(valueFils === undefined ? {} : { valueFils }),
      ...(percentage === undefined ? {} : { percentage }),
      ...(usageLimit === undefined ? {} : { usageLimit }),
      usageCount: existing?.usageCount ?? 0,
      ...(startsAt === undefined ? {} : { startsAt }),
      ...(endsAt === undefined ? {} : { endsAt }),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    transaction.set(ref, discount);
  });
  return { discountId: code };
}
