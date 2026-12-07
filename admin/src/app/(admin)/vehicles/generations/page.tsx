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
  createGeneration,
  deleteGeneration,
  listAdminGenerations,
  updateGeneration,
  type AdminGenerationSummary,
  type CreateGenerationInput,
  type ListAdminGenerationsParams,
  type PaginationMeta,
  type UpdateGenerationInput,
} from "../../../../lib/vehicles-api";
import { GenerationTable } from "../../../../components/vehicles/GenerationTable";
import {
  GenerationFormModal,
  type GenerationFormDraft,
} from "../../../../components/vehicles/GenerationFormModal";
import { DeleteGenerationDialog } from "../../../../components/vehicles/DeleteGenerationDialog";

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
  /** UUID of the generation being edited; null for a create draft. */
  generationId: string | null;
  values: GenerationFormDraft;
}

/** True when the pending draft belongs to the given open form. */
function pendingDraftMatchesForm(
  pending: PendingFormDraft,
  mode: "create" | "edit",
  generation: AdminGenerationSummary | null,
): boolean {
  if (pending.mode !== mode) return false;
  if (mode === "create") return true;
  return (
    pending.generationId !== null && pending.generationId === generation?.id
  );
}

/**
 * Admin generations page (M04-02 Step 2 — same shape as the Makes page).
 * Data comes ONLY from `GET /api/v1/admin/vehicles/generations` — the flat
 * admin list including hidden generations, filtered by the parent model
 * (`modelId` search param, required). Server-side filtered + paginated;
 * filters apply only on "Áp dụng" (page resets to 1). Create / edit
 * open in a Modal; delete asks in a ConfirmDialog. Buttons render only
 * when the account holds the matching permission — never disabled
 * (ADMIN_NAVIGATION §4).
 *
 * Mirrors the Makes page states: no token → login card (no API call,
 * no redirect); no `vehicles.view` → forbidden card (no API call);
 * API 401 → login card with the fixed message "Phiên đăng nhập đã hết
 * hạn."; API 403 → forbidden card. Other errors → the table error
 * state with a "Thử lại" button; 429/503 carry the server's
 * `Retry-After` (body `retryAfter`, seconds) — the retry button stays
 * disabled until the countdown reaches 0. Empty results use the three
 * distinct §5.1 messages (no generations at all / filter matches
 * nothing / page emptied after a delete). A 401/403 on a write
 * (POST/PATCH/DELETE) closes the modal/dialog and switches the page to
 * the login/forbidden state (§5.3, Rev 04) — no auto-retry, no success
 * toast. The backend `PermissionsGuard` stays the final enforcement
 * layer.
 *
 * The parent model id comes from the `modelId` search param; the
 * `modelName` / `makeId` / `makeName` params are display-only hints
 * for the breadcrumb and the back link — never identifiers for an API
 * call. Without `modelId` the page shows guidance and calls no API.
 * The visibility toggle PATCHes `{ isVisible }` for one row; a 401/403
 * switches the page to the denied state (no draft — a toggle is not a
 * form), other errors show row-level under the toggle.
 *
 * Search `q` is name-only (the backend matches `name` contains,
 * case-insensitive, trimmed — it never searches by slug).
 *
 * A stale list response (an older request resolving after a newer one)
 * never overwrites the newer result (requestId guard, §4 Rev 04).
 */
