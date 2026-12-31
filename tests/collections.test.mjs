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
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from "firebase/functions";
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
let saveCollection;
let saveMenu;

before(async () => {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
  process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:18080";

  adminApp =
    getApps().find((app) => app.name === "collections-test-admin") ??
    initializeAdminApp({ projectId }, "collections-test-admin");
  adminAuth = getAdminAuth(adminApp);
  db = getFirestore(adminApp);

  clientApp = initializeClientApp(
    {
      apiKey: "demo-api-key",
      authDomain: `${projectId}.firebaseapp.com`,
      projectId,
      appId: "collections-test-client",
    },
    "collections-test-client",
  );
  clientAuth = initializeAuth(clientApp, { persistence: inMemoryPersistence });
  connectAuthEmulator(clientAuth, "http://127.0.0.1:9099", {
    disableWarnings: true,
  });
  const functions = getFunctions(clientApp, "us-central1");
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  saveCollection = httpsCallable(functions, "saveCollection");
  saveMenu = httpsCallable(functions, "saveMenu");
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

async function seedProducts(productIds) {
  for (let offset = 0; offset < productIds.length; offset += 450) {
    const batch = db.batch();
    for (const productId of productIds.slice(offset, offset + 450)) {
      batch.set(db.doc(`products/${productId}`), {
        title: productId,
        handle: productId,
        status: "active",
        collectionHandles: [],
      });
    }
    await batch.commit();
  }
}

function collectionInput({
  collectionId = "",
  handle,
  kind = "manual",
  productIds = [],
  children = [],
}) {
  return {
    collectionId,
    title: handle.replaceAll("-", " "),
    handle,
    description: "",
    kind,
    children,
    productIds,
  };
}

test("collections and menus are staff-managed; parent memberships are safe and chunked", async () => {
  await assert.rejects(
    saveCollection(collectionInput({ handle: "gifts" })),
    (error) => error.code === "functions/unauthenticated",
  );
  await assert.rejects(
    saveMenu({ menuId: "", title: "Main", handle: "main", items: [] }),
    (error) => error.code === "functions/unauthenticated",
  );

  const customerEmail = await createUser("customer");
  await signInWithEmailAndPassword(clientAuth, customerEmail, password);
  await assert.rejects(
    saveCollection(collectionInput({ handle: "gifts" })),
    (error) => error.code === "functions/permission-denied",
  );
  await assert.rejects(
    saveMenu({ menuId: "", title: "Main", handle: "main", items: [] }),
    (error) => error.code === "functions/permission-denied",
  );

  const staffEmail = await createUser("staff");
  await signOut(clientAuth);
  await signInWithEmailAndPassword(clientAuth, staffEmail, password);

  await seedProducts(["item-a", "item-b"]);
  await saveCollection(
    collectionInput({ handle: "gifts", productIds: ["item-a", "item-b"] }),
  );
  await saveCollection(
    collectionInput({ handle: "parent-a", kind: "parent", children: ["gifts"] }),
  );
  await saveCollection(
    collectionInput({
      handle: "parent-b",
      kind: "parent",
      children: ["parent-a"],
    }),
  );

  let item = (await db.doc("products/item-a").get()).data();
  assert.deepEqual(item.collectionHandles, ["gifts", "parent-a", "parent-b"]);
  await assert.rejects(
    saveCollection(
      collectionInput({
        collectionId: "parent-a",
        handle: "parent-a",
        kind: "parent",
        children: ["parent-b"],
      }),
    ),
    (error) => error.code === "functions/invalid-argument",
  );
  await assert.rejects(
    saveCollection(
      collectionInput({
        handle: "parent-self",
        kind: "parent",
        children: ["parent-self"],
      }),
    ),
    (error) => error.code === "functions/invalid-argument",
  );
  await assert.rejects(
    saveCollection(
      collectionInput({
        handle: "parent-missing",
        kind: "parent",
        children: ["missing"],
      }),
    ),
    (error) => error.code === "functions/invalid-argument",
  );
  await assert.rejects(
    saveCollection(
      collectionInput({
        handle: "smart-not-supported",
        kind: "smart",
      }),
    ),
    (error) => error.code === "functions/invalid-argument",
  );
  assert.deepEqual(
    (await db.doc("collections/parent-a").get()).data().children,
    ["gifts"],
  );

  const bulkProductIds = Array.from(
    { length: 500 },
    (_, index) => `bulk-${String(index).padStart(4, "0")}`,
  );
  await seedProducts(bulkProductIds);
  const allProductIds = ["item-a", "item-b", ...bulkProductIds];
  await saveCollection(
    collectionInput({
      collectionId: "gifts",
      handle: "gifts",
      productIds: allProductIds,
    }),
  );
  const allProducts = await db.collection("products").get();
  assert.equal(allProducts.size, 502);
  for (const product of allProducts.docs) {
    assert.deepEqual(product.data().collectionHandles, [
      "gifts",
      "parent-a",
      "parent-b",
    ]);
  }

  await saveCollection(
    collectionInput({
      collectionId: "gifts",
      handle: "gifts",
      productIds: bulkProductIds,
    }),
  );
  item = (await db.doc("products/item-a").get()).data();
  assert.deepEqual(item.collectionHandles, []);

  await assert.rejects(
    saveCollection({
      ...collectionInput({ handle: "invalid" }),
      isAdmin: true,
    }),
    (error) => error.code === "functions/invalid-argument",
  );
  await saveMenu({
    menuId: "",
    title: "Main navigation",
    handle: "main",
    items: [
      {
        title: "Gifts",
        url: "/collections/gifts",
        children: [{ title: "All gifts", url: "/collections/all-gifts" }],
      },
    ],
  });
  await saveMenu({
    menuId: "main",
    title: "Store navigation",
    handle: "main",
    items: [{ title: "Home", url: "/" }],
  });
  assert.equal((await db.doc("menus/main").get()).data().title, "Store navigation");
  await assert.rejects(
    saveMenu({
      menuId: "main",
      title: "Invalid menu",
      handle: "main",
      items: [{ title: "Bad URL", url: "javascript:alert(1)" }],
    }),
    (error) => error.code === "functions/invalid-argument",
  );
});
