"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { VehicleMake } from "../../lib/vehicles-api";

/** Client-side name filter over the server-fetched make list (S4-C01). */
export default function MakesList({ makes }: { makes: VehicleMake[] }) {
  const [keyword, setKeyword] = useState("");
  const visible = useMemo(() => {
    const needle = keyword.trim().toLowerCase();
    if (needle === "") return makes;
    return makes.filter((make) => make.name.toLowerCase().includes(needle));
  }, [makes, keyword]);

  return (
    <div className="mt-6">
      <label
        htmlFor="vehicle-make-search"
        className="text-sm font-semibold text-slate-900"
      >
        Tìm hãng xe
      </label>
      <input
        id="vehicle-make-search"
        type="search"
        value={keyword}
        onChange={(event) => setKeyword(event.target.value)}
        placeholder="Ví dụ: Toyota, Hyundai, Kia…"
        className="mt-2 w-full max-w-md rounded-sm border border-neutral-200 bg-white px-3 py-2 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-500"
      />
      {visible.length === 0 ? (
        <p className="mt-4 text-base text-slate-600">
          Không có hãng xe nào khớp với “{keyword.trim()}”.
        </p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((make) => (
            <li key={make.id}>
              <Link
                href={`/vehicles/${make.slug}`}
                className="flex items-center gap-3 rounded-sm border border-neutral-200 bg-white p-4 font-semibold text-slate-900 hover:bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                {make.logoUrl !== null ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={make.logoUrl}
                    alt=""
                    className="h-10 w-10 object-contain"
                  />
                ) : null}
                {make.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
