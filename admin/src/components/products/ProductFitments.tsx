"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Modal } from "@seecarauto/ui";
import {
  ApiError,
  type ApiClient,
  type ApiErrorDetail,
} from "../../lib/api-client";
import {
  MAX_BULK_FITMENT_IDS,
  MAX_FITMENT_NOTE_LENGTH,
  YEAR_SOURCE_LABELS,
  bulkAttachFitments,
  describeFitmentApplication,
  detachFitment,
  listProductFitments,
  type FitmentItem,
} from "../../lib/fitments-api";
import {
  listAdminApplications,
  loadAllPages,
  type AdminApplicationSummary,
} from "../../lib/vehicles-api";
import {
  EMPTY_CASCADE,
  VehicleCascadeSelect,
  type CascadeValue,
} from "../vehicles/VehicleCascadeSelect";
import { FitmentHistory } from "./FitmentHistory";

/**
 * "Xe tương thích" section in Admin Product detail (M04-05 Step 4).
 * S4-FIX-01…08: selection by vehicleApplicationId (generation/variant
 * shown, never merged by year), bulk ≤500 keeping selection across
 * cascade changes, General confirmation bound to the selected General
 * set, yearSource only on attached list/history (selector has no
 * source label — S4-FIX-08, field label "Năm xe" + dual-meaning
 * warning), detach 404 split by error code, mutation/reload failures
 * reported separately, no auto-retry of mutations.
 */

export interface ProductFitmentsProps {
  client: ApiClient;
  productId: string;
  canUpdate: boolean;
  /** Soft-deleted product: list/history readable, mutations disabled. */
  productDeleted?: boolean;
}

function describeSummary(application: AdminApplicationSummary): string {
  const parts = [application.makeName, application.modelName];
  if (application.generationName) parts.push(application.generationName);
  if (application.variantName) parts.push(application.variantName);
  parts.push(
    application.year === null ? "cấu hình chung" : `năm xe ${application.year}`,
  );
  return parts.join(" · ");
}

