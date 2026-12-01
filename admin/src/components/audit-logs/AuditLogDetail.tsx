"use client";

import { useMemo } from "react";
import type { AuditLogListItem } from "../../lib/audit-logs-api";
import { summarizeAuditDetail } from "../../lib/audit-logs-detail";

/**
 * Before/after detail of one audit row (M06-07 Step 3 Pha 2 — G-08 A).
 *
 * Structured lines for the 7 RBAC actions (permission diffs,
 * role grants, role create/update/delete); JSON fallback for every
 * other action. The fallback JSON is rendered as TEXT inside
 * <pre><code> — React escapes it, so audit data is never rendered
 * as HTML (no dangerouslySetInnerHTML anywhere in this component).
 * Credential-like values are masked before stringifying (see
 * audit-logs-detail.ts). This component is read-only: no edit/delete
 * controls, no mutation calls.
 */
export function AuditLogDetail({ item }: { item: AuditLogListItem }) {
  const summary = useMemo(
    () => summarizeAuditDetail(item.action, item.before, item.after),
    [item.action, item.before, item.after],
  );

  if (summary.kind === "structured") {
    return (
      <ul className="list-none space-y-0.5">
        {summary.lines.map((line, index) => (
          <li
            key={index}
            className="whitespace-pre-wrap break-words text-body-sm text-neutral-900"
          >
            {line}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-neutral-50 p-2 font-mono text-body-sm text-neutral-900">
      <code>{summary.text}</code>
    </pre>
  );
}
