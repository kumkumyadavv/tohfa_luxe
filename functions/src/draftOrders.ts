import { HttpsError } from "firebase-functions/v2/https";
import { db } from "./admin";

const maxItems = 50;
const maxQuantity = 1000;
const draftFields = [
  "id",
  "orderId",
  "customerId",
  "email",
  "phone",
  "shippingAddress",
  "billingAddress",
  "note",
  "discountCode",
  "items",
  "subtotalFils",
  "discountFils",
  "shippingFils",
  "taxFils",
  "totalFils",
  "status",
  "createdAt",
  "updatedAt",
];
const slugOrIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type DraftLineInput =
  | { kind: "product"; productId: string; quantity: number }
  | { kind: "custom"; title: string; priceAed: string; quantity: number };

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

function requireText(
  value: unknown,
  label: string,
  maxLength: number,
  allowEmpty = false,
): string {
  if (
    typeof value !== "string" ||
    value.length > maxLength ||
    (!allowEmpty && value.trim().length === 0)
  ) {
    invalid(`${label} is invalid.`);
  }
  return value.trim();
}

export function parseAedToFils(value: unknown, label: string, allowZero = true): number {
  if (typeof value !== "string") invalid(`${label} must be entered in AED.`);
  const match = /^(0|[1-9]\d{0,8})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) invalid(`${label} must have at most two decimal places.`);
  const fils = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(fils) || (!allowZero && fils <= 0)) {
    invalid(`${label} is out of range.`);
  }
  return fils;
}

function requireFils(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) {
    throw new HttpsError("failed-precondition", `${label} is invalid.`);
  }
  return Number(value);
}

function parseLine(value: unknown): DraftLineInput {
  const line = requireRecord(value, "Draft item must be an object.");
  if (line.kind === "product") {
    assertOnlyKeys(line, ["kind", "productId", "quantity"], "Product item has unknown fields.");
    const productId = requireText(line.productId, "Product ID", 128);
    if (!slugOrIdPattern.test(productId)) invalid("Product ID is invalid.");
    return {
      kind: "product",
      productId,
      quantity: requireQuantity(line.quantity),
    };
  }

  if (line.kind === "custom") {
    assertOnlyKeys(line, ["kind", "title", "priceAed", "quantity"], "Custom item has unknown fields.");
    return {
      kind: "custom",
      title: requireText(line.title, "Custom item title", 120),
      priceAed: requireText(line.priceAed, "Custom item price", 20),
      quantity: requireQuantity(line.quantity),
    };
  }

  return invalid("Draft item kind must be product or custom.");
}

function requireQuantity(value: unknown): number {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < 1 ||
    Number(value) > maxQuantity
  ) {
    invalid(`Quantity must be an integer between 1 and ${maxQuantity}.`);
  }
  return Number(value);
}

function validateSettings(value: Record<string, unknown> | undefined) {
  if (value === undefined) return { taxEnabled: false, taxRateBps: 0 };
  if (
    typeof value.taxEnabled !== "boolean" ||
    !Number.isSafeInteger(value.taxRateBps) ||
    Number(value.taxRateBps) < 0 ||
    Number(value.taxRateBps) > 10000
  ) {
    throw new HttpsError("failed-precondition", "Store tax settings are invalid.");
  }
  return { taxEnabled: value.taxEnabled, taxRateBps: Number(value.taxRateBps) };
}

function validateAddress(value: unknown) {
  const address = requireRecord(value, "Draft address is invalid.");
  assertOnlyKeys(
    address,
    ["name", "phone", "line1", "line2", "city", "emirate", "country"],
    "Draft address contains an unknown field.",
  );
  const country = requireText(address.country, "Address country", 2).toUpperCase();
  const phone = requireText(address.phone, "Address phone", 32);
  if (!/^[A-Z]{2}$/.test(country) || !/^[+0-9 ()-]+$/.test(phone)) {
    invalid("Draft address is invalid.");
  }
  const line2 = optionalContact(address.line2, "Address line 2", 200);
  const emirate = optionalContact(address.emirate, "Address emirate", 100);
  return {
    name: requireText(address.name, "Address name", 120),
    phone,
    line1: requireText(address.line1, "Address line 1", 200),
    city: requireText(address.city, "Address city", 100),
    country,
    ...(line2 === undefined ? {} : { line2 }),
    ...(emirate === undefined ? {} : { emirate }),
  };
}

