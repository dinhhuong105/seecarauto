"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Modal } from "@seecarauto/ui";
import { ApiError, type ApiClient } from "../../lib/api-client";
import {
  getApplicationDetail,
  type AdminApplicationDetail,
  type AdminApplicationSummary,
} from "../../lib/vehicles-api";

/**
 * Application detail (M04-04 Step 4, §3.4). Counts come from the
 * public detail endpoint — the only detail in the accepted Step 3
 * contract (Q4-03), called only when the user opens "Xem", never per
 * list row. Counts may be stale within the public cache window
 * (TTL 86400); the label stays neutral ("Số bản ghi liên kết
 * fitment", F-01 physical rows incl. soft-deleted products) and the
 * UI never filters them. A failed load never renders counts as 0.
 * 404 = the record is gone: message, close, reload the list.
 */

export interface ApplicationDetailModalProps {
  open: boolean;
  application: AdminApplicationSummary | null;
  client: ApiClient;
  onClose: () => void;
  /** 404: record no longer exists — page closes + reloads the list. */
  onNotFound: () => void;
  onAuthError?: (status: 401 | 403) => void;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("vi-VN");
}

export function ApplicationDetailModal({
  open,
  application,
  client,
  onClose,
  onNotFound,
  onAuthError,
}: ApplicationDetailModalProps) {
  const [detail, setDetail] = useState<AdminApplicationDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    if (!application) return;
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    setDetail(null);
    try {
      const result = await getApplicationDetail(client, application.id);
      if (id !== requestId.current) return;
      setDetail(result);
    } catch (err) {
      if (id !== requestId.current) return;
      if (err instanceof ApiError && err.status === 404) {
        onNotFound();
        return;
      }
      if (
        err instanceof ApiError &&
        (err.status === 401 || err.status === 403)
      ) {
        onAuthError?.(err.status);
        return;
      }
      setError(
        err instanceof ApiError
          ? err.message
          : "Không thể tải chi tiết cấu hình xe. Vui lòng thử lại.",
      );
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [application, client, onNotFound, onAuthError]);

  useEffect(() => {
    if (open && application) void load();
  }, [open, application, load]);

  const shown = detail ?? application;

  return (
    <Modal
      open={open}
      title="Chi tiết cấu hình xe"
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Đóng
        </Button>
      }
    >
      {shown ? (
        <div className="space-y-3">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body-sm">
            <dt className="text-neutral-500">Hãng xe</dt>
            <dd className="text-neutral-900">{shown.makeName}</dd>
            <dt className="text-neutral-500">Dòng xe</dt>
            <dd className="text-neutral-900">{shown.modelName}</dd>
            <dt className="text-neutral-500">Thế hệ</dt>
            <dd className="text-neutral-900">{shown.generationName ?? "—"}</dd>
            <dt className="text-neutral-500">Phiên bản</dt>
            <dd className="text-neutral-900">{shown.variantName ?? "—"}</dd>
            <dt className="text-neutral-500">Năm</dt>
            <dd className="text-neutral-900">
              {shown.year === null ? "Chung" : shown.year}
            </dd>
            <dt className="text-neutral-500">Tạo lúc</dt>
            <dd className="text-neutral-900">
              {formatDateTime(shown.createdAt)}
            </dd>
            <dt className="text-neutral-500">Cập nhật</dt>
            <dd className="text-neutral-900">
              {formatDateTime(shown.updatedAt)}
            </dd>
          </dl>
          {loading ? (
            <p role="status" className="text-body-sm text-neutral-500">
              Đang tải số lượng liên kết…
            </p>
          ) : null}
          {error ? (
            <div>
              <p role="alert" className="text-body-sm text-error-600">
                {error}
              </p>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={() => void load()}
              >
                Thử lại
              </Button>
            </div>
          ) : null}
          {detail ? (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-neutral-200 pt-3 text-body-sm">
              <dt className="text-neutral-500">Số bản ghi liên kết fitment</dt>
              <dd className="text-neutral-900">{detail.fitmentCount}</dd>
              <dt className="text-neutral-500">
                Số bản ghi lịch sử thay đổi fitment
              </dt>
              <dd className="text-neutral-900">
                {detail.fitmentChangeLogCount}
              </dd>
            </dl>
          ) : null}
          <p className="text-body-sm text-neutral-500">
            Số lượng liên kết chỉ để tham khảo và có thể chưa phản ánh thay đổi
            mới nhất; máy chủ kiểm tra lại khi xóa.
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
