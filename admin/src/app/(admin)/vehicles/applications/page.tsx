"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Input, useToast } from "@seecarauto/ui";
import { ApiError, createApiClient } from "../../../../lib/api-client";
import { useAdminAuth } from "../../../../lib/token-provider";
import {
  createApplication,
  createGeneralApplication,
  deleteApplication,
  listAdminApplications,
  updateApplication,
  type AdminApplicationSummary,
  type CreateApplicationInput,
  type CreateGeneralApplicationInput,
  type ListAdminApplicationsParams,
  type PaginationMeta,
  type UpdateApplicationInput,
} from "../../../../lib/vehicles-api";
import { ApplicationTable } from "../../../../components/vehicles/ApplicationTable";
import {
  ApplicationFormModal,
  type ApplicationFormDraft,
  type ApplicationFormMode,
  type ApplicationFormPayload,
} from "../../../../components/vehicles/ApplicationFormModal";
import { ApplicationDetailModal } from "../../../../components/vehicles/ApplicationDetailModal";
import {
  DeleteApplicationDialog,
  describeApplication,
} from "../../../../components/vehicles/DeleteApplicationDialog";
import {
  EMPTY_CASCADE,
  VehicleCascadeSelect,
  type CascadeValue,
} from "../../../../components/vehicles/VehicleCascadeSelect";

const PAGE_LIMIT = 20;

interface PendingFormDraft {
  mode: ApplicationFormMode;
  applicationId: string | null;
  values: ApplicationFormDraft;
}

function pendingDraftMatchesForm(
  pending: PendingFormDraft,
  mode: ApplicationFormMode,
  application: AdminApplicationSummary | null,
): boolean {
  if (pending.mode !== mode) return false;
  if (mode !== "edit") return true;
  return (
    pending.applicationId !== null && pending.applicationId === application?.id
  );
}

/**
 * Admin vehicle-applications page (M04-04 Step 4). Flat resource
 * filtered by the Make -> Model -> Generation -> Variant cascade +
 * year (D-13, no `q`, no General/Fitment filter — Q4-04), fixed page
 * size 20 (Q4-05). Data comes ONLY from the admin list; detail counts
 * load on demand via the public detail (Q4-03), never per row.
 *
 * Two separate create buttons (Q4-06), kind locked on open. Buttons
 * render only with the matching `vehicles.*` permission. No token ->
 * login card (no API call); no `vehicles.view` -> forbidden card (no
 * API call). 401/403 on a write closes the modal/dialog, switches the
 * page state, keeps the form draft for one-shot restore (Rev 05) and
 * never auto-retries. A mutation that succeeds while the list reload
 * fails is two distinct states: success is reported, the reload
 * failure gets its own banner whose retry only re-GETs the list —
 * the mutation is never resent and no row is faked client-side.
 * Stale list responses never overwrite newer ones (requestId guard).
 */
