import { HttpsError } from "firebase-functions/v2/https";
import { db } from "./admin";
import { parseAedToFils } from "./draftOrders";

const documentIdPattern = /^[A-Za-z0-9_-]{1,128}$/;
const fulfillmentStatuses = new Set([
  "unfulfilled",
  "partially_fulfilled",
  "fulfilled",
]);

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
): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > maxLength
  ) {
    invalid(`${label} is invalid.`);
  }
  return value.trim();
}

function requireOrderId(value: unknown): string {
  const orderId = requireText(value, "Order ID", 128);
  if (!documentIdPattern.test(orderId)) invalid("Order ID is invalid.");
  return orderId;
}

function addSafe(left: number, right: number, label: string): number {
  const value = left + right;
  if (!Number.isSafeInteger(value)) {
    throw new HttpsError("failed-precondition", `${label} is invalid.`);
  }
  return value;
}

function readTimeline(order: Record<string, unknown>) {
  if (!Array.isArray(order.timeline) || order.timeline.length >= 500) {
    throw new HttpsError("failed-precondition", "Order timeline is invalid or full.");
  }
  return order.timeline;
}

function parsePaymentInput(value: unknown) {
  const input = requireRecord(value, "Payment data must be an object.");
  assertOnlyKeys(
    input,
    ["orderId", "amountAed", "reference", "idempotencyKey"],
    "Payment data contains an unknown field.",
  );
  const orderId = requireOrderId(input.orderId);
  const amountFils = parseAedToFils(input.amountAed, "Payment amount", false);
  if (amountFils <= 0) invalid("Payment amount must be greater than AED 0.");
  const reference =
    input.reference === undefined || input.reference === ""
      ? undefined
      : requireText(input.reference, "Payment reference", 120);
  const idempotencyKey = requireText(input.idempotencyKey, "Idempotency key", 128);
  if (!documentIdPattern.test(idempotencyKey)) invalid("Idempotency key is invalid.");
  return { orderId, amountFils, reference, idempotencyKey };
}

export async function recordOrderPaymentRecord(value: unknown) {
  const input = parsePaymentInput(value);
  const orderRef = db.collection("orders").doc(input.orderId);
  const requestRef = orderRef.collection("paymentRequests").doc(input.idempotencyKey);
  const paymentId = db.collection("paymentRecords").doc().id;
  const now = Date.now();
  let result = { paymentId, paymentStatus: "pending_payment", balanceFils: 0 };

  await db.runTransaction(async (transaction) => {
    const requestSnapshot = await transaction.get(requestRef);
    const orderSnapshot = await transaction.get(orderRef);
    if (requestSnapshot.exists) {
      const previous = requestSnapshot.data();
      if (
        previous === undefined ||
        previous.amountFils !== input.amountFils ||
        previous.reference !== input.reference
      ) {
        throw new HttpsError(
          "already-exists",
          "This idempotency key was already used for a different payment.",
        );
      }
      if (
        typeof previous.paymentId !== "string" ||
        !["pending_payment", "paid"].includes(String(previous.paymentStatus)) ||
        !Number.isSafeInteger(previous.balanceFils)
      ) {
        throw new HttpsError("failed-precondition", "Payment request record is invalid.");
      }
      result = {
        paymentId: previous.paymentId,
        paymentStatus: String(previous.paymentStatus),
        balanceFils: Number(previous.balanceFils),
      };
      return;
    }

    const order = orderSnapshot.data();
    if (!orderSnapshot.exists || order === undefined) {
      throw new HttpsError("not-found", "Order was not found.");
    }
    if (order.paymentStatus !== "pending_payment") {
      throw new HttpsError("failed-precondition", "Only pending orders can receive payment.");
    }
    if (
      !Number.isSafeInteger(order.totalFils) ||
      Number(order.totalFils) <= 0 ||
      !Array.isArray(order.payments) ||
      order.payments.length >= 1000
    ) {
      throw new HttpsError("failed-precondition", "Order payment data is invalid or full.");
    }
    const timeline = readTimeline(order);
    const totalFils = Number(order.totalFils);
    let recordedPayments = 0;
    for (const payment of order.payments) {
      if (
        !isRecord(payment) ||
        !["payment", "refund"].includes(String(payment.kind)) ||
        !Number.isSafeInteger(payment.amountFils) ||
        Number(payment.amountFils) <= 0
      ) {
        throw new HttpsError("failed-precondition", "Order payment history is invalid.");
      }
      if (payment.kind === "payment") {
        recordedPayments = addSafe(
          recordedPayments,
          Number(payment.amountFils),
          "Order payment history",
        );
      }
    }
    const refundedFils = order.refundedFils ?? 0;
    if (
      !Number.isSafeInteger(refundedFils) ||
      Number(refundedFils) < 0 ||
      Number(refundedFils) > recordedPayments
    ) {
      throw new HttpsError("failed-precondition", "Order refund total is invalid.");
    }
    const balanceFils = totalFils - recordedPayments + Number(refundedFils);
    if (
      balanceFils <= 0 ||
      balanceFils > totalFils ||
      (order.balanceFils !== undefined && order.balanceFils !== balanceFils)
    ) {
      throw new HttpsError("failed-precondition", "Order balance is invalid.");
    }
    if (input.amountFils > balanceFils) {
      invalid("Payment cannot exceed the remaining order balance.");
    }

    const nextBalanceFils = balanceFils - input.amountFils;
    const paymentStatus = nextBalanceFils === 0 ? "paid" : "pending_payment";
    const payment = {
      id: paymentId,
      method: "manual",
      kind: "payment",
      amountFils: input.amountFils,
      ...(input.reference === undefined ? {} : { reference: input.reference }),
      createdAt: now,
    };
    transaction.update(orderRef, {
      payments: [...order.payments, payment],
      paymentStatus,
      balanceFils: nextBalanceFils,
      timeline: [
        ...timeline,
        {
          type: "payment",
          message: paymentStatus === "paid"
            ? "Remaining manual payment recorded; order paid"
            : "Manual payment recorded",
          createdAt: now,
        },
      ],
      updatedAt: now,
    });
    transaction.create(requestRef, {
      amountFils: input.amountFils,
      ...(input.reference === undefined ? {} : { reference: input.reference }),
      paymentId,
      paymentStatus,
      balanceFils: nextBalanceFils,
      createdAt: now,
    });
    result = { paymentId, paymentStatus, balanceFils: nextBalanceFils };
  });

  return result;
}

