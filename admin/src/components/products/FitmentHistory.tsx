"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@seecarauto/ui";
import { ApiError, type ApiClient } from "../../lib/api-client";
import {
  YEAR_SOURCE_LABELS,
  describeFitmentApplication,
  listFitmentChangeLogs,
  type FitmentLogItem,
} from "../../lib/fitments-api";

/**
 * Fitment change-log history (M04-05 Step 4, S4-FIX-06): server data
 * only, never reconstructed from client mutation results.
 */
export interface FitmentHistoryProps {
  client: ApiClient;
  productId: string;
  /** Bump to reload page 1 after a committed attach/detach. */
  reloadKey?: number;
}

export function FitmentHistory({
  client,
  productId,
  reloadKey = 0,
}: FitmentHistoryProps) {
  const [items, setItems] = useState<FitmentLogItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(
    async (nextPage: number) => {
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      try {
        const result = await listFitmentChangeLogs(
          client,
          productId,
          nextPage,
          20,
        );
        if (id !== requestId.current) return;
        setItems(result.data);
        setPage(result.meta.page);
        setTotalPages(result.meta.totalPages);
        setTotal(result.meta.total);
      } catch (err) {
        if (id !== requestId.current) return;
        setError(
          err instanceof ApiError
            ? err.message
            : "Không thể tải lịch sử gắn/gỡ. Vui lòng thử lại.",
        );
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [client, productId],
  );

  useEffect(() => {
    void load(1);
  }, [load, reloadKey]);

  return (
    <div className="mt-6">
      <h3 className="text-h4 text-neutral-900">Lịch sử gắn/gỡ</h3>
      {loading && items.length === 0 ? (
        <p role="status" className="mt-2 text-body-sm text-neutral-500">
          Đang tải lịch sử…
        </p>
      ) : error ? (
        <div aria-live="polite" className="mt-2">
          <p className="text-body-sm text-error-600">{error}</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-2"
            onClick={() => void load(page)}
          >
            Thử lại
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="mt-2 text-body-sm text-neutral-500">
          Chưa có lịch sử gắn/gỡ nào.
        </p>
      ) : (
        <>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-body-sm">
              <thead>
                <tr className="border-b border-neutral-200 text-neutral-500">
                  <th className="py-2 pr-3 font-medium">Hành động</th>
                  <th className="py-2 pr-3 font-medium">Cấu hình xe</th>
                  <th className="py-2 pr-3 font-medium">Nguồn năm xe</th>
                  <th className="py-2 pr-3 font-medium">Người thực hiện</th>
                  <th className="py-2 font-medium">Thời điểm</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className="border-b border-neutral-100">
                    <td className="py-2 pr-3">
                      {item.action === "ATTACH"
                        ? "Gắn"
                        : item.action === "DETACH"
                          ? "Gỡ"
                          : item.action}
                    </td>
                    <td className="py-2 pr-3">
                      {describeFitmentApplication(item.application)}
                    </td>
                    <td className="py-2 pr-3">
                      {YEAR_SOURCE_LABELS[item.application.yearSource]}
                    </td>
                    <td className="py-2 pr-3">{item.changedByName}</td>
                    <td className="py-2">
                      {new Date(item.createdAt).toLocaleString("vi-VN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center gap-3 text-body-sm">
            <span className="text-neutral-500">
              Tổng {total} bản ghi · Trang {page}/{Math.max(totalPages, 1)}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={loading || page <= 1}
              onClick={() => void load(page - 1)}
            >
              Trang trước
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={loading || page >= totalPages}
              onClick={() => void load(page + 1)}
            >
              Trang sau
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
