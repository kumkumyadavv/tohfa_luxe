import { FirebaseError } from "firebase/app";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useState, type FormEvent } from "react";
import type { Discount, Settings, ShippingRate } from "@tohfa-luxe/shared";
import { db, functions } from "./firebase";

type DiscountRecord = Discount & { id: string };
type ShippingRateRecord = ShippingRate & { id: string };
type Section = "discounts" | "shipping" | "settings";

function messageFor(error: unknown) {
  if (error instanceof FirebaseError || error instanceof Error) return error.message;
  return "Store configuration save nahi ho saki.";
}

function formatFils(value: number) {
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;
}

function toLocalDateTime(value?: number) {
  if (value === undefined) return "";
  const date = new Date(value - new Date(value).getTimezoneOffset() * 60000);
  return date.toISOString().slice(0, 16);
}

function dateFromInput(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value === "") return undefined;
  const timestamp = new Date(value).getTime();
  return Number.isSafeInteger(timestamp) ? timestamp : undefined;
}

export function StoreConfiguration({ canEdit }: { canEdit: boolean }) {
  const [section, setSection] = useState<Section>("discounts");
  const [discounts, setDiscounts] = useState<DiscountRecord[]>([]);
  const [shippingRates, setShippingRates] = useState<ShippingRateRecord[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editingDiscount, setEditingDiscount] = useState<DiscountRecord | null>(null);
  const [editingRate, setEditingRate] = useState<ShippingRateRecord | null>(null);
  const [discountType, setDiscountType] = useState<"fixed_amount" | "percentage">(
    "fixed_amount",
  );
  const [showForm, setShowForm] = useState(false);

  async function loadConfiguration() {
    setLoading(true);
    setError("");
    try {
      const [discountResult, rateResult, settingsResult] = await Promise.all([
        getDocs(query(collection(db, "discounts"), orderBy("code", "asc"))),
        getDocs(query(collection(db, "shippingRates"), orderBy("title", "asc"))),
        getDoc(doc(db, "settings", "store")),
      ]);
      setDiscounts(
        discountResult.docs.map((snapshot) => ({
          ...(snapshot.data() as Discount),
          id: snapshot.id,
        })),
      );
      setShippingRates(
        rateResult.docs.map((snapshot) => ({
          ...(snapshot.data() as ShippingRate),
          id: snapshot.id,
        })),
      );
      setSettings(
        settingsResult.exists()
          ? (settingsResult.data() as Settings)
          : {
              storeName: "Tohfa Luxe",
              currency: "AED",
              taxEnabled: false,
              taxRateBps: 0,
              freeShippingThresholdFils: 0,
              updatedAt: 0,
            },
      );
    } catch (loadError) {
      setError(messageFor(loadError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadConfiguration();
  }, []);

  async function saveDiscount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const type = String(values.get("type"));
    const startsAt = dateFromInput(values.get("startsAt"));
    const endsAt = dateFromInput(values.get("endsAt"));
    setSaving(true);
    setError("");
    try {
      const save = httpsCallable(functions, "saveDiscount");
      await save({
        discountId: editingDiscount?.id ?? "new",
        code: String(values.get("code") ?? "").trim(),
        status: String(values.get("status") ?? ""),
        type,
        ...(type === "fixed_amount"
          ? { valueAed: String(values.get("valueAed") ?? "").trim() }
          : { percentage: String(values.get("percentage") ?? "").trim() }),
        usageLimit: String(values.get("usageLimit") ?? "").trim(),
        ...(startsAt === undefined ? {} : { startsAt }),
        ...(endsAt === undefined ? {} : { endsAt }),
      });
      setEditingDiscount(null);
      setShowForm(false);
      await loadConfiguration();
    } catch (saveError) {
      setError(messageFor(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveRate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      const save = httpsCallable(functions, "saveShippingRate");
      await save({
        rateId: editingRate?.id ?? "",
        title: String(values.get("title") ?? "").trim(),
        status: String(values.get("status") ?? ""),
        priceAed: String(values.get("priceAed") ?? "").trim(),
      });
      setEditingRate(null);
      setShowForm(false);
      await loadConfiguration();
    } catch (saveError) {
      setError(messageFor(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      const save = httpsCallable(functions, "saveStoreSettings");
      await save({
        storeName: String(values.get("storeName") ?? "").trim(),
        taxEnabled: values.get("taxEnabled") === "on",
        taxRatePercent: String(values.get("taxRatePercent") ?? "").trim(),
        freeShippingThresholdAed: String(
          values.get("freeShippingThresholdAed") ?? "",
        ).trim(),
      });
      await loadConfiguration();
    } catch (saveError) {
      setError(messageFor(saveError));
    } finally {
      setSaving(false);
    }
  }

  function startNew() {
    setEditingDiscount(null);
    setEditingRate(null);
    setDiscountType("fixed_amount");
    setShowForm(true);
    setError("");
  }

  return (
    <section className="products-shell">
      {error && <p className="error-message products-error" role="alert">{error}</p>}
      <nav aria-label="Store configuration" className="admin-tabs content-tabs">
        {([
          ["discounts", "Discount codes"],
          ["shipping", "Shipping rates"],
          ["settings", "Store settings"],
        ] as const).map(([key, label]) => (
          <button
            aria-current={section === key ? "page" : undefined}
            className={section === key ? "admin-tab active" : "admin-tab"}
            key={key}
            onClick={() => {
              setSection(key);
              setShowForm(false);
              setEditingDiscount(null);
              setEditingRate(null);
              setError("");
            }}
            type="button"
          >
            {label}
          </button>
        ))}
      </nav>

      {section === "settings" ? (
        <form
          className="product-form"
          key={settings?.updatedAt ?? "settings"}
          onSubmit={saveSettings}
        >
          <div className="product-form-heading">
            <div>
              <p className="eyebrow">Store configuration</p>
              <h2>Store settings</h2>
            </div>
          </div>
          {loading ? (
            <p role="status">Loading settings...</p>
          ) : (
            <>
              <div className="product-form-grid">
                <label>
                  Store name
                  <input
                    defaultValue={settings?.storeName ?? "Tohfa Luxe"}
                    maxLength={120}
                    name="storeName"
                    required
                    disabled={!canEdit}
                  />
                </label>
                <label>
                  Currency
                  <input value="AED" readOnly />
                </label>
                <label>
                  Tax rate (%)
                  <input
                    defaultValue={((settings?.taxRateBps ?? 0) / 100).toFixed(2)}
                    inputMode="decimal"
                    name="taxRatePercent"
                    required
                    disabled={!canEdit}
                  />
                </label>
                <label>
                  Free shipping threshold (AED; blank disables)
                  <input
                    defaultValue={
                      (settings?.freeShippingThresholdFils ?? 0) > 0
                        ? formatFils(settings?.freeShippingThresholdFils ?? 0)
                        : ""
                    }
                    inputMode="decimal"
                    name="freeShippingThresholdAed"
                    disabled={!canEdit}
                  />
                </label>
                <label className="checkbox-field">
                  <input
                    defaultChecked={settings?.taxEnabled ?? false}
                    name="taxEnabled"
                    type="checkbox"
                    disabled={!canEdit}
                  />
                  Enable tax
                </label>
              </div>
              <p className="form-hint">
                Threshold discounted item subtotal par apply hota hai. Blank/zero se free
                shipping off rahegi; amounts aur tax server integer fils mein calculate karta hai.
              </p>
              {canEdit && (
                <div className="product-form-actions">
                  <button className="primary-button" disabled={saving} type="submit">
                    {saving ? "Saving..." : "Save settings"}
                  </button>
                </div>
              )}
            </>
          )}
        </form>
      ) : showForm ? (
        section === "discounts" ? (
          <form
            className="product-form"
            key={editingDiscount?.id ?? "new-discount"}
            onSubmit={saveDiscount}
          >
            <div className="product-form-heading">
              <div>
                <p className="eyebrow">Discount code</p>
                <h2>{editingDiscount ? "Edit discount" : "Create discount"}</h2>
              </div>
              <button
                className="secondary-button"
                onClick={() => setShowForm(false)}
                type="button"
              >
                Cancel
              </button>
            </div>
            <div className="product-form-grid">
              <label>
                Code
                <input
                  defaultValue={editingDiscount?.code}
                  maxLength={64}
                  name="code"
                  pattern="[A-Za-z0-9_-]+"
                  required
                  disabled={Boolean(editingDiscount)}
                />
              </label>
              <label>
                Status
                <select defaultValue={editingDiscount?.status ?? "active"} name="status">
                  <option value="active">Active</option>
                  <option value="draft">Draft</option>
                  <option value="expired">Expired</option>
                  <option value="archived">Archived</option>
                </select>
              </label>
              <label>
                Type
                <select
                  onChange={(event) =>
                    setDiscountType(event.target.value as "fixed_amount" | "percentage")
                  }
                  value={discountType}
                  name="type"
                >
                  <option value="fixed_amount">Fixed AED amount</option>
                  <option value="percentage">Percentage</option>
                </select>
              </label>
              {discountType === "percentage" ? (
                <label>
                  Percentage (whole number)
                  <input
                    defaultValue={
                      editingDiscount?.type === "percentage"
                        ? editingDiscount.percentage
                        : ""
                    }
                    inputMode="numeric"
                    max={100}
                    min={1}
                    name="percentage"
                    required
                    type="number"
                  />
                </label>
              ) : (
                <label>
                  Value (AED)
                  <input
                    defaultValue={
                      editingDiscount?.type === "fixed_amount"
                        ? formatFils(editingDiscount.valueFils)
                        : ""
                    }
                    inputMode="decimal"
                    name="valueAed"
                    required
                  />
                </label>
              )}
              <label>
                Usage limit (optional)
                <input
                  defaultValue={editingDiscount?.usageLimit ?? ""}
                  min={0}
                  name="usageLimit"
                  type="number"
                />
              </label>
              <label>
                Starts at (optional)
                <input
                  defaultValue={toLocalDateTime(editingDiscount?.startsAt)}
                  name="startsAt"
                  type="datetime-local"
                />
              </label>
              <label>
                Ends at (optional)
                <input
                  defaultValue={toLocalDateTime(editingDiscount?.endsAt)}
                  name="endsAt"
                  type="datetime-local"
                />
              </label>
            </div>
            <p className="form-hint">
              Discount code uppercase form mein unique hota hai. Usage sirf successful draft
              conversion par transaction mein count hota hai.
            </p>
            <div className="product-form-actions">
              <button className="primary-button" disabled={saving} type="submit">
                {saving ? "Saving..." : "Save discount"}
              </button>
            </div>
          </form>
        ) : (
          <form
            className="product-form"
            key={editingRate?.id ?? "new-rate"}
            onSubmit={saveRate}
          >
            <div className="product-form-heading">
              <div>
                <p className="eyebrow">Shipping rate</p>
                <h2>{editingRate ? "Edit shipping rate" : "Add shipping rate"}</h2>
              </div>
              <button
                className="secondary-button"
                onClick={() => setShowForm(false)}
                type="button"
              >
                Cancel
              </button>
            </div>
            <div className="product-form-grid">
              <label>
                Rate name
                <input
                  defaultValue={editingRate?.title}
                  maxLength={120}
                  name="title"
                  required
                />
              </label>
              <label>
                Price (AED)
                <input
                  defaultValue={
                    editingRate ? formatFils(editingRate.priceFils) : "0.00"
                  }
                  inputMode="decimal"
                  name="priceAed"
                  required
                />
              </label>
              <label>
                Status
                <select defaultValue={editingRate?.status ?? "active"} name="status">
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>
            </div>
            <div className="product-form-actions">
              <button className="primary-button" disabled={saving} type="submit">
                {saving ? "Saving..." : "Save shipping rate"}
              </button>
            </div>
          </form>
        )
      ) : (
        <section aria-labelledby="configuration-list-title" className="product-panel">
          <div className="product-toolbar">
            <div>
              <p className="eyebrow">Store configuration</p>
              <h2 id="configuration-list-title">
                {section === "discounts" ? "Discount codes" : "Shipping rates"}
              </h2>
            </div>
            {canEdit && (
              <button className="primary-button" onClick={startNew} type="button">
                {section === "discounts" ? "Add discount" : "Add rate"}
              </button>
            )}
          </div>
          {!canEdit && (
            <p className="form-hint">Sirf admin role store configuration edit kar sakta hai.</p>
          )}
          {loading ? (
            <p role="status">Loading configuration...</p>
          ) : section === "discounts" ? (
            discounts.length === 0 ? (
              <p className="empty-state">No discount codes yet.</p>
            ) : (
              <div className="content-list">
                {discounts.map((discount) => (
                  <article className="content-row" key={discount.id}>
                    <div>
                      <h3>{discount.code}</h3>
                      <p>
                        {discount.type === "fixed_amount"
                          ? `AED ${formatFils(discount.valueFils)} off`
                          : `${discount.percentage}% off`}
                        {" · "}
                        {discount.usageCount ?? 0} used /{" "}
                        {discount.usageLimit ?? "unlimited"}
                      </p>
                    </div>
                    <div className="product-actions">
                      <span className={`status-badge status-${discount.status}`}>
                        {discount.status}
                      </span>
                      {canEdit && (
                        <button
                          className="secondary-button"
                          onClick={() => {
                            setEditingDiscount(discount);
                            setEditingRate(null);
                            setDiscountType(discount.type);
                            setShowForm(true);
                          }}
                          type="button"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : shippingRates.length === 0 ? (
            <p className="empty-state">No shipping rates yet.</p>
          ) : (
            <div className="content-list">
              {shippingRates.map((rate) => (
                <article className="content-row" key={rate.id}>
                  <div>
                    <h3>{rate.title}</h3>
                    <p>AED {formatFils(rate.priceFils)}</p>
                  </div>
                  <div className="product-actions">
                    <span className={`status-badge status-${rate.status}`}>
                      {rate.status}
                    </span>
                    {canEdit && (
                      <button
                        className="secondary-button"
                        onClick={() => {
                          setEditingRate(rate);
                          setEditingDiscount(null);
                          setShowForm(true);
                        }}
                        type="button"
                      >
                        Edit
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </section>
  );
}
