import { FieldPath, type Transaction } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import type { Collection, Menu, MenuItem } from "@tohfa-luxe/shared";
import { db } from "./admin";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
const maxManualProducts = 5000;
const maxChildren = 100;
const maxProductCollections = 50;
const productPageSize = 450;
const generationRef = db.doc("catalogMetadata/collectionGeneration");

type CatalogCollection = Collection & {
  productIds: string[];
  legacyProductIds?: boolean;
  createdAt?: number;
  updatedAt?: number;
};

type CatalogContext = {
  generation: number;
  collections: Map<string, CatalogCollection>;
};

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

function requireSlug(value: unknown, label: string): string {
  const slug = requireText(value, label, 120);
  if (!slugPattern.test(slug)) invalid(`${label} must be a lowercase URL slug.`);
  return slug;
}

function requireStringList(
  value: unknown,
  label: string,
  maxItems: number,
  itemPattern: RegExp,
): string[] {
  if (
    !Array.isArray(value) ||
    value.length > maxItems ||
    value.some(
      (item) =>
        typeof item !== "string" ||
        item.length === 0 ||
        item.length > 128 ||
        item.trim() !== item ||
        !itemPattern.test(item),
    ) ||
    new Set(value).size !== value.length
  ) {
    invalid(`${label} is invalid.`);
  }
  return value;
}

function readGeneration(value: unknown): number {
  if (value === undefined) return 0;
  if (!isRecord(value)) {
    throw new HttpsError("failed-precondition", "Collection generation is invalid.");
  }
  const generation = value.generation;
  if (!Number.isSafeInteger(generation) || Number(generation) < 0) {
    throw new HttpsError("failed-precondition", "Collection generation is invalid.");
  }
  return Number(generation);
}

function isGenerationConflict(error: unknown): boolean {
  return error instanceof HttpsError && error.code === "aborted";
}

function validateStoredCollection(
  handle: string,
  value: unknown,
): CatalogCollection {
  const collection = requireRecord(value, `Collection ${handle} is invalid.`);
  assertOnlyKeys(
    collection,
    [
      "title",
      "handle",
      "description",
      "image",
      "seo",
      "kind",
      "children",
      "productIds",
      "rules",
      "createdAt",
      "updatedAt",
    ],
    `Collection ${handle} contains unknown fields.`,
  );
  const storedHandle = requireSlug(collection.handle, "Stored collection handle");
  if (storedHandle !== handle) {
    throw new HttpsError("failed-precondition", `Collection ${handle} handle does not match its ID.`);
  }
  if (!["manual", "parent", "smart"].includes(String(collection.kind))) {
    throw new HttpsError("failed-precondition", `Collection ${handle} kind is invalid.`);
  }
  const kind = collection.kind as Collection["kind"];
  const children = requireStringList(collection.children, "Collection children", maxChildren, slugPattern);
  const productIds = requireStringList(
    collection.productIds ?? [],
    "Collection product IDs",
    maxManualProducts,
    idPattern,
  );
  if (kind === "manual" && children.length > 0) {
    throw new HttpsError("failed-precondition", "Manual collections cannot contain child collections.");
  }
  if (kind === "parent" && productIds.length > 0) {
    throw new HttpsError("failed-precondition", "Parent collections derive products from their children.");
  }

  const result: CatalogCollection = {
    title: requireText(collection.title, "Collection title", 120),
    handle: storedHandle,
    kind,
    children,
    productIds,
  };
  if (kind === "manual" && !("productIds" in collection)) {
    result.legacyProductIds = true;
  }
  if (collection.description !== undefined) {
    result.description = requireText(collection.description, "Collection description", 5000, true);
  }
  if (collection.image !== undefined) {
    result.image = requireText(collection.image, "Collection image", 500, true);
  }
  if (collection.seo !== undefined) {
    const seo = requireRecord(collection.seo, "Collection SEO must be an object.");
    assertOnlyKeys(seo, ["title", "description"], "Collection SEO contains unknown fields.");
    result.seo = {
      ...(seo.title === undefined
        ? {}
        : { title: requireText(seo.title, "SEO title", 160, true) }),
      ...(seo.description === undefined
        ? {}
        : { description: requireText(seo.description, "SEO description", 320, true) }),
    };
  }
  if (kind === "smart" && collection.rules !== undefined && !Array.isArray(collection.rules)) {
    throw new HttpsError("failed-precondition", "Stored smart collection rules are invalid.");
  }
  for (const field of ["createdAt", "updatedAt"] as const) {
    const timestamp = collection[field];
    if (timestamp !== undefined) {
      if (!Number.isSafeInteger(timestamp) || Number(timestamp) <= 0) {
        throw new HttpsError("failed-precondition", `Collection ${field} is invalid.`);
      }
      result[field] = Number(timestamp);
    }
  }
  if (kind === "smart" && Array.isArray(collection.rules)) {
    result.rules = collection.rules as Collection["rules"];
  }
  return result;
}