export function ProductFitments({
  client,
  productId,
  canUpdate,
  productDeleted = false,
}: ProductFitmentsProps) {
  const mutationAllowed = canUpdate && !productDeleted;
  const [items, setItems] = useState<FitmentItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [historyKey, setHistoryKey] = useState(0);

  const [showSelector, setShowSelector] = useState(false);
  const [cascade, setCascade] = useState<CascadeValue>(EMPTY_CASCADE);
  const [options, setOptions] = useState<AdminApplicationSummary[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const optionsRequest = useRef(0);

  const [selected, setSelected] = useState<
    Map<string, AdminApplicationSummary>
  >(new Map());
  const [note, setNote] = useState("");
  const [generalConfirmedFor, setGeneralConfirmedFor] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [mutationDetails, setMutationDetails] = useState<ApiErrorDetail[]>([]);
  const [reloadError, setReloadError] = useState<string | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0);

  const [detachTarget, setDetachTarget] = useState<FitmentItem | null>(null);
  const [detaching, setDetaching] = useState(false);
  const [detachError, setDetachError] = useState<string | null>(null);

  const attachedIds = useMemo(
    () => new Set(items.map((item) => item.vehicleApplicationId)),
    [items],
  );
  const selectedList = useMemo(() => [...selected.values()], [selected]);
  const generalSelected = selectedList.filter((item) => item.year === null);
  const generalKey = generalSelected
    .map((item) => item.id)
    .sort()
    .join(",");
  const generalConfirmed =
    generalSelected.length === 0 || generalConfirmedFor === generalKey;

  const loadList = useCallback(
    async (nextPage: number): Promise<boolean> => {
      setListLoading(true);
      setListError(null);
      try {
        const result = await listProductFitments(
          client,
          productId,
          nextPage,
          20,
        );
        setItems(result.data);
        setPage(result.meta.page);
        setTotalPages(result.meta.totalPages);
        setTotal(result.meta.total);
        return true;
      } catch (err) {
        setListError(
          err instanceof ApiError
            ? err.message
            : "Không thể tải danh sách xe tương thích. Vui lòng thử lại.",
        );
        return false;
      } finally {
        setListLoading(false);
      }
    },
    [client, productId],
  );

  useEffect(() => {
    void loadList(1);
  }, [loadList]);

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

  async function handleCascadeChange(next: CascadeValue) {
    setCascade(next);
    const requestId = ++optionsRequest.current;
    if (!next.makeId || !next.modelId) {
      setOptions([]);
      setOptionsError(null);
      return;
    }
    setOptionsLoading(true);
    setOptionsError(null);
    try {
      const all = await loadAllPages((pageNumber, limit) =>
        listAdminApplications(client, {
          makeId: next.makeId,
          modelId: next.modelId,
          ...(next.generationId ? { generationId: next.generationId } : {}),
          ...(next.variantId ? { variantId: next.variantId } : {}),
          page: pageNumber,
          limit,
        }),
      );
      if (requestId !== optionsRequest.current) return;
      setOptions(all);
    } catch (err) {
      if (requestId !== optionsRequest.current) return;
      setOptions([]);
      setOptionsError(
        err instanceof Error
          ? err.message
          : "Không thể tải cấu hình xe. Vui lòng thử lại.",
      );
    } finally {
      if (requestId === optionsRequest.current) setOptionsLoading(false);
    }
  }

  function toggleSelected(application: AdminApplicationSummary) {
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(application.id)) {
        next.delete(application.id);
      } else {
        if (next.size >= MAX_BULK_FITMENT_IDS) {
          setWarning(
            `Chỉ chọn tối đa ${MAX_BULK_FITMENT_IDS} cấu hình mỗi lần gắn.`,
          );
          return current;
        }
        next.set(application.id, application);
      }
      return next;
    });
  }

  async function reloadAfterMutation(): Promise<void> {
    const ok = await loadList(1);
    setHistoryKey((key) => key + 1);
    setReloadError(
      ok
        ? null
        : "Thao tác đã được máy chủ ghi nhận nhưng chưa tải lại được danh sách. Hãy bấm Thử lại để kiểm tra trước khi gửi lại.",
    );
  }

  async function handleBulkAttach() {
    if (submitting || selectedList.length === 0 || !generalConfirmed) return;
    if (selectedList.length > MAX_BULK_FITMENT_IDS) {
      setWarning(`Chỉ gắn tối đa ${MAX_BULK_FITMENT_IDS} cấu hình mỗi lần.`);
      return;
    }
    setSubmitting(true);
    setNotice(null);
    setWarning(null);
    setMutationError(null);
    setMutationDetails([]);
    setReloadError(null);
    try {
      const result = await bulkAttachFitments(client, productId, {
        vehicleApplicationIds: selectedList.map((item) => item.id),
        ...(note.trim() ? { fitmentNote: note.trim() } : {}),
        ...(generalSelected.length > 0 ? { confirmGeneral: true } : {}),
      });
      setNotice(
        result.attached > 0
          ? `Đã gắn ${result.attached} cấu hình mới (yêu cầu ${result.requested}, duy nhất ${result.unique}, bỏ qua ${result.skipped} đã gắn trước đó).`
          : `Không có liên kết mới: cả ${result.skipped} cấu hình đã được gắn trước đó.`,
      );
      if (result.warnings.length > 0) {
        setWarning(
          "Lưu ý: cấu hình chung và cấu hình theo năm của cùng dòng xe đang chồng lấn. Cả hai liên kết đều được giữ nguyên.",
        );
      }
      setSelected(new Map());
      setGeneralConfirmedFor("");
      setNote("");
      await reloadAfterMutation();
    } catch (err) {
      // No auto-retry; selection + note stay for the admin to fix.
      if (err instanceof ApiError) {
        setMutationError(err.message);
        setMutationDetails(Array.isArray(err.details) ? err.details : []);
        if (err.retryAfter && err.retryAfter > 0) {
          setRetryAfterSeconds(err.retryAfter);
        }
        if (err.status === 0) {
          await reloadAfterMutation();
        }
      } else {
        setMutationError("Không thể gắn cấu hình xe. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDetach() {
    if (!detachTarget || detaching) return;
    setDetaching(true);
    setDetachError(null);
    setNotice(null);
    setReloadError(null);
    try {
      await detachFitment(client, productId, detachTarget.vehicleApplicationId);
      setDetachTarget(null);
      setNotice("Đã gỡ liên kết cấu hình xe.");
      await reloadAfterMutation();
    } catch (err) {
      if (err instanceof ApiError && err.code === "FITMENT_NOT_FOUND") {
        setDetachTarget(null);
        setNotice("Liên kết đã được gỡ trước đó.");
        await reloadAfterMutation();
      } else if (err instanceof ApiError && err.code === "PRODUCT_NOT_FOUND") {
        setDetachError("Sản phẩm không còn tồn tại nên không thể gỡ liên kết.");
      } else {
        setDetachError(
          err instanceof ApiError
            ? err.message
            : "Không thể gỡ liên kết. Vui lòng thử lại.",
        );
        if (err instanceof ApiError && err.retryAfter) {
          setRetryAfterSeconds(err.retryAfter);
        }
      }
    } finally {
      setDetaching(false);
    }
  }

  const yearOptions = options.filter((item) => item.year !== null);
  const generalOptions = options.filter((item) => item.year === null);

  function renderOption(application: AdminApplicationSummary) {
    const checked = selected.has(application.id);
    const attached = attachedIds.has(application.id);
    return (
      <label
        key={application.id}
        className="flex items-center gap-2 py-1 text-body-sm text-neutral-900"
      >
        <input
          type="checkbox"
          checked={checked}
          onChange={() => toggleSelected(application)}
          data-application-id={application.id}
        />
        <span>{describeSummary(application)}</span>
        {attached ? <span className="text-neutral-500">(đã gắn)</span> : null}
      </label>
    );
  }

  return (
    <section aria-label="Xe tương thích" className="mt-6">
      <h2 className="text-h3 text-neutral-900">Xe tương thích</h2>
      <p className="mt-1 text-body-sm text-neutral-500">
        Nguồn dữ liệu xe không phải bằng chứng xác nhận phụ tùng tương thích.
        Admin chịu trách nhiệm lựa chọn cấu hình phù hợp.
      </p>
      {productDeleted ? (
        <p role="note" className="mt-2 text-body-sm text-neutral-500">
          Sản phẩm đã bị xóa mềm: chỉ xem danh sách và lịch sử, không gắn/gỡ
          được.
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-3 text-body-sm text-neutral-900">
          {notice}
        </p>
      ) : null}
      {warning ? (
        <p role="note" className="mt-2 text-body-sm text-amber-700">
          {warning}
        </p>
      ) : null}
      {reloadError ? (
        <p role="alert" className="mt-2 text-body-sm text-error-600">
          {reloadError}
        </p>
      ) : null}

      {listLoading && items.length === 0 ? (
        <p role="status" className="mt-3 text-body-sm text-neutral-500">
          Đang tải danh sách xe tương thích…
        </p>
      ) : listError ? (
        <div aria-live="polite" className="mt-3">
          <p className="text-body-sm text-error-600">{listError}</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-2"
            onClick={() => void loadList(page)}
          >
            Thử lại
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="mt-3 text-body-sm text-neutral-500">
          Chưa gắn cấu hình xe nào.
        </p>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-body-sm">
              <thead>
                <tr className="border-b border-neutral-200 text-neutral-500">
                  <th className="py-2 pr-3 font-medium">Hãng / Dòng</th>
                  <th className="py-2 pr-3 font-medium">Cấu hình / Năm xe</th>
                  <th className="py-2 pr-3 font-medium">Nguồn năm xe</th>
                  <th className="py-2 pr-3 font-medium">Ghi chú</th>
                  <th className="py-2 font-medium">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.id}
                    data-fitment-id={item.id}
                    className="border-b border-neutral-100"
                  >
                    <td className="py-2 pr-3">
                      {item.application.makeName} · {item.application.modelName}
                    </td>
                    <td className="py-2 pr-3">
                      {[
                        item.application.generationName,
                        item.application.variantName,
                        item.application.year === null
                          ? "Cấu hình chung"
                          : `Năm xe ${item.application.year}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </td>
                    <td className="py-2 pr-3">
                      {YEAR_SOURCE_LABELS[item.application.yearSource]}
                    </td>
                    <td className="py-2 pr-3">{item.fitmentNote ?? "—"}</td>
                    <td className="py-2">
                      {mutationAllowed ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setDetachError(null);
                            setDetachTarget(item);
                          }}
                        >
                          Gỡ
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center gap-3 text-body-sm">
            <span className="text-neutral-500">
              Tổng {total} liên kết · Trang {page}/{Math.max(totalPages, 1)}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={listLoading || page <= 1}
              onClick={() => void loadList(page - 1)}
            >
              Trang trước
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={listLoading || page >= totalPages}
              onClick={() => void loadList(page + 1)}
            >
              Trang sau
            </Button>
          </div>
        </>
      )}

      {mutationAllowed ? (
        <div className="mt-6 rounded-md border border-neutral-200 p-4">
          <h3 className="text-h4 text-neutral-900">Thêm cấu hình xe</h3>
          <p role="note" className="mt-2 text-body-sm text-amber-700">
            Lưu ý về năm xe: danh mục hiện có thể bao gồm năm đời xe từ NHTSA và
            năm lưu hành tại Việt Nam. Nguồn cụ thể chưa được hiển thị tại bước
            lựa chọn. Chỉ gắn cấu hình khi đã có căn cứ xác nhận phụ tùng phù
            hợp.
          </p>
          {!showSelector ? (
            <Button
              variant="secondary"
              className="mt-3"
              onClick={() => setShowSelector(true)}
            >
              Chọn cấu hình xe để gắn
            </Button>
          ) : null}
          {showSelector ? (
            <div className="mt-3">
              <VehicleCascadeSelect
                client={client}
                value={cascade}
                onChange={(next) => void handleCascadeChange(next)}
                idPrefix="fitment"
                disabled={submitting}
              />
            </div>
          ) : null}
          {optionsLoading ? (
            <p role="status" className="mt-2 text-body-sm text-neutral-500">
              Đang tải cấu hình xe…
            </p>
          ) : optionsError ? (
            <p aria-live="polite" className="mt-2 text-body-sm text-error-600">
              {optionsError}
            </p>
          ) : cascade.modelId && options.length === 0 ? (
            <p className="mt-2 text-body-sm text-neutral-500">
              Dòng xe này chưa có cấu hình nào trong danh mục.
            </p>
          ) : null}
          {generalOptions.length > 0 ? (
            <div className="mt-3">
              <p className="text-body-sm font-medium text-neutral-900">
                Cấu hình chung — mọi năm
              </p>
              {generalOptions.map(renderOption)}
            </div>
          ) : null}
          {yearOptions.length > 0 ? (
            <div className="mt-3">
              <p className="text-body-sm font-medium text-neutral-900">
                Năm xe
              </p>
              <div className="max-h-64 overflow-y-auto">
                {yearOptions.map(renderOption)}
              </div>
            </div>
          ) : null}

          {selectedList.length > 0 ? (
            <div className="mt-4">
              <p className="text-body-sm text-neutral-900">
                Đã chọn {selectedList.length}/{MAX_BULK_FITMENT_IDS} cấu hình
              </p>
              <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-5 text-body-sm text-neutral-500">
                {selectedList.map((item) => (
                  <li key={item.id}>{describeSummary(item)}</li>
                ))}
              </ul>
              <Button
                variant="ghost"
                size="sm"
                className="mt-1"
                onClick={() => {
                  setSelected(new Map());
                  setGeneralConfirmedFor("");
                }}
              >
                Xóa lựa chọn
              </Button>
            </div>
          ) : null}

          {generalSelected.length > 0 ? (
            <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3">
              <p className="text-body-sm text-amber-800">
                Cấu hình chung không giới hạn năm xe. Chỉ gắn khi có căn cứ xác
                nhận phụ tùng phù hợp với phạm vi tương thích này.
              </p>
              <label className="mt-2 flex items-center gap-2 text-body-sm text-neutral-900">
                <input
                  type="checkbox"
                  checked={generalConfirmed}
                  onChange={(event) =>
                    setGeneralConfirmedFor(
                      event.target.checked ? generalKey : "",
                    )
                  }
                />
                Tôi xác nhận gắn cấu hình chung cho mọi năm của dòng xe đã chọn
              </label>
            </div>
          ) : null}

          <label className="mt-4 block text-body-sm text-neutral-900">
            Ghi chú gắn kết (tùy chọn, tối đa {MAX_FITMENT_NOTE_LENGTH} ký tự)
            <textarea
              className="mt-1 w-full rounded-md border border-neutral-300 p-2 text-body-sm"
              value={note}
              maxLength={MAX_FITMENT_NOTE_LENGTH}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
            />
          </label>
          <p className="text-body-sm text-neutral-500">
            {note.length}/{MAX_FITMENT_NOTE_LENGTH}
          </p>

          {mutationError ? (
            <div aria-live="polite" className="mt-3">
              <p className="text-body-sm text-error-600">{mutationError}</p>
              {mutationDetails.length > 0 ? (
                <ul className="mt-1 list-disc pl-5 text-body-sm text-error-600">
                  {mutationDetails.map((detail, index) => (
                    <li key={`${detail.field ?? "unknown"}-${index}`}>
                      {detail.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          <Button
            className="mt-4"
            onClick={() => void handleBulkAttach()}
            loading={submitting}
            disabled={
              submitting ||
              selectedList.length === 0 ||
              !generalConfirmed ||
              retryAfterSeconds > 0
            }
          >
            {retryAfterSeconds > 0
              ? `Gắn cấu hình sau ${retryAfterSeconds} giây`
              : `Gắn ${selectedList.length} cấu hình đã chọn`}
          </Button>
        </div>
      ) : canUpdate && productDeleted ? null : (
        <p className="mt-4 text-body-sm text-neutral-500">
          Tài khoản không có quyền gắn/gỡ xe tương thích.
        </p>
      )}

      <FitmentHistory
        client={client}
        productId={productId}
        reloadKey={historyKey}
      />

      <Modal
        open={detachTarget !== null}
        title="Gỡ liên kết cấu hình xe"
        onClose={() => {
          if (!detaching) setDetachTarget(null);
        }}
        size="sm"
        dismissable={!detaching}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setDetachTarget(null)}
              disabled={detaching}
            >
              Hủy
            </Button>
            <Button
              variant="danger"
              onClick={() => void handleDetach()}
              loading={detaching}
              disabled={retryAfterSeconds > 0}
            >
              Gỡ liên kết
            </Button>
          </>
        }
      >
        {detachTarget ? (
          <div className="space-y-3">
            <p className="text-body text-neutral-900">
              Gỡ liên kết với{" "}
              <span className="font-medium">
                {describeFitmentApplication(detachTarget.application)}
              </span>
              ? Thao tác này chỉ xóa liên kết, không xóa sản phẩm hoặc cấu hình
              xe.
            </p>
            {detachError ? (
              <p role="alert" className="text-body-sm text-error-600">
                {detachError}
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
