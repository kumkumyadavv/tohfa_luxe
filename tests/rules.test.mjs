import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  deleteObject,
  getBytes,
  ref,
  uploadBytes,
} from "firebase/storage";

const projectId = "demo-tohfa";
const emulatorHost = process.env.RULES_TEST_HOST ?? "127.0.0.1";
const firestorePort = Number(process.env.RULES_TEST_FIRESTORE_PORT ?? 18080);
const storagePort = Number(process.env.RULES_TEST_STORAGE_PORT ?? 19199);
let testEnv;

before(async () => {
  const [firestoreRules, storageRules] = await Promise.all([
    readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
    readFile(new URL("../storage.rules", import.meta.url), "utf8"),
  ]);
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: emulatorHost,
      port: firestorePort,
      rules: firestoreRules,
    },
    storage: {
      host: emulatorHost,
      port: storagePort,
      rules: storageRules,
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.clearStorage();
});

after(async () => {
  await testEnv?.cleanup();
});

test("Firestore rules start with version 2", async () => {
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.ok(rules.startsWith("rules_version = '2';"));
});

function user(uid, role) {
  return role
    ? testEnv.authenticatedContext(uid, { role })
    : testEnv.authenticatedContext(uid);
}

async function seedFirestore(documents) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all(
      documents.map(([path, data]) => setDoc(doc(db, path), data)),
    );
  });
}

async function seedStorage(path, bytes = new Uint8Array([1]), contentType = "image/png") {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await uploadBytes(ref(context.storage(), path), bytes, { contentType });
  });
}

test("products are public only when active; client writes are denied for every role", async () => {
  await seedFirestore([
    ["products/active-product", { status: "active" }],
    ["products/draft-product", { status: "draft" }],
  ]);

  const publicDb = testEnv.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(publicDb, "products/active-product")));
  await assertFails(getDoc(doc(publicDb, "products/draft-product")));
  await assertSucceeds(
    getDocs(
      query(collection(publicDb, "products"), where("status", "==", "active")),
    ),
  );
  await assertFails(getDocs(collection(publicDb, "products")));
  await assertFails(setDoc(doc(publicDb, "products/new"), { status: "active" }));

  const staffDb = user("staff-1", "staff").firestore();
  await assertSucceeds(getDoc(doc(staffDb, "products/draft-product")));
  await assertFails(setDoc(doc(staffDb, "products/new"), { status: "draft" }));
  await assertFails(
    updateDoc(doc(staffDb, "products/draft-product"), { status: "active" }),
  );
  await assertFails(deleteDoc(doc(staffDb, "products/draft-product")));

  const adminDb = user("admin-product", "admin").firestore();
  const customerDb = user("customer-product", "customer").firestore();
  await assertFails(setDoc(doc(adminDb, "products/new"), { status: "draft" }));
  await assertFails(
    updateDoc(doc(adminDb, "products/draft-product"), { status: "archived" }),
  );
  await assertFails(deleteDoc(doc(adminDb, "products/draft-product")));
  await assertFails(setDoc(doc(customerDb, "products/new"), { status: "draft" }));
  await assertFails(
    updateDoc(doc(customerDb, "products/draft-product"), { status: "active" }),
  );
  await assertFails(deleteDoc(doc(customerDb, "products/draft-product")));
  await assertFails(
    setDoc(doc(staffDb, "productHandles/new-handle"), {
      productId: "new",
      handle: "new-handle",
    }),
  );
  await assertFails(getDoc(doc(staffDb, "productHandles/new-handle")));
});