function addSafe(left: number, right: number, label: string) {
  const total = left + right;
  if (!Number.isSafeInteger(total)) invalid(`${label} is too large.`);
  return total;
}

function validateDraftInput(value: unknown) {
  const input = requireRecord(value, "Draft order data must be an object.");
  assertOnlyKeys(
    input,
    ["draftId", "customerId", "email", "phone", "items", "discountAed", "shippingAed", "note"],
    "Draft order contains an unknown field.",
  );

  const draftId = requireText(input.draftId, "Draft ID", 128);
  if (!slugOrIdPattern.test(draftId)) invalid("Draft ID is invalid.");

  const customerId =
    input.customerId === undefined || input.customerId === ""
      ? undefined
      : requireText(input.customerId, "Customer ID", 128);
  if (customerId !== undefined && !slugOrIdPattern.test(customerId)) {
    invalid("Customer ID is invalid.");
  }
  const email = optionalContact(input.email, "Email", 254);
  const phone = optionalContact(input.phone, "Phone", 32);
  if (email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    invalid("Email is invalid.");
  }
  if (phone !== undefined && !/^[+0-9 ()-]+$/.test(phone)) {
    invalid("Phone number is invalid.");
  }
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > maxItems) {
    invalid(`Draft must have between 1 and ${maxItems} items.`);
  }
  const items = input.items.map(parseLine);
  const discountFils = parseAedToFils(input.discountAed, "Discount");
  const shippingFils = parseAedToFils(input.shippingAed, "Shipping");
  const note = requireText(input.note ?? "", "Note", 2000, true);

  return {
    draftId,
    customerId,
    email,
    phone,
    items,
    discountFils,
    shippingFils,
    note,
  };
}

function optionalContact(value: unknown, label: string, maxLength: number) {
  if (value === undefined || value === "") return undefined;
  return requireText(value, label, maxLength);
}

