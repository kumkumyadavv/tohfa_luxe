export type Product = {
  title: string;
  handle: string;              // URL: /products/{handle}
  status: "active" | "draft" | "archived";
  productType: string;
  priceFils: number;           // AED 85 = 8500
  compareAtFils?: number;
  images: string[];
  isPersonalizable: boolean;
  collectionHandles: string[];
};