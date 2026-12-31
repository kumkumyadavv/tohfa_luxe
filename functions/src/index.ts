import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { deleteProductRecord, saveProductRecord } from "./products";

function requireStaff(request: CallableRequest<unknown>) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in to manage products.");
  }

  if (!["admin", "staff"].includes(String(request.auth.token.role ?? ""))) {
    throw new HttpsError("permission-denied", "Admin or staff role is required.");
  }
}

export const saveProduct = onCall(async (request) => {
  requireStaff(request);
  return saveProductRecord(request.data);
});

export const deleteProduct = onCall(async (request) => {
  requireStaff(request);
  return deleteProductRecord(request.data);
});