test("storefront content is public-readable while collections and menus are callable-only", async () => {
  const paths = [
    "collections/gifts",
    "menus/main",
    "pages/about",
    "posts/news",
    "redirects/old-url",
    "shippingRates/uae",
  ];
  await seedFirestore(
    paths.map((path) => [
      path,
      {
        title: "Public content",
        ...(path.startsWith("pages/") || path.startsWith("posts/")
          ? { status: "published" }
          : {}),
      },
    ]),
  );

  const publicDb = testEnv.unauthenticatedContext().firestore();
  const staffDb = user("staff-2", "staff").firestore();
  const customerDb = user("customer-2", "customer").firestore();
  for (const path of paths) {
    await assertSucceeds(getDoc(doc(publicDb, path)));
    await assertFails(setDoc(doc(customerDb, path), { title: "Forbidden" }));
    if (path.startsWith("collections/") || path.startsWith("menus/")) {
      await assertFails(setDoc(doc(staffDb, path), { title: "Updated" }));
      await assertFails(deleteDoc(doc(staffDb, path)));
      await assertFails(
        setDoc(doc(publicDb, `${path}-new`), { title: "Public write" }),
      );
      const adminDb = user(`admin-${path.split("/")[0]}`, "admin").firestore();
      await assertFails(setDoc(doc(adminDb, path), { title: "Updated" }));
    } else if (path.startsWith("shippingRates/")) {
      await assertFails(setDoc(doc(staffDb, path), { title: "Updated" }));
      await assertFails(deleteDoc(doc(staffDb, path)));
      const adminDb = user(`admin-${path.split("/")[0]}`, "admin").firestore();
      await assertFails(setDoc(doc(adminDb, path), { title: "Updated" }));
      await assertFails(deleteDoc(doc(adminDb, path)));
    } else {
      await assertSucceeds(setDoc(doc(staffDb, path), { title: "Updated" }));
    }
  }

  await seedFirestore([
    ["pages/draft-page", { title: "Draft", status: "draft" }],
    ["posts/draft-post", { title: "Draft", status: "draft" }],
    ["pages/published-page", { title: "Published", status: "published" }],
    ["posts/published-post", { title: "Published", status: "published" }],
  ]);
  await assertFails(getDoc(doc(publicDb, "pages/draft-page")));
  await assertFails(getDoc(doc(publicDb, "posts/draft-post")));
  await assertSucceeds(getDoc(doc(publicDb, "pages/published-page")));
  await assertSucceeds(getDoc(doc(publicDb, "posts/published-post")));
  await assertSucceeds(getDoc(doc(staffDb, "pages/draft-page")));
  await assertSucceeds(getDoc(doc(staffDb, "posts/draft-post")));
  await assertSucceeds(
    getDocs(
      query(collection(publicDb, "pages"), where("status", "==", "published")),
    ),
  );
  await assertFails(getDocs(collection(publicDb, "pages")));
});

test("orders are readable only by the owning customer or staff and never client-writable", async () => {
  await seedFirestore([
    ["orders/order-a", { customerUid: "customer-a" }],
    ["orders/order-b", { customerUid: "customer-b" }],
    ["orders/order-a/private/note-a", { note: "Internal note" }],
    ["orders/order-b/private/note-b", { note: "Another internal note" }],
  ]);

  const ownerDb = user("customer-a", "customer").firestore();
  const otherDb = user("customer-b", "customer").firestore();
  const staffDb = user("staff-3", "staff").firestore();
  await assertSucceeds(getDoc(doc(ownerDb, "orders/order-a")));
  await assertFails(getDoc(doc(ownerDb, "orders/order-b")));
  await assertSucceeds(
    getDocs(
      query(collection(ownerDb, "orders"), where("customerUid", "==", "customer-a")),
    ),
  );
  await assertFails(getDocs(collection(ownerDb, "orders")));
  await assertSucceeds(getDoc(doc(staffDb, "orders/order-b")));
  await assertFails(setDoc(doc(ownerDb, "orders/order-a"), { customerUid: "customer-a" }));
  await assertFails(setDoc(doc(staffDb, "orders/new"), { customerUid: "customer-a" }));
  await assertFails(
    updateDoc(doc(staffDb, "orders/order-a"), { customerUid: "customer-a" }),
  );
  await assertFails(deleteDoc(doc(staffDb, "orders/order-a")));
  await assertFails(getDoc(doc(otherDb, "orders/order-a")));
  await assertFails(getDoc(doc(ownerDb, "orders/order-a/private/note-a")));
  await assertFails(getDoc(doc(otherDb, "orders/order-b/private/note-b")));
  await assertSucceeds(getDoc(doc(staffDb, "orders/order-a/private/note-a")));
  await assertSucceeds(
    setDoc(doc(staffDb, "orders/order-a/private/note-new"), {
      note: "Staff-only note",
    }),
  );
  await assertFails(
    setDoc(doc(ownerDb, "orders/order-a/private/customer-note"), {
      note: "Client write",
    }),
  );
  await assertFails(
    getDoc(doc(staffDb, "orders/order-a/paymentRequests/request-1")),
  );
  await assertFails(
    setDoc(doc(staffDb, "orders/order-a/paymentRequests/request-1"), {
      amountFils: 100,
    }),
  );
});

