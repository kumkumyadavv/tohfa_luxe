"use client";

import Image from "next/image";
import { useState } from "react";

export function ProductGallery({
  title,
  images,
}: {
  title: string;
  images: string[];
}) {
  const [selectedImage, setSelectedImage] = useState(0);
  const activeImage = images[selectedImage];

  return (
    <div
      className={
        images.length > 1
          ? "grid gap-3 sm:grid-cols-[76px_minmax(0,1fr)]"
          : "grid gap-3"
      }
    >
      {images.length > 1 && (
        <div
          aria-label="Product gallery thumbnails"
          className="order-2 flex gap-2 overflow-x-auto sm:order-1 sm:flex-col"
        >
          {images.map((image, index) => (
            <button
              aria-label={`Show image ${index + 1} of ${images.length}`}
              aria-pressed={selectedImage === index}
              className={`relative aspect-square w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-stone-100 ${
                selectedImage === index ? "border-amber-800" : "border-transparent"
              }`}
              key={image}
              onClick={() => setSelectedImage(index)}
              type="button"
            >
              <Image
                alt=""
                className="object-cover"
                fill
                sizes="64px"
                src={image}
                unoptimized
              />
            </button>
          ))}
        </div>
      )}
      <div className="relative order-1 aspect-[4/5] overflow-hidden rounded-3xl bg-stone-100 sm:order-2">
        {activeImage ? (
          <Image
            alt={title}
            className="object-cover"
            fill
            priority
            sizes="(max-width: 640px) 100vw, 55vw"
            src={activeImage}
            unoptimized
          />
        ) : (
          <div className="grid h-full place-items-center bg-gradient-to-br from-amber-50 to-stone-200 px-8 text-center font-serif text-2xl text-stone-500">
            {title}
          </div>
        )}
      </div>
    </div>
  );
}
