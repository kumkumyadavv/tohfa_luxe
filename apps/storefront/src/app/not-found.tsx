import Link from "next/link";

export default function NotFoundPage() {
  return (
    <main className="mx-auto grid min-h-[65vh] max-w-7xl place-items-center px-4 py-16 text-center">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-900">
          404 · Not found
        </p>
        <h1 className="mt-4 font-serif text-4xl sm:text-5xl">
          Ye page abhi available nahi hai.
        </h1>
        <p className="mt-4 text-stone-600">
          Link check karein, ya home par wapas jaayein.
        </p>
        <Link
          className="mt-7 inline-flex min-h-12 items-center rounded-full bg-stone-900 px-6 text-sm font-semibold text-white hover:bg-amber-950"
          href="/"
        >
          Home par jaayein
        </Link>
      </div>
    </main>
  );
}
