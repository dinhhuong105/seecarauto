"use client";

import { Button, Input, Select, type SelectOption } from "@seecarauto/ui";
import {
  AUDIT_LOG_ENTITY_TYPES,
  ENTITY_TYPE_LABELS,
  type AuditLogEntityType,
} from "../../lib/audit-logs-api";

/**
 * Audit log filters (M06-07 Step 3 Pha 2 — wireframe 12b).
 *
 * The 5 wireframe filters: [Người] [Từ ngày] [Đến ngày] [Module]
 * [Hành động]. This component owns only the DRAFT values — the page
 * applies them (resets to page 1) or clears them. Filters never
 * trigger an API call by themselves.
 *
 * - Người: text input for the actor UUID. There is no `GET /users`
 *   list endpoint (M06-04 GAP-01 deferred), so a dropdown would be
 *   fake data — the honest control is a UUID text input.
 * - Module: select over the 10 OpenAPI entityType values (distinct
 *   `USER` vs `users` — the exact value is sent, never merged, G-01 A).
 * - Hành động: text input, exact match (G-02 A) — free text so every
 *   catalog action (and any future action) can be filtered, not only
 *   the 14 known today.
 * - Từ ngày / Đến ngày: `datetime-local` inputs, interpreted as
 *   Vietnam time (Asia/Ho_Chi_Minh) — the page converts them to ISO
 *   8601 with an explicit +07:00 offset (FIX-03).
 */
export interface AuditLogDraftFilters {
  actorId: string;
  entityType: string;
  action: string;
  from: string;
  to: string;
}

export const EMPTY_DRAFT_FILTERS: AuditLogDraftFilters = {
  actorId: "",
  entityType: "",
  action: "",
  from: "",
  to: "",
};

/** Vietnamese module labels (RBAC Matrix §2 display map) — see
 * `ENTITY_TYPE_LABELS` in `../../lib/audit-logs-api`. */

const ENTITY_TYPE_OPTIONS: SelectOption[] = [
  { value: "", label: "Tất cả module" },
  ...(AUDIT_LOG_ENTITY_TYPES as readonly AuditLogEntityType[]).map(
    (entityType) => ({
      value: entityType,
      label: `${ENTITY_TYPE_LABELS[entityType] ?? entityType} (${entityType})`,
    }),
  ),
];

export interface AuditLogFiltersProps {
  draft: AuditLogDraftFilters;
  onDraftChange: (next: AuditLogDraftFilters) => void;
  onApply: () => void;
  onReset: () => void;
}

export function AuditLogFilters({
  draft,
  onDraftChange,
  onApply,
  onReset,
}: AuditLogFiltersProps) {
  function setField<K extends keyof AuditLogDraftFilters>(
    field: K,
    value: string,
  ) {
    onDraftChange({ ...draft, [field]: value });
  }

  return (
    <section
      aria-label="Bộ lọc nhật ký audit"
      data-testid="audit-log-filters"
      className="rounded-md border border-neutral-200 bg-white p-4"
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
        <Input
          label="Người"
          type="text"
          inputMode="text"
          autoComplete="off"
          placeholder="UUID của người thực hiện"
          helperText="Lọc theo actorId (UUID)."
          value={draft.actorId}
          onChange={(event) => setField("actorId", event.target.value)}
        />
        <Input
          label="Từ ngày"
          type="datetime-local"
          helperText="Giờ Việt Nam (UTC+7)."
          value={draft.from}
          onChange={(event) => setField("from", event.target.value)}
        />
        <Input
          label="Đến ngày"
          type="datetime-local"
          helperText="Giờ Việt Nam (UTC+7)."
          value={draft.to}
          onChange={(event) => setField("to", event.target.value)}
        />
        <Select
          label="Module"
          options={ENTITY_TYPE_OPTIONS}
          value={draft.entityType}
          onChange={(value) => setField("entityType", value)}
        />
        <Input
          label="Hành động"
          type="text"
          autoComplete="off"
          placeholder="vd role.permissions_updated"
          helperText="Khớp chính xác tên action."
          value={draft.action}
          onChange={(event) => setField("action", event.target.value)}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" size="sm" onClick={onApply}>
          Áp dụng
        </Button>
        <Button variant="secondary" size="sm" onClick={onReset}>
          Xóa bộ lọc
        </Button>
      </div>
    </section>
  );
}
