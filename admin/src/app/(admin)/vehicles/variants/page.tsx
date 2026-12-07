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
  createVariant,
  deleteVariant,
  listAdminVariants,
  updateVariant,
  type AdminVariantSummary,
  type CreateVariantInput,
  type ListAdminVariantsParams,
  type PaginationMeta,
  type UpdateVariantInput,
} from "../../../../lib/vehicles-api";
import { VariantTable } from "../../../../components/vehicles/VariantTable";
import {
  VariantFormModal,
  type VariantFormDraft,
} from "../../../../components/vehicles/VariantFormModal";
import { DeleteVariantDialog } from "../../../../components/vehicles/DeleteVariantDialog";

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
  /** UUID of the variant being edited; null for a create draft. */
  variantId: string | null;
  values: VariantFormDraft;
}

/** True when the pending draft belongs to the given open form. */
function pendingDraftMatchesForm(
  pending: PendingFormDraft,
  mode: "create" | "edit",
  variant: AdminVariantSummary | null,
): boolean {
  if (pending.mode !== mode) return false;
  if (mode === "create") return true;
  return pending.variantId !== null && pending.variantId === variant?.id;
}

/**
 * Admin variants page (M04-02 Step 2 — same shape as the Makes page,
 * nested under a generation via `?generationId=`).
 * Data comes ONLY from `GET /api/v1/admin/vehicles/variants` — the
 * flat admin list including hidden variants. Server-side filtered +
 * paginated; filters apply only on "Áp dụng" (page resets to 1).
 * Create / edit open in a Modal; delete asks in a ConfirmDialog.
 * Buttons render only when the account holds the matching permission
 * — never disabled (ADMIN_NAVIGATION §4). Variants are the leaf
 * resource: there is no drill-down from a variant row.
 *
 * Mirrors the Makes page states: no token → login card (no API call,
 * no redirect); no `vehicles.view` → forbidden card (no API call);
 * missing `generationId` → guidance card (no API call) with a link
 * back to the parent generations page; API 401 → login card with the
 * fixed message "Phiên đăng nhập đã hết hạn."; API 403 → forbidden
 * card. Other errors → the table error state with a "Thử lại" button;
 * 429/503 carry the server's `Retry-After` (body `retryAfter`,
 * seconds) — the retry button stays disabled until the countdown
 * reaches 0. Empty results use the three distinct §5.1 messages (no
 * variants at all / filter matches nothing / page emptied after a
 * delete). A 401/403 on a write (POST/PATCH/DELETE) closes the
 * modal/dialog and switches the page to the login/forbidden state
 * (§5.3, Rev 04) — no auto-retry, no success toast. The backend
 * `PermissionsGuard` stays the final enforcement layer.
 *
 * Search `q` is name-only (the backend matches `name` contains,
 * case-insensitive, trimmed — it never searches by slug).
 *
 * A stale list response (an older request resolving after a newer one)
 * never overwrites the newer result (requestId guard, §4 Rev 04).
 *
 * The parent generation's name (and the model/make hints above it)
 * ride along as display-only search params (`generationName`,
 * `modelId`, `modelName`, `makeId`, `makeName`) — they are never used
 * for any API call. Opening the URL without the hints still lists
 * correctly from the `generationId` alone; the generation chip then
 * shows the shortened UUID.
 */
