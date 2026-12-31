import Image from "next/image";
import Link from "next/link";
import { ProductGrid } from "@/components/ProductGrid";
import { getHomeCatalog } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Thoughtful gifts",
  description:
    "Discover thoughtful gifts and personal keepsakes, curated by Tohfa Luxe in the UAE.",
};

export default async function HomePage() {
  const { collections, products } = await getHomeCatalog();

  return (
    <main>
      <section className="mx-auto grid max-w-7xl items-center gap-8 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[1fr_0.9fr] lg:gap-14 lg:px-8 lg:py-20">
        <div className="max-w-xl">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-900">
            Thoughtfully chosen · UAE
          </p>
          <h1 className="mt-5 font-serif text-4xl leading-tight tracking-tight text-stone-900 sm:text-6xl">
            Gifts that make the moment yours.
          </h1>
          <p className="mt-5 max-w-lg text-base leading-7 text-stone-600 sm:text-lg">
            Meaningful keepsakes, made for celebrations big and small.
          </p>
          <Link
            className="mt-8 inline-flex min-h-12 items-center justify-center rounded-full bg-stone-900 px-6 text-sm font-semibold text-white transition hover:bg-amber-950"
            href="#featured"
          >
            Explore the collection
          </Link>
        </div>
        <div className="relative aspect-[5/4] overflow-hidden rounded-[2rem] bg-gradient-to-br from-amber-100 via-orange-50 to-stone-200">
          {collections[0]?.image ? (
            <Image
              alt=""
              className="object-cover"
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 45vw"
              src={collections[0].image}
              unoptimized
            />
          ) : (
            <div className="absolute inset-0 grid place-items-center p-8 text-center">
              <p className="max-w-sm font-serif text-3xl leading-snug text-amber-950 sm:text-4xl">
                Little details. Lasting memories.
              </p>
            </div>
          )}
        </div>
      </section>

      {collections.length > 0 && (
        <section
          aria-labelledby="collections-title"
          className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8"
          id="collections"
        >
          <div className="mb-6 flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-900">
                Find your something
              </p>
              <h2 className="mt-2 font-serif text-3xl" id="collections-title">
                Shop collections
              </h2>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-6">
            {collections.map((item) => (
              <Link
                className="group relative flex min-h-32 items-end overflow-hidden rounded-2xl bg-stone-200 p-4 sm:aspect-[4/3]"
                href={`/collections/${item.handle}`}
                key={item.id}
              >
                {item.image && (
                  <Image
                    alt=""
                    className="object-cover transition duration-500 group-hover:scale-105"
                    fill
                    sizes="(max-width: 640px) 45vw, 18vw"
                    src={item.image}
                    unoptimized
                  />
                )}
                <span className="relative z-10 rounded-lg bg-white/90 px-3 py-2 text-sm font-medium text-stone-900 backdrop-blur">
                  {item.title}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section
        aria-labelledby="featured-title"
        className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8"
        id="featured"
      >
        <div className="mb-7">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-900">
            The little things
          </p>
          <h2 className="mt-2 font-serif text-3xl" id="featured-title">
            Gifts to remember
          </h2>
        </div>
        <ProductGrid products={products} />
      </section>
    </main>
  );
}
