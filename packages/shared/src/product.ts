export type Product = {
  title: string;
  handle: string;              // URL: /products/{handle}
  status: "active" | "draft" | "archived";
  productType: string;
  tags: string[];
  priceFils: number;           // AED 85 = 8500
  compareAtFils?: number;
  images: string[];
  description: string;
  isPersonalizable: boolean;
  seo?: Seo;
  createdAt: number;
  collectionHandles: string[];
};

export type Seo = {
  title?: string;
  description?: string;
};