export async function updateOrderFulfillmentRecord(value: unknown) {
  const input = requireRecord(value, "Fulfillment data must be an object.");
  assertOnlyKeys(
    input,
    ["orderId", "fulfillmentStatus"],
    "Fulfillment data contains an unknown field.",
  );
  const orderId = requireOrderId(input.orderId);
  const fulfillmentStatus = requireText(
    input.fulfillmentStatus,
    "Fulfillment status",
    32,
  );
  if (!fulfillmentStatuses.has(fulfillmentStatus)) {
    invalid("Fulfillment status is invalid.");
  }

  const orderRef = db.collection("orders").doc(orderId);
  const now = Date.now();
  let updated = false;
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(orderRef);
    const order = snapshot.data();
    if (!snapshot.exists || order === undefined) {
      throw new HttpsError("not-found", "Order was not found.");
    }
    if (
      typeof order.fulfillmentStatus !== "string" ||
      !fulfillmentStatuses.has(order.fulfillmentStatus)
    ) {
      throw new HttpsError("failed-precondition", "Current fulfillment status is invalid.");
    }
    if (order.fulfillmentStatus === fulfillmentStatus) return;
    const timeline = readTimeline(order);
    transaction.update(orderRef, {
      fulfillmentStatus,
      timeline: [
        ...timeline,
        {
          type: "fulfillment",
          message: `Fulfillment status changed to ${fulfillmentStatus.replaceAll("_", " ")}`,
          createdAt: now,
        },
      ],
      updatedAt: now,
    });
    updated = true;
  });
  return { orderId, fulfillmentStatus, updated };
}

export async function addOrderPrivateNoteRecord(value: unknown, authorUid: string) {
  const input = requireRecord(value, "Private note data must be an object.");
  assertOnlyKeys(input, ["orderId", "note"], "Private note contains an unknown field.");
  const orderId = requireOrderId(input.orderId);
  const note = requireText(input.note, "Private note", 2000);
  const orderRef = db.collection("orders").doc(orderId);
  const noteRef = orderRef.collection("private").doc();
  const now = Date.now();

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(orderRef);
    const order = snapshot.data();
    if (!snapshot.exists || order === undefined) {
      throw new HttpsError("not-found", "Order was not found.");
    }
    const timeline = readTimeline(order);
    transaction.create(noteRef, { note, authorUid, createdAt: now });
    transaction.update(orderRef, {
      timeline: [
        ...timeline,
        { type: "private_note", message: "Private note added", createdAt: now },
      ],
      updatedAt: now,
    });
  });

  return { noteId: noteRef.id };
}
