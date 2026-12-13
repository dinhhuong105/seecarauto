"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Modal } from "@seecarauto/ui";
import {
  ApiError,
  type ApiClient,
  type ApiErrorDetail,
} from "../../lib/api-client";
import {
  getApplicationDetail,
  type AdminApplicationSummary,
} from "../../lib/vehicles-api";

/**
 * Delete application confirmation (M04-04 Step 4, §3.7 — same shape
 * as DeleteVariantDialog). DELETE is a hard delete, so the dialog
 * says "xóa vĩnh viễn, không thể khôi phục" and the confirm button
 * names the action ("Xóa cấu hình").
 *
 * Counts load from the public detail when the dialog opens (Q4-03;
 * may be stale within the cache window — reference only). If the
 * counts fail to load the user may still confirm, with a clear
 * warning: the backend re-checks and its 409 VEHICLE_HAS_CHILDREN
 * counts (`details[]`, verbatim, only non-zero types) are the final
 * authority. A load failure never renders as 0. 404 closes + reloads;
 * APPLICATION_PARENT_CHANGED (possible on DELETE too) keeps the
 * dialog open with the server message + a reload action; 401/403 go
 * to the page. No auto-retry of the mutation.
 */

export interface DeleteApplicationDialogProps {
  open: boolean;
  application: AdminApplicationSummary | null;
  client: ApiClient;
  confirming: boolean;
  onClose: () => void;
  onConfirm: (application: AdminApplicationSummary) => Promise<void>;
  /** 404 on delete: record gone — page closes + reloads the list. */
  onNotFound: () => void;
  onAuthError?: (status: 401 | 403) => void;
}

export function describeApplication(
  application: AdminApplicationSummary,
): string {
  const parts = [application.makeName, application.modelName];
  if (application.generationName) parts.push(application.generationName);
  if (application.variantName) parts.push(application.variantName);
  parts.push(
    application.year === null ? "cấu hình chung" : `năm ${application.year}`,
  );
  return parts.join(" · ");
}

export function DeleteApplicationDialog({
  open,
  application,
  client,
  confirming,
  onClose,
  onConfirm,
  onNotFound,
  onAuthError,
}: DeleteApplicationDialogProps) {
  const [counts, setCounts] = useState<{
    fitmentCount: number;
    fitmentChangeLogCount: number;
  } | null>(null);
  const [countsLoading, setCountsLoading] = useState(false);
  const [countsError, setCountsError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<ApiErrorDetail[]>([]);
  const [parentChanged, setParentChanged] = useState(false);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0);
  const requestId = useRef(0);

  const loadCounts = useCallback(async () => {
    if (!application) return;
    const id = ++requestId.current;
    setCountsLoading(true);
    setCountsError(false);
    setCounts(null);
    try {
      const detail = await getApplicationDetail(client, application.id);
      if (id !== requestId.current) return;
      setCounts({
        fitmentCount: detail.fitmentCount,
        fitmentChangeLogCount: detail.fitmentChangeLogCount,
      });
    } catch {
      if (id !== requestId.current) return;
      // Counts are reference-only: still allow confirming, backend
      // decides. Never show a failed load as 0.
      setCountsError(true);
    } finally {
      if (id === requestId.current) setCountsLoading(false);
    }
  }, [application, client]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDetails([]);
    setParentChanged(false);
    setRetryAfterSeconds(0);
    void loadCounts();
  }, [open, application, loadCounts]);

  useEffect(() => {
    if (retryAfterSeconds <= 0) return;
    const timer = setInterval(() => {
      setRetryAfterSeconds((current) => {
        if (current <= 1) {
          clearInterval(timer);
          return 0;
        }
        return current - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAfterSeconds]);

  async function handleConfirm() {
    if (!application || confirming || retryAfterSeconds > 0) return;
    setError(null);
    setDetails([]);
    setParentChanged(false);
    try {
      await onConfirm(application);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401 || err.status === 403) {
          onAuthError?.(err.status);
          return;
        }
        if (err.status === 404) {
          onNotFound();
          return;
        }
        setError(err.message);
        setDetails(Array.isArray(err.details) ? err.details : []);
        setParentChanged(err.code === "APPLICATION_PARENT_CHANGED");
        if (err.retryAfter && err.retryAfter > 0) {
          setRetryAfterSeconds(err.retryAfter);
        }
      } else {
        setError("Không thể xóa cấu hình xe. Vui lòng thử lại.");
      }
    }
  }

  return (
    <Modal
      open={open}
      title="Xóa cấu hình xe"
      onClose={onClose}
      size="sm"
      dismissable={!confirming}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={confirming}>
            Hủy
          </Button>
          <Button
            variant="danger"
            onClick={handleConfirm}
            loading={confirming}
            disabled={retryAfterSeconds > 0}
          >
            {retryAfterSeconds > 0
              ? `Xóa cấu hình sau ${retryAfterSeconds} giây`
              : "Xóa cấu hình"}
          </Button>
        </>
      }
    >
      {application ? (
        <div className="space-y-3">
          <p className="text-body text-neutral-900">
            Cấu hình{" "}
            <span className="font-medium">
              {describeApplication(application)}
            </span>{" "}
            sẽ bị xóa vĩnh viễn và không thể khôi phục.
          </p>
          {countsLoading ? (
            <p role="status" className="text-body-sm text-neutral-500">
              Đang tải số lượng liên kết…
            </p>
          ) : null}
          {counts ? (
            <div className="text-body-sm text-neutral-900">
              <p>Số bản ghi liên kết fitment: {counts.fitmentCount}</p>
              <p>
                Số bản ghi lịch sử thay đổi fitment:{" "}
                {counts.fitmentChangeLogCount}
              </p>
              {counts.fitmentCount > 0 || counts.fitmentChangeLogCount > 0 ? (
                <p className="mt-1 text-error-600">
                  Còn dữ liệu liên quan — máy chủ sẽ chặn xóa kèm số lượng từng
                  loại.
                </p>
              ) : null}
            </div>
          ) : null}
          {countsError ? (
            <p role="alert" className="text-body-sm text-error-600">
              Chưa tải được số lượng liên kết. Bạn vẫn có thể xác nhận xóa; máy
              chủ sẽ kiểm tra lại khi xóa.
            </p>
          ) : null}
          <p className="text-body-sm text-neutral-500">
            Số lượng trên chỉ để tham khảo và có thể chưa mới nhất; máy chủ kiểm
            tra lại khi thực hiện xóa.
          </p>
          {error ? (
            <div>
              <p role="alert" className="text-body-sm text-error-600">
                {error}
              </p>
              {details.length > 0 ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-body-sm text-error-600">
                  {details.map((detail, index) => (
                    <li key={`${detail.field ?? "unknown"}-${index}`}>
                      {detail.message}
                    </li>
                  ))}
                </ul>
              ) : null}
              {parentChanged ? (
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => void loadCounts()}
                >
                  Tải lại dữ liệu mới nhất
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
