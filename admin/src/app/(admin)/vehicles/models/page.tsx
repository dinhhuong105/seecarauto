"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button, Input, Select, useToast } from "@seecarauto/ui";
import { ApiError, createApiClient } from "../../../../lib/api-client";
import { useAdminAuth } from "../../../../lib/token-provider";
import {
  createModel,
  deleteModel,
  listAdminModels,
  updateModel,
  type AdminModelSummary,
  type CreateModelInput,
  type ListAdminModelsParams,
  type PaginationMeta,
  type UpdateModelInput,
} from "../../../../lib/vehicles-api";
import { ModelTable } from "../../../../components/vehicles/ModelTable";
import {
  ModelFormModal,
  type ModelFormDraft,
} from "../../../../components/vehicles/ModelFormModal";
import { DeleteModelDialog } from "../../../../components/vehicles/DeleteModelDialog";

const PAGE_LIMIT = 20;

interface DraftFilters {
  q: string;
  isVisible: "" | "true" | "false";
}

const EMPTY_DRAFT: DraftFilters = { q: "", isVisible: "" };

/**
 * A form draft saved when a write fails with 401/403 (Rev 05): the exact
 * field values the user had submitted, kept in page state (the modal
 * unmounts on close, so it cannot keep them itself) until the matching
 * form reopens (one-shot handoff) or a later success clears it.
 */
interface PendingFormDraft {
  mode: "create" | "edit";
  /** UUID of the model being edited; null for a create draft. */
  modelId: string | null;
  values: ModelFormDraft;
}

/** True when the pending draft belongs to the given open form. */
function pendingDraftMatchesForm(
  pending: PendingFormDraft,
  mode: "create" | "edit",
  model: AdminModelSummary | null,
): boolean {
  if (pending.mode !== mode) return false;
  if (mode === "create") return true;
  return pending.modelId !== null && pending.modelId === model?.id;
}

/**
 * Admin models page (M04-02 Step 2 — same shape as the makes page).
 * Data comes ONLY from `GET /api/v1/admin/vehicles/models` — the flat
 * admin list including hidden models, always filtered by the parent
 * make (`makeId` from the search params). Server-side filtered +
 * paginated; filters apply only on "Áp dụng" (page resets to 1).
 * Create / edit open in a Modal; delete asks in a ConfirmDialog.
 * Buttons render only when the account holds the matching permission
 * — never disabled (ADMIN_NAVIGATION §4).
 *
 * The parent make id is required: without `makeId` the page shows a
 * guidance state and never calls the API. The make name rides along
 * as a display-only hint (`makeName` search param) — it is never used
 * for any API call; without the hint the breadcrumb chip shows the
 * shortened UUID. The drill-down link from a model row leads to
 * `/vehicles/generations?modelId=…`.
 *
 * Mirrors the makes page states: no token → login card (no API call,
 * no redirect); no `vehicles.view` → forbidden card (no API call);
 * API 401 → login card with the fixed message "Phiên đăng nhập đã hết
 * hạn."; API 403 → forbidden card. Other errors → the table error
 * state with a "Thử lại" button; 429/503 carry the server's
 * `Retry-After` (body `retryAfter`, seconds) — the retry button stays
 * disabled until the countdown reaches 0. Empty results use the three
 * distinct §5.1 messages (no models at all / filter matches nothing /
 * page emptied after a delete). A 401/403 on a write (POST/PATCH/
 * DELETE) closes the modal/dialog and switches the page to the
 * login/forbidden state (§5.3, Rev 04) — no auto-retry, no success
 * toast. The backend `PermissionsGuard` stays the final enforcement
 * layer.
 *
 * Search `q` is name-only (the backend matches `name` contains,
 * case-insensitive, trimmed — it never searches by slug).
 *
 * A stale list response (an older request resolving after a newer one)
 * never overwrites the newer result (requestId guard, §4 Rev 04).
 *
 * The visibility toggle PATCHes `{ isVisible }` by UUID; a 401/403
 * switches the page to the login/forbidden state (no draft — the
 * toggle is not a form); any other error shows as a row-level error
 * under the toggle and the list stays.
 */
export default function ModelsPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-md border border-neutral-200 bg-white p-6">
          <h1 className="text-lg font-semibold text-neutral-900">Dòng xe</h1>
          <p className="mt-2 text-body text-neutral-500">
            Đang tải danh sách dòng xe…
          </p>
        </div>
      }
    >
      <ModelsPageContent />
    </Suspense>
  );
}

