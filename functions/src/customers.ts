import { HttpsError } from "firebase-functions/v2/https";
import { db } from "./admin";

const customerFields = [
  "id",
  "authUid",
  "email",
  "firstName",
  "lastName",
  "phone",
  "addresses",
  "tags",
  "marketingConsent",
  "marketingConsentAt",
  "createdAt",
  "updatedAt",
];
const inputFields = [
  "customerId",
  "email",
  "firstName",
  "lastName",
  "phone",
  "addresses",
  "tags",
  "marketingConsent",
];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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

function requiredString(value: unknown, label: string, maxLength: number): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > maxLength
  ) {
    invalid(`${label} is invalid.`);
  }
  return value.trim();
}

function optionalString(
  value: unknown,
  label: string,
  maxLength: number,
): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || value.length > maxLength) {
    invalid(`${label} is invalid.`);
  }
  const normalized = value.trim();
  return normalized.length === 0 ? undefined : normalized;
}

function validateTags(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length > 20 ||
    value.some(
      (tag) =>
        typeof tag !== "string" ||
        tag.trim().length === 0 ||
        tag.length > 40,
    )
  ) {
    invalid("Customer tags are invalid.");
  }
  return value.map((tag: string) => tag.trim());
}

function validateAddresses(value: unknown) {
  if (!Array.isArray(value) || value.length > 10) {
    invalid("Customer addresses are invalid.");
  }

  return value.map((entry: unknown) => {
    const address = requireRecord(entry, "Address must be an object.");
    assertOnlyKeys(
      address,
      ["name", "phone", "line1", "line2", "city", "emirate", "country"],
      "Address contains an unknown field.",
    );

    const normalized = {
      name: requiredString(address.name, "Address name", 120),
      phone: requiredString(address.phone, "Address phone", 32),
      line1: requiredString(address.line1, "Address line 1", 200),
      city: requiredString(address.city, "Address city", 100),
      country: requiredString(address.country, "Address country", 2).toUpperCase(),
      ...(optionalString(address.line2, "Address line 2", 200) === undefined
        ? {}
        : { line2: optionalString(address.line2, "Address line 2", 200) }),
      ...(optionalString(address.emirate, "Emirate", 100) === undefined
        ? {}
        : { emirate: optionalString(address.emirate, "Emirate", 100) }),
    };
    if (!/^[A-Z]{2}$/.test(normalized.country)) {
      invalid("Address country must be a two-letter code.");
    }
    if (!/^[+0-9 ()-]+$/.test(normalized.phone)) {
      invalid("Address phone number is invalid.");
    }
    return normalized;
  });
}

export async function saveCustomerRecord(value: unknown) {
  const input = requireRecord(value, "Customer data must be an object.");
  assertOnlyKeys(input, inputFields, "Customer data contains an unknown field.");

  const customerId = requiredString(input.customerId, "Customer ID", 128);
  if (!idPattern.test(customerId)) invalid("Customer ID is invalid.");
  const email = requiredString(input.email, "Email", 254).toLowerCase();
  if (!emailPattern.test(email)) invalid("Email is invalid.");
  const firstName = optionalString(input.firstName, "First name", 80);
  const lastName = optionalString(input.lastName, "Last name", 80);
  const phone = optionalString(input.phone, "Phone", 32);
  if (phone !== undefined && !/^[+0-9 ()-]+$/.test(phone)) {
    invalid("Phone number is invalid.");
  }
  const addresses = validateAddresses(input.addresses);
  const tags = validateTags(input.tags);
  if (typeof input.marketingConsent !== "boolean") {
    invalid("Marketing consent must be true or false.");
  }

  const customerRef = db.collection("customers").doc(customerId);
  const now = Date.now();
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(customerRef);
    const existing = snapshot.exists ? snapshot.data() : undefined;
    if (existing !== undefined) {
      assertOnlyKeys(
        existing,
        customerFields,
        "Existing customer contains an unknown field; migrate it before editing.",
      );
      if (
        existing.authUid !== undefined &&
        (typeof existing.authUid !== "string" || existing.authUid.length > 128)
      ) {
        throw new HttpsError("failed-precondition", "Existing customer auth UID is invalid.");
      }
      if (
        existing.marketingConsentAt !== undefined &&
        (!Number.isSafeInteger(existing.marketingConsentAt) ||
          Number(existing.marketingConsentAt) <= 0)
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Existing marketing consent timestamp is invalid.",
        );
      }
    }

    const createdAt = existing?.createdAt ?? now;
    if (!Number.isSafeInteger(createdAt) || Number(createdAt) <= 0) {
      throw new HttpsError("failed-precondition", "Existing customer timestamp is invalid.");
    }

    const marketingConsentAt = input.marketingConsent
      ? existing?.marketingConsent === true &&
        Number.isSafeInteger(existing.marketingConsentAt)
        ? Number(existing.marketingConsentAt)
        : now
      : undefined;

    const customer = {
      id: customerId,
      email,
      addresses,
      tags,
      marketingConsent: input.marketingConsent,
      createdAt: Number(createdAt),
      updatedAt: now,
      ...(existing?.authUid === undefined ? {} : { authUid: existing.authUid }),
      ...(firstName === undefined ? {} : { firstName }),
      ...(lastName === undefined ? {} : { lastName }),
      ...(phone === undefined ? {} : { phone }),
      ...(marketingConsentAt === undefined ? {} : { marketingConsentAt }),
    };

    transaction.set(customerRef, customer);
  });

  return { customerId };
}