test("customers can read their own profile; all profile writes go through Functions", async () => {
  await seedFirestore([
    ["customers/customer-a", { authUid: "customer-a", email: "a@example.com" }],
    ["customers/customer-b", { authUid: "customer-b", email: "b@example.com" }],
  ]);

  const ownerDb = user("customer-a", "customer").firestore();
  const staffDb = user("staff-4", "staff").firestore();
  await assertSucceeds(getDoc(doc(ownerDb, "customers/customer-a")));
  await assertFails(getDoc(doc(ownerDb, "customers/customer-b")));
  await assertFails(setDoc(doc(ownerDb, "customers/customer-a"), { authUid: "customer-a" }));
  await assertSucceeds(getDoc(doc(staffDb, "customers/customer-b")));
  await assertFails(
    setDoc(doc(staffDb, "customers/customer-a"), {
      authUid: "customer-a",
      email: "updated@example.com",
    }),
  );
  await assertFails(
    updateDoc(doc(staffDb, "customers/customer-a"), { email: "updated@example.com" }),
  );
  const adminDb = user("admin-customer", "admin").firestore();
  await assertFails(
    setDoc(doc(adminDb, "customers/customer-new"), {
      email: "new@example.com",
      authUid: "admin-customer",
    }),
  );
});

test("pricing settings are staff-readable but callable-only; locations remain admin-writable", async () => {
  const paths = [
    "discounts/sale",
    "settings/store",
    "locations/main",
  ];
  await seedFirestore(paths.map((path) => [path, { marker: true }]));

  const staffDb = user("staff-5", "staff").firestore();
  const adminDb = user("admin-1", "admin").firestore();
  const customerDb = user("customer-5", "customer").firestore();
  for (const path of paths) {
    await assertSucceeds(getDoc(doc(staffDb, path)));
    await assertFails(getDoc(doc(customerDb, path)));
    await assertFails(setDoc(doc(staffDb, path), { marker: false }));
    await assertFails(setDoc(doc(customerDb, path), { marker: false }));
    if (path.startsWith("locations/")) {
      await assertSucceeds(setDoc(doc(adminDb, path), { marker: false }));
    } else {
      await assertFails(setDoc(doc(adminDb, path), { marker: false }));
      await assertFails(deleteDoc(doc(adminDb, path)));
    }
  }
});

test("inventory is staff-readable and never client-writable, including admins", async () => {
  await seedFirestore([["inventory/product_main", { marker: true }]]);

  const staffDb = user("staff-inventory", "staff").firestore();
  const adminDb = user("admin-inventory", "admin").firestore();
  const customerDb = user("customer-inventory", "customer").firestore();

  await assertSucceeds(getDoc(doc(staffDb, "inventory/product_main")));
  await assertSucceeds(getDoc(doc(adminDb, "inventory/product_main")));
  await assertFails(getDoc(doc(customerDb, "inventory/product_main")));

  await assertFails(
    setDoc(doc(adminDb, "inventory/product_main"), { marker: false }),
  );
  await assertFails(
    setDoc(doc(adminDb, "inventory/new-product"), { marker: true }),
  );
  await assertFails(
    setDoc(doc(staffDb, "inventory/product_main"), { marker: false }),
  );
  await assertFails(
    setDoc(doc(customerDb, "inventory/product_main"), { marker: false }),
  );
});