function VariantsPageContent() {
  const searchParams = useSearchParams();
  const generationId = searchParams.get("generationId");
  const generationName = searchParams.get("generationName");
  const modelId = searchParams.get("modelId");
  const modelName = searchParams.get("modelName");
  const makeId = searchParams.get("makeId");
  const makeName = searchParams.get("makeName");

  const { token, hasPermission } = useAdminAuth();
  const { showToast } = useToast();
  const [variants, setVariants] = useState<AdminVariantSummary[]>([]);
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
    "Vui lòng đăng nhập để quản lý phiên bản.",
  );
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_LIMIT);
  const [draft, setDraft] = useState<DraftFilters>(EMPTY_DRAFT);
  const [applied, setApplied] = useState<ListAdminVariantsParams>({
    generationId: generationId ?? undefined,
    page: 1,
    limit: PAGE_LIMIT,
  });
  const [formMode, setFormMode] = useState<"create" | "edit" | null>(null);
  const [formVariant, setFormVariant] = useState<AdminVariantSummary | null>(
    null,
  );
  const [pendingFormDraft, setPendingFormDraft] =
    useState<PendingFormDraft | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminVariantSummary | null>(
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

  // Link back to the parent generations page (with the display-only
  // hints when present), else to the makes list.
  const generationsHref = useMemo(() => {
    if (!modelId) return "/vehicles";
    let href = `/vehicles/generations?modelId=${modelId}`;
    if (modelName) href += `&modelName=${encodeURIComponent(modelName)}`;
    if (makeId) href += `&makeId=${makeId}`;
    if (makeName) href += `&makeName=${encodeURIComponent(makeName)}`;
    return href;
  }, [modelId, modelName, makeId, makeName]);

  const modelsHref = useMemo(() => {
    if (!makeId) return "/vehicles";
    let href = `/vehicles/models?makeId=${makeId}`;
    if (makeName) href += `&makeName=${encodeURIComponent(makeName)}`;
    return href;
  }, [makeId, makeName]);

  const generationChip =
    generationName ??
    (generationId ? `${generationId.slice(0, 8)}…` : "Thế hệ");

  const loadList = useCallback(
    async (
      listPage: number,
      listLimit: number,
      filters: ListAdminVariantsParams,
    ) => {
      const requestId = ++loadRequestId.current;
      setDenied(null);
      setStatus("loading");
      setError(null);
      setRetryAfterSeconds(null);
      try {
        const result = await listAdminVariants(apiClient, {
          ...filters,
          page: listPage,
          limit: listLimit,
        });
        // A stale response (an older request resolving after a newer
        // one) must not overwrite the newer result.
        if (requestId !== loadRequestId.current) return;
        setVariants(result.data);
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
          setError("Không thể tải danh sách phiên bản. Vui lòng thử lại.");
        }
        setStatus("error");
      }
    },
    [apiClient],
  );

  useEffect(() => {
    if (!token || !canView || !generationId) return;
    void loadList(page, limit, applied);
  }, [token, canView, generationId, page, limit, applied, loadList]);

  function filtersFromDraft(nextDraft: DraftFilters): ListAdminVariantsParams {
    const filters: ListAdminVariantsParams = {
      generationId: generationId ?? undefined,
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
    setApplied({ generationId: generationId ?? undefined, page: 1, limit });
    setPage(1);
  }

  function openCreate() {
    setFormVariant(null);
    setFormMode("create");
  }

  function openEdit(variant: AdminVariantSummary) {
    setFormVariant(variant);
    setFormMode("edit");
  }

  function closeForm() {
    // Rev 05 one-shot handoff: closing the form that holds the pending
    // draft discards it; a pending draft for a different form is left
    // untouched for its own reopen.
    if (
      formMode !== null &&
      pendingFormDraft !== null &&
      pendingDraftMatchesForm(pendingFormDraft, formMode, formVariant)
    ) {
      setPendingFormDraft(null);
    }
    setFormMode(null);
    setFormVariant(null);
  }

  // 401/403 on a write: keep the submitted draft in page state (Rev 05),
  // close the modal/dialog and switch the page to the login/forbidden
  // state (§5.3, Rev 04). No auto-retry of the write, no success toast.
  // The draft does NOT live in the modal's local state: the modal
  // unmounts when closed (Modal returns null when `open` is false), so
  // a modal-local draft would be lost. It lives in `pendingFormDraft`
  // until the matching form reopens (one-shot handoff) or a later
  // success clears it.
  function handleAuthError(status: 401 | 403, draft?: VariantFormDraft) {
    if (draft !== undefined && formMode !== null) {
      setPendingFormDraft({
        mode: formMode,
        variantId: formMode === "edit" ? (formVariant?.id ?? null) : null,
        values: draft,
      });
    }
    setFormMode(null);
    setFormVariant(null);
    setDeleteTarget(null);
    if (status === 401) {
      setLoginMessage("Phiên đăng nhập đã hết hạn.");
      setDenied("login");
    } else {
      setDenied("forbidden");
    }
  }

  async function handleFormSubmit(
    values: Omit<CreateVariantInput, "generationId"> | UpdateVariantInput,
  ) {
    setSubmitting(true);
    try {
      if (formMode === "create") {
        // In create mode the modal always submits the full create
        // shape (minus generationId, added here); the cast only narrows
        // the union the modal's onSubmit type carries.
        const input = values as Omit<CreateVariantInput, "generationId">;
        const created = await createVariant(apiClient, {
          ...input,
          generationId: generationId ?? "",
        });
        showToast({
          kind: "success",
          title: `Đã tạo phiên bản “${created.name}”.`,
        });
      } else if (formVariant) {
        const updated = await updateVariant(
          apiClient,
          formVariant.id,
          values as UpdateVariantInput,
        );
        showToast({
          kind: "success",
          title: `Đã lưu phiên bản “${updated.name}”.`,
        });
      }
      // Rev 05 FIX-04: a confirmed success clears the corresponding
      // pending draft (reopening Create is empty; reopening Edit shows
      // the saved data). closeForm below clears it too on the matching
      // form; this makes the success path explicit.
      if (
        formMode !== null &&
        pendingFormDraft !== null &&
        pendingDraftMatchesForm(pendingFormDraft, formMode, formVariant)
      ) {
        setPendingFormDraft(null);
      }
      closeForm();
      await loadList(page, limit, applied);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(variant: AdminVariantSummary) {
    setDeleting(true);
    try {
      await deleteVariant(apiClient, variant.id);
      setDeleteTarget(null);
      showToast({
        kind: "success",
        title: `Đã xóa phiên bản “${variant.name}”.`,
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

  async function handleToggleVisibility(variant: AdminVariantSummary) {
    if (togglingId !== null) return;
    const nextVisible = !variant.isVisible;
    setTogglingId(variant.id);
    setToggleError(null);
    try {
      const updated = await updateVariant(apiClient, variant.id, {
        isVisible: nextVisible,
      });
      showToast({
        kind: "success",
        title: nextVisible
          ? `Đã hiển thị phiên bản “${updated.name}”.`
          : `Đã ẩn phiên bản “${updated.name}”.`,
      });
      await loadList(page, limit, applied);
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === 401 || err.status === 403)
      ) {
        // No draft for a toggle (it is not a form) — just switch the
        // page to the login/forbidden state.
        handleAuthError(err.status);
        return;
      }
      setToggleError({
        id: variant.id,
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
        : "Chưa có phiên bản nào."
      : "Trang hiện tại không còn dữ liệu.";

  // The pending draft for the currently open form, if it matches
  // (Rev 05); null otherwise — a draft for a different form is never
  // restored here, and never consumed by opening the wrong form.
  const draftValuesForForm: VariantFormDraft | null =
    formMode !== null &&
    pendingFormDraft !== null &&
    pendingDraftMatchesForm(pendingFormDraft, formMode, formVariant)
      ? pendingFormDraft.values
      : null;

  if (!token || denied === "login") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Phiên bản</h1>
        <p className="mt-2 text-body text-neutral-500">{loginMessage}</p>
      </div>
    );
  }

  if (!canView || denied === "forbidden") {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Phiên bản</h1>
        <p className="mt-2 text-body text-neutral-500">
          Tài khoản của bạn không có quyền xem danh sách phiên bản.
        </p>
      </div>
    );
  }

  if (!generationId) {
    return (
      <div className="rounded-md border border-neutral-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-neutral-900">Phiên bản</h1>
        <p className="mt-2 text-body text-neutral-500">
          Chọn một thế hệ để xem danh sách phiên bản.
        </p>
        <Link
          href={generationsHref}
          className="mt-4 inline-block text-body text-primary-700 underline"
        >
          Quay lại danh sách thế hệ
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="text-body-sm text-neutral-500">
        <Link href="/vehicles" className="hover:underline">
          Hãng xe
        </Link>
        {" / "}
        <Link href={modelsHref} className="hover:underline">
          Dòng xe
        </Link>
        {" / "}
        <Link href={generationsHref} className="hover:underline">
          Thế hệ
        </Link>
        {" / "}
        <span aria-current="page" className="text-neutral-900">
          Phiên bản
        </span>
      </nav>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-neutral-900">Phiên bản</h1>
          <p className="mt-1 text-body text-neutral-500">
            Quản lý phiên bản của thế hệ{" "}
            <span className="inline-flex rounded-full bg-neutral-100 px-2 py-0.5 text-caption font-medium text-neutral-900">
              {generationChip}
            </span>
            . Danh sách phẳng, kể cả phiên bản đã ẩn.
          </p>
        </div>
        {canCreate ? (
          <Button variant="primary" onClick={openCreate}>
            Tạo phiên bản
          </Button>
        ) : null}
      </div>

      <form
        data-testid="variant-filters"
        className="flex flex-col gap-3 rounded-md border border-neutral-200 bg-white p-4"
        onSubmit={(event) => {
          event.preventDefault();
          handleApply();
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="min-w-0 flex-1">
            <Input
              label="Tìm theo tên phiên bản"
              value={draft.q}
              onChange={(event) =>
                setDraft((current) => ({ ...current, q: event.target.value }))
              }
              placeholder="Nhập tên phiên bản…"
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

      <VariantTable
        variants={variants}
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
        onToggleVisibility={(variant) => void handleToggleVisibility(variant)}
        emptyMessage={emptyMessage}
      />

      <VariantFormModal
        open={formMode !== null}
        mode={formMode ?? "create"}
        initial={formVariant}
        draftValues={draftValuesForForm}
        submitting={submitting}
        onClose={closeForm}
        onSubmit={handleFormSubmit}
        onAuthError={handleAuthError}
      />

      <DeleteVariantDialog
        open={deleteTarget !== null}
        variant={deleteTarget}
        confirming={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        onAuthError={handleAuthError}
      />
    </div>
  );
}

export default function VariantsPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-md border border-neutral-200 bg-white p-6">
          <h1 className="text-lg font-semibold text-neutral-900">Phiên bản</h1>
          <p className="mt-2 text-body text-neutral-500">Đang tải…</p>
        </div>
      }
    >
      <VariantsPageContent />
    </Suspense>
  );
}
