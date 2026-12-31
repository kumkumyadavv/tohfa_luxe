import { FirebaseError } from "firebase/app";
import { collection, doc, getDocs, orderBy, query } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { Address, Customer } from "@tohfa-luxe/shared";
import { db, functions } from "./firebase";

type CustomerRecord = Customer & { id: string };
type CustomerInput = {
  customerId: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  addresses: Address[];
  tags: string[];
  marketingConsent: boolean;
};
const pageSize = 10;

function messageFor(error: unknown) {
  if (error instanceof FirebaseError || error instanceof Error) return error.message;
  return "Customer save nahi ho saka.";
}

function displayName(customer: CustomerRecord) {
  return [customer.firstName, customer.lastName].filter(Boolean).join(" ") || customer.email;
}

export function Customers() {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<CustomerRecord | null>(null);
  const [showForm, setShowForm] = useState(false);

  async function loadCustomers() {
    setLoading(true);
    setError("");
    try {
      const result = await getDocs(
        query(collection(db, "customers"), orderBy("email", "asc")),
      );
      setCustomers(
        result.docs.map((snapshot) => ({
          ...(snapshot.data() as Customer),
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
    void loadCustomers();
  }, []);

  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return customers.filter((customer) =>
      [customer.firstName, customer.lastName, customer.email, customer.phone]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase()
        .includes(needle),
    );
  }, [customers, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);

  useEffect(() => {
    if (page >= pageCount) setPage(pageCount - 1);
  }, [page, pageCount]);

  async function saveCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const addressFields = {
      name: String(values.get("addressName") ?? "").trim(),
      phone: String(values.get("addressPhone") ?? "").trim(),
      line1: String(values.get("line1") ?? "").trim(),
      line2: String(values.get("line2") ?? "").trim(),
      city: String(values.get("city") ?? "").trim(),
      emirate: String(values.get("emirate") ?? "").trim(),
      country: String(values.get("country") ?? "").trim() || "AE",
    };
    const hasAddress = Object.entries(addressFields).some(
      ([key, value]) => key !== "country" && value.length > 0,
    );
    const addresses = editing?.addresses ?? [];
    const nextAddresses = hasAddress
      ? [addressFields, ...addresses.slice(1)]
      : addresses.slice(1);

    const input: CustomerInput = {
      customerId: editing?.id ?? doc(collection(db, "customers")).id,
      email: String(values.get("email") ?? "").trim(),
      firstName: String(values.get("firstName") ?? "").trim(),
      lastName: String(values.get("lastName") ?? "").trim(),
      phone: String(values.get("phone") ?? "").trim(),
      addresses: nextAddresses,
      tags: String(values.get("tags") ?? "")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      marketingConsent: values.get("marketingConsent") === "on",
    };

    setSaving(true);
    setError("");
    try {
      const save = httpsCallable<CustomerInput, { customerId: string }>(
        functions,
        "saveCustomer",
      );
      await save(input);
      setShowForm(false);
      setEditing(null);
      setPage(0);
      await loadCustomers();
    } catch (saveError) {
      setError(messageFor(saveError));
    } finally {
      setSaving(false);
    }
  }

  const address = editing?.addresses[0];
  return (
    <section className="products-shell">
      {error && <p className="error-message products-error" role="alert">{error}</p>}
      {showForm ? (
        <form className="product-form" onSubmit={saveCustomer}>
          <div className="product-form-heading">
            <div>
              <p className="eyebrow">Customer record</p>
              <h2>{editing ? "Edit customer" : "Add customer"}</h2>
            </div>
            <button className="secondary-button" onClick={() => setShowForm(false)} type="button">
              Cancel
            </button>
          </div>
          <div className="product-form-grid">
            <label>
              Email
              <input defaultValue={editing?.email} maxLength={254} name="email" required type="email" />
            </label>
            <label>
              Phone
              <input defaultValue={editing?.phone} maxLength={32} name="phone" type="tel" />
            </label>
            <label>
              First name
              <input defaultValue={editing?.firstName} maxLength={80} name="firstName" />
            </label>
            <label>
              Last name
              <input defaultValue={editing?.lastName} maxLength={80} name="lastName" />
            </label>
            <label>
              Address contact
              <input defaultValue={address?.name} maxLength={120} name="addressName" />
            </label>
            <label>
              Address phone
              <input defaultValue={address?.phone} maxLength={32} name="addressPhone" type="tel" />
            </label>
            <label className="wide-field">
              Address line 1
              <input defaultValue={address?.line1} maxLength={200} name="line1" />
            </label>
            <label className="wide-field">
              Address line 2
              <input defaultValue={address?.line2} maxLength={200} name="line2" />
            </label>
            <label>
              City
              <input defaultValue={address?.city} maxLength={100} name="city" />
            </label>
            <label>
              Emirate
              <input defaultValue={address?.emirate} maxLength={100} name="emirate" />
            </label>
            <label>
              Country code
              <input defaultValue={address?.country} maxLength={2} name="country" />
            </label>
            <label className="wide-field">
              Tags (comma separated)
              <input defaultValue={editing?.tags.join(", ")} maxLength={800} name="tags" />
            </label>
            <label className="checkbox-field wide-field">
              <input
                defaultChecked={editing?.marketingConsent ?? false}
                name="marketingConsent"
                type="checkbox"
              />
              Marketing consent
            </label>
          </div>
          <div className="product-form-actions">
            <button className="secondary-button" onClick={() => setShowForm(false)} type="button">
              Cancel
            </button>
            <button className="primary-button" disabled={saving} type="submit">
              {saving ? "Saving..." : "Save customer"}
            </button>
          </div>
        </form>
      ) : (
        <section aria-labelledby="customers-title" className="product-panel">
          <div className="product-toolbar">
            <div>
              <h2 id="customers-title">Customers</h2>
              <p>{filtered.length} customers</p>
            </div>
            <button
              className="primary-button"
              onClick={() => {
                setEditing(null);
                setShowForm(true);
              }}
              type="button"
            >
              Add customer
            </button>
          </div>
          <div className="product-filters customer-filters">
            <label>
              Search customers
              <input
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
                placeholder="Name, email or phone"
                type="search"
                value={search}
              />
            </label>
          </div>
          {loading ? (
            <p role="status">Loading customers...</p>
          ) : visible.length === 0 ? (
            <p className="empty-products">No customers found.</p>
          ) : (
            <div className="product-list">
              {visible.map((customer) => (
                <article className="customer-row" key={customer.id}>
                  <div>
                    <h3>{displayName(customer)}</h3>
                    <p>{customer.email}{customer.phone ? ` · ${customer.phone}` : ""}</p>
                  </div>
                  <span>{customer.marketingConsent ? "Marketing opt-in" : "No marketing consent"}</span>
                  <button
                    className="secondary-button"
                    onClick={() => {
                      setEditing(customer);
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
          <nav aria-label="Customer pages" className="pagination">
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
    </section>
  );
}