export async function loadCatalogContext(
  includeLegacyManualProducts = false,
): Promise<CatalogContext> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const before = await generationRef.get();
    const snapshot = await db.collection("collections").get();
    const after = await generationRef.get();
    const beforeGeneration = readGeneration(before.data());
    const afterGeneration = readGeneration(after.data());
    if (beforeGeneration !== afterGeneration) continue;

    const collections = new Map<string, CatalogCollection>();
    const legacyManualHandles = new Set<string>();
    for (const document of snapshot.docs) {
      const stored = document.data();
      const collection = validateStoredCollection(document.id, stored);
      collections.set(document.id, collection);
      if (collection.kind === "manual" && !("productIds" in stored)) {
        legacyManualHandles.add(document.id);
      }
    }
    if (includeLegacyManualProducts && legacyManualHandles.size > 0) {
      const products = await db.collection("products").get();
      for (const product of products.docs) {
        const handles = product.data().collectionHandles;
        if (!Array.isArray(handles)) continue;
        for (const handle of handles) {
          if (!legacyManualHandles.has(handle)) continue;
          const collection = collections.get(handle);
          if (collection !== undefined) collection.productIds.push(product.id);
        }
      }
      for (const handle of legacyManualHandles) {
        const collection = collections.get(handle);
        if (collection !== undefined) collection.productIds.sort();
      }
    }
    return { generation: afterGeneration, collections };
  }
  throw new HttpsError("aborted", "Catalog changed repeatedly; retry the operation.");
}

export async function assertCatalogGeneration(
  transaction: Transaction,
  expectedGeneration: number,
) {
  const snapshot = await transaction.get(generationRef);
  if (readGeneration(snapshot.data()) !== expectedGeneration) {
    throw new HttpsError("aborted", "Catalog changed during the operation.");
  }
}

function resolveCollectionProductIds(
  collections: Map<string, CatalogCollection>,
): Map<string, Set<string>> {
  const resolved = new Map<string, Set<string>>();
  const visiting = new Set<string>();

  function visit(handle: string): Set<string> {
    const cached = resolved.get(handle);
    if (cached !== undefined) return cached;
    if (visiting.has(handle)) {
      invalid(`Parent collections contain a circular child reference at "${handle}".`);
    }
    const collection = collections.get(handle);
    if (collection === undefined) {
      invalid(`Child collection "${handle}" does not exist.`);
    }
    if (collection.kind === "smart") {
      invalid(`Smart collection "${handle}" cannot be used until smart rules are supported.`);
    }

    visiting.add(handle);
    const productIds = new Set<string>();
    if (collection.kind === "manual") {
      collection.productIds.forEach((productId) => productIds.add(productId));
    } else {
      for (const childHandle of collection.children) {
        if (childHandle === handle) {
          invalid(`Collection "${handle}" cannot contain itself.`);
        }
        const child = collections.get(childHandle);
        if (child === undefined) invalid(`Child collection "${childHandle}" does not exist.`);
        if (child.kind === "smart") {
          invalid(`Smart collection "${childHandle}" cannot be a parent child.`);
        }
        for (const productId of visit(childHandle)) productIds.add(productId);
      }
    }
    visiting.delete(handle);
    resolved.set(handle, productIds);
    return productIds;
  }

  for (const [handle, collection] of collections) {
    if (collection.kind !== "smart") visit(handle);
  }
  return resolved;
}

function buildProductCollectionMap(
  collections: Map<string, CatalogCollection>,
): Map<string, string[]> {
  const productIdsByCollection = resolveCollectionProductIds(collections);
  const handlesByProduct = new Map<string, Set<string>>();
  for (const [handle, productIds] of productIdsByCollection) {
    for (const productId of productIds) {
      const handles = handlesByProduct.get(productId) ?? new Set<string>();
      handles.add(handle);
      if (handles.size > maxProductCollections) {
        invalid(`Product ${productId} belongs to more than ${maxProductCollections} collections.`);
      }
      handlesByProduct.set(productId, handles);
    }
  }
  return new Map(
    Array.from(handlesByProduct, ([productId, handles]) => [
      productId,
      Array.from(handles).sort(),
    ]),
  );
}

