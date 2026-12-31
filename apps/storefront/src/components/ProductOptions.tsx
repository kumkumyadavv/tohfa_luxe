"use client";

import { useState } from "react";

export function ProductOptions({
  isPersonalizable,
}: {
  isPersonalizable: boolean;
}) {
  const [quantity, setQuantity] = useState("1");
  const [word, setWord] = useState("");

  return (
    <div className="mt-8 space-y-5 border-t border-stone-200 pt-6">
      <label className="block max-w-36 text-sm font-medium text-stone-800">
        Quantity
        <input
          className="mt-2 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 text-base"
          min={1}
          onChange={(event) => setQuantity(event.target.value)}
          required
          step={1}
          type="number"
          value={quantity}
        />
      </label>
      {isPersonalizable && (
        <label className="block text-sm font-medium text-stone-800">
          Personalization word <span aria-hidden="true" className="text-red-700">*</span>
          <input
            autoComplete="off"
            className="mt-2 min-h-12 w-full rounded-xl border border-stone-300 bg-white px-3 text-base"
            maxLength={5}
            onChange={(event) => setWord(event.target.value)}
            pattern="\\S{1,5}"
            required
            value={word}
          />
          <span className="mt-1 block font-normal text-stone-500">
            Ek word, maximum 5 characters.
          </span>
        </label>
      )}
      <p className="rounded-xl bg-stone-100 px-4 py-3 text-sm leading-6 text-stone-600">
        Cart aur checkout abhi available nahi hain. Aapke selected options is release mein submit
        nahi honge.
      </p>
    </div>
  );
}
