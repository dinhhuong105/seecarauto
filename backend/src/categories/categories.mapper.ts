import type { Prisma } from "@prisma/client";

// Category response mapping (M03-02 Step 2) — Prisma rows to the
// API_SPEC §11.2 / OpenAPI contract shapes.
// - Public tree/detail use CategoryTree (id, name, slug, displayOrder,
//   children) — no parentId, no isVisible in any public response.
// - Admin list uses AdminCategorySummary (id, name, slug, parentId,
//   displayOrder, isVisible).
// - Sibling order is always displayOrder ASC -> name ASC -> id ASC
//   (GAP-07 A); a hidden parent hides its whole subtree in the public
//   tree (a node is public only when its entire ancestor chain is
//   visible).

export type CategoryRow = Prisma.CategoryGetPayload<Record<string, never>>;

export interface CategoryTreeView {
  id: string;
  name: string;
  slug: string;
  displayOrder: number;
  children: CategoryTreeView[];
}

export interface AdminCategorySummaryView {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  displayOrder: number;
  isVisible: boolean;
}

function compareSiblings(
  a: { displayOrder: number; name: string; id: string },
  b: { displayOrder: number; name: string; id: string },
): number {
  if (a.displayOrder !== b.displayOrder) {
    return a.displayOrder - b.displayOrder;
  }
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}

function toTreeNode(
  row: CategoryRow,
  children: CategoryTreeView[],
): CategoryTreeView {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    displayOrder: row.displayOrder,
    children,
  };
}

/**
 * Builds the public forest from ALL category rows: hidden nodes are
 * pruned together with their whole subtree (GAP-07 A — a child is
 * public only when every ancestor is visible). Siblings are sorted
 * displayOrder -> name -> id at every level.
 */
export function buildPublicCategoryTree(
  rows: CategoryRow[],
): CategoryTreeView[] {
  const byParent = new Map<string | null, CategoryRow[]>();
  for (const row of rows) {
    const list = byParent.get(row.parentId) ?? [];
    list.push(row);
    byParent.set(row.parentId, list);
  }
  const build = (
    parentId: string | null,
    ancestorsVisible: boolean,
  ): CategoryTreeView[] => {
    const siblings = [...(byParent.get(parentId) ?? [])].sort(compareSiblings);
    const out: CategoryTreeView[] = [];
    for (const row of siblings) {
      const visible = ancestorsVisible && row.isVisible;
      if (!visible) continue;
      out.push(toTreeNode(row, build(row.id, true)));
    }
    return out;
  };
  return build(null, true);
}

/**
 * Builds the subtree rooted at `rootId` from ALL category rows
 * (public detail: the node itself must already be known visible).
 * Hidden descendants are pruned with their subtrees.
 */
export function buildPublicCategorySubtree(
  rows: CategoryRow[],
  rootId: string,
): CategoryTreeView | null {
  const root = rows.find((row) => row.id === rootId);
  if (root === undefined) return null;
  const byParent = new Map<string | null, CategoryRow[]>();
  for (const row of rows) {
    const list = byParent.get(row.parentId) ?? [];
    list.push(row);
    byParent.set(row.parentId, list);
  }
  const build = (parentId: string): CategoryTreeView[] => {
    const siblings = [...(byParent.get(parentId) ?? [])].sort(compareSiblings);
    const out: CategoryTreeView[] = [];
    for (const row of siblings) {
      if (!row.isVisible) continue;
      out.push(toTreeNode(row, build(row.id)));
    }
    return out;
  };
  return toTreeNode(root, build(root.id));
}

export function toAdminCategorySummary(
  row: CategoryRow,
): AdminCategorySummaryView {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    parentId: row.parentId,
    displayOrder: row.displayOrder,
    isVisible: row.isVisible,
  };
}

/**
 * Audit snapshot (§2.6 pattern, products.mapper.ts): the same fields
 * for created/updated/deleted. No PII, token or secret — the audit
 * helper refuses credential-like keys anyway.
 */
export function toCategoryAuditSnapshot(row: {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  displayOrder: number;
  isVisible: boolean;
}): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    parentId: row.parentId,
    displayOrder: row.displayOrder,
    isVisible: row.isVisible,
  };
}