export function collectionHandlesForProduct(
  productId: string,
  context: CatalogContext,
  previousHandles?: unknown,
): string[] {
  const collections = new Map(context.collections);
  if (Array.isArray(previousHandles)) {
    for (const previousHandle of previousHandles) {
      if (typeof previousHandle !== "string") continue;
      const collection = collections.get(previousHandle);
      if (collection?.kind === "manual" && collection.legacyProductIds) {
        collections.set(previousHandle, {
          ...collection,
          productIds: [...collection.productIds, productId],
        });
      }
    }
  }
  return buildProductCollectionMap(collections).get(productId) ?? [];
}

function parseCollectionInput(value: unknown) {
  const input = requireRecord(value, "Collection data must be an object.");
  assertOnlyKeys(
    input,
    ["collectionId", "title", "handle", "description", "kind", "children", "productIds"],
    "Collection data contains an unknown field.",
  );
  const collectionId = requireText(input.collectionId, "Collection ID", 128, true);
  if (collectionId !== "" && !slugPattern.test(collectionId)) {
    invalid("Collection ID is invalid.");
  }
  const handle = requireSlug(input.handle, "Collection handle");
  if (collectionId !== "" && collectionId !== handle) {
    invalid("Collection handles cannot be changed after creation.");
  }
  if (!["manual", "parent"].includes(String(input.kind))) {
    invalid("Only manual and parent collections are supported.");
  }
  const kind = input.kind as "manual" | "parent";
  const children = requireStringList(input.children, "Collection children", maxChildren, slugPattern);
  const productIds = requireStringList(
    input.productIds,
    "Collection product IDs",
    maxManualProducts,
    idPattern,
  );
  if (kind === "manual" && children.length > 0) {
    invalid("Manual collections cannot contain child collections.");
  }
  if (kind === "parent" && productIds.length > 0) {
    invalid("Parent collections derive products from their children.");
  }
  return {
    collectionId,
    handle,
    title: requireText(input.title, "Collection title", 120),
    description: requireText(input.description, "Collection description", 5000, true),
    kind,
    children,
    productIds,
  };
}

export async function saveCollectionRecord(value: unknown) {
  const input = parseCollectionInput(value);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const context = await loadCatalogContext(true);
    const existing = context.collections.get(input.handle);
    if (input.collectionId === "" && existing !== undefined) {
      throw new HttpsError("already-exists", "That collection handle is already in use.");
    }
    if (input.collectionId !== "" && existing === undefined) {
      throw new HttpsError("not-found", "Collection was not found.");
    }
    if (existing?.kind === "smart") {
      throw new HttpsError("failed-precondition", "Smart collections are not editable yet.");
    }

    const nextCollection: CatalogCollection = {
      title: input.title,
      handle: input.handle,
      description: input.description,
      kind: input.kind,
      children: input.children,
      productIds: input.productIds,
      ...(existing?.image === undefined ? {} : { image: existing.image }),
      ...(existing?.seo === undefined ? {} : { seo: existing.seo }),
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    };
    const nextCollections = new Map(context.collections);
    nextCollections.set(input.handle, nextCollection);
    buildProductCollectionMap(nextCollections);

    const collectionRef = db.collection("collections").doc(input.handle);
    if (!Number.isSafeInteger(context.generation + 1)) {
      throw new HttpsError("failed-precondition", "Collection generation is exhausted.");
    }
    const nextGeneration = context.generation + 1;
    try {
      await db.runTransaction(async (transaction) => {
        await assertCatalogGeneration(transaction, context.generation);
        const current = await transaction.get(collectionRef);
        if (input.collectionId === "" && current.exists) {
          throw new HttpsError("already-exists", "That collection handle is already in use.");
        }
        if (input.collectionId !== "" && !current.exists) {
          throw new HttpsError("not-found", "Collection was not found.");
        }
        transaction.set(collectionRef, nextCollection);
        transaction.set(generationRef, {
          generation: nextGeneration,
          updatedAt: Date.now(),
        });
      });
    } catch (error) {
      if (isGenerationConflict(error)) continue;
      throw error;
    }
    await recomputeAllProductCollectionHandles();
    return { collectionHandle: input.handle };
  }
  throw new HttpsError("aborted", "Catalog changed repeatedly; retry saving the collection.");
}