function GenerationsPageContent() {
  const searchParams = useSearchParams();
  const modelId = searchParams.get("modelId");
  const modelName = searchParams.get("modelName");
  const makeId = searchParams.get("makeId");
  const makeName = searchParams.get("makeName");
  const { token, hasPermission } = useAdminAuth();
  const { showToast } = useToast();
  const [generations, setGenerations] = useState<AdminGenerationSummary[]>([]);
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
    "Vui lòng đăng nhập để quản lý thế hệ.",
  );
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_LIMIT);
  const [draft, setDraft] = useState<DraftFilters>(EMPTY_DRAFT);
  const [applied, setApplied] = useState<ListAdminGenerationsParams>({
    modelId: modelId ?? undefined,
    page: 1,
    limit: PAGE_LIMIT,
  });
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [formGeneration, setFormGeneration] =
    useState<AdminGenerationSummary | null>(null);
  const [pendingFormDraft, setPendingFormDraft] =
    useState<PendingFormDraft | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] =
    useState<AdminGenerationSummary | null>(null);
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
      listPage: number,
      listLimit: number,
      filters: ListAdminGenerationsParams,
    ) => {
      const requestId = ++loadRequestId.current;
      setDenied(null);
      setStatus("loading");
      setError(null);
      setRetryAfterSeconds(null);
      try {
        const result = await listAdminGenerations(apiClient, {
          ...filters,
          page: listPage,
          limit: listLimit,
        });
        // A stale response (an older request resolving after a newer
        // one) must not overwrite the newer result.
        if (requestId !== loadRequestId.current) return;
        setGenerations(result.data);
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
          setError("Không thể tải danh sách thế hệ. Vui lòng thử lại.");
        }
        setStatus("error");
      }
    },
    [apiClient],
  );

  useEffect(() => {
    if (!token || !canView || !modelId) return;
    void loadList(page, limit, applied);
  }, [token, canView, modelId, page, limit, applied, loadList]);

  // Link back to the parent models page (with the make hint when the
  // drill-down carried it), else to the makes list.
  const modelsLink = makeId
    ? `/vehicles/models?makeId=${makeId}` +
      (makeName ? `&makeName=${encodeURIComponent(makeName)}` : "")
    : "/vehicles";
  // Display-only chip for the parent model: the hint name, or the
  // shortened UUID when the page was opened without a hint.
  const modelChip = modelName ?? (modelId ? `${modelId.slice(0, 8)}…` : "");

  function filtersFromDraft(
    nextDraft: DraftFilters,
  ): ListAdminGenerationsParams {
    const filters: ListAdminGenerationsParams = {
      modelId: modelId ?? undefined,
      page: 1,
      limit,
    };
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
    setApplied({ modelId: modelId ?? undefined, page: 1, limit });
    setPage(1);
  }

  function openCreate() {
    setFormGeneration(null);
    setFormMode("create");
  }

  function openEdit(generation: AdminGenerationSummary) {
    setFormGeneration(generation);
    setFormMode("edit");
  }

  function closeForm() {
    // Rev 05 one-shot handoff: closing the form that holds the pending
    // draft discards it; a pending draft for a different form is left
    // untouched for its own reopen.
    if (
      formMode !== null &&
      pendingFormDraft !== null &&
      pendingDraftMatchesForm(pendingFormDraft, formMode, formGeneration)
    ) {
      setPendingFormDraft(null);
    }
    setFormMode(null);
    setFormGeneration(null);
  }

  // 401/403 on a write: keep the submitted draft in page state (Rev 05),
  // close the modal/dialog and switch the page to the login/forbidden
  // state (§5.3, Rev 04). No auto-retry of the write, no success toast.
  // The draft does NOT live in the modal's local state: the modal
  // unmounts when closed (Modal returns null when `open` is false), so
  // a modal-local draft would be lost. It lives in `pendingFormDraft`
  // until the matching form reopens (one-shot handoff) or a later
  // success clears it.
  function handleAuthError(status: 401 | 403, draft?: GenerationFormDraft) {
    if (draft !== undefined && formMode !== null) {
      setPendingFormDraft({
        mode: formMode,
        generationId: formMode === "edit" ? (formGeneration?.id ?? null) : null,
        values: draft,
      });
    }
    setFormMode(null);
    setFormGeneration(null);
    setDeleteTarget(null);
    if (status === 401) {
      setLoginMessage("Phiên đăng nhập đã hết hạn.");
      setDenied("login");
    } else {
      setDenied("forbidden");
    }
  }

  async function handleFormSubmit(
    values: Omit<CreateGenerationInput, "modelId"> | UpdateGenerationInput,
  ) {
    if (!modelId) return;
    setSubmitting(true);
    try {
      if (formMode === "create") {
        const created = await createGeneration(apiClient, {
          modelId,
          ...(values as Omit<CreateGenerationInput, "modelId">),
        });
        showToast({
          kind: "success",
          title: `Đã tạo thế hệ “${created.name}”.`,
        });
      } else if (formGeneration) {
        const updated = await updateGeneration(
          apiClient,
          formGeneration.id,
          values as UpdateGenerationInput,
        );
        showToast({
          kind: "success",
          title: `Đã lưu thế hệ “${updated.name}”.`,
        });
      }
      // Rev 05 FIX-04: a confirmed success clears the corresponding
      // pending draft (reopening Create is empty; reopening Edit shows
      // the saved data). closeForm below clears it too on the matching
      // form; this makes the success path explicit.
      if (
        formMode !== null &&
        pendingFormDraft !== null &&
        pendingDraftMatchesForm(pendingFormDraft, formMode, formGeneration)
      ) {
        setPendingFormDraft(null);
      }
      closeForm();
      await loadList(page, limit, applied);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(generation: AdminGenerationSummary) {
    setDeleting(true);
    try {
      await deleteGeneration(apiClient, generation.id);
      setDeleteTarget(null);
      showToast({
        kind: "success",
        title: `Đã xóa thế hệ “${generation.name}”.`,
      });
      await loadList(page, limit, applied);
    } catch (err) {
      // Rethrow so the delete dialog keeps its existing behavior (stays
      // open and shows the API message itself — e.g. the 409
      // VEHICLE_HAS_CHILDREN message with the per-type counts).
      throw err;
    } finally {
      setDeleting(false);
    }
  }

  async function handleToggleVisibility(generation: AdminGenerationSummary) {
    if (togglingId !== null) return;
    setTogglingId(generation.id);
    setToggleError(null);
    try {
      const updated = await updateGeneration(apiClient, generation.id, {
        isVisible: !generation.isVisible,
      });
      showToast({
        kind: "success",
        title: updated.isVisible
          ? `Đã hiện thế hệ “${updated.name}”.`
          : `Đã ẩn thế hệ “${updated.name}”.`,
      });
      await loadList(page, limit, applied);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleAuthError(401);
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        handleAuthError(403);
        return;
      }
      // Any other error stays row-level under the toggle; the list
      // stays as it was (no draft — a toggle is not a form).
      setToggleError({
        id: generation.id,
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
        : "Chưa có thế hệ nào."
      : "Trang hiện tại không còn dữ liệu.";

  // The pending draft for the currently open form, if it matches
  // (Rev 05); null otherwise — a draft for a different form is never
  // restored here, and never consumed by opening the wrong form.
  const draftValuesForForm: GenerationFormDraft | null =
    formMode !== null &&
    pendingFormDraft !== null &&
    pendingDraftMatchesForm(pendingFormDraft, formMode, formGeneration)
      ? pendingFormDraft.values
      : null;

  if (!modelId) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Thế hệ</h1>
        <p className="mt-2 text-body text-neutral-500">
          Chọn một dòng xe để xem danh sách thế hệ.
        </p>
        <div className="mt-4">
          <Link
            href={modelsLink}
            className="text-body font-medium text-primary-600 hover:underline"
          >
            Quay lại danh sách dòng xe
          </Link>
        </div>
      </div>
    );
  }

  if (!token || denied === "login") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Thế hệ</h1>
        <p className="mt-2 text-body text-neutral-500">{loginMessage}</p>
      </div>
    );
  }

  if (!canView || denied === "forbidden") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Thế hệ</h1>
        <p className="mt-2 text-body text-neutral-500">
          Tài khoản của bạn không có quyền xem danh sách thế hệ.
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
            className="text-body-sm text-neutral-500"
          >
            <Link href="/vehicles" className="hover:underline">
              Hãng xe
            </Link>
            <span aria-hidden="true"> / </span>
            <Link href={modelsLink} className="hover:underline">
              Dòng xe
            </Link>
            <span aria-hidden="true"> / </span>
            <span className="font-medium text-neutral-900">{modelChip}</span>
            <span aria-hidden="true"> / </span>
            <span className="font-medium text-neutral-900">Thế hệ</span>
          </nav>
          <h1 className="mt-1 text-lg font-semibold text-neutral-900">
            Thế hệ
          </h1>
          <p className="mt-1 text-body text-neutral-500">
            Quản lý thế hệ của dòng xe {modelChip}. Danh sách phẳng, kể cả thế
            hệ đã ẩn.
          </p>
        </div>
        {canCreate ? (
          <Button variant="primary" onClick={openCreate}>
            Tạo thế hệ
          </Button>
        ) : null}
      </div>

      <form
        data-testid="generation-filters"
        className="flex flex-col gap-3 rounded-md border border-neutral-200 bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault();
          handleApply();
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="min-w-0 flex-1">
            <Input
              label="Tìm theo tên thế hệ"
              value={draft.q}
              onChange={(event) =>
                setDraft((current) => ({ ...current, q: event.target.value }))
              }
              placeholder="Nhập tên thế hệ…"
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

      <GenerationTable
        generations={generations}
        meta={meta}
        status={status}
        errorMessage={error}
        retryAfterSeconds={retryAfterSeconds}
        onRetry={() => void loadList(page, limit, applied)}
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
        togglingId={togglingId}
        toggleError={toggleError}
        onToggleVisibility={(generation) =>
          void handleToggleVisibility(generation)
        }
        parentModelId={modelId}
        parentModelName={modelName}
        ancestorMakeId={makeId}
        ancestorMakeName={makeName}
        emptyMessage={emptyMessage}
      />

      <GenerationFormModal
        open={formMode !== null}
        mode={formMode ?? "create"}
        initial={formGeneration}
        draftValues={draftValuesForForm}
        submitting={submitting}
        onClose={closeForm}
        onSubmit={handleFormSubmit}
        onAuthError={handleAuthError}
      />

      <DeleteGenerationDialog
        open={deleteTarget !== null}
        generation={deleteTarget}
        confirming={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        onAuthError={handleAuthError}
      />
    </div>
  );
}

/**
 * `useSearchParams` needs a Suspense boundary during prerender (Next.js
 * App Router) — the inner page reads the parent `modelId` from the
 * search params.
 */
export default function GenerationsPage() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-label="Đang tải danh sách thế hệ"
          data-testid="generation-skeleton"
          className="rounded-md border border-neutral-200 bg-white p-6"
        >
          <p className="text-body text-neutral-500">
            Đang tải danh sách thế hệ…
          </p>
        </div>
      }
    >
      <GenerationsPageContent />
    </Suspense>
  );
}
