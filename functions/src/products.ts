import { HttpsError } from "firebase-functions/v2/https";
import { db } from "./admin";
import {
  assertCatalogGeneration,
  collectionHandlesForProduct,
  loadCatalogContext,
  recomputeAllProductCollectionHandles,
} from "./collections";
const productFields = [
  "title",
  "handle",
  "status",
  "productType",
  "tags",
  "priceFils",
  "compareAtFils",
  "images",
  "description",
  "isPersonalizable",
  "seo",
  "createdAt",
  "collectionHandles",
];
const inputFields = [
  "productId",
  "title",
  "handle",
  "status",
  "productType",
  "tags",
  "priceAed",
  "compareAtAed",
  "images",
  "description",
  "isPersonalizable",
  "seo",
];
const requiredInputFields = [
  "productId",
  "title",
  "handle",
  "status",
  "productType",
  "tags",
  "priceAed",
  "images",
  "description",
  "isPersonalizable",
];
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type ProductData = {
  title: string;
  handle: string;
  status: "active" | "draft" | "archived";
  productType: string;
  tags: string[];
  priceFils: number;
  compareAtFils?: number;
  images: string[];
  description: string;
  isPersonalizable: boolean;
  seo?: { title?: string; description?: string };
  createdAt: number;
  collectionHandles: string[];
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

function requireString(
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
  return value;
}

function parseAedToFils(value: unknown, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") invalid(`${label} must be an AED amount.`);
  if (value === "") return undefined;

  const match = /^(0|[1-9]\d{0,8})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) invalid(`${label} must have at most two decimal places.`);

  const fils =
    Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(fils) || fils < 0) invalid(`${label} is out of range.`);
  return fils;
}

function requireStringList(
  value: unknown,
  label: string,
  maxItems: number,
  maxLength: number,
  validate?: (item: string) => boolean,
): string[] {
  if (
    !Array.isArray(value) ||
    value.length > maxItems ||
    value.some(
      (item) =>
        typeof item !== "string" ||
        item.length === 0 ||
        item.length > maxLength ||
        item.trim().length === 0 ||
        (validate !== undefined && !validate(item)),
    )
  ) {
    invalid(`${label} is invalid.`);
  }
  return value;
}

function validateSeo(value: unknown): ProductData["seo"] {
  if (value === undefined) return undefined;
  const seo = requireRecord(value, "SEO must be an object.");
  assertOnlyKeys(seo, ["title", "description"], "SEO contains an unknown field.");

  const result: ProductData["seo"] = {};
  if (seo.title !== undefined) {
    result.title = requireString(seo.title, "SEO title", 160, true);
  }
  if (seo.description !== undefined) {
    result.description = requireString(seo.description, "SEO description", 320, true);
  }
  return result;
}

function parseInput(value: unknown) {
  const input = requireRecord(value, "Product data must be an object.");
  assertOnlyKeys(input, inputFields, "Product data contains an unknown field.");
  if (requiredInputFields.some((field) => !(field in input))) {
    invalid("Product data is missing a required field.");
  }

  const productId = requireString(input.productId, "Product ID", 128);
  if (!/^[A-Za-z0-9_-]+$/.test(productId)) invalid("Product ID is invalid.");

  const title = requireString(input.title, "Title", 120);
  const handle = requireString(input.handle, "Handle", 120);
  if (!slugPattern.test(handle)) invalid("Handle must be a lowercase URL slug.");

  if (!["active", "draft", "archived"].includes(String(input.status))) {
    invalid("Product status is invalid.");
  }
  const productType = requireString(input.productType, "Product type", 80, true);
  const tags = requireStringList(input.tags, "Tags", 20, 40);
  const priceFils = parseAedToFils(input.priceAed, "Price");
  if (priceFils === undefined || priceFils <= 0) {
    invalid("Price must be greater than AED 0.");
  }

  const compareAtFils = parseAedToFils(input.compareAtAed, "Compare-at price");
  if (compareAtFils !== undefined && compareAtFils <= priceFils) {
    invalid("Compare-at price must be greater than the selling price.");
  }

  const imagePathPattern = new RegExp(
    `^products/${productId}/[A-Za-z0-9_-]{1,128}\\.(?:png|jpe?g|gif|webp|avif|heic|heif)$`,
  );
  const images = requireStringList(input.images, "Images", 20, 200, (path) =>
    imagePathPattern.test(path),
  );
  const description = requireString(input.description, "Description", 5000, true);
  if (typeof input.isPersonalizable !== "boolean") {
    invalid("Personalization setting must be true or false.");
  }

  const seo = validateSeo(input.seo);

  return {
    productId,
    fields: {
      title,
      handle,
      status: input.status as ProductData["status"],
      productType,
      tags,
      priceFils,
      images,
      description,
      isPersonalizable: input.isPersonalizable,
      ...(compareAtFils === undefined ? {} : { compareAtFils }),
      ...(seo === undefined ? {} : { seo }),
    },
    clearsCompareAt: "compareAtAed" in input && compareAtFils === undefined,
  };
}