export default function ApplicationsPage() {
  const { token, hasPermission } = useAdminAuth();
  const { showToast } = useToast();
  const [applications, setApplications] = useState<AdminApplicationSummary[]>(
    [],
  );
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | null>(
    null,
  );
  const [mutationReloadError, setMutationReloadError] = useState<string | null>(
    null,
  );
  const [denied, setDenied] = useState<"login" | "forbidden" | null>(null);
  const [loginMessage, setLoginMessage] = useState(
    "Vui lòng đăng nhập để quản lý cấu hình xe.",
  );
  const [page, setPage] = useState(1);
  const [draftCascade, setDraftCascade] = useState<CascadeValue>(EMPTY_CASCADE);
  const [draftYear, setDraftYear] = useState("");
  const [filterYearError, setFilterYearError] = useState<string | null>(null);
  const [applied, setApplied] = useState<ListAdminApplicationsParams>({
    page: 1,
    limit: PAGE_LIMIT,
  });
  const [formMode, setFormMode] = useState<ApplicationFormMode | null>(null);
  const [formApplication, setFormApplication] =
    useState<AdminApplicationSummary | null>(null);
  const [pendingFormDraft, setPendingFormDraft] =
    useState<PendingFormDraft | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [detailTarget, setDetailTarget] =
    useState<AdminApplicationSummary | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<AdminApplicationSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const loadRequestId = useRef(0);

  const canView = hasPermission("vehicles.view");
  const canCreate = hasPermission("vehicles.create");
  const canUpdate = hasPermission("vehicles.update");
  const canDelete = hasPermission("vehicles.delete");

  const apiClient = useMemo(
    () => createApiClient({ tokenProvider: { getToken: () => token } }),
    [token],
  );

  const loadList = useCallback(
    async (
      listPage: number,
      filters: ListAdminApplicationsParams,
      options?: { afterMutation?: string },
    ): Promise<boolean> => {
      const requestId = ++loadRequestId.current;
      setDenied(null);
      if (!options?.afterMutation) {
        setStatus("loading");
        setError(null);
        setRetryAfterSeconds(null);
      }
      try {
        const result = await listAdminApplications(apiClient, {
          ...filters,
          page: listPage,
          limit: PAGE_LIMIT,
        });
        if (requestId !== loadRequestId.current) return false;
        setApplications(result.data);
        setMeta(result.meta);
        if (result.data.length === 0 && result.meta.total > 0 && listPage > 1) {
          setPage(listPage - 1);
        }
        setStatus("ready");
        setMutationReloadError(null);
        return true;
      } catch (err) {
        if (requestId !== loadRequestId.current) return false;
        if (err instanceof ApiError && err.status === 401) {
          setLoginMessage("Phiên đăng nhập đã hết hạn.");
          setDenied("login");
          return false;
        }
        if (err instanceof ApiError && err.status === 403) {
          setDenied("forbidden");
          return false;
        }
        if (options?.afterMutation) {
          // Mutation already succeeded — never report it as failed and
          // never resend it; only the list reload is outstanding.
          setMutationReloadError(
            `${options.afterMutation} nhưng chưa tải lại được danh sách.`,
          );
          setStatus("ready");
          return false;
        }
        if (err instanceof ApiError) {
          setError(err.message);
          setRetryAfterSeconds(err.retryAfter ?? null);
        } else {
          setError("Không thể tải danh sách cấu hình xe. Vui lòng thử lại.");
        }
        setStatus("error");
        return false;
      }
    },
    [apiClient],
  );

  useEffect(() => {
    if (!token || !canView) return;
    void loadList(page, applied);
  }, [token, canView, page, applied, loadList]);

  function handleApply() {
    const yearText = draftYear.trim();
    let year: number | undefined;
    if (yearText !== "") {
      const parsed = Number(yearText);
      if (!Number.isInteger(parsed) || parsed < 1900 || parsed > 2100) {
        setFilterYearError("Năm phải là số nguyên từ 1900 đến 2100.");
        return;
      }
      year = parsed;
    }
    setFilterYearError(null);
    const filters: ListAdminApplicationsParams = { page: 1, limit: PAGE_LIMIT };
    if (draftCascade.makeId) filters.makeId = draftCascade.makeId;
    if (draftCascade.modelId) filters.modelId = draftCascade.modelId;
    if (draftCascade.generationId) {
      filters.generationId = draftCascade.generationId;
    }
    if (draftCascade.variantId) filters.variantId = draftCascade.variantId;
    if (year !== undefined) filters.year = year;
    setApplied(filters);
    setPage(1);
  }

  function handleReset() {
    setDraftCascade(EMPTY_CASCADE);
    setDraftYear("");
    setFilterYearError(null);
    setApplied({ page: 1, limit: PAGE_LIMIT });
    setPage(1);
  }

  function openCreate(mode: "create-fitment" | "create-general") {
    setFormApplication(null);
    setFormMode(mode);
  }

  function openEdit(application: AdminApplicationSummary) {
    setFormApplication(application);
    setFormMode("edit");
  }

  function closeForm() {
    if (
      formMode !== null &&
      pendingFormDraft !== null &&
      pendingDraftMatchesForm(pendingFormDraft, formMode, formApplication)
    ) {
      setPendingFormDraft(null);
    }
    setFormMode(null);
    setFormApplication(null);
  }

  function handleAuthError(status: 401 | 403, draft?: ApplicationFormDraft) {
    if (draft !== undefined && formMode !== null) {
      setPendingFormDraft({
        mode: formMode,
        applicationId:
          formMode === "edit" ? (formApplication?.id ?? null) : null,
        values: draft,
      });
    }
    setFormMode(null);
    setFormApplication(null);
    setDetailTarget(null);
    setDeleteTarget(null);
    if (status === 401) {
      setLoginMessage("Phiên đăng nhập đã hết hạn.");
      setDenied("login");
    } else {
      setDenied("forbidden");
    }
  }

  async function handleFormSubmit(values: ApplicationFormPayload) {
    setSubmitting(true);
    try {
      let successMessage: string;
      if (formMode === "create-fitment") {
        const created = await createApplication(
          apiClient,
          values as CreateApplicationInput,
        );
        successMessage = `Đã thêm cấu hình ${describeApplication(created)}.`;
      } else if (formMode === "create-general") {
        const created = await createGeneralApplication(
          apiClient,
          values as CreateGeneralApplicationInput,
        );
        successMessage = `Đã thêm cấu hình ${describeApplication(created)}.`;
      } else if (formMode === "edit" && formApplication) {
        const updated = await updateApplication(
          apiClient,
          formApplication.id,
          values as UpdateApplicationInput,
        );
        successMessage = `Đã lưu cấu hình ${describeApplication(updated)}.`;
      } else {
        return;
      }
      showToast({ kind: "success", title: successMessage });
      if (
        formMode !== null &&
        pendingFormDraft !== null &&
        pendingDraftMatchesForm(pendingFormDraft, formMode, formApplication)
      ) {
        setPendingFormDraft(null);
      }
      closeForm();
      await loadList(page, applied, { afterMutation: successMessage });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(application: AdminApplicationSummary) {
    setDeleting(true);
    try {
      await deleteApplication(apiClient, application.id);
      const successMessage = `Đã xóa cấu hình ${describeApplication(application)}.`;
      setDeleteTarget(null);
      showToast({ kind: "success", title: successMessage });
      await loadList(page, applied, { afterMutation: successMessage });
    } finally {
      setDeleting(false);
    }
  }

  function handleNotFound() {
    setFormMode(null);
    setFormApplication(null);
    setDetailTarget(null);
    setDeleteTarget(null);
    showToast({
      kind: "error",
      title: "Cấu hình xe không còn tồn tại.",
    });
    void loadList(page, applied);
  }

  async function handleReloadLatest() {
    if (!formApplication) return;
    const targetId = formApplication.id;
    const ok = await loadList(page, applied);
    if (!ok) return;
    // Refresh the edited record from the freshly loaded list when it
    // is on this page; the form resets to it. The stale PATCH is
    // never retried automatically.
    setApplications((current) => {
      const fresh = current.find((item) => item.id === targetId);
      if (fresh) setFormApplication(fresh);
      return current;
    });
  }

  const hasActiveFilter =
    applied.makeId !== undefined ||
    applied.modelId !== undefined ||
    applied.generationId !== undefined ||
    applied.variantId !== undefined ||
    applied.year !== undefined;
  const emptyMessage =
    meta && meta.total === 0
      ? hasActiveFilter
        ? "Không có kết quả phù hợp với bộ lọc hiện tại."
        : "Chưa có cấu hình xe nào."
      : "Trang hiện tại không còn dữ liệu.";

  const draftValuesForForm: ApplicationFormDraft | null =
    formMode !== null &&
    pendingFormDraft !== null &&
    pendingDraftMatchesForm(pendingFormDraft, formMode, formApplication)
      ? pendingFormDraft.values
      : null;

  if (!token || denied === "login") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Cấu hình xe</h1>
        <p className="mt-2 text-body text-neutral-500">{loginMessage}</p>
      </div>
    );
  }

  if (!canView || denied === "forbidden") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Cấu hình xe</h1>
        <p className="mt-2 text-body text-neutral-500">
          Tài khoản của bạn không có quyền xem danh sách cấu hình xe.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-neutral-900">
            Cấu hình xe
          </h1>
          <p className="mt-1 text-body text-neutral-500">
            Quản lý cấu hình hãng xe, dòng xe, thế hệ, phiên bản và năm. Cấu
            hình chung áp dụng cho cả dòng xe.
          </p>
        </div>
        {canCreate ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={() => openCreate("create-fitment")}
            >
              Thêm cấu hình theo năm
            </Button>
            <Button
              variant="secondary"
              onClick={() => openCreate("create-general")}
            >
              Thêm cấu hình chung
            </Button>
          </div>
        ) : null}
      </div>

      <form
        data-testid="application-filters"
        className="space-y-3 rounded-md border border-neutral-200 bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault();
          handleApply();
        }}
      >
        <VehicleCascadeSelect
          client={apiClient}
          value={draftCascade}
          onChange={setDraftCascade}
          idPrefix="application-filter"
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="w-full sm:w-48">
            <Input
              label="Năm"
              type="number"
              inputMode="numeric"
              placeholder="Ví dụ: 2023"
              value={draftYear}
              onChange={(event) => {
                setDraftYear(event.target.value);
                setFilterYearError(null);
              }}
              error={filterYearError ?? undefined}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit">Áp dụng</Button>
            <Button variant="secondary" type="button" onClick={handleReset}>
              Đặt lại
            </Button>
          </div>
        </div>
      </form>

      {mutationReloadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-md border border-error-600 bg-white p-4"
        >
          <p className="text-body-sm text-error-600">{mutationReloadError}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadList(page, applied)}
          >
            Thử tải lại danh sách
          </Button>
        </div>
      ) : null}

      <ApplicationTable
        applications={applications}
        meta={meta}
        status={status}
        errorMessage={error}
        retryAfterSeconds={retryAfterSeconds}
        onRetry={() => void loadList(page, applied)}
        page={page}
        onPageChange={setPage}
        canView={canView}
        canUpdate={canUpdate}
        canDelete={canDelete}
        onView={setDetailTarget}
        onEdit={openEdit}
        onDelete={setDeleteTarget}
        emptyMessage={emptyMessage}
      />

      <ApplicationFormModal
        open={formMode !== null}
        mode={formMode ?? "create-fitment"}
        initial={formApplication}
        draftValues={draftValuesForForm}
        client={apiClient}
        submitting={submitting}
        onClose={closeForm}
        onSubmit={handleFormSubmit}
        onAuthError={handleAuthError}
        onNotFound={handleNotFound}
        onReloadLatest={() => void handleReloadLatest()}
      />

      <ApplicationDetailModal
        open={detailTarget !== null}
        application={detailTarget}
        client={apiClient}
        onClose={() => setDetailTarget(null)}
        onNotFound={handleNotFound}
        onAuthError={handleAuthError}
      />

      <DeleteApplicationDialog
        open={deleteTarget !== null}
        application={deleteTarget}
        client={apiClient}
        confirming={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        onNotFound={handleNotFound}
        onAuthError={handleAuthError}
      />
    </div>
  );
}
