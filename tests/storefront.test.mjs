import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDocs,
  query,
  setDoc,
  where,
} from "firebase/firestore";
import {
  activeCollectionProductsQuery,
  activeProductByHandleQuery,
  activeProductsQuery,
} from "../apps/storefront/src/lib/firestore-queries.ts";
import { formatAed } from "../apps/storefront/src/lib/money.ts";

const projectId = "demo-tohfa";
const emulatorHost = process.env.RULES_TEST_HOST ?? "127.0.0.1";
const firestorePort = Number(process.env.RULES_TEST_FIRESTORE_PORT ?? 18080);
let testEnv;

before(async () => {
  const firestoreRules = await readFile(
    new URL("../firestore.rules", import.meta.url),
    "utf8",
  );
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: emulatorHost,
      port: firestorePort,
      rules: firestoreRules,
    },
  });
});

after(async () => {
  await testEnv?.cleanup();
});

test("storefront product queries always constrain results to active status", async () => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, "products/active-gift"), {
        title: "Active gift",
        handle: "active-gift",
        status: "active",
        collectionHandles: ["gifts"],
      }),
      setDoc(doc(db, "products/draft-gift"), {
        title: "Draft gift",
        handle: "draft-gift",
        status: "draft",
        collectionHandles: ["gifts"],
      }),
      setDoc(doc(db, "products/other-active"), {
        title: "Other active",
        handle: "other-active",
        status: "active",
        collectionHandles: ["home"],
      }),
    ]);
  });

  const db = testEnv.unauthenticatedContext().firestore();
  const homepage = await assertSucceeds(getDocs(activeProductsQuery(db)));
  assert.deepEqual(
    homepage.docs.map((snapshot) => snapshot.id),
    ["active-gift", "other-active"],
  );

  const collectionProducts = await assertSucceeds(
    getDocs(activeCollectionProductsQuery(db, "gifts")),
  );
  assert.deepEqual(
    collectionProducts.docs.map((snapshot) => snapshot.id),
    ["active-gift"],
  );

  const productPage = await assertSucceeds(
    getDocs(activeProductByHandleQuery(db, "active-gift")),
  );
  assert.equal(productPage.size, 1);
  assert.equal(productPage.docs[0].data().status, "active");
  const draftPage = await assertSucceeds(
    getDocs(activeProductByHandleQuery(db, "draft-gift")),
  );
  assert.equal(draftPage.empty, true);

  await assertFails(getDocs(collection(db, "products")));
  await assertFails(
    getDocs(query(collection(db, "products"), where("handle", "==", "draft-gift"))),
  );
});

test("AED price formatting preserves integer fils", () => {
  assert.equal(formatAed(0), "AED 0.00");
  assert.equal(formatAed(8550), "AED 85.50");
  assert.equal(formatAed(123456), "AED 1,234.56");
  assert.throws(() => formatAed(-1), RangeError);
  assert.throws(() => formatAed(10.5), RangeError);
});
