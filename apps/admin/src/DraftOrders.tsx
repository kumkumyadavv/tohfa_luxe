import { FirebaseError } from "firebase/app";
import { collection, doc, getDocs, orderBy, query } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Customer, DraftOrder, Product } from "@tohfa-luxe/shared";
import { db, functions } from "./firebase";

type CustomerRecord = Customer & { id: string };
type ProductRecord = Product & { id: string };
type DraftRecord = DraftOrder & { id: string };
type LineState = {
  key: string;
  kind: "product" | "custom";
  productId: string;
  title: string;
  priceAed: string;
  quantity: string;
};
type ProductDraftLine = { kind: "product"; productId: string; quantity: number };
type CustomDraftLine = {
  kind: "custom";
  title: string;
  priceAed: string;
  quantity: number;
};
type SaveDraftInput = {
  draftId: string;
  customerId?: string;
  email?: string;
  phone?: string;
  items: Array<ProductDraftLine | CustomDraftLine>;
  discountAed: string;
  discountCode: string;
  shippingAed: string;
  note: string;
};

const pageSize = 10;

function messageFor(error: unknown) {
  if (error instanceof FirebaseError || error instanceof Error) return error.message;
  return "Draft order save nahi ho saka.";
}

function formatFils(value: number) {
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;
}

function makeLines(draft?: DraftRecord): LineState[] {
  if (!draft) return [{ key: crypto.randomUUID(), kind: "product", productId: "", title: "", priceAed: "", quantity: "1" }];
  return draft.items.map((item) => ({
    key: crypto.randomUUID(),
    kind: item.productId ? "product" : "custom",
    productId: item.productId ?? "",
    title: item.title,
    priceAed: formatFils(item.unitPriceFils),
    quantity: String(item.quantity),
  }));
}

function customerName(customer: CustomerRecord) {
  return [customer.firstName, customer.lastName].filter(Boolean).join(" ") || customer.email;
}