function validateStoredProduct(
  value: Record<string, unknown>,
  productId: string,
): ProductData {
  assertOnlyKeys(value, productFields, "Stored product contains an unknown field.");

  const title = requireString(value.title, "Title", 120);
  const handle = requireString(value.handle, "Handle", 120);
  if (!slugPattern.test(handle)) invalid("Handle must be a lowercase URL slug.");
  if (!["active", "draft", "archived"].includes(String(value.status))) {
    invalid("Product status is invalid.");
  }
  const productType = requireString(value.productType, "Product type", 80, true);
  const tags = requireStringList(value.tags, "Tags", 20, 40);
  if (
    !Number.isSafeInteger(Number(value.priceFils)) ||
    Number(value.priceFils) <= 0
  ) {
    invalid("Stored price is invalid.");
  }
  const imagePathPattern = new RegExp(
    `^products/${productId}/[A-Za-z0-9_-]{1,128}\\.(?:png|jpe?g|gif|webp|avif|heic|heif)$`,
  );
  const images = requireStringList(value.images, "Images", 20, 200, (path) =>
    imagePathPattern.test(path),
  );
  const description = requireString(value.description, "Description", 5000, true);
  if (typeof value.isPersonalizable !== "boolean") {
    invalid("Personalization setting must be true or false.");
  }
  if (!Number.isSafeInteger(value.createdAt) || Number(value.createdAt) <= 0) {
    invalid("Product creation time is invalid.");
  }
  const collectionHandles = requireStringList(
    value.collectionHandles,
    "Collections",
    50,
    120,
    (item) => slugPattern.test(item),
  );
  const seo = validateSeo(value.seo);
  let compareAtFils: number | undefined;
  if (value.compareAtFils !== undefined) {
    if (
      !Number.isSafeInteger(value.compareAtFils) ||
      Number(value.compareAtFils) <= Number(value.priceFils)
    ) {
      invalid("Stored compare-at price is invalid.");
    }
    compareAtFils = Number(value.compareAtFils);
  }

  return {
    title,
    handle,
    status: value.status as ProductData["status"],
    productType,
    tags,
    priceFils: Number(value.priceFils),
    ...(compareAtFils === undefined ? {} : { compareAtFils }),
    images,
    description,
    isPersonalizable: value.isPersonalizable,
    ...(seo === undefined ? {} : { seo }),
    createdAt: Number(value.createdAt),
    collectionHandles,
  };
}

