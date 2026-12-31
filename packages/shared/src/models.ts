import type { Seo } from "./product";

export type CollectionRule = {
  field: string;
  operator: "equals" | "not_equals" | "contains" | "greater_than" | "less_than";
  value: string | number | boolean;
};

export type Collection = {
  title: string;
  handle: string;
  description?: string;
  image?: string;
  seo?: Seo;
  kind: "manual" | "smart" | "parent";
  children: string[];
  productIds?: string[];
  rules?: CollectionRule[];
  createdAt?: number;
  updatedAt?: number;
};

export type MenuItem = {
  title: string;
  url: string;
  children?: MenuItem[];
};

export type Menu = {
  title: string;
  handle: string;
  items: MenuItem[];
};

export type Location = {
  id: string;
  name: string;
  address?: string;
  status: "active" | "inactive";
  createdAt: number;
  updatedAt: number;
};

export type Inventory = {
  productId: string;
  locationId: string;
  quantity: number;
  reservedQuantity: number;
  updatedAt: number;
};

export type Address = {
  name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  emirate?: string;
  country: string;
};

export type Customer = {
  id: string;
  authUid?: string;
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  addresses: Address[];
  tags: string[];
  marketingConsent: boolean;
  marketingConsentAt?: number;
  createdAt: number;
  updatedAt: number;
};

export type OrderPersonalization = {
  word: string;
};

export type OrderItem = {
  productId?: string;
  title: string;
  variantTitle?: string;
  sku?: string;
  unitPriceFils: number;
  quantity: number;
  image?: string;
  personalization?: OrderPersonalization;
};

export type PaymentRecord = {
  id: string;
  method: "ccavenue" | "manual" | "other";
  kind: "payment" | "refund";
  amountFils: number;
  reference?: string;
  createdAt: number;
};

export type OrderPaymentStatus =
  | "pending_payment"
  | "paid"
  | "partially_refunded"
  | "refunded";

export type OrderFulfillmentStatus =
  | "unfulfilled"
  | "partially_fulfilled"
  | "fulfilled";

export type OrderTimelineEvent = {
  type: string;
  message: string;
  createdAt: number;
};

export type OrderPrivateNote = {
  note: string;
  authorUid: string;
  createdAt: number;
};

export type Order = {
  id: string;
  orderNumber: string;
  customerId?: string;
  customerUid?: string;
  email?: string;
  phone?: string;
  shippingAddress?: Address;
  billingAddress?: Address;
  discountCode?: string;
  source: "online" | "draft" | "pos";
  items: OrderItem[];
  payments: PaymentRecord[];
  subtotalFils: number;
  discountFils: number;
  shippingFils: number;
  taxFils: number;
  totalFils: number;
  refundedFils: number;
  balanceFils?: number;
  paymentStatus: OrderPaymentStatus;
  fulfillmentStatus: OrderFulfillmentStatus;
  cancelledAt?: number;
  timeline: OrderTimelineEvent[];
  createdAt: number;
  updatedAt: number;
};

export type DraftOrderStatus =
  | "draft"
  | "sent"
  | "completed"
  | "cancelled"
  | "expired";

export type DraftOrder = {
  id: string;
  orderId?: string;
  customerId?: string;
  email?: string;
  phone?: string;
  shippingAddress?: Address;
  billingAddress?: Address;
  note?: string;
  discountCode?: string;
  shippingInputFils?: number;
  items: OrderItem[];
  subtotalFils: number;
  discountFils: number;
  shippingFils: number;
  taxFils: number;
  totalFils: number;
  status: DraftOrderStatus;
  createdAt: number;
  updatedAt: number;
};

export type DiscountStatus = "active" | "draft" | "expired" | "archived";

export type Discount =
  | {
      id: string;
      code: string;
      status: DiscountStatus;
      type: "fixed_amount";
      valueFils: number;
      usageLimit?: number;
      usageCount?: number;
      startsAt?: number;
      endsAt?: number;
      createdAt: number;
      updatedAt?: number;
    }
  | {
      id: string;
      code: string;
      status: DiscountStatus;
      type: "percentage";
      percentage: number;
      usageLimit?: number;
      usageCount?: number;
      startsAt?: number;
      endsAt?: number;
      createdAt: number;
      updatedAt?: number;
    };

export type ShippingRateStatus = "active" | "inactive";

export type ShippingRate = {
  id: string;
  title: string;
  status: ShippingRateStatus;
  priceFils: number;
  freeShippingThresholdFils?: number;
  createdAt: number;
  updatedAt: number;
};

export type Settings = {
  storeName: string;
  currency: "AED";
  taxEnabled: boolean;
  taxRateBps: number;
  freeShippingThresholdFils?: number;
  updatedAt: number;
};
