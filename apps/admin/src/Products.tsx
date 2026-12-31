import { FirebaseError } from "firebase/app";
import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
  type StorageReference,
} from "firebase/storage";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Product } from "@tohfa-luxe/shared";
import { db, functions, storage } from "./firebase";

type ProductRecord = Product & { id: string };
type ProductStatus = Product["status"] | "all";
type SaveProductInput = {
  productId: string;
  title: string;
  handle: string;
  status: Product["status"];
  productType: string;
  tags: string[];
  priceAed: string;
  compareAtAed: string;
  images: string[];
  description: string;
  isPersonalizable: boolean;
  seo?: Product["seo"];
  collectionHandles?: string[];
};

type ProductFormState = {
  title: string;
  handle: string;
  status: Product["status"];
  productType: string;
  tags: string;
  priceAed: string;
  compareAtAed: string;
  description: string;
  isPersonalizable: boolean;
};

const pageSize = 10;
const allowedImageTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/heic",
  "image/heif",
]);
const imageExtensions: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
};

function formatFils(value?: number) {
  if (value === undefined) return "";
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;
}

function makeInitialForm(product?: ProductRecord): ProductFormState {
  return {
    title: product?.title ?? "",
    handle: product?.handle ?? "",
    status: product?.status ?? "draft",
    productType: product?.productType ?? "",
    tags: product?.tags.join(", ") ?? "",
    priceAed: formatFils(product?.priceFils),
    compareAtAed: formatFils(product?.compareAtFils),
    description: product?.description ?? "",
    isPersonalizable: product?.isPersonalizable ?? false,
  };
}

function getErrorMessage(error: unknown) {
  if (error instanceof FirebaseError) return error.message;
  if (error instanceof Error) return error.message;
  return "Product save nahi ho saka.";
}

