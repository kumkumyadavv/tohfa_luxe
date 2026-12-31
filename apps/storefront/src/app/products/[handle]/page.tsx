import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductGallery } from "@/components/ProductGallery";
import { ProductOptions } from "@/components/ProductOptions";
import { getProduct } from "@/lib/catalog";
import { formatAed } from "@/lib/money";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ handle: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { handle } = await params;
  const product = await getProduct(handle);
  if (!product) return { title: "Product not found" };
  return {
    title: product.seo?.title ?? product.title,
    description:
      product.seo?.description ??
      (product.description.slice(0, 300) ||
        `Discover ${product.title} at Tohfa Luxe.`),
  };
}

export default async function ProductPage({ params }: PageProps) {
  const { handle } = await params;
  const product = await getProduct(handle);
  if (!product) notFound();

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
      <div className="grid gap-8 lg:grid-cols-2 lg:gap-14">
        <ProductGallery images={product.images} title={product.title} />
        <section className="py-2 sm:py-5">
          {product.productType && (
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-900">
              {product.productType}
            </p>
          )}
          <h1 className="mt-3 font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
            {product.title}
          </h1>
          <div className="mt-5 flex items-baseline gap-3">
            <p className="text-xl font-semibold">{formatAed(product.priceFils)}</p>
            {product.compareAtFils !== undefined && (
              <p className="text-base text-stone-500 line-through">
                {formatAed(product.compareAtFils)}
              </p>
            )}
          </div>
          {product.description && (
            <p className="mt-6 whitespace-pre-line leading-7 text-stone-600">
              {product.description}
            </p>
          )}
          <ProductOptions isPersonalizable={product.isPersonalizable} />
        </section>
      </div>
    </main>
  );
}
