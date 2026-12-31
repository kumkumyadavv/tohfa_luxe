import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { deleteApp, initializeApp as initializeClientApp } from "firebase/app";
import {
  connectAuthEmulator,
  inMemoryPersistence,
  initializeAuth,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { getApps, initializeApp as initializeAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const projectId = "demo-tohfa";
const password = "emulator-password";
let adminApp;
let clientApp;
let adminAuth;
let clientAuth;
let db;
let saveCustomer;
let saveDiscount;
let saveShippingRate;
let saveStoreSettings;
let saveDraftOrder;
let convertDraftOrder;
let recordOrderPayment;
let updateOrderFulfillment;
let addOrderPrivateNote;

before(async () => {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:18080";

  adminApp =
    getApps().find((app) => app.name === "admin-workflows-test-admin") ??
    initializeAdminApp({ projectId }, "admin-workflows-test-admin");
  adminAuth = getAdminAuth(adminApp);
  db = getFirestore(adminApp);

  clientApp = initializeClientApp(
    {
      apiKey: "demo-api-key",
      authDomain: `${projectId}.firebaseapp.com`,
      projectId,
      appId: "admin-workflows-test-client",
    },
    "admin-workflows-test-client",
  );
  clientAuth = initializeAuth(clientApp, { persistence: inMemoryPersistence });
  connectAuthEmulator(clientAuth, "http://127.0.0.1:9099", {
    disableWarnings: true,
  });
  const functions = getFunctions(clientApp, "us-central1");
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  saveCustomer = httpsCallable(functions, "saveCustomer");
  saveDiscount = httpsCallable(functions, "saveDiscount");
  saveShippingRate = httpsCallable(functions, "saveShippingRate");
  saveStoreSettings = httpsCallable(functions, "saveStoreSettings");
  saveDraftOrder = httpsCallable(functions, "saveDraftOrder");
  convertDraftOrder = httpsCallable(functions, "convertDraftOrder");
  recordOrderPayment = httpsCallable(functions, "recordOrderPayment");
  updateOrderFulfillment = httpsCallable(functions, "updateOrderFulfillment");
  addOrderPrivateNote = httpsCallable(functions, "addOrderPrivateNote");
});

after(async () => {
  if (clientAuth) await signOut(clientAuth);
  if (clientApp) await deleteApp(clientApp);
  await adminApp?.delete();
});

async function createUser(role) {
  const email = `${role}-${crypto.randomUUID()}@example.test`;
  const user = await adminAuth.createUser({ email, password });
  await adminAuth.setCustomUserClaims(user.uid, { role });
  return email;
}

test("customer and draft callables validate input and convert exactly once", async () => {
  await assert.rejects(
    saveCustomer({}),
    (error) => error.code === "functions/unauthenticated",
  );
  await assert.rejects(
    saveDraftOrder({}),
    (error) => error.code === "functions/unauthenticated",
  );
  await assert.rejects(
    convertDraftOrder({}),
    (error) => error.code === "functions/unauthenticated",
  );
  await assert.rejects(
    recordOrderPayment({}),
    (error) => error.code === "functions/unauthenticated",
  );
  await assert.rejects(
    updateOrderFulfillment({}),
    (error) => error.code === "functions/unauthenticated",
  );
  await assert.rejects(
    addOrderPrivateNote({}),
    (error) => error.code === "functions/unauthenticated",
  );

  const customerRoleEmail = await createUser("customer");
  await signInWithEmailAndPassword(clientAuth, customerRoleEmail, password);
  await assert.rejects(
    saveCustomer({}),
    (error) => error.code === "functions/permission-denied",
  );
  await assert.rejects(
    recordOrderPayment({}),
    (error) => error.code === "functions/permission-denied",
  );
  await assert.rejects(
    updateOrderFulfillment({}),
    (error) => error.code === "functions/permission-denied",
  );
  await assert.rejects(
    addOrderPrivateNote({}),
    (error) => error.code === "functions/permission-denied",
  );

  const staffEmail = await createUser("staff");
  await signOut(clientAuth);
  await signInWithEmailAndPassword(clientAuth, staffEmail, password);

  const customerInput = {
    customerId: "customer-one",
    email: "buyer@example.com",
    firstName: "Buyer",
    lastName: "One",
    phone: "+971 50 123 4567",
    addresses: [
      {
        name: "Buyer One",
        phone: "+971 50 123 4567",
        line1: "1 Example Street",
        city: "Dubai",
        emirate: "Dubai",
        country: "AE",
      },
    ],
    tags: ["vip"],
    marketingConsent: true,
  };
  await assert.rejects(
    saveCustomer({ ...customerInput, isAdmin: true }),
    (error) => error.code === "functions/invalid-argument",
  );
  await saveCustomer(customerInput);

  let customer = (await db.doc("customers/customer-one").get()).data();
  const consentAt = customer.marketingConsentAt;
  await db.doc("customers/customer-one").update({ authUid: "buyer-auth-uid" });

  await saveCustomer({ ...customerInput, firstName: "Updated" });
  customer = (await db.doc("customers/customer-one").get()).data();
  assert.equal(customer.createdAt > 0, true);
  assert.equal(customer.marketingConsentAt, consentAt);
  assert.equal(customer.authUid, "buyer-auth-uid");

  await db.doc("products/product-one").set({
    title: "Gift Box",
    handle: "gift-box",
    status: "active",
    productType: "Gift",
    tags: [],
    priceFils: 8550,
    images: ["products/product-one/front.webp"],
    description: "",
    isPersonalizable: false,
    createdAt: Date.now(),
    collectionHandles: [],
  });
  await db.doc("inventory/product-one_main").set({ quantity: 7, marker: "unchanged" });

  const draftInput = {
    draftId: "draft-one",
    customerId: "customer-one",
    items: [
      { kind: "product", productId: "product-one", quantity: 2 },
      { kind: "custom", title: "Gift wrap", priceAed: "20.00", quantity: 1 },
    ],
    discountAed: "10.00",
    shippingAed: "5.00",
    note: "Leave at reception",
  };
  await assert.rejects(
    saveDraftOrder({ ...draftInput, totalFils: 1 }),
    (error) => error.code === "functions/invalid-argument",
  );
  await assert.rejects(
    saveDraftOrder({
      ...draftInput,
      items: [{ kind: "product", productId: "product-one", quantity: 2, unitPriceFils: 1 }],
    }),
    (error) => error.code === "functions/invalid-argument",
  );

  await saveDraftOrder(draftInput);
  let draft = (await db.doc("draftOrders/draft-one").get()).data();
  assert.equal(draft.subtotalFils, 19100);
  assert.equal(draft.discountFils, 1000);
  assert.equal(draft.shippingFils, 500);
  assert.equal(draft.taxFils, 0);
  assert.equal(draft.totalFils, 18600);
  assert.equal(draft.items[0].unitPriceFils, 8550);
  assert.equal(draft.items[1].unitPriceFils, 2000);
  assert.deepEqual(draft.shippingAddress, customer.addresses[0]);

  await db.doc("settings/store").set({
    storeName: "Tohfa Luxe",
    currency: "AED",
    taxEnabled: true,
    taxRateBps: 500,
    updatedAt: Date.now(),
  });
  await saveDraftOrder(draftInput);
  draft = (await db.doc("draftOrders/draft-one").get()).data();
  assert.equal(draft.taxFils, 930);
  assert.equal(draft.totalFils, 19530);

  const conversions = await Promise.allSettled([
    convertDraftOrder({
      draftId: "draft-one",
      paymentAed: "10.00",
      paymentReference: "cash-receipt-1",
    }),
    convertDraftOrder({
      draftId: "draft-one",
      paymentAed: "10.00",
      paymentReference: "cash-receipt-1",
    }),
  ]);
  const successful = conversions.filter((result) => result.status === "fulfilled");
  const rejected = conversions.filter((result) => result.status === "rejected");
  assert.equal(successful.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, "functions/failed-precondition");

  const conversion = successful[0].value.data;
  const order = (await db.doc(`orders/${conversion.orderId}`).get()).data();
  assert.equal(order.orderNumber, "TL-000001");
  assert.equal(order.source, "draft");
  assert.equal(order.totalFils, 19530);
  assert.equal(order.paymentStatus, "pending_payment");
  assert.equal(order.customerUid, "buyer-auth-uid");
  assert.equal(order.payments.length, 1);
  assert.equal(order.payments[0].method, "manual");
  assert.equal(order.payments[0].amountFils, 1000);
  assert.equal(order.payments[0].reference, "cash-receipt-1");
  assert.equal(order.balanceFils, 18530);
  const privateNote = (
    await db.doc(`orders/${conversion.orderId}/private/draft-note`).get()
  ).data();
  assert.equal(privateNote.note, "Leave at reception");
  assert.equal(privateNote.authorUid.length > 0, true);

  const convertedDraft = (await db.doc("draftOrders/draft-one").get()).data();
  assert.equal(convertedDraft.status, "completed");
  assert.equal(convertedDraft.orderId, conversion.orderId);
  const inventory = (await db.doc("inventory/product-one_main").get()).data();
  assert.equal(inventory.quantity, 7);
  assert.equal(inventory.marker, "unchanged");
  assert.equal((await db.collection("orders").get()).size, 1);

  const paymentInput = {
    orderId: conversion.orderId,
    amountAed: "50.00",
    reference: "second-payment",
    idempotencyKey: "payment-request-1",
  };
  const duplicatePayments = await Promise.all([
    recordOrderPayment(paymentInput),
    recordOrderPayment(paymentInput),
  ]);
  assert.equal(
    duplicatePayments[0].data.paymentId,
    duplicatePayments[1].data.paymentId,
  );
  assert.equal(duplicatePayments[0].data.paymentStatus, "pending_payment");
  assert.equal(duplicatePayments[0].data.balanceFils, 13530);
  await assert.rejects(
    recordOrderPayment({ ...paymentInput, amountAed: "51.00" }),
    (error) => error.code === "functions/already-exists",
  );
  await assert.rejects(
    recordOrderPayment({
      orderId: conversion.orderId,
      amountAed: "150.00",
      idempotencyKey: "payment-request-over",
    }),
    (error) => error.code === "functions/invalid-argument",
  );
  const finalPayment = await recordOrderPayment({
    orderId: conversion.orderId,
    amountAed: "135.30",
    idempotencyKey: "payment-request-final",
  });
  assert.equal(finalPayment.data.paymentStatus, "paid");
  assert.equal(finalPayment.data.balanceFils, 0);

  await assert.rejects(
    updateOrderFulfillment({
      orderId: conversion.orderId,
      fulfillmentStatus: "shipped",
    }),
    (error) => error.code === "functions/invalid-argument",
  );
  await updateOrderFulfillment({
    orderId: conversion.orderId,
    fulfillmentStatus: "fulfilled",
  });
  await addOrderPrivateNote({
    orderId: conversion.orderId,
    note: "Packed and handed to courier",
  });

  const updatedOrder = (await db.doc(`orders/${conversion.orderId}`).get()).data();
  assert.equal(updatedOrder.paymentStatus, "paid");
  assert.equal(updatedOrder.balanceFils, 0);
  assert.equal(updatedOrder.payments.length, 3);
  assert.equal(updatedOrder.fulfillmentStatus, "fulfilled");
  assert.equal(updatedOrder.timeline.at(-1).type, "private_note");
  const noteSnapshot = await db
    .collection(`orders/${conversion.orderId}/private`)
    .where("note", "==", "Packed and handed to courier")
    .get();
  assert.equal(noteSnapshot.size, 1);
  assert.equal(noteSnapshot.docs[0].data().authorUid.length > 0, true);
});

test("admin pricing callables calculate coupons and shipping; usage is consumed once transactionally", async () => {
  await signOut(clientAuth);
  const staffEmail = await createUser("staff");
  await signInWithEmailAndPassword(clientAuth, staffEmail, password);
  for (const callable of [saveDiscount, saveShippingRate, saveStoreSettings]) {
    await assert.rejects(
      callable({}),
      (error) => error.code === "functions/permission-denied",
    );
  }

  await signOut(clientAuth);
  const adminEmail = await createUser("admin");
  await signInWithEmailAndPassword(clientAuth, adminEmail, password);

  await saveStoreSettings({
    storeName: "Tohfa Luxe",
    taxEnabled: false,
    taxRatePercent: "0",
    freeShippingThresholdAed: "96.00",
  });
  const rateResult = await saveShippingRate({
    rateId: "",
    title: "UAE standard",
    status: "active",
    priceAed: "7.00",
  });
  const rateId = rateResult.data.rateId;
  assert.equal((await db.doc(`shippingRates/${rateId}`).get()).data().priceFils, 700);
  await saveShippingRate({
    rateId,
    title: "UAE standard",
    status: "inactive",
    priceAed: "8.00",
  });
  assert.equal((await db.doc(`shippingRates/${rateId}`).get()).data().priceFils, 800);

  const now = Date.now();
  await saveDiscount({
    discountId: "new",
    code: "save10",
    status: "active",
    type: "percentage",
    percentage: "10",
    usageLimit: "1",
    startsAt: now - 60_000,
    endsAt: now + 60 * 60_000,
  });
  const storedDiscount = (await db.doc("discounts/SAVE10").get()).data();
  assert.equal(storedDiscount.code, "SAVE10");
  assert.equal(storedDiscount.usageCount, 0);
  await assert.rejects(
    saveDiscount({
      discountId: "new",
      code: "SAVE10",
      status: "active",
      type: "fixed_amount",
      valueAed: "1.00",
    }),
    (error) => error.code === "functions/already-exists",
  );
  await assert.rejects(
    saveDiscount({
      discountId: "new",
      code: "BAD-DISCOUNT",
      status: "active",
      type: "fixed_amount",
      valueAed: "1.00",
      extraField: true,
    }),
    (error) => error.code === "functions/invalid-argument",
  );
  await saveDiscount({
    discountId: "new",
    code: "TOO-MUCH",
    status: "active",
    type: "fixed_amount",
    valueAed: "101.00",
  });
  await saveDiscount({
    discountId: "new",
    code: "FIVE-OFF",
    status: "active",
    type: "fixed_amount",
    valueAed: "5.00",
  });
  await saveDiscount({
    discountId: "new",
    code: "FUTURE",
    status: "active",
    type: "percentage",
    percentage: "10",
    startsAt: now + 60 * 60_000,
  });

  await db.doc("products/coupon-product").set({
    title: "Coupon product",
    handle: "coupon-product",
    status: "active",
    productType: "Gift",
    tags: [],
    priceFils: 10000,
    images: [],
    description: "",
    isPersonalizable: false,
    createdAt: now,
    collectionHandles: [],
  });

  const couponDraft = (draftId, discountCode = "SAVE10") => ({
    draftId,
    items: [{ kind: "product", productId: "coupon-product", quantity: 1 }],
    discountAed: "0.00",
    discountCode,
    shippingAed: "7.00",
    note: "",
  });
  await saveDraftOrder(couponDraft("fixed-discount-draft", "FIVE-OFF"));
  let fixedDraft = (await db.doc("draftOrders/fixed-discount-draft").get()).data();
  assert.equal(fixedDraft.discountFils, 500);
  assert.equal(fixedDraft.shippingFils, 700);
  assert.equal(fixedDraft.totalFils, 10200);

  await assert.rejects(
    saveDraftOrder(couponDraft("too-much-draft", "TOO-MUCH")),
    (error) => error.code === "functions/invalid-argument",
  );
  await assert.rejects(
    saveDraftOrder(couponDraft("future-draft", "FUTURE")),
    (error) => error.code === "functions/failed-precondition",
  );
  await saveDraftOrder(couponDraft("coupon-draft-a"));
  let draft = (await db.doc("draftOrders/coupon-draft-a").get()).data();
  assert.equal(draft.shippingFils, 700);
  await saveStoreSettings({
    storeName: "Tohfa Luxe",
    taxEnabled: false,
    taxRatePercent: "0",
    freeShippingThresholdAed: "80.00",
  });
  await saveDraftOrder(couponDraft("coupon-draft-a"));
  draft = (await db.doc("draftOrders/coupon-draft-a").get()).data();
  assert.equal(draft.discountFils, 1000);
  assert.equal(draft.shippingInputFils, 700);
  assert.equal(draft.shippingFils, 0);
  assert.equal(draft.totalFils, 9000);
  await saveDraftOrder(couponDraft("coupon-draft-b"));

  const conversions = await Promise.allSettled([
    convertDraftOrder({ draftId: "coupon-draft-a", paymentAed: "90.00" }),
    convertDraftOrder({ draftId: "coupon-draft-b", paymentAed: "90.00" }),
  ]);
  const successful = conversions.filter((result) => result.status === "fulfilled");
  const rejected = conversions.filter((result) => result.status === "rejected");
  assert.equal(successful.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, "functions/failed-precondition");
  const finalDiscount = (await db.doc("discounts/SAVE10").get()).data();
  assert.equal(finalDiscount.usageCount, 1);
  const redemptions = await Promise.all([
    db.doc("discounts/SAVE10/redemptions/coupon-draft-a").get(),
    db.doc("discounts/SAVE10/redemptions/coupon-draft-b").get(),
  ]);
  assert.equal(redemptions.filter((snapshot) => snapshot.exists).length, 1);
});
