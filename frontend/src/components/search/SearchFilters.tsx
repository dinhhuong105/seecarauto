"use client";

import { useEffect, useState } from "react";
import { Select } from "@seecarauto/ui";
import {
  listBrands,
  listCategories,
  type BrandSummary,
  type CategoryTreeNode,
  type SearchQuery,
} from "../../lib/search-api";

/**
 * Search filters (M03-09 Step 3, plan §4.5).
 *
 * Only what the API supports: category tree (single select), brand
 * select, sort select. NO vehicle filter, NO price filter, NO status
 * filter (AC-13). Categories/brands load CLIENT-SIDE here (§2.4) —
 * only the `/search` fetch moved to the server.
 *
 * This component never imports the router and never touches the URL
 * (FIX-S3-R01): it only emits `onChange(next)` to the controller,
 * which resets `page` to 1 and calls `router.replace`. The emitted
 * `next` already carries `page: 1` (the spec asserts this); the
 * controller re-asserts it idempotently.
 */
export default function SearchFilters({
  params,
  onChange,
}: {
  params: SearchQuery;
  onChange: (next: SearchQuery) => void;
}) {
  const [categories, setCategories] = useState<CategoryTreeNode[]>([]);
  const [brands, setBrands] = useState<BrandSummary[]>([]);
  const [catalogueError, setCatalogueError] = useState(false);
  const [catalogueLoading, setCatalogueLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setCatalogueLoading(true);
      setCatalogueError(false);
      try {
        const [cats, brs] = await Promise.all([listCategories(), listBrands()]);
        if (cancelled) return;
        setCategories(cats);
        setBrands(brs);
      } catch {
        if (cancelled) return;
        setCatalogueError(true);
      } finally {
        if (!cancelled) setCatalogueLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const activeFilterCount =
    (params.categorySlug !== undefined ? 1 : 0) +
    (params.brandSlug !== undefined ? 1 : 0);
  const hasActiveFilters = activeFilterCount > 0;

  function emit(next: SearchQuery) {
    onChange({ ...next, page: 1 });
  }

  function selectCategory(slug: string | undefined) {
    emit({ ...params, categorySlug: slug });
  }

  function selectBrand(value: string) {
    emit({
      ...params,
      brandSlug: value === "" ? undefined : value,
    });
  }

  function selectSort(value: string) {
    emit({
      ...params,
      sort:
        value === "price_asc" || value === "price_desc" || value === "newest"
          ? value
          : "relevance",
    });
  }

  function clearFilters() {
    // Plan §4.3/AC-19: clearing leaves ONLY q (+ vehicleApplicationId).
    // Sort resets to the default and limit resets to the default — the
    // emitted object carries neither. `emit` adds page: 1.
    emit({
      q: params.q,
      ...(params.vehicleApplicationId !== undefined
        ? { vehicleApplicationId: params.vehicleApplicationId }
        : {}),
    });
  }

  function renderCategoryNode(node: CategoryTreeNode, depth: number) {
    const selected = params.categorySlug === node.slug;
    return (
      <li key={node.id}>
        <button
          type="button"
          aria-pressed={selected}
          onClick={() => selectCategory(selected ? undefined : node.slug)}
          className={
            selected
              ? "rounded-sm bg-primary-50 px-2 py-1 text-sm font-semibold text-primary-700"
              : "rounded-sm px-2 py-1 text-sm text-slate-700 hover:bg-neutral-100"
          }
          style={{ marginLeft: depth * 16 }}
        >
          {node.name}
        </button>
        {node.children.length > 0 ? (
          <ul className="mt-1">
            {node.children.map((child) => renderCategoryNode(child, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  }

  return (
    <section
      aria-label="Bộ lọc tìm kiếm"
      className="mt-6 rounded-sm border border-neutral-200 bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Bộ lọc</h2>
        {hasActiveFilters ? (
          <span className="rounded-sm bg-primary-50 px-2 py-0.5 text-xs font-semibold text-primary-700">
            {activeFilterCount} bộ lọc đang bật
          </span>
        ) : null}
      </div>

      {catalogueError ? (
        <div className="mt-4">
          <p className="text-sm text-slate-600">
            Không tải được danh mục/thương hiệu.
          </p>
          <button
            type="button"
            onClick={() => {
              setCatalogueError(false);
              setCatalogueLoading(true);
              Promise.all([listCategories(), listBrands()])
                .then(([cats, brs]) => {
                  setCategories(cats);
                  setBrands(brs);
                  setCatalogueLoading(false);
                })
                .catch(() => {
                  setCatalogueError(true);
                  setCatalogueLoading(false);
                });
            }}
            className="mt-2 rounded-sm bg-primary-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
          >
            Thử lại
          </button>
        </div>
      ) : (
        <>
          <fieldset className="mt-4">
            <legend className="text-sm font-semibold text-slate-900">
              Danh mục
            </legend>
            {catalogueLoading ? (
              <p className="mt-2 text-sm text-neutral-500">
                Đang tải danh mục…
              </p>
            ) : (
              <ul className="mt-2">
                {categories.map((node) => renderCategoryNode(node, 0))}
              </ul>
            )}
          </fieldset>

          <div className="mt-4">
            <Select
              label="Thương hiệu"
              options={[
                { value: "", label: "Tất cả thương hiệu" },
                ...brands.map((brand) => ({
                  value: brand.slug,
                  label: brand.name,
                })),
              ]}
              value={params.brandSlug ?? ""}
              onChange={selectBrand}
            />
          </div>
        </>
      )}

      <div className="mt-4">
        <Select
          label="Sắp xếp"
          options={[
            { value: "relevance", label: "Liên quan" },
            { value: "price_asc", label: "Giá tăng" },
            { value: "price_desc", label: "Giá giảm" },
            { value: "newest", label: "Mới nhất" },
          ]}
          value={params.sort ?? "relevance"}
          onChange={selectSort}
        />
      </div>

      {hasActiveFilters ? (
        <button
          type="button"
          onClick={clearFilters}
          className="mt-4 rounded-sm border border-neutral-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          Xóa bộ lọc
        </button>
      ) : null}
    </section>
  );
}