export function Products({
  email,
  role,
  onLogout,
}: {
  email: string;
  role: "admin" | "staff";
  onLogout: () => void;
}) {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<ProductStatus>("all");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [editing, setEditing] = useState<ProductRecord | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [deletingId, setDeletingId] = useState("");

  async function loadProducts() {
    setLoading(true);
    setErrorMessage("");
    try {
      const result = await getDocs(
        query(collection(db, "products"), orderBy("title", "asc")),
      );
      setProducts(
        result.docs.map((snapshot) => ({
          ...(snapshot.data() as Product),
          id: snapshot.id,
        })),
      );
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProducts();
  }, []);

  const filteredProducts = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase();
    return products.filter((product) => {
      const matchesStatus = status === "all" || product.status === status;
      const searchableText = [
        product.title,
        product.handle,
        product.productType,
        ...product.tags,
      ]
        .join(" ")
        .toLocaleLowerCase();
      return matchesStatus && searchableText.includes(normalizedSearch);
    });
  }, [products, search, status]);

  const pageCount = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const visibleProducts = filteredProducts.slice(page * pageSize, (page + 1) * pageSize);

  useEffect(() => {
    if (page >= pageCount) setPage(pageCount - 1);
  }, [page, pageCount]);

  function startCreate() {
    setEditing(null);
    setShowForm(true);
    setErrorMessage("");
  }

  function startEdit(product: ProductRecord) {
    setEditing(product);
    setShowForm(true);
    setErrorMessage("");
  }

  async function removeProduct(product: ProductRecord) {
    if (!window.confirm(`Delete "${product.title}"?`)) return;
    setDeletingId(product.id);
    setErrorMessage("");
    try {
      const remove = httpsCallable<{ productId: string }, { productId: string }>(
        functions,
        "deleteProduct",
      );
      await remove({ productId: product.id });
      await loadProducts();
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setDeletingId("");
    }
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const files = formData.getAll("images").filter((value): value is File => value instanceof File && value.size > 0);
    const invalidFile = files.find(
      (file) =>
        !allowedImageTypes.has(file.type) ||
        file.size >= 5 * 1024 * 1024,
    );
    if (invalidFile) {
      setErrorMessage(`${invalidFile.name}: image type allowed nahi hai ya file 5 MB se badi hai.`);
      return;
    }

    const nextFields: ProductFormState = {
      title: String(formData.get("title") ?? "").trim(),
      handle: String(formData.get("handle") ?? "").trim(),
      status: String(formData.get("status") ?? "draft") as Product["status"],
      productType: String(formData.get("productType") ?? "").trim(),
      tags: String(formData.get("tags") ?? ""),
      priceAed: String(formData.get("priceAed") ?? "").trim(),
      compareAtAed: String(formData.get("compareAtAed") ?? "").trim(),
      description: String(formData.get("description") ?? ""),
      isPersonalizable: formData.get("isPersonalizable") === "on",
    };
    const productId = editing?.id ?? doc(collection(db, "products")).id;
    const uploadedPaths: string[] = [];
    const uploadRefs: StorageReference[] = [];
    setSaving(true);
    setErrorMessage("");

    try {
      for (const file of files) {
        const path = `products/${productId}/${crypto.randomUUID()}.${imageExtensions[file.type]}`;
        const imageRef = ref(storage, path);
        await uploadBytes(imageRef, file, { contentType: file.type });
        uploadRefs.push(imageRef);
        uploadedPaths.push(imageRef.fullPath);
      }

      const save = httpsCallable<SaveProductInput, { productId: string }>(
        functions,
        "saveProduct",
      );
      await save({
        productId,
        title: nextFields.title,
        handle: nextFields.handle,
        status: nextFields.status,
        productType: nextFields.productType,
        tags: nextFields.tags
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
        priceAed: nextFields.priceAed,
        compareAtAed: nextFields.compareAtAed,
        images: uploadedPaths,
        description: nextFields.description,
        isPersonalizable: nextFields.isPersonalizable,
        ...(editing?.seo === undefined ? {} : { seo: editing.seo }),
        ...(editing === null
          ? {}
          : { collectionHandles: editing.collectionHandles }),
      });
      setShowForm(false);
      setEditing(null);
      setPage(0);
      await loadProducts();
    } catch (error) {
      const cleanup = await Promise.allSettled(
        uploadRefs.map((imageRef) => deleteObject(imageRef)),
      );
      const cleanupFailed = cleanup.some((result) => result.status === "rejected");
      setErrorMessage(
        cleanupFailed
          ? `${getErrorMessage(error)} Uploaded images cleanup bhi fail hua.`
          : getErrorMessage(error),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="products-shell">
      <header className="products-header">
        <div>
          <p className="eyebrow">Tohfa Luxe · {role}</p>
          <h1>Products</h1>
          <p>Signed in as {email}</p>
        </div>
        <button className="secondary-button" onClick={onLogout} type="button">
          Logout
        </button>
      </header>

      {errorMessage && <p className="error-message products-error" role="alert">{errorMessage}</p>}

      {showForm ? (
        <ProductForm
          key={editing?.id ?? "new-product"}
          onCancel={() => {
            setShowForm(false);
            setEditing(null);
          }}
          onSubmit={saveProduct}
          product={editing ?? undefined}
          saving={saving}
        />
      ) : (
        <section aria-labelledby="product-list-title" className="product-panel">
          <div className="product-toolbar">
            <div>
              <h2 id="product-list-title">Catalog</h2>
              <p>{filteredProducts.length} products</p>
            </div>
            <button className="primary-button" onClick={startCreate} type="button">
              Add product
            </button>
          </div>
          <div className="product-filters">
            <label>
              Search
              <input
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
                placeholder="Title, handle, type, tag"
                type="search"
                value={search}
              />
            </label>
            <label>
              Status
              <select
                onChange={(event) => {
                  setStatus(event.target.value as ProductStatus);
                  setPage(0);
                }}
                value={status}
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </div>

          {loading ? (
            <p role="status">Loading products...</p>
          ) : visibleProducts.length === 0 ? (
            <p className="empty-products">No products match these filters.</p>
          ) : (
            <div className="product-list">
              {visibleProducts.map((product) => (
                <article className="product-row" key={product.id}>
                  <ProductImage path={product.images[0]} title={product.title} />
                  <div className="product-summary">
                    <h3>{product.title}</h3>
                    <p>/{product.handle} · {product.productType || "Uncategorized"}</p>
                  </div>
                  <span className={`status-badge status-${product.status}`}>{product.status}</span>
                  <strong>AED {formatFils(product.priceFils)}</strong>
                  <div className="product-actions">
                    <button className="secondary-button" onClick={() => startEdit(product)} type="button">
                      Edit
                    </button>
                    <button
                      className="secondary-button danger-button"
                      disabled={deletingId === product.id}
                      onClick={() => void removeProduct(product)}
                      type="button"
                    >
                      {deletingId === product.id ? "Deleting..." : "Delete"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          <nav aria-label="Product pages" className="pagination">
            <button
              className="secondary-button"
              disabled={page === 0}
              onClick={() => setPage((current) => current - 1)}
              type="button"
            >
              Previous
            </button>
            <span>Page {page + 1} of {pageCount}</span>
            <button
              className="secondary-button"
              disabled={page + 1 >= pageCount}
              onClick={() => setPage((current) => current + 1)}
              type="button"
            >
              Next
            </button>
          </nav>
        </section>
      )}
    </main>
  );
}

function ProductImage({ path, title }: { path?: string; title: string }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!path) return;
    let active = true;
    void getDownloadURL(ref(storage, path))
      .then((downloadUrl) => {
        if (active) setUrl(downloadUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [path]);

  if (!path || failed) {
    const label = failed ? "Image unavailable" : "No image";
    return <div aria-label={label} className="product-image-placeholder">{label}</div>;
  }
  return <img alt={title} className="product-image" src={url || undefined} />;
}

function ProductForm({
  product,
  saving,
  onCancel,
  onSubmit,
}: {
  product?: ProductRecord;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const initial = makeInitialForm(product);

  return (
    <form className="product-form" onSubmit={onSubmit}>
      <div className="product-form-heading">
        <div>
          <p className="eyebrow">{product ? "Update catalog" : "New catalog item"}</p>
          <h2>{product ? "Edit product" : "Add product"}</h2>
        </div>
        <button className="secondary-button" onClick={onCancel} type="button">
          Cancel
        </button>
      </div>

      <div className="product-form-grid">
        <label>
          Title
          <input defaultValue={initial.title} maxLength={120} name="title" required />
        </label>
        <label>
          Handle
          <input
            defaultValue={initial.handle}
            maxLength={120}
            name="handle"
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            required
          />
          <small>Lowercase URL slug; uniqueness is checked on the server.</small>
        </label>
        <label>
          Status
          <select defaultValue={initial.status} name="status">
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </label>
        <label>
          Product type
          <input defaultValue={initial.productType} maxLength={80} name="productType" />
        </label>
        <label>
          Price (AED)
          <input
            defaultValue={initial.priceAed}
            inputMode="decimal"
            name="priceAed"
            placeholder="85.00"
            required
            type="text"
          />
          <small>Up to two decimal places; saved as integer fils by the Function.</small>
        </label>
        <label>
          Compare-at price (AED)
          <input
            defaultValue={initial.compareAtAed}
            inputMode="decimal"
            name="compareAtAed"
            placeholder="100.00"
            type="text"
          />
        </label>
        <label className="wide-field">
          Tags (comma separated)
          <input defaultValue={initial.tags} maxLength={800} name="tags" />
        </label>
        <label className="wide-field">
          Description
          <textarea defaultValue={initial.description} maxLength={5000} name="description" rows={5} />
        </label>
        <label className="wide-field">
          Product images
          <input accept={Array.from(allowedImageTypes).join(",")} multiple name="images" type="file" />
          <small>PNG, JPEG, GIF, WebP, AVIF, HEIC or HEIF; each under 5 MB.</small>
        </label>
        {product && product.images.length > 0 && (
          <div aria-label="Current product images" className="existing-images wide-field">
            {product.images.map((path) => (
              <ProductImage key={path} path={path} title={product.title} />
            ))}
          </div>
        )}
        <label className="checkbox-field wide-field">
          <input
            defaultChecked={initial.isPersonalizable}
            name="isPersonalizable"
            type="checkbox"
          />
          Personalizable
        </label>
      </div>
      <div className="product-form-actions">
        <button className="secondary-button" onClick={onCancel} type="button">Cancel</button>
        <button className="primary-button" disabled={saving} type="submit">
          {saving ? "Saving..." : product ? "Save changes" : "Create product"}
        </button>
      </div>
    </form>
  );
}
