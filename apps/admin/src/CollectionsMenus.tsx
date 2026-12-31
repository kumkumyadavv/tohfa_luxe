import { FirebaseError } from "firebase/app";
import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useState, type FormEvent } from "react";
import type { Collection, Menu, Product } from "@tohfa-luxe/shared";
import { db, functions } from "./firebase";

type CollectionRecord = Collection & {
  id: string;
  productIds?: string[];
  createdAt?: number;
  updatedAt?: number;
};
type MenuRecord = Menu & { id: string; createdAt?: number; updatedAt?: number };
type ProductRecord = Product & { id: string };
type CollectionKind = "manual" | "parent";
type CollectionInput = {
  collectionId: string;
  title: string;
  handle: string;
  description: string;
  kind: CollectionKind;
  children: string[];
  productIds: string[];
};

type Section = "collections" | "menus";

function messageFor(error: unknown) {
  if (error instanceof FirebaseError || error instanceof Error) return error.message;
  return "Collections ya menus save nahi ho sake.";
}

export function CollectionsMenus() {
  const [section, setSection] = useState<Section>("collections");
  const [collections, setCollections] = useState<CollectionRecord[]>([]);
  const [menus, setMenus] = useState<MenuRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingCollection, setEditingCollection] =
    useState<CollectionRecord | null>(null);
  const [editingMenu, setEditingMenu] = useState<MenuRecord | null>(null);

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const [collectionResult, menuResult, productResult] = await Promise.all([
        getDocs(query(collection(db, "collections"), orderBy("title", "asc"))),
        getDocs(query(collection(db, "menus"), orderBy("title", "asc"))),
        getDocs(query(collection(db, "products"), orderBy("title", "asc"))),
      ]);
      const productRecords = productResult.docs.map((snapshot) => ({
        ...(snapshot.data() as Product),
        id: snapshot.id,
      }));
      setCollections(
        collectionResult.docs.map((snapshot) => {
          const data = snapshot.data();
          const storedProductIds = data.productIds as string[] | undefined;
          const productIds =
            data.kind === "manual" && storedProductIds === undefined
              ? productRecords
                  .filter((product) => product.collectionHandles.includes(snapshot.id))
                  .map((product) => product.id)
              : storedProductIds ?? [];
          return {
            ...(data as Collection),
            id: snapshot.id,
            productIds,
          };
        }),
      );
      setMenus(
        menuResult.docs.map((snapshot) => ({
          ...(snapshot.data() as Menu),
          id: snapshot.id,
        })),
      );
      setProducts(productRecords);
    } catch (loadError) {
      setError(messageFor(loadError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function saveCollection(input: CollectionInput) {
    setSaving(true);
    setError("");
    try {
      const save = httpsCallable<CollectionInput, { collectionHandle: string }>(
        functions,
        "saveCollection",
      );
      await save(input);
      setShowForm(false);
      setEditingCollection(null);
      await loadData();
    } catch (saveError) {
      setError(messageFor(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveMenu(input: {
    menuId: string;
    title: string;
    handle: string;
    items: unknown;
  }) {
    setSaving(true);
    setError("");
    try {
      const save = httpsCallable<
        { menuId: string; title: string; handle: string; items: unknown },
        { menuHandle: string }
      >(functions, "saveMenu");
      await save(input);
      setShowForm(false);
      setEditingMenu(null);
      await loadData();
    } catch (saveError) {
      setError(messageFor(saveError));
    } finally {
      setSaving(false);
    }
  }

  function createNew() {
    setEditingCollection(null);
    setEditingMenu(null);
    setShowForm(true);
    setError("");
  }

  return (
    <section className="products-shell">
      {error && <p className="error-message products-error" role="alert">{error}</p>}
      <nav aria-label="Catalog content" className="admin-tabs content-tabs">
        <button
          aria-current={section === "collections" ? "page" : undefined}
          className={section === "collections" ? "admin-tab active" : "admin-tab"}
          onClick={() => {
            setSection("collections");
            setShowForm(false);
            setEditingMenu(null);
            setEditingCollection(null);
          }}
          type="button"
        >
          Collections
        </button>
        <button
          aria-current={section === "menus" ? "page" : undefined}
          className={section === "menus" ? "admin-tab active" : "admin-tab"}
          onClick={() => {
            setSection("menus");
            setShowForm(false);
            setEditingMenu(null);
            setEditingCollection(null);
          }}
          type="button"
        >
          Menus
        </button>
      </nav>

      {showForm ? (
        section === "collections" ? (
          <CollectionEditor
            key={editingCollection?.id ?? "new-collection"}
            collectionRecord={editingCollection ?? undefined}
            collections={collections}
            products={products}
            saving={saving}
            onCancel={() => setShowForm(false)}
            onSave={saveCollection}
          />
        ) : (
          <MenuEditor
            key={editingMenu?.id ?? "new-menu"}
            menu={editingMenu ?? undefined}
            saving={saving}
            onCancel={() => setShowForm(false)}
            onSave={saveMenu}
          />
        )
      ) : (
        <section
          aria-labelledby="content-list-title"
          className="product-panel"
        >
          <div className="product-toolbar">
            <div>
              <h2 id="content-list-title">
                {section === "collections" ? "Collections" : "Menus"}
              </h2>
              <p>
                {section === "collections"
                  ? `${collections.length} collections · smart rules not enabled`
                  : `${menus.length} menus`}
              </p>
            </div>
            <div className="content-toolbar-actions">
              <button
                className="secondary-button"
                disabled={loading}
                onClick={() => void loadData()}
                type="button"
              >
                Refresh
              </button>
              <button className="primary-button" onClick={createNew} type="button">
                Add {section === "collections" ? "collection" : "menu"}
              </button>
            </div>
          </div>
          {loading ? (
            <p role="status">Loading collections and menus...</p>
          ) : section === "collections" ? (
            collections.length === 0 ? (
              <p className="empty-products">No collections yet.</p>
            ) : (
              <div className="product-list">
                {collections.map((collectionRecord) => (
                  <article className="content-row" key={collectionRecord.id}>
                    <div>
                      <h3>{collectionRecord.title}</h3>
                      <p>/{collectionRecord.handle} · {collectionRecord.kind}</p>
                      {collectionRecord.kind === "manual" ? (
                        <small>{collectionRecord.productIds?.length ?? 0} selected products</small>
                      ) : collectionRecord.kind === "parent" ? (
                        <small>Children: {collectionRecord.children.join(", ") || "None"}</small>
                      ) : (
                        <small>Smart collections are read-only until rules are supported.</small>
                      )}
                    </div>
                    <button
                      className="secondary-button"
                      disabled={collectionRecord.kind === "smart"}
                      onClick={() => {
                        setEditingCollection(collectionRecord);
                        setShowForm(true);
                      }}
                      type="button"
                    >
                      Edit
                    </button>
                  </article>
                ))}
              </div>
            )
          ) : menus.length === 0 ? (
            <p className="empty-products">No menus yet.</p>
          ) : (
            <div className="product-list">
              {menus.map((menu) => (
                <article className="content-row" key={menu.id}>
                  <div>
                    <h3>{menu.title}</h3>
                    <p>/{menu.handle} · {menu.items.length} top-level items</p>
                  </div>
                  <button
                    className="secondary-button"
                    onClick={() => {
                      setEditingMenu(menu);
                      setShowForm(true);
                    }}
                    type="button"
                  >
                    Edit
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </section>
  );
}

function CollectionEditor({
  collectionRecord,
  collections,
  products,
  saving,
  onCancel,
  onSave,
}: {
  collectionRecord?: CollectionRecord;
  collections: CollectionRecord[];
  products: ProductRecord[];
  saving: boolean;
  onCancel: () => void;
  onSave: (input: CollectionInput) => Promise<void>;
}) {
  const [kind, setKind] = useState<CollectionKind>(
    collectionRecord?.kind === "parent" ? "parent" : "manual",
  );
  const [productIds, setProductIds] = useState(collectionRecord?.productIds ?? []);
  const [children, setChildren] = useState(collectionRecord?.children ?? []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    void onSave({
      collectionId: collectionRecord?.id ?? "",
      title: String(formData.get("title") ?? "").trim(),
      handle: String(formData.get("handle") ?? "").trim(),
      description: String(formData.get("description") ?? "").trim(),
      kind,
      children: kind === "parent" ? children : [],
      productIds: kind === "manual" ? productIds : [],
    });
  }

  return (
    <form className="product-form" onSubmit={submit}>
      <div className="product-form-heading">
        <div>
          <p className="eyebrow">Catalog organization</p>
          <h2>{collectionRecord ? "Edit collection" : "Add collection"}</h2>
        </div>
        <button className="secondary-button" onClick={onCancel} type="button">Cancel</button>
      </div>
      <div className="product-form-grid">
        <label>
          Title
          <input
            defaultValue={collectionRecord?.title}
            maxLength={120}
            name="title"
            required
          />
        </label>
        <label>
          Handle
          <input
            defaultValue={collectionRecord?.handle}
            maxLength={120}
            name="handle"
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            readOnly={collectionRecord !== undefined}
            required
          />
          <small>Existing handles stay fixed because parent collections refer to them.</small>
        </label>
        <label>
          Type
          <select
            onChange={(event) => setKind(event.target.value as CollectionKind)}
            value={kind}
          >
            <option value="manual">Manual</option>
            <option value="parent">Parent</option>
          </select>
        </label>
        <label className="wide-field">
          Description
          <textarea
            defaultValue={collectionRecord?.description}
            maxLength={5000}
            name="description"
            rows={4}
          />
        </label>
        {kind === "manual" ? (
          <label className="wide-field">
            Products
            <select
              multiple
              onChange={(event) =>
                setProductIds(
                  Array.from(event.currentTarget.selectedOptions, (option) => option.value),
                )
              }
              size={Math.min(Math.max(products.length, 4), 10)}
              value={productIds}
            >
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.title} · {product.handle} · {product.status}
                </option>
              ))}
            </select>
            <small>Ctrl/Cmd-click se multiple products select karein.</small>
          </label>
        ) : (
          <label className="wide-field">
            Child collections
            <select
              multiple
              onChange={(event) =>
                setChildren(
                  Array.from(event.currentTarget.selectedOptions, (option) => option.value),
                )
              }
              size={Math.min(Math.max(collections.length, 4), 10)}
              value={children}
            >
              {collections
                .filter(
                  (item) =>
                    item.id !== collectionRecord?.id && item.kind !== "smart",
                )
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} · {item.kind}
                  </option>
                ))}
            </select>
            <small>
              Parent mein children ke products ka union aata hai. Server self-reference aur
              circular parent chains reject karta hai.
            </small>
          </label>
        )}
      </div>
      <p className="form-hint">
        Product collection membership server recompute karta hai; bade catalogs 450-product
        transactions mein sync hote hain.
      </p>
      <div className="product-form-actions">
        <button className="secondary-button" onClick={onCancel} type="button">Cancel</button>
        <button className="primary-button" disabled={saving} type="submit">
          {saving ? "Saving & syncing..." : "Save collection"}
        </button>
      </div>
    </form>
  );
}

function MenuEditor({
  menu,
  saving,
  onCancel,
  onSave,
}: {
  menu?: MenuRecord;
  saving: boolean;
  onCancel: () => void;
  onSave: (input: {
    menuId: string;
    title: string;
    handle: string;
    items: unknown;
  }) => Promise<void>;
}) {
  const [itemsJson, setItemsJson] = useState(
    () => JSON.stringify(menu?.items ?? [], null, 2),
  );
  const [jsonError, setJsonError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    let items: unknown;
    try {
      items = JSON.parse(itemsJson);
    } catch {
      setJsonError("Menu items valid JSON hona chahiye.");
      return;
    }
    setJsonError("");
    void onSave({
      menuId: menu?.id ?? "",
      title: String(formData.get("title") ?? "").trim(),
      handle: String(formData.get("handle") ?? "").trim(),
      items,
    });
  }

  return (
    <form className="product-form" onSubmit={submit}>
      <div className="product-form-heading">
        <div>
          <p className="eyebrow">Store navigation</p>
          <h2>{menu ? "Edit menu" : "Add menu"}</h2>
        </div>
        <button className="secondary-button" onClick={onCancel} type="button">Cancel</button>
      </div>
      <div className="product-form-grid">
        <label>
          Title
          <input defaultValue={menu?.title} maxLength={120} name="title" required />
        </label>
        <label>
          Handle
          <input
            defaultValue={menu?.handle}
            maxLength={120}
            name="handle"
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            readOnly={menu !== undefined}
            required
          />
          <small>Existing handles stay fixed.</small>
        </label>
        <label className="wide-field">
          Menu items (JSON)
          <textarea
            className="menu-json-input"
            maxLength={50000}
            onChange={(event) => setItemsJson(event.target.value)}
            rows={14}
            value={itemsJson}
          />
          <small>
            Items: {`[{"title":"Gifts","url":"/collections/gifts","children":[]}]`}.
            URLs must be site paths or HTTP(S); nested depth is limited by the server.
          </small>
        </label>
      </div>
      {jsonError && <p className="error-message" role="alert">{jsonError}</p>}
      <div className="product-form-actions">
        <button className="secondary-button" onClick={onCancel} type="button">Cancel</button>
        <button className="primary-button" disabled={saving} type="submit">
          {saving ? "Saving..." : "Save menu"}
        </button>
      </div>
    </form>
  );
}
