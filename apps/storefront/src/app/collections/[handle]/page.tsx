import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductGrid } from "@/components/ProductGrid";
import { getCollection, getCollectionProducts } from "@/lib/catalog";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ handle: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { handle } = await params;
  const collection = await getCollection(handle);
  if (!collection) return { title: "Collection not found" };
  return {
    title: collection.seo?.title ?? collection.title,
    description:
      collection.seo?.description ??
      collection.description ??
      `Explore ${collection.title} at Tohfa Luxe.`,
  };
}

export default async function CollectionPage({ params }: PageProps) {
  const { handle } = await params;
  const collection = await getCollection(handle);
  if (!collection) notFound();
  const products = await getCollectionProducts(handle);

  return (
    <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
      <header className="mb-8 max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-900">
          Collection
        </p>
        <h1 className="mt-3 font-serif text-4xl tracking-tight sm:text-5xl">
          {collection.title}
        </h1>
        {collection.description && (
          <p className="mt-4 text-base leading-7 text-stone-600">
            {collection.description}
          </p>
        )}
      </header>
      <ProductGrid products={products} />
    </main>
  );
}