export async function recomputeAllProductCollectionHandles() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const context = await loadCatalogContext(true);
    const handlesByProduct = buildProductCollectionMap(context.collections);
    let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
    let restart = false;

    try {
      while (true) {
        let productsQuery = db
          .collection("products")
          .orderBy(FieldPath.documentId())
          .limit(productPageSize);
        if (cursor !== undefined) productsQuery = productsQuery.startAfter(cursor);
        const page = await productsQuery.get();
        if (page.empty) break;

        await db.runTransaction(async (transaction) => {
          await assertCatalogGeneration(transaction, context.generation);
          const currentProducts = await Promise.all(
            page.docs.map((product) => transaction.get(product.ref)),
          );
          currentProducts.forEach((product, index) => {
            if (!product.exists) return;
            const desired = handlesByProduct.get(product.id) ?? [];
            const current = product.data()?.collectionHandles;
            if (
              Array.isArray(current) &&
              current.length === desired.length &&
              current.every((handle, handleIndex) => handle === desired[handleIndex])
            ) {
              return;
            }
            transaction.update(product.ref, { collectionHandles: desired });
          });
        });
        cursor = page.docs[page.docs.length - 1];
      }
      return;
    } catch (error) {
      if (!isGenerationConflict(error)) throw error;
      restart = true;
    }
    if (!restart) return;
  }
  throw new HttpsError("aborted", "Catalog kept changing; product memberships need another sync.");
}

function parseMenuItems(value: unknown): MenuItem[] {
  let nodeCount = 0;
  function parse(itemsValue: unknown, depth: number): MenuItem[] {
    if (!Array.isArray(itemsValue) || itemsValue.length > 100 || depth > 4) {
      invalid("Menu items are invalid or too deeply nested.");
    }
    return itemsValue.map((itemValue) => {
      nodeCount += 1;
      if (nodeCount > 300) invalid("Menu cannot contain more than 300 items.");
      const item = requireRecord(itemValue, "Menu item must be an object.");
      assertOnlyKeys(item, ["title", "url", "children"], "Menu item contains unknown fields.");
      const url = requireText(item.url, "Menu item URL", 500);
      if (!/^(?:\/(?!\/)|https?:\/\/)/i.test(url)) {
        invalid("Menu item URL must be a site path or HTTP(S) URL.");
      }
      const children =
        item.children === undefined ? undefined : parse(item.children, depth + 1);
      return {
        title: requireText(item.title, "Menu item title", 100),
        url,
        ...(children === undefined || children.length === 0 ? {} : { children }),
      };
    });
  }
  return parse(value, 0);
}

export async function saveMenuRecord(value: unknown) {
  const input = requireRecord(value, "Menu data must be an object.");
  assertOnlyKeys(
    input,
    ["menuId", "title", "handle", "items"],
    "Menu data contains unknown fields.",
  );
  const menuId = requireText(input.menuId, "Menu ID", 120, true);
  const handle = requireSlug(input.handle, "Menu handle");
  if (menuId !== "" && menuId !== handle) {
    invalid("Menu handles cannot be changed after creation.");
  }
  const title = requireText(input.title, "Menu title", 120);
  const items = parseMenuItems(input.items);
  const menuRef = db.collection("menus").doc(handle);
  const now = Date.now();
  let createdAt = now;

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(menuRef);
    if (menuId === "" && snapshot.exists) {
      throw new HttpsError("already-exists", "That menu handle is already in use.");
    }
    if (menuId !== "" && !snapshot.exists) {
      throw new HttpsError("not-found", "Menu was not found.");
    }
    if (snapshot.exists) {
      const existing = snapshot.data();
      if (
        existing === undefined ||
        Object.keys(existing).some(
          (key) => !["title", "handle", "items", "createdAt", "updatedAt"].includes(key),
        ) ||
        existing.handle !== handle ||
        !Number.isSafeInteger(existing.createdAt)
      ) {
        throw new HttpsError("failed-precondition", "Stored menu data is invalid.");
      }
      createdAt = Number(existing.createdAt);
    }
    const menu: Menu & { createdAt: number; updatedAt: number } = {
      title,
      handle,
      items,
      createdAt,
      updatedAt: now,
    };
    transaction.set(menuRef, menu);
  });
  return { menuHandle: handle };
}