// Keep all product ingestion on this path so handle reservations stay atomic.
export async function saveProductRecord(value: unknown) {
  const parsed = parseInput(value);
  const productRef = db.collection("products").doc(parsed.productId);
  const nextHandleRef = db.collection("productHandles").doc(parsed.fields.handle);
  const createdAt = Date.now();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const context = await loadCatalogContext();
    try {
      await db.runTransaction(async (transaction) => {
        await assertCatalogGeneration(transaction, context.generation);
        const productSnapshot = await transaction.get(productRef);
        const existing = productSnapshot.exists ? productSnapshot.data() : undefined;
        const collectionHandles = collectionHandlesForProduct(
          parsed.productId,
          context,
          existing?.collectionHandles,
        );
        const previousHandle =
          existing === undefined ? undefined : String(existing.handle ?? "");
        const previousHandleRef =
          previousHandle !== undefined && previousHandle.length > 0
            ? db.collection("productHandles").doc(previousHandle)
            : undefined;

        const nextHandleSnapshot = await transaction.get(nextHandleRef);
        const previousHandleSnapshot =
          previousHandleRef === undefined || previousHandleRef.path === nextHandleRef.path
            ? nextHandleSnapshot
            : await transaction.get(previousHandleRef);

        if (
          nextHandleSnapshot.exists &&
          nextHandleSnapshot.data()?.productId !== parsed.productId
        ) {
          throw new HttpsError("already-exists", "That product handle is already in use.");
        }
        if (
          previousHandleSnapshot.exists &&
          previousHandleSnapshot.data()?.productId !== parsed.productId
        ) {
          throw new HttpsError(
            "failed-precondition",
            "The existing product handle reservation is inconsistent.",
          );
        }

        const merged = {
          ...(existing ?? {}),
          ...parsed.fields,
          images: [
            ...new Set([
              ...(Array.isArray(existing?.images) ? existing.images : []),
              ...parsed.fields.images,
            ]),
          ],
          createdAt: existing?.createdAt ?? createdAt,
          collectionHandles,
          ...(parsed.fields.seo === undefined && existing?.seo !== undefined
            ? { seo: existing.seo }
            : {}),
        };
        if (parsed.clearsCompareAt) delete merged.compareAtFils;

        const product = validateStoredProduct(merged, parsed.productId);

        if (
          previousHandleRef !== undefined &&
          previousHandleRef.path !== nextHandleRef.path &&
          previousHandleSnapshot.exists
        ) {
          transaction.delete(previousHandleRef);
        }
        transaction.set(productRef, product);
        transaction.set(nextHandleRef, {
          productId: parsed.productId,
          handle: product.handle,
        });
      });
      return { productId: parsed.productId };
    } catch (error) {
      if (!(error instanceof HttpsError) || error.code !== "aborted") throw error;
    }
  }
  throw new HttpsError("aborted", "Catalog kept changing; retry saving the product.");
}

export async function deleteProductRecord(value: unknown) {
  const input = requireRecord(value, "Delete request must be an object.");
  assertOnlyKeys(input, ["productId"], "Delete request contains an unknown field.");
  const productId = requireString(input.productId, "Product ID", 128);
  if (!/^[A-Za-z0-9_-]+$/.test(productId)) invalid("Product ID is invalid.");

  const productRef = db.collection("products").doc(productId);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const context = await loadCatalogContext();
    const affectedCollections = Array.from(context.collections.values()).filter(
      (collection) =>
        collection.kind === "manual" && collection.productIds.includes(productId),
    );
    try {
      await db.runTransaction(async (transaction) => {
        await assertCatalogGeneration(transaction, context.generation);
        const productSnapshot = await transaction.get(productRef);
        if (!productSnapshot.exists) {
          throw new HttpsError("not-found", "Product was not found.");
        }

        const product = productSnapshot.data();
        collectionHandlesForProduct(productId, context, product?.collectionHandles);
        const handle = requireString(product?.handle, "Stored handle", 120);
        if (!slugPattern.test(handle)) invalid("Stored handle is invalid.");
        const handleRef = db.collection("productHandles").doc(handle);
        const [handleSnapshot, collectionSnapshots] = await Promise.all([
          transaction.get(handleRef),
          Promise.all(
            affectedCollections.map((collection) =>
              transaction.get(db.collection("collections").doc(collection.handle)),
            ),
          ),
        ]);
        if (handleSnapshot.exists && handleSnapshot.data()?.productId !== productId) {
          throw new HttpsError(
            "failed-precondition",
            "The product handle reservation is inconsistent.",
          );
        }

        const now = Date.now();
        transaction.delete(productRef);
        if (handleSnapshot.exists) transaction.delete(handleRef);
        collectionSnapshots.forEach((snapshot) => {
          if (!snapshot.exists) {
            throw new HttpsError(
              "failed-precondition",
              "A manual collection disappeared during product deletion.",
            );
          }
          const data = snapshot.data();
          const productIds = data?.productIds;
          if (!Array.isArray(productIds) || !productIds.includes(productId)) {
            throw new HttpsError(
              "failed-precondition",
              "Manual collection membership is inconsistent.",
            );
          }
          transaction.update(snapshot.ref, {
            productIds: productIds.filter((id) => id !== productId),
            updatedAt: now,
          });
        });
        transaction.set(db.doc("catalogMetadata/collectionGeneration"), {
          generation: context.generation + 1,
          updatedAt: now,
        });
      });
      await recomputeAllProductCollectionHandles();
      return { productId };
    } catch (error) {
      if (!(error instanceof HttpsError) || error.code !== "aborted") throw error;
    }
  }
  throw new HttpsError("aborted", "Catalog kept changing; retry deleting the product.");
}
