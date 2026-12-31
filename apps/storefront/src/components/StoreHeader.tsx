import Link from "next/link";

export function StoreHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-[#fbf8f3]/95 backdrop-blur">
      <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          aria-label="Tohfa Luxe home"
          className="font-serif text-xl font-semibold tracking-wide text-stone-900"
          href="/"
        >
          Tohfa Luxe
        </Link>
        <nav aria-label="Main navigation" className="flex items-center gap-5 text-sm">
          <Link className="text-stone-700 hover:text-stone-950" href="/#collections">
            Collections
          </Link>
          <Link className="text-stone-700 hover:text-stone-950" href="/#featured">
            Gifts
          </Link>
        </nav>
      </div>
    </header>
  );
}