function ModelsPageContent() {
  const searchParams = useSearchParams();
  const makeId = searchParams.get("makeId");
  const makeName = searchParams.get("makeName");
  const { token, hasPermission } = useAdminAuth();
  const { showToast } = useToast();
  const [models, setModels] = useState<AdminModelSummary[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | null>(
    null,
  );
  const [denied, setDenied] = useState<"login" | "forbidden" | null>(null);
  const [loginMessage, setLoginMessage] = useState(
    "Vui lòng đăng nhập để quản lý dòng xe.",
  );
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_LIMIT);
  const [draft, setDraft] = useState<DraftFilters>(EMPTY_DRAFT);
  const [applied, setApplied] = useState<ListAdminModelsParams>({
    page: 1,
    limit: PAGE_LIMIT,
  });
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [formModel, setFormModel] = useState<AdminModelSummary | null>(null);
  const [pendingFormDraft, setPendingFormDraft] =
    useState<PendingFormDraft | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminModelSummary | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<{
    id: string;
    message: string;
  } | null>(null);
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
      parentMakeId: string,
      listPage: number,
      listLimit: number,
      filters: ListAdminModelsParams,
    ) => {
      const requestId = ++loadRequestId.current;
      setDenied(null);
      setStatus("loading");
      setError(null);
      setRetryAfterSeconds(null);
      try {
        const result = await listAdminModels(apiClient, {
          ...filters,
          makeId: parentMakeId,
          page: listPage,
          limit: listLimit,
        });
        // A stale response (an older request resolving after a newer
        // one) must not overwrite the newer result.
        if (requestId !== loadRequestId.current) return;
        setModels(result.data);
        setMeta(result.meta);
        // The last item of a page was deleted: step back one page.
        if (result.data.length === 0 && result.meta.total > 0 && listPage > 1) {
          setPage(listPage - 1);
        }
        setStatus("ready");
      } catch (err) {
        if (requestId !== loadRequestId.current) return;
        if (err instanceof ApiError && err.status === 401) {
          setLoginMessage("Phiên đăng nhập đã hết hạn.");
          setDenied("login");
          return;
        }
        if (err instanceof ApiError && err.status === 403) {
          setDenied("forbidden");
          return;
        }
        if (err instanceof ApiError) {
          setError(err.message);
          setRetryAfterSeconds(err.retryAfter ?? null);
        } else {
          setError("Không thể tải danh sách dòng xe. Vui lòng thử lại.");
        }
        setStatus("error");
      }
    },
    [apiClient],
  );

  useEffect(() => {
    if (!makeId || !token || !canView) return;
    void loadList(makeId, page, limit, applied);
  }, [makeId, token, canView, page, limit, applied, loadList]);

  function filtersFromDraft(nextDraft: DraftFilters): ListAdminModelsParams {
    const filters: ListAdminModelsParams = { page: 1, limit };
    const q = nextDraft.q.trim();
    if (q) filters.q = q;
    if (nextDraft.isVisible !== "") {
      filters.isVisible = nextDraft.isVisible === "true";
    }
    return filters;
  }

  function handleApply() {
    setApplied(filtersFromDraft(draft));
    setPage(1);
  }

  function handleReset() {
    setDraft(EMPTY_DRAFT);
    setApplied({ page: 1, limit });
    setPage(1);
  }

  function openCreate() {
    setFormModel(null);
    setFormMode("create");
  }

  function openEdit(model: AdminModelSummary) {
    setFormModel(model);
    setFormMode("edit");
  }

  function closeForm() {
    // Rev 05 one-shot handoff: closing the form that holds the pending
    // draft discards it; a pending draft for a different form is left
    // untouched for its own reopen.
    if (
      formMode !== null &&
      pendingFormDraft !== null &&
      pendingDraftMatchesForm(pendingFormDraft, formMode, formModel)
    ) {
      setPendingFormDraft(null);
    }
    setFormMode(null);
    setFormModel(null);
  }

  // 401/403 on a write: keep the submitted draft in page state (Rev 05),
  // close the modal/dialog and switch the page to the login/forbidden
  // state (§5.3, Rev 04). No auto-retry of the write, no success toast.
  // The draft does NOT live in the modal's local state: the modal
  // unmounts when closed (Modal returns null when `open` is false), so
  // a modal-local draft would be lost. It lives in `pendingFormDraft`
  // until the matching form reopens (one-shot handoff) or a later
  // success clears it.
  function handleAuthError(status: 401 | 403, draft?: ModelFormDraft) {
    if (draft !== undefined && formMode !== null) {
      setPendingFormDraft({
        mode: formMode,
        modelId: formMode === "edit" ? (formModel?.id ?? null) : null,
        values: draft,
      });
    }
    setFormMode(null);
    setFormModel(null);
    setDeleteTarget(null);
    if (status === 401) {
      setLoginMessage("Phiên đăng nhập đã hết hạn.");
      setDenied("login");
    } else {
      setDenied("forbidden");
    }
  }

  async function handleFormSubmit(values: CreateModelInput | UpdateModelInput) {
    if (!makeId) return;
    setSubmitting(true);
    try {
      if (formMode === "create") {
        const created = await createModel(apiClient, {
          ...(values as CreateModelInput),
          makeId,
        });
        showToast({
          kind: "success",
          title: `Đã tạo dòng xe “${created.name}”.`,
        });
      } else if (formModel) {
        const updated = await updateModel(
          apiClient,
          formModel.id,
          values as UpdateModelInput,
        );
        showToast({
          kind: "success",
          title: `Đã lưu dòng xe “${updated.name}”.`,
        });
      }
      // Rev 05 FIX-04: a confirmed success clears the corresponding
      // pending draft (reopening Create is empty; reopening Edit shows
      // the saved data). closeForm below clears it too on the matching
      // form; this makes the success path explicit.
      if (
        formMode !== null &&
        pendingFormDraft !== null &&
        pendingDraftMatchesForm(pendingFormDraft, formMode, formModel)
      ) {
        setPendingFormDraft(null);
      }
      closeForm();
      await loadList(makeId, page, limit, applied);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(model: AdminModelSummary) {
    if (!makeId) return;
    setDeleting(true);
    try {
      await deleteModel(apiClient, model.id);
      setDeleteTarget(null);
      showToast({
        kind: "success",
        title: `Đã xóa dòng xe “${model.name}”.`,
      });
      await loadList(makeId, page, limit, applied);
    } catch (err) {
      // Rethrow so the delete dialog keeps its existing behavior (stays
      // open and shows the API message itself — e.g. the 409
      // VEHICLE_HAS_CHILDREN message with the per-type counts).
      throw err;
    } finally {
      setDeleting(false);
    }
  }

  async function handleToggleVisibility(model: AdminModelSummary) {
    if (!makeId) return;
    setTogglingId(model.id);
    setToggleError(null);
    try {
      const updated = await updateModel(apiClient, model.id, {
        isVisible: !model.isVisible,
      });
      showToast({
        kind: "success",
        title: updated.isVisible
          ? `Đã hiển thị dòng xe “${updated.name}”.`
          : `Đã ẩn dòng xe “${updated.name}”.`,
      });
      await loadList(makeId, page, limit, applied);
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === 401 || err.status === 403)
      ) {
        // No draft: the toggle is not a form (Rev 05 FIX-05 covers
        // DELETE the same way). The page switches to the
        // login/forbidden state; the list stays as it was.
        handleAuthError(err.status);
        return;
      }
      setToggleError({
        id: model.id,
        message:
          err instanceof ApiError
            ? err.message
            : "Không thể đổi trạng thái hiển thị. Vui lòng thử lại.",
      });
    } finally {
      setTogglingId(null);
    }
  }

  // Which of the three §5.1 empty messages applies.
  const hasActiveFilter =
    applied.q !== undefined || applied.isVisible !== undefined;
  const emptyMessage =
    meta && meta.total === 0
      ? hasActiveFilter
        ? "Không có kết quả phù hợp với bộ lọc hiện tại."
        : "Chưa có dòng xe nào."
      : "Trang hiện tại không còn dữ liệu.";

  // The pending draft for the currently open form, if it matches
  // (Rev 05); null otherwise — a draft for a different form is never
  // restored here, and never consumed by opening the wrong form.
  const draftValuesForForm: ModelFormDraft | null =
    formMode !== null &&
    pendingFormDraft !== null &&
    pendingDraftMatchesForm(pendingFormDraft, formMode, formModel)
      ? pendingFormDraft.values
      : null;

  // The parent make is required: without makeId there is no list to
  // show and no API call is made.
  if (!makeId) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Dòng xe</h1>
        <p className="mt-2 text-body text-neutral-500">
          Chọn một hãng xe để xem danh sách dòng xe.
        </p>
        <Link
          href="/vehicles"
          className="mt-4 inline-block text-body text-primary-700 underline"
        >
          Quay lại danh sách hãng xe
        </Link>
      </div>
    );
  }

  // Display-only parent chip: the makeName hint when the drill-down
  // link carried one, otherwise the shortened UUID.
  const makeChip = makeName ?? `${makeId.slice(0, 8)}…`;

  if (!token || denied === "login") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Dòng xe</h1>
        <p className="mt-2 text-body text-neutral-500">{loginMessage}</p>
      </div>
    );
  }

  if (!canView || denied === "forbidden") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Dòng xe</h1>
        <p className="mt-2 text-body text-neutral-500">
          Tài khoản của bạn không có quyền xem danh sách dòng xe.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-2 text-body-sm text-neutral-500"
          >
            <Link href="/vehicles" className="hover:underline">
              Hãng xe
            </Link>
            <span aria-hidden="true">/</span>
            <span className="font-medium text-neutral-900">Dòng xe</span>
            <span
              data-testid="model-make-chip"
              className="inline-flex rounded-full bg-neutral-100 px-2 py-0.5 text-caption font-medium text-neutral-700"
            >
              {makeChip}
            </span>
          </nav>
          <h1 className="mt-2 text-lg font-semibold text-neutral-900">
            Dòng xe
          </h1>
          <p className="mt-1 text-body text-neutral-500">
            Quản lý dòng xe của hãng {makeChip}. Danh sách phẳng, kể cả dòng xe
            đã ẩn.
          </p>
        </div>
        {canCreate ? (
          <Button variant="primary" onClick={openCreate}>
            Tạo dòng xe
          </Button>
        ) : null}
      </div>

      <form
        data-testid="model-filters"
        className="flex flex-col gap-3 rounded-md border border-neutral-200 bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault();
          handleApply();
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="min-w-0 flex-1">
            <Input
              label="Tìm theo tên dòng xe"
              value={draft.q}
              onChange={(event) =>
                setDraft((current) => ({ ...current, q: event.target.value }))
              }
              placeholder="Nhập tên dòng xe…"
            />
          </div>
          <div className="flex items-end gap-2">
            <Button type="submit">Áp dụng</Button>
            <Button variant="secondary" type="button" onClick={handleReset}>
              Xóa lọc
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Hiển thị"
            value={draft.isVisible}
            onChange={(value) =>
              setDraft((current) => ({
                ...current,
                isVisible: value as "" | "true" | "false",
              }))
            }
            options={[
              { value: "", label: "Tất cả" },
              { value: "true", label: "Đã hiển thị" },
              { value: "false", label: "Đã ẩn" },
            ]}
          />
        </div>
      </form>

      <ModelTable
        models={models}
        meta={meta}
        status={status}
        errorMessage={error}
        retryAfterSeconds={retryAfterSeconds}
        onRetry={() => void loadList(makeId, page, limit, applied)}
        page={page}
        limit={limit}
        onPageChange={setPage}
        onLimitChange={(nextLimit) => {
          setLimit(nextLimit);
          setPage(1);
        }}
        canUpdate={canUpdate}
        canDelete={canDelete}
        onEdit={openEdit}
        onDelete={setDeleteTarget}
        onToggleVisibility={handleToggleVisibility}
        togglingId={togglingId}
        toggleError={toggleError}
        emptyMessage={emptyMessage}
        parentMakeId={makeId}
        parentMakeName={makeName}
      />

      <ModelFormModal
        open={formMode !== null}
        mode={formMode ?? "create"}
        initial={formModel}
        draftValues={draftValuesForForm}
        submitting={submitting}
        onClose={closeForm}
        onSubmit={handleFormSubmit}
        onAuthError={handleAuthError}
      />

      <DeleteModelDialog
        open={deleteTarget !== null}
        model={deleteTarget}
        confirming={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        onAuthError={handleAuthError}
      />
    </div>
  );
}