test("draft orders are staff-readable; all client and staff writes are denied", async () => {
  await seedFirestore([["draftOrders/draft-a", { customerId: "customer-a" }]]);

  const staffDb = user("staff-6", "staff").firestore();
  const customerDb = user("customer-a", "customer").firestore();
  await assertSucceeds(getDoc(doc(staffDb, "draftOrders/draft-a")));
  await assertFails(getDoc(doc(customerDb, "draftOrders/draft-a")));
  await assertFails(setDoc(doc(staffDb, "draftOrders/new"), { status: "draft" }));
  await assertFails(setDoc(doc(customerDb, "draftOrders/new"), { status: "draft" }));
  await assertFails(getDoc(doc(staffDb, "unknownCollection/doc")));
});

test("product and collection images are public-readable; other storage paths are denied", async () => {
  await seedFirestore([
    ["products/p-1", { status: "active" }],
    ["products/p-draft", { status: "draft" }],
  ]);
  await seedStorage("products/p-1/front.png");
  await seedStorage("products/p-draft/front.png");
  await seedStorage("collections/c-1/hero.png");
  await seedStorage("private/secret.png");

  const publicStorage = testEnv.unauthenticatedContext().storage();
  const staffStorage = user("staff-image-read", "staff").storage();
  await assertSucceeds(getBytes(ref(publicStorage, "products/p-1/front.png")));
  await assertFails(getBytes(ref(publicStorage, "products/p-draft/front.png")));
  await assertSucceeds(getBytes(ref(staffStorage, "products/p-draft/front.png")));
  await assertSucceeds(getBytes(ref(publicStorage, "collections/c-1/hero.png")));
  await assertFails(getBytes(ref(publicStorage, "private/secret.png")));
  await assertFails(
    uploadBytes(ref(publicStorage, "products/p-1/public-write.png"), new Uint8Array([1]), {
      contentType: "image/png",
    }),
  );
});

test("staff image uploads must be images smaller than 5 MB; staff can delete", async () => {
  const staffStorage = user("staff-7", "staff").storage();
  const customerStorage = user("customer-storage", "customer").storage();
  const publicStorage = testEnv.unauthenticatedContext().storage();

  await assertSucceeds(
    uploadBytes(ref(staffStorage, "products/p-2/front.png"), new Uint8Array([1]), {
      contentType: "image/png",
    }),
  );
  await assertFails(
    uploadBytes(ref(staffStorage, "collections/c-2/not-image.txt"), new Uint8Array([1]), {
      contentType: "text/plain",
    }),
  );
  await assertFails(
    uploadBytes(ref(staffStorage, "collections/c-2/active-content.svg"), new Uint8Array([1]), {
      contentType: "image/svg+xml",
    }),
  );
  await assertFails(
    uploadBytes(
      ref(staffStorage, "products/p-2/too-large.png"),
      new Uint8Array(5 * 1024 * 1024),
      { contentType: "image/png" },
    ),
  );
  await assertFails(
    uploadBytes(ref(publicStorage, "products/p-2/no-role.png"), new Uint8Array([1]), {
      contentType: "image/png",
    }),
  );
  await assertFails(
    uploadBytes(ref(customerStorage, "products/p-2/customer.png"), new Uint8Array([1]), {
      contentType: "image/png",
    }),
  );
  await assertSucceeds(
    deleteObject(ref(staffStorage, "products/p-2/front.png")),
  );
});
