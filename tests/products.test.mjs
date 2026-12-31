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
let saveProduct;
let deleteProduct;
let saveCollection;

before(async () => {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:18080";

  adminApp =
    getApps().find((app) => app.name === "products-test-admin") ??
    initializeAdminApp({ projectId }, "products-test-admin");
  adminAuth = getAdminAuth(adminApp);
  db = getFirestore(adminApp);

  clientApp = initializeClientApp(
    {
      apiKey: "demo-api-key",
      authDomain: `${projectId}.firebaseapp.com`,
      projectId,
      appId: "products-test-client",
    },
    "products-test-client",
  );
  clientAuth = initializeAuth(clientApp, { persistence: inMemoryPersistence });
  connectAuthEmulator(clientAuth, "http://127.0.0.1:9099", {
    disableWarnings: true,
  });
  const functions = getFunctions(clientApp, "us-central1");
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  saveProduct = httpsCallable(functions, "saveProduct");
  deleteProduct = httpsCallable(functions, "deleteProduct");
  saveCollection = httpsCallable(functions, "saveCollection");
});

after(async () => {
  await signOut(clientAuth);
  if (clientApp) await deleteApp(clientApp);
  await adminApp?.delete();
});

async function createUser(role) {
  const email = `${role}-${crypto.randomUUID()}@example.test`;
  const user = await adminAuth.createUser({ email, password });
  await adminAuth.setCustomUserClaims(user.uid, { role });
  return email;
}

test("callables enforce staff roles, reserve handles atomically, and preserve edits", async () => {
  await assert.rejects(
    saveProduct({}),
    (error) => error.code === "functions/unauthenticated",
  );

  const customerEmail = await createUser("customer");
  await signInWithEmailAndPassword(clientAuth, customerEmail, password);
  await assert.rejects(
    deleteProduct({ productId: "missing" }),
    (error) => error.code === "functions/permission-denied",
  );

  const staffEmail = await createUser("staff");
  await signOut(clientAuth);
  await signInWithEmailAndPassword(clientAuth, staffEmail, password);

  const newProduct = {
    productId: "product-one",
    title: "Gift Box",
    handle: "gift-box",
    status: "draft",
    productType: "Gift",
    tags: ["gift"],
    priceAed: "85.50",
    compareAtAed: "",
    images: ["products/product-one/front.webp"],
    description: "Gift-ready packaging",
    isPersonalizable: true,
    seo: { title: "Gift Box SEO", description: "A thoughtful gift" },
  };
  await saveCollection({
    collectionId: "",
    title: "Gifts",
    handle: "gifts",
    description: "",
    kind: "manual",
    children: [],
    productIds: ["product-one"],
  });
  await assert.rejects(
    saveProduct({ ...newProduct, unexpected: true }),
    (error) => error.code === "functions/invalid-argument",
  );
  await assert.rejects(
    saveProduct({ ...newProduct, collectionHandles: ["forged"] }),
    (error) => error.code === "functions/invalid-argument",
  );
  await assert.rejects(
    saveProduct({ ...newProduct, priceAed: "85.501" }),
    (error) => error.code === "functions/invalid-argument",
  );
  await saveProduct(newProduct);

  const firstSnapshot = await db.doc("products/product-one").get();
  assert.equal(firstSnapshot.data().priceFils, 8550);
  assert.deepEqual(firstSnapshot.data().collectionHandles, ["gifts"]);
  assert.deepEqual(firstSnapshot.data().images, newProduct.images);
  assert.equal(firstSnapshot.data().seo.title, "Gift Box SEO");
  const createdAt = firstSnapshot.data().createdAt;

  await assert.rejects(
    saveProduct({
      ...newProduct,
      productId: "product-two",
      images: ["products/product-two/front.webp"],
    }),
    (error) => error.code === "functions/already-exists",
  );

  await saveProduct({
    productId: "product-one",
    title: "Gift Box Updated",
    handle: "gift-box-updated",
    status: "active",
    productType: "Gift",
    tags: ["gift", "personalized"],
    priceAed: "100",
    compareAtAed: "125.00",
    images: [],
    description: "Updated description",
    isPersonalizable: true,
  });
  const updatedSnapshot = await db.doc("products/product-one").get();
  assert.equal(updatedSnapshot.data().priceFils, 10000);
  assert.equal(updatedSnapshot.data().compareAtFils, 12500);
  assert.equal(updatedSnapshot.data().createdAt, createdAt);
  assert.deepEqual(updatedSnapshot.data().images, newProduct.images);
  assert.deepEqual(updatedSnapshot.data().collectionHandles, ["gifts"]);
  assert.deepEqual(updatedSnapshot.data().seo, newProduct.seo);
  assert.equal((await db.doc("productHandles/gift-box").get()).exists, false);
  assert.equal(
    (await db.doc("productHandles/gift-box-updated").get()).data().productId,
    "product-one",
  );

  await deleteProduct({ productId: "product-one" });
  assert.equal((await db.doc("products/product-one").get()).exists, false);
  assert.equal((await db.doc("productHandles/gift-box-updated").get()).exists, false);
  assert.deepEqual((await db.doc("collections/gifts").get()).data().productIds, []);
});
