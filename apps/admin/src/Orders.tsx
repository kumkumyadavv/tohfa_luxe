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
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  Order,
  OrderFulfillmentStatus,
  OrderPaymentStatus,
  OrderPrivateNote,
} from "@tohfa-luxe/shared";
import { db, functions } from "./firebase";

type OrderRecord = Order & { id: string };
type NoteRecord = OrderPrivateNote & { id: string };
type PaymentFilter = OrderPaymentStatus | "all";
type FulfillmentFilter = OrderFulfillmentStatus | "all";

const pageSize = 10;
const paymentStatuses: PaymentFilter[] = [
  "all",
  "pending_payment",
  "paid",
  "partially_refunded",
  "refunded",
];
const fulfillmentStatuses: OrderFulfillmentStatus[] = [
  "unfulfilled",
  "partially_fulfilled",
  "fulfilled",
];

function formatFils(value: number) {
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;
}

function formatDate(value: number) {
  return new Date(value).toLocaleString("en-AE");
}

function messageFor(error: unknown) {
  if (error instanceof FirebaseError || error instanceof Error) return error.message;
  return "Order operation nahi ho saka.";
}

function paymentLabel(status: string) {
  return status.replaceAll("_", " ");
}

export function Orders() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>("all");
  const [fulfillmentFilter, setFulfillmentFilter] =
    useState<FulfillmentFilter>("all");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [notesLoading, setNotesLoading] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [fulfillmentSaving, setFulfillmentSaving] = useState(false);
  const [noteSaving, setNoteSaving] = useState(false);
  const [paymentKey, setPaymentKey] = useState(() => crypto.randomUUID());
  const [notesRevision, setNotesRevision] = useState(0);
  const [error, setError] = useState("");

  async function loadOrders() {
    setLoading(true);
    setError("");
    try {
      const snapshot = await getDocs(
        query(collection(db, "orders"), orderBy("createdAt", "desc")),
      );
      setOrders(
        snapshot.docs.map((orderSnapshot) => ({
          ...(orderSnapshot.data() as Order),
          id: orderSnapshot.id,
        })),
      );
    } catch (loadError) {
      setError(messageFor(loadError));
    } finally {
      setLoading(false);
    }
  }

  async function refreshSelectedOrder(orderId: string) {
    const snapshot = await getDoc(doc(db, "orders", orderId));
    if (snapshot.exists()) {
      setSelectedOrder({ ...(snapshot.data() as Order), id: snapshot.id });
    }
  }

  useEffect(() => {
    void loadOrders();
  }, []);

  useEffect(() => {
    let active = true;
    if (!selectedOrder) {
      setNotes([]);
      return () => {
        active = false;
      };
    }
    setNotesLoading(true);
    getDocs(
      query(
        collection(db, "orders", selectedOrder.id, "private"),
        orderBy("createdAt", "asc"),
      ),
    )
      .then((snapshot) => {
        if (active) {
          setNotes(
            snapshot.docs.map((noteSnapshot) => ({
              ...(noteSnapshot.data() as OrderPrivateNote),
              id: noteSnapshot.id,
            })),
          );
        }
      })
      .catch((notesError: unknown) => {
        if (active) setError(messageFor(notesError));
      })
      .finally(() => {
        if (active) setNotesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedOrder?.id, notesRevision]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return orders.filter((order) => {
      const matchesPayment =
        paymentFilter === "all" || order.paymentStatus === paymentFilter;
      const matchesFulfillment =
        fulfillmentFilter === "all" ||
        order.fulfillmentStatus === fulfillmentFilter;
      const searchable = [
        order.orderNumber,
        order.id,
        order.email,
        order.phone,
        order.customerId,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase();
      return (
        matchesPayment &&
        matchesFulfillment &&
        searchable.includes(needle)
      );
    });
  }, [orders, search, paymentFilter, fulfillmentFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);

  useEffect(() => {
    if (page >= pageCount) setPage(pageCount - 1);
  }, [page, pageCount]);

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedOrder) return;
    const formData = new FormData(event.currentTarget);
    setPaymentSaving(true);
    setError("");
    try {
      const record = httpsCallable<
        {
          orderId: string;
          amountAed: string;
          reference: string;
          idempotencyKey: string;
        },
        { paymentId: string; paymentStatus: string; balanceFils: number }
      >(functions, "recordOrderPayment");
      await record({
        orderId: selectedOrder.id,
        amountAed: String(formData.get("amountAed") ?? "").trim(),
        reference: String(formData.get("reference") ?? "").trim(),
        idempotencyKey: paymentKey,
      });
      await Promise.all([loadOrders(), refreshSelectedOrder(selectedOrder.id)]);
      setPaymentOpen(false);
      setPaymentKey(crypto.randomUUID());
    } catch (paymentError) {
      setError(messageFor(paymentError));
    } finally {
      setPaymentSaving(false);
    }
  }

  async function updateFulfillment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedOrder) return;
    const formData = new FormData(event.currentTarget);
    setFulfillmentSaving(true);
    setError("");
    try {
      const update = httpsCallable<
        { orderId: string; fulfillmentStatus: OrderFulfillmentStatus },
        { orderId: string; fulfillmentStatus: OrderFulfillmentStatus; updated: boolean }
      >(functions, "updateOrderFulfillment");
      await update({
        orderId: selectedOrder.id,
        fulfillmentStatus: String(
          formData.get("fulfillmentStatus"),
        ) as OrderFulfillmentStatus,
      });
      await Promise.all([loadOrders(), refreshSelectedOrder(selectedOrder.id)]);
    } catch (fulfillmentError) {
      setError(messageFor(fulfillmentError));
    } finally {
      setFulfillmentSaving(false);
    }
  }

  async function addPrivateNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedOrder) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    setNoteSaving(true);
    setError("");
    try {
      const addNote = httpsCallable<
        { orderId: string; note: string },
        { noteId: string }
      >(functions, "addOrderPrivateNote");
      await addNote({
        orderId: selectedOrder.id,
        note: String(formData.get("note") ?? "").trim(),
      });
      form.reset();
      setNotesRevision((revision) => revision + 1);
      await Promise.all([loadOrders(), refreshSelectedOrder(selectedOrder.id)]);
    } catch (noteError) {
      setError(messageFor(noteError));
    } finally {
      setNoteSaving(false);
    }
  }

  return (
    <section className="products-shell">
      {error && <p className="error-message products-error" role="alert">{error}</p>}
      {selectedOrder ? (
        <OrderDetail
          order={selectedOrder}
          notes={notes}
          notesLoading={notesLoading}
          paymentOpen={paymentOpen}
          paymentSaving={paymentSaving}
          fulfillmentSaving={fulfillmentSaving}
          noteSaving={noteSaving}
          onBack={() => {
            setSelectedOrder(null);
            setPaymentOpen(false);
          }}
          onPaymentOpen={() => {
            setPaymentOpen(true);
          }}
          onPaymentCancel={() => setPaymentOpen(false)}
          onPaymentSubmit={recordPayment}
          onFulfillmentSubmit={updateFulfillment}
          onNoteSubmit={addPrivateNote}
        />
      ) : (
        <section aria-labelledby="orders-title" className="product-panel">
          <div className="product-toolbar">
            <div>
              <h2 id="orders-title">Orders</h2>
              <p>{filtered.length} orders</p>
            </div>
            <button
              className="secondary-button"
              disabled={loading}
              onClick={() => void loadOrders()}
              type="button"
            >
              Refresh
            </button>
          </div>
          <div className="product-filters order-filters">
            <label>
              Search orders
              <input
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
                placeholder="Order number, email, phone or ID"
                type="search"
                value={search}
              />
            </label>
            <label>
              Payment status
              <select
                onChange={(event) => {
                  setPaymentFilter(event.target.value as PaymentFilter);
                  setPage(0);
                }}
                value={paymentFilter}
              >
                {paymentStatuses.map((status) => (
                  <option key={status} value={status}>
                    {status === "all" ? "All payment statuses" : paymentLabel(status)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Fulfillment status
              <select
                onChange={(event) => {
                  setFulfillmentFilter(event.target.value as FulfillmentFilter);
                  setPage(0);
                }}
                value={fulfillmentFilter}
              >
                <option value="all">All fulfillment statuses</option>
                {fulfillmentStatuses.map((status) => (
                  <option key={status} value={status}>{paymentLabel(status)}</option>
                ))}
              </select>
            </label>
          </div>
          {loading ? (
            <p role="status">Loading orders...</p>
          ) : visible.length === 0 ? (
            <p className="empty-products">No orders found.</p>
          ) : (
            <div className="product-list">
              {visible.map((order) => (
                <article className="order-row" key={order.id}>
                  <div className="order-row-summary">
                    <h3>{order.orderNumber}</h3>
                    <p>{order.email || order.phone || order.customerId || "Guest checkout"}</p>
                    <small>{formatDate(order.createdAt)}</small>
                  </div>
                  <strong>AED {formatFils(order.totalFils)}</strong>
                  <div className="order-statuses">
                    <span className={`status-badge status-${order.paymentStatus}`}>
                      {paymentLabel(order.paymentStatus)}
                    </span>
                    <span className={`status-badge status-${order.fulfillmentStatus}`}>
                      {paymentLabel(order.fulfillmentStatus)}
                    </span>
                  </div>
                  <button
                    className="secondary-button"
                    onClick={() => {
                      setError("");
                      setSelectedOrder(order);
                    }}
                    type="button"
                  >
                    View details
                  </button>
                </article>
              ))}
            </div>
          )}
          <nav aria-label="Order pages" className="pagination">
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

function OrderDetail({
  order,
  notes,
  notesLoading,
  paymentOpen,
  paymentSaving,
  fulfillmentSaving,
  noteSaving,
  onBack,
  onPaymentOpen,
  onPaymentCancel,
  onPaymentSubmit,
  onFulfillmentSubmit,
  onNoteSubmit,
}: {
  order: OrderRecord;
  notes: NoteRecord[];
  notesLoading: boolean;
  paymentOpen: boolean;
  paymentSaving: boolean;
  fulfillmentSaving: boolean;
  noteSaving: boolean;
  onBack: () => void;
  onPaymentOpen: () => void;
  onPaymentCancel: () => void;
  onPaymentSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  onFulfillmentSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  onNoteSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  return (
    <section aria-labelledby="order-detail-title" className="product-panel order-detail">
      <div className="product-toolbar">
        <div>
          <p className="eyebrow">Order details</p>
          <h2 id="order-detail-title">{order.orderNumber}</h2>
        </div>
        <button className="secondary-button" onClick={onBack} type="button">Back to orders</button>
      </div>
      <div className="order-detail-summary">
        <div>
          <span>Customer</span>
          <strong>{order.email || "Guest checkout"}</strong>
          {order.phone && <small>{order.phone}</small>}
        </div>
        <div>
          <span>Total</span>
          <strong>AED {formatFils(order.totalFils)}</strong>
        </div>
        <div>
          <span>Payment</span>
          <strong>{paymentLabel(order.paymentStatus)}</strong>
          {order.balanceFils !== undefined && order.balanceFils > 0 && (
            <small>Balance: AED {formatFils(order.balanceFils)}</small>
          )}
        </div>
        <div>
          <span>Fulfillment</span>
          <strong>{paymentLabel(order.fulfillmentStatus)}</strong>
        </div>
        <div>
          <span>Placed</span>
          <strong>{formatDate(order.createdAt)}</strong>
        </div>
      </div>

      <section className="order-detail-section">
        <h3>Items</h3>
        <div className="order-item-list">
          {order.items.map((item, index) => (
            <article className="order-item" key={`${item.productId ?? item.title}-${index}`}>
              {item.image && <img alt="" src={item.image} />}
              <div>
                <strong>{item.title}</strong>
                {item.variantTitle && <small>{item.variantTitle}</small>}
                {item.personalization?.word && (
                  <small>Personalization: {item.personalization.word}</small>
                )}
              </div>
              <span>AED {formatFils(item.unitPriceFils)} × {item.quantity}</span>
            </article>
          ))}
        </div>
      </section>

      <section className="order-detail-section">
        <div className="product-toolbar">
          <h3>Payments</h3>
          {order.paymentStatus === "pending_payment" && (
            <button className="primary-button" onClick={onPaymentOpen} type="button">
              Record payment
            </button>
          )}
        </div>
        {order.payments.length === 0 ? (
          <p>No payments recorded.</p>
        ) : (
          <div className="order-item-list">
            {order.payments.map((payment) => (
              <article className="order-item payment-item" key={payment.id}>
                <div>
                  <strong>{paymentLabel(payment.kind)} · {payment.method}</strong>
                  <small>{formatDate(payment.createdAt)}</small>
                  {payment.reference && <small>Reference: {payment.reference}</small>}
                </div>
                <strong>AED {formatFils(payment.amountFils)}</strong>
              </article>
            ))}
          </div>
        )}
        {paymentOpen && (
          <form className="order-action-form" onSubmit={onPaymentSubmit}>
            <p>
              Enter the received amount in AED. The server checks the current balance and
              prevents overpayment. Repeated requests use the same key safely.
            </p>
            <label>
              Payment amount (AED)
              <input
                defaultValue={
                  order.balanceFils === undefined ? "" : formatFils(order.balanceFils)
                }
                inputMode="decimal"
                name="amountAed"
                required
                type="text"
              />
            </label>
            <label>
              Reference (optional)
              <input maxLength={120} name="reference" />
            </label>
            <div className="product-form-actions">
              <button className="secondary-button" onClick={onPaymentCancel} type="button">
                Cancel
              </button>
              <button className="primary-button" disabled={paymentSaving} type="submit">
                {paymentSaving ? "Recording..." : "Confirm payment"}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="order-detail-section">
        <div className="product-toolbar">
          <h3>Fulfillment</h3>
          <span className={`status-badge status-${order.fulfillmentStatus}`}>
            {paymentLabel(order.fulfillmentStatus)}
          </span>
        </div>
        <form className="order-inline-form" onSubmit={onFulfillmentSubmit}>
          <label>
            Fulfillment status
            <select defaultValue={order.fulfillmentStatus} name="fulfillmentStatus">
              {fulfillmentStatuses.map((status) => (
                <option key={status} value={status}>{paymentLabel(status)}</option>
              ))}
            </select>
          </label>
          <button className="secondary-button" disabled={fulfillmentSaving} type="submit">
            {fulfillmentSaving ? "Saving..." : "Update status"}
          </button>
        </form>
      </section>

      <section className="order-detail-section">
        <h3>Timeline</h3>
        {order.timeline.length === 0 ? (
          <p>No timeline events.</p>
        ) : (
          <ol className="order-timeline">
            {order.timeline.map((event, index) => (
              <li key={`${event.createdAt}-${event.type}-${index}`}>
                <strong>{paymentLabel(event.type)}</strong>
                <span>{event.message}</span>
                <small>{formatDate(event.createdAt)}</small>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="order-detail-section">
        <h3>Private notes</h3>
        {notesLoading ? (
          <p role="status">Loading private notes...</p>
        ) : notes.length === 0 ? (
          <p>No private notes.</p>
        ) : (
          <div className="order-note-list">
            {notes.map((note) => (
              <article className="order-note" key={note.id}>
                <p>{note.note}</p>
                <small>{formatDate(note.createdAt)} · Staff {note.authorUid}</small>
              </article>
            ))}
          </div>
        )}
        <form className="order-action-form" onSubmit={onNoteSubmit}>
          <label>
            Add private note
            <textarea maxLength={2000} name="note" required rows={3} />
          </label>
          <button className="secondary-button" disabled={noteSaving} type="submit">
            {noteSaving ? "Saving..." : "Add note"}
          </button>
        </form>
      </section>
    </section>
  );
}
