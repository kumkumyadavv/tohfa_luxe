import Image from "next/image";
import Link from "next/link";
import type { CatalogProduct } from "@/lib/catalog";
import { formatAed } from "@/lib/money";

export function ProductCard({ product }: { product: CatalogProduct }) {
  return (
    <article className="group min-w-0">
      <Link
        aria-label={`${product.title}, ${formatAed(product.priceFils)}`}
        className="block"
        href={`/products/${product.handle}`}
      >
        <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-stone-100">
          {product.images[0] ? (
            <Image
              alt={product.title}
              className="object-cover transition duration-500 group-hover:scale-[1.03]"
              fill
              sizes="(max-width: 640px) 48vw, (max-width: 1024px) 30vw, 24vw"
              src={product.images[0]}
              unoptimized
            />
          ) : (
            <div className="grid h-full place-items-center bg-gradient-to-br from-amber-50 to-stone-200 px-6 text-center font-serif text-lg text-stone-500">
              {product.title}
            </div>
          )}
        </div>
        <div className="pt-3">
          <h3 className="truncate font-medium text-stone-900">{product.title}</h3>
          <p className="mt-1 text-sm text-stone-600">{formatAed(product.priceFils)}</p>
        </div>
      </Link>
    </article>
  );
}