export function DraftOrders() {
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<DraftRecord | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [convertingDraft, setConvertingDraft] = useState<DraftRecord | null>(null);

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const [draftResult, customerResult, productResult] = await Promise.all([
        getDocs(query(collection(db, "draftOrders"), orderBy("createdAt", "desc"))),
        getDocs(query(collection(db, "customers"), orderBy("email", "asc"))),
        getDocs(query(collection(db, "products"), orderBy("title", "asc"))),
      ]);
      setDrafts(
        draftResult.docs.map((snapshot) => ({
          ...(snapshot.data() as DraftOrder),
          id: snapshot.id,
        })),
      );
      setCustomers(
        customerResult.docs.map((snapshot) => ({
          ...(snapshot.data() as Customer),
          id: snapshot.id,
        })),
      );
      setProducts(
        productResult.docs.map((snapshot) => ({
          ...(snapshot.data() as Product),
          id: snapshot.id,
        })),
      );
    } catch (loadError) {
      setError(messageFor(loadError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return drafts.filter((draft) =>
      [draft.id, draft.email, draft.note, draft.orderId]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase()
        .includes(needle),
    );
  }, [drafts, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);

  useEffect(() => {
    if (page >= pageCount) setPage(pageCount - 1);
  }, [page, pageCount]);

  async function saveDraft(input: SaveDraftInput) {
    setSaving(true);
    setError("");
    try {
      const save = httpsCallable<SaveDraftInput, { draftId: string }>(
        functions,
        "saveDraftOrder",
      );
      await save(input);
      setShowForm(false);
      setEditing(null);
      setPage(0);
      await loadData();
    } catch (saveError) {
      setError(messageFor(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function convertDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!convertingDraft) return;
    const formData = new FormData(event.currentTarget);
    setConverting(true);
    setError("");
    try {
      const convert = httpsCallable<
        { draftId: string; paymentAed: string; paymentReference: string },
        { orderId: string; orderNumber: string }
      >(functions, "convertDraftOrder");
      await convert({
        draftId: convertingDraft.id,
        paymentAed: String(formData.get("paymentAed") ?? "").trim(),
        paymentReference: String(formData.get("paymentReference") ?? "").trim(),
      });
      setConvertingDraft(null);
      await loadData();
    } catch (convertError) {
      setError(messageFor(convertError));
    } finally {
      setConverting(false);
    }
  }

  return (
    <section className="products-shell">
      {error && <p className="error-message products-error" role="alert">{error}</p>}
      {showForm ? (
        <DraftEditor
          customers={customers}
          draft={editing ?? undefined}
          onCancel={() => {
            setShowForm(false);
            setEditing(null);
          }}
          onSave={saveDraft}
          products={products}
          saving={saving}
        />
      ) : (
        <section aria-labelledby="draft-orders-title" className="product-panel">
          <div className="product-toolbar">
            <div>
              <h2 id="draft-orders-title">Draft orders</h2>
              <p>{filtered.length} drafts and converted orders</p>
            </div>
            <button
              className="primary-button"
              onClick={() => {
                setEditing(null);
                setShowForm(true);
              }}
              type="button"
            >
              Create draft
            </button>
          </div>
          <div className="product-filters customer-filters">
            <label>
              Search drafts
              <input
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
                placeholder="Draft ID, email or note"
                type="search"
                value={search}
              />
            </label>
          </div>
          {loading ? (
            <p role="status">Loading draft orders...</p>
          ) : visible.length === 0 ? (
            <p className="empty-products">No draft orders found.</p>
          ) : (
            <div className="product-list">
              {visible.map((draft) => (
                <article className="draft-card" key={draft.id}>
                  <div className="draft-summary">
                    <div>
                      <h3>{draft.email || `Draft ${draft.id.slice(0, 8)}`}</h3>
                      <p>{draft.items.length} items · {draft.note || "No note"}</p>
                    </div>
                    <div className="draft-total">
                      <strong>AED {formatFils(draft.totalFils)}</strong>
                      <span className={`status-badge status-${draft.status}`}>{draft.status}</span>
                    </div>
                  </div>
                  {draft.orderId && <p>Order ID: {draft.orderId}</p>}
                  {draft.status === "draft" && (
                    <div className="product-actions">
                      <button
                        className="secondary-button"
                        onClick={() => {
                          setEditing(draft);
                          setShowForm(true);
                        }}
                        type="button"
                      >
                        Edit
                      </button>
                      <button
                        className="primary-button"
                        onClick={() => setConvertingDraft(draft)}
                        type="button"
                      >
                        Record payment & convert
                      </button>
                    </div>
                  )}
                  {convertingDraft?.id === draft.id && (
                    <form className="convert-form" onSubmit={convertDraft}>
                      <p>
                        Balance due: AED {formatFils(draft.totalFils)}. Partial payment allowed;
                        remaining balance stays pending.
                      </p>
                      <label>
                        Manual payment received (AED)
                        <input
                          defaultValue={formatFils(draft.totalFils)}
                          inputMode="decimal"
                          name="paymentAed"
                          required
                          type="text"
                        />
                      </label>
                      <label>
                        Reference (optional)
                        <input maxLength={120} name="paymentReference" />
                      </label>
                      <div className="product-form-actions">
                        <button
                          className="secondary-button"
                          onClick={() => setConvertingDraft(null)}
                          type="button"
                        >
                          Cancel
                        </button>
                        <button className="primary-button" disabled={converting} type="submit">
                          {converting ? "Converting..." : "Confirm payment & convert"}
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              ))}
            </div>
          )}
          <nav aria-label="Draft order pages" className="pagination">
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
      {convertingDraft && !visible.some((draft) => draft.id === convertingDraft.id) && (
        <p role="status">Selected draft is outside the current page or filter.</p>
      )}
    </section>
  );
}

function DraftEditor({
  draft,
  customers,
  products,
  saving,
  onCancel,
  onSave,
}: {
  draft?: DraftRecord;
  customers: CustomerRecord[];
  products: ProductRecord[];
  saving: boolean;
  onCancel: () => void;
  onSave: (input: SaveDraftInput) => Promise<void>;
}) {
  const [lines, setLines] = useState<LineState[]>(() => makeLines(draft));
  const [customerId, setCustomerId] = useState(draft?.customerId ?? "");

  function updateLine(index: number, patch: Partial<LineState>) {
    setLines((current) =>
      current.map((line, lineIndex) =>
        lineIndex === index ? { ...line, ...patch } : line,
      ),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const items = lines.map((line) => {
      const quantity = Number(line.quantity);
      if (line.kind === "product") {
        return {
          kind: "product" as const,
          productId: line.productId,
          quantity,
        };
      }
      return {
        kind: "custom" as const,
        title: line.title.trim(),
        priceAed: line.priceAed.trim(),
        quantity,
      };
    });

    await onSave({
      draftId: draft?.id ?? doc(collection(db, "draftOrders")).id,
      ...(customerId ? { customerId } : {}),
      ...(customerId
        ? {}
        : {
            email: String(values.get("email") ?? "").trim(),
            phone: String(values.get("phone") ?? "").trim(),
          }),
      items,
      discountAed: String(values.get("discountAed") ?? "").trim(),
      discountCode: String(values.get("discountCode") ?? "").trim(),
      shippingAed: String(values.get("shippingAed") ?? "").trim(),
      note: String(values.get("note") ?? "").trim(),
    });
  }

  const selectedCustomer = customers.find((customer) => customer.id === customerId);
  return (
    <form className="product-form" onSubmit={submit}>
      <div className="product-form-heading">
        <div>
          <p className="eyebrow">Draft order</p>
          <h2>{draft ? "Edit draft" : "Create draft"}</h2>
        </div>
        <button className="secondary-button" onClick={onCancel} type="button">Cancel</button>
      </div>
      <div className="product-form-grid">
        <label className="wide-field">
          Customer (optional)
          <select onChange={(event) => setCustomerId(event.target.value)} value={customerId}>
            <option value="">No linked customer</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customerName(customer)}
              </option>
            ))}
          </select>
        </label>
        {!customerId && (
          <>
            <label>
              Customer email
              <input
                defaultValue={draft?.email}
                maxLength={254}
                name="email"
                type="email"
              />
            </label>
            <label>
              Customer phone
              <input defaultValue={draft?.phone} maxLength={32} name="phone" type="tel" />
            </label>
          </>
        )}
        {selectedCustomer && (
          <p className="wide-field customer-address-note">
            {selectedCustomer.addresses[0]
              ? `Shipping address: ${selectedCustomer.addresses[0].city}, ${selectedCustomer.addresses[0].country}`
              : "Linked customer has no saved address."}
          </p>
        )}
        <div className="draft-lines wide-field">
          <div className="product-toolbar">
            <h3>Items</h3>
            <button
              className="secondary-button"
              onClick={() =>
                setLines((current) => [
                  ...current,
                  {
                    key: crypto.randomUUID(),
                    kind: "product",
                    productId: "",
                    title: "",
                    priceAed: "",
                    quantity: "1",
                  },
                ])
              }
              type="button"
            >
              Add item
            </button>
          </div>
          {lines.map((line, index) => (
            <div className="draft-line" key={line.key}>
              <label>
                Item type
                <select
                  onChange={(event) =>
                    updateLine(index, {
                      kind: event.target.value as LineState["kind"],
                      productId: "",
                    })
                  }
                  value={line.kind}
                >
                  <option value="product">Existing product</option>
                  <option value="custom">Custom item</option>
                </select>
              </label>
              {line.kind === "product" ? (
                <label>
                  Product
                  <select
                    onChange={(event) => updateLine(index, { productId: event.target.value })}
                    required
                    value={line.productId}
                  >
                    <option value="">Select product</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.title} · AED {formatFils(product.priceFils)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <>
                  <label>
                    Custom item title
                    <input
                      maxLength={120}
                      onChange={(event) => updateLine(index, { title: event.target.value })}
                      required
                      value={line.title}
                    />
                  </label>
                  <label>
                    Unit price (AED)
                    <input
                      inputMode="decimal"
                      onChange={(event) => updateLine(index, { priceAed: event.target.value })}
                      required
                      type="text"
                      value={line.priceAed}
                    />
                  </label>
                </>
              )}
              <label>
                Quantity
                <input
                  max={1000}
                  min={1}
                  onChange={(event) => updateLine(index, { quantity: event.target.value })}
                  required
                  step={1}
                  type="number"
                  value={line.quantity}
                />
              </label>
              <button
                aria-label={`Remove item ${index + 1}`}
                className="secondary-button danger-button"
                disabled={lines.length === 1}
                onClick={() =>
                  setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))
                }
                type="button"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <label>
          Discount (AED)
          <input
            defaultValue={
              draft && !draft.discountCode ? formatFils(draft.discountFils) : "0.00"
            }
            inputMode="decimal"
            name="discountAed"
            required
            type="text"
          />
        </label>
        <label>
          Discount code (optional)
          <input
            defaultValue={draft?.discountCode}
            maxLength={64}
            name="discountCode"
            pattern="[A-Za-z0-9_-]*"
          />
        </label>
        <label>
          Shipping (AED)
          <input
            defaultValue={
              draft
                ? formatFils(draft.shippingInputFils ?? draft.shippingFils)
                : "0.00"
            }
            inputMode="decimal"
            name="shippingAed"
            required
            type="text"
          />
        </label>
        <p className="form-hint wide-field">
          Coupon code aur manual discount combine nahi hote. Code validation, discount amount,
          tax aur settings-based free shipping server calculate karta hai.
        </p>
        <label className="wide-field">
          Note
          <textarea defaultValue={draft?.note} maxLength={2000} name="note" rows={4} />
        </label>
      </div>
      <p className="form-hint">
        Product prices, discount, shipping, tax and total server par calculate hote hain.
        Tax existing store settings se aata hai; default disabled hai.
      </p>
      <div className="product-form-actions">
        <button className="secondary-button" onClick={onCancel} type="button">Cancel</button>
        <button className="primary-button" disabled={saving} type="submit">
          {saving ? "Saving..." : "Save draft"}
        </button>
      </div>
    </form>
  );
}