export async function saveDraftOrderRecord(value: unknown) {
  const input = validateDraftInput(value);
  const draftRef = db.collection("draftOrders").doc(input.draftId);
  const settingsRef = db.collection("settings").doc("store");
  const customerRef =
    input.customerId === undefined
      ? undefined
      : db.collection("customers").doc(input.customerId);
  const productRefs = new Map(
    input.items
      .filter((item): item is Extract<DraftLineInput, { kind: "product" }> => item.kind === "product")
      .map((item) => [item.productId, db.collection("products").doc(item.productId)]),
  );
  const now = Date.now();
  let totals = { subtotalFils: 0, discountFils: 0, shippingFils: 0, taxFils: 0, totalFils: 0 };

  await db.runTransaction(async (transaction) => {
    const draftSnapshot = await transaction.get(draftRef);
    const settingsSnapshot = await transaction.get(settingsRef);
    const customerSnapshot =
      customerRef === undefined ? undefined : await transaction.get(customerRef);
    const productSnapshots = await Promise.all(
      Array.from(productRefs.values()).map((productRef) => transaction.get(productRef)),
    );
    const existing = draftSnapshot.exists ? draftSnapshot.data() : undefined;
    if (
      existing !== undefined &&
      (existing.status !== "draft" || existing.orderId !== undefined)
    ) {
      throw new HttpsError("failed-precondition", "Only unconverted drafts can be edited.");
    }
    if (existing !== undefined) {
      assertOnlyKeys(
        existing,
        draftFields,
        "Existing draft contains an unknown field; migrate it before editing.",
      );
      if (
        !Number.isSafeInteger(existing.createdAt) ||
        Number(existing.createdAt) <= 0
      ) {
        throw new HttpsError("failed-precondition", "Existing draft timestamp is invalid.");
      }
    }
    if (customerSnapshot !== undefined && !customerSnapshot.exists) {
      throw new HttpsError("not-found", "Selected customer was not found.");
    }

    const settings = validateSettings(
      settingsSnapshot.exists ? settingsSnapshot.data() : undefined,
    );
    const productsById = new Map<string, Record<string, unknown>>();
    Array.from(productRefs.keys()).forEach((productId, index) => {
      const snapshot = productSnapshots[index];
      if (snapshot === undefined || !snapshot.exists) {
        throw new HttpsError("not-found", `Product ${productId} was not found.`);
      }
      const product = snapshot.data();
      if (product === undefined) {
        throw new HttpsError("not-found", `Product ${productId} was not found.`);
      }
      if (
        typeof product.title !== "string" ||
        !Number.isSafeInteger(product.priceFils) ||
        Number(product.priceFils) <= 0
      ) {
        throw new HttpsError("failed-precondition", `Product ${productId} data is invalid.`);
      }
      productsById.set(productId, product);
    });

    const orderItems = input.items.map((item) => {
      if (item.kind === "custom") {
        return {
          title: item.title,
          unitPriceFils: parseAedToFils(item.priceAed, "Custom item price", false),
          quantity: item.quantity,
        };
      }

      const product = productsById.get(item.productId);
      if (product === undefined) {
        throw new HttpsError("failed-precondition", "Product data was not loaded.");
      }
      return {
        productId: item.productId,
        title: product.title as string,
        unitPriceFils: Number(product.priceFils),
        quantity: item.quantity,
        ...(Array.isArray(product.images) && typeof product.images[0] === "string"
          ? { image: product.images[0] }
          : {}),
      };
    });

    let subtotalFils = 0;
    for (const item of orderItems) {
      const lineTotal = item.unitPriceFils * item.quantity;
      if (!Number.isSafeInteger(lineTotal)) invalid("Draft line total is too large.");
      subtotalFils = addSafe(subtotalFils, lineTotal, "Draft subtotal");
    }
    if (input.discountFils > subtotalFils) {
      invalid("Discount cannot exceed the item subtotal.");
    }
    const taxableFils = addSafe(
      subtotalFils - input.discountFils,
      input.shippingFils,
      "Taxable amount",
    );
    const taxFils = settings.taxEnabled
      ? Number(
          (BigInt(taxableFils) * BigInt(settings.taxRateBps) + 5000n) / 10000n,
        )
      : 0;
    if (!Number.isSafeInteger(taxFils)) invalid("Draft tax is too large.");
    const totalFils = addSafe(taxableFils, taxFils, "Draft total");
    totals = {
      subtotalFils,
      discountFils: input.discountFils,
      shippingFils: input.shippingFils,
      taxFils,
      totalFils,
    };

    const customer = customerSnapshot?.data();
    const email = customer?.email ?? input.email;
    const phone = customer?.phone ?? input.phone;
    const customerIsUnchanged =
      input.customerId === (typeof existing?.customerId === "string" ? existing.customerId : undefined);
    const shippingAddress =
      Array.isArray(customer?.addresses) && customer.addresses.length > 0
        ? validateAddress(customer.addresses[0])
        : !customerIsUnchanged || existing?.shippingAddress === undefined
          ? undefined
          : validateAddress(existing.shippingAddress);
    const billingAddress =
      existing?.billingAddress === undefined
        ? undefined
        : validateAddress(existing.billingAddress);
    const discountCode =
      existing?.discountCode === undefined || existing.discountCode === ""
        ? undefined
        : requireText(existing.discountCode, "Discount code", 100);
    const draft = {
      id: input.draftId,
      ...(input.customerId === undefined ? {} : { customerId: input.customerId }),
      ...(email === undefined ? {} : { email }),
      ...(phone === undefined ? {} : { phone }),
      ...(shippingAddress === undefined ? {} : { shippingAddress }),
      ...(billingAddress === undefined ? {} : { billingAddress }),
      ...(discountCode === undefined ? {} : { discountCode }),
      ...(input.note.length === 0 ? {} : { note: input.note }),
      items: orderItems,
      ...totals,
      status: "draft",
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    transaction.set(draftRef, draft);
  });

  return { draftId: input.draftId, totals };
}

export async function convertDraftOrderRecord(value: unknown, authorUid: string) {
  const input = requireRecord(value, "Conversion data must be an object.");
  assertOnlyKeys(
    input,
    ["draftId", "paymentAed", "paymentReference"],
    "Conversion data contains an unknown field.",
  );
  const draftId = requireText(input.draftId, "Draft ID", 128);
  if (!slugOrIdPattern.test(draftId)) invalid("Draft ID is invalid.");
  const paymentFils = parseAedToFils(input.paymentAed, "Manual payment", false);
  if (paymentFils <= 0) invalid("Manual payment must be greater than AED 0.");
  const paymentReference = optionalContact(input.paymentReference, "Payment reference", 120);

  const draftRef = db.collection("draftOrders").doc(draftId);
  const counterRef = db.collection("counters").doc("orders");
  const orderRef = db.collection("orders").doc();
  const paymentId = db.collection("paymentRecords").doc().id;
  const now = Date.now();
  let result = { orderId: orderRef.id, orderNumber: "" };

  await db.runTransaction(async (transaction) => {
    const draftSnapshot = await transaction.get(draftRef);
    const counterSnapshot = await transaction.get(counterRef);
    const draft = draftSnapshot.data();
    if (!draftSnapshot.exists || draft === undefined) {
      throw new HttpsError("not-found", "Draft order was not found.");
    }
    if (draft.status !== "draft" || draft.orderId !== undefined) {
      throw new HttpsError("failed-precondition", "Draft order has already been converted.");
    }
    if (
      !Array.isArray(draft.items) ||
      draft.items.length === 0 ||
      draft.items.length > maxItems
    ) {
      throw new HttpsError("failed-precondition", "Draft items are invalid.");
    }
    const subtotalFils = requireFils(draft.subtotalFils, "Subtotal");
    const discountFils = requireFils(draft.discountFils, "Discount");
    const shippingFils = requireFils(draft.shippingFils, "Shipping");
    const taxFils = requireFils(draft.taxFils, "Tax");
    const totalFils = requireFils(draft.totalFils, "Total");
    if (
      discountFils > subtotalFils ||
      !Number.isSafeInteger(
        subtotalFils - discountFils + shippingFils + taxFils,
      ) ||
      totalFils !== subtotalFils - discountFils + shippingFils + taxFils ||
      paymentFils > totalFils
    ) {
      throw new HttpsError("failed-precondition", "Draft totals or payment amount are invalid.");
    }

    const existingCounter = counterSnapshot.exists
      ? counterSnapshot.data()?.nextOrderNumber
      : 1;
    if (
      !Number.isSafeInteger(existingCounter) ||
      Number(existingCounter) < 1 ||
      Number(existingCounter) >= Number.MAX_SAFE_INTEGER
    ) {
      throw new HttpsError("failed-precondition", "Order number counter is invalid.");
    }
    const nextOrderNumber = Number(existingCounter);
    const orderNumber = `TL-${String(nextOrderNumber).padStart(6, "0")}`;

    let customerUid: string | undefined;
    if (typeof draft.customerId === "string") {
      const customerSnapshot = await transaction.get(
        db.collection("customers").doc(draft.customerId),
      );
      customerUid =
        typeof customerSnapshot.data()?.authUid === "string"
          ? customerSnapshot.data()?.authUid
          : undefined;
    }

    const payment = {
      id: paymentId,
      method: "manual",
      kind: "payment",
      amountFils: paymentFils,
      ...(paymentReference === undefined ? {} : { reference: paymentReference }),
      createdAt: now,
    };
    const order = {
      id: orderRef.id,
      orderNumber,
      ...(typeof draft.customerId === "string" ? { customerId: draft.customerId } : {}),
      ...(customerUid === undefined ? {} : { customerUid }),
      ...(typeof draft.email === "string" ? { email: draft.email } : {}),
      ...(typeof draft.phone === "string" ? { phone: draft.phone } : {}),
      ...(draft.shippingAddress === undefined
        ? {}
        : { shippingAddress: draft.shippingAddress }),
      source: "draft",
      items: draft.items,
      payments: [payment],
      subtotalFils,
      discountFils,
      shippingFils,
      taxFils,
      totalFils,
      refundedFils: 0,
      balanceFils: totalFils - paymentFils,
      paymentStatus: paymentFils === totalFils ? "paid" : "pending_payment",
      fulfillmentStatus: "unfulfilled",
      timeline: [
        {
          type: "created",
          message: "Converted from draft order",
          createdAt: now,
        },
        {
          type: "payment",
          message:
            paymentFils === totalFils
              ? "Manual payment recorded"
              : "Partial manual payment recorded",
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    transaction.create(orderRef, order);
    transaction.update(draftRef, {
      status: "completed",
      orderId: orderRef.id,
      updatedAt: now,
    });
    if (typeof draft.note === "string" && draft.note.length > 0) {
      transaction.create(orderRef.collection("private").doc("draft-note"), {
        note: draft.note,
        authorUid,
        createdAt: now,
      });
    }
    transaction.set(counterRef, {
      nextOrderNumber: nextOrderNumber + 1,
      updatedAt: now,
    });
    result = { orderId: orderRef.id, orderNumber };
  });

  return result;
}
