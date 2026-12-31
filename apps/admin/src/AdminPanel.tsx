import { useState } from "react";
import { Customers } from "./Customers";
import { CollectionsMenus } from "./CollectionsMenus";
import { DraftOrders } from "./DraftOrders";
import { Orders } from "./Orders";
import { Products } from "./Products";
import { StoreConfiguration } from "./StoreConfiguration";

type AdminPage =
  | "products"
  | "collections-menus"
  | "customers"
  | "draft-orders"
  | "orders"
  | "store-configuration";

export function AdminPanel({
  email,
  role,
  onLogout,
}: {
  email: string;
  role: "admin" | "staff";
  onLogout: () => void;
}) {
  const [page, setPage] = useState<AdminPage>("products");

  return (
    <main className="admin-shell">
      <header className="admin-header">
        <div>
          <p className="eyebrow">Tohfa Luxe · {role}</p>
          <h1>Admin panel</h1>
          <p>Signed in as {email}</p>
        </div>
        <button className="secondary-button" onClick={onLogout} type="button">
          Logout
        </button>
      </header>
      <nav aria-label="Admin sections" className="admin-tabs">
        {([
          ["products", "Products"],
          ["collections-menus", "Collections & menus"],
          ["customers", "Customers"],
          ["draft-orders", "Draft orders"],
          ["orders", "Orders"],
          ["store-configuration", "Discounts & shipping"],
        ] as const).map(([key, label]) => (
          <button
            aria-current={page === key ? "page" : undefined}
            className={page === key ? "admin-tab active" : "admin-tab"}
            key={key}
            onClick={() => setPage(key)}
            type="button"
          >
            {label}
          </button>
        ))}
      </nav>
      {page === "products" && <Products />}
      {page === "collections-menus" && <CollectionsMenus />}
      {page === "customers" && <Customers />}
      {page === "draft-orders" && <DraftOrders />}
      {page === "orders" && <Orders />}
      {page === "store-configuration" && (
        <StoreConfiguration canEdit={role === "admin"} />
      )}
    </main>
  );
}
