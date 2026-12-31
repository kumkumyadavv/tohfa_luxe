import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { saveCollectionRecord, saveMenuRecord } from "./collections";
import { saveCustomerRecord } from "./customers";
import { saveDiscountRecord } from "./discounts";
import {
  convertDraftOrderRecord,
  saveDraftOrderRecord,
} from "./draftOrders";
import {
  addOrderPrivateNoteRecord,
  recordOrderPaymentRecord,
  updateOrderFulfillmentRecord,
} from "./orders";
import { deleteProductRecord, saveProductRecord } from "./products";
import {
  saveShippingRateRecord,
  saveStoreSettingsRecord,
} from "./storeSettings";

function requireStaff(request: CallableRequest<unknown>) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in to manage admin records.");
  }
  if (!["admin", "staff"].includes(String(request.auth.token.role ?? ""))) {
    throw new HttpsError("permission-denied", "Admin or staff role is required.");
  }

  return request.auth.uid;
}

function requireAdmin(request: CallableRequest<unknown>) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in to manage store settings.");
  }
  if (request.auth.token.role !== "admin") {
    throw new HttpsError("permission-denied", "Admin role is required.");
  }
  return request.auth.uid;
}

export const saveProduct = onCall(async (request) => {
  requireStaff(request);
  return saveProductRecord(request.data);
});

export const deleteProduct = onCall(async (request) => {
  requireStaff(request);
  return deleteProductRecord(request.data);
});

export const saveCustomer = onCall(async (request) => {
  requireStaff(request);
  return saveCustomerRecord(request.data);
});

export const saveCollection = onCall(async (request) => {
  requireStaff(request);
  return saveCollectionRecord(request.data);
});

export const saveMenu = onCall(async (request) => {
  requireStaff(request);
  return saveMenuRecord(request.data);
});

export const saveDiscount = onCall(async (request) => {
  requireAdmin(request);
  return saveDiscountRecord(request.data);
});

export const saveShippingRate = onCall(async (request) => {
  requireAdmin(request);
  return saveShippingRateRecord(request.data);
});

export const saveStoreSettings = onCall(async (request) => {
  requireAdmin(request);
  return saveStoreSettingsRecord(request.data);
});

export const saveDraftOrder = onCall(async (request) => {
  requireStaff(request);
  return saveDraftOrderRecord(request.data);
});

export const convertDraftOrder = onCall(async (request) => {
  const authorUid = requireStaff(request);
  return convertDraftOrderRecord(request.data, authorUid);
});

export const recordOrderPayment = onCall(async (request) => {
  requireStaff(request);
  return recordOrderPaymentRecord(request.data);
});

export const updateOrderFulfillment = onCall(async (request) => {
  requireStaff(request);
  return updateOrderFulfillmentRecord(request.data);
});

export const addOrderPrivateNote = onCall(async (request) => {
  const authorUid = requireStaff(request);
  return addOrderPrivateNoteRecord(request.data, authorUid);
});
