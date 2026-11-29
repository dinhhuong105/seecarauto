import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { PermissionMatrix } from "./PermissionMatrix";
import type { PermissionEntry } from "../../lib/roles-api";

const ETAG =
  '"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"';

const MATRIX: PermissionEntry[] = [
  { module: "roles", action: "view", granted: true },
  { module: "roles", action: "create", granted: false },
  { module: "roles", action: "update", granted: true },
  { module: "roles", action: "delete", granted: false },
  { module: "orders", action: "view", granted: true },
  { module: "orders", action: "update", granted: false },
  { module: "orders", action: "cancel", granted: false },
  { module: "orders", action: "confirm", granted: true },
  { module: "dashboard", action: "view", granted: true },
];

function renderMatrix(
  overrides: Partial<Parameters<typeof PermissionMatrix>[0]> = {},
) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const props = {
    permissions: MATRIX,
    etag: ETAG,
    isOwnRole: false,
    canUpdate: true,
    saving: false,
    onSave,
    onReload: vi.fn(),
    ...overrides,
  };
  return { props, onSave, ...render(<PermissionMatrix {...props} />) };
}

describe("PermissionMatrix", () => {
  it("renders modules and actions from the data, with a – cell where the module has no code", () => {
    renderMatrix();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Vai trò & Quyền")).toBeInTheDocument();
    expect(within(table).getByText("Đơn hàng")).toBeInTheDocument();
    expect(within(table).getByText("Dashboard")).toBeInTheDocument();
    // Orders has no create/delete codes → two "–" cells in its row.
    const ordersRow = within(table).getByTestId("matrix-module-orders");
    expect(within(ordersRow).getAllByText("–")).toHaveLength(2);
    // Dashboard has only view → five "–" cells.
    const dashboardRow = within(table).getByTestId("matrix-module-dashboard");
    expect(within(dashboardRow).getAllByText("–")).toHaveLength(5);
  });

  it("toggles all actions of a module with its Select All checkbox", async () => {
    const user = userEvent.setup();
    renderMatrix();
    const table = screen.getByRole("table");
    const rolesRow = within(table).getByTestId("matrix-module-roles");
    const toggle = within(rolesRow).getByRole("checkbox", {
      name: "Chọn tất cả quyền của Vai trò & Quyền",
    });
    // roles: view/update granted, create/delete not → indeterminate; click grants all.
    await user.click(toggle);
    const checkboxes = within(rolesRow).getAllByRole("checkbox");
    // First checkbox is the module toggle; the rest are the 4 actions.
    expect(checkboxes).toHaveLength(5);
    for (const box of checkboxes.slice(1)) {
      expect(box).toBeChecked();
    }
  });

  it("disables Save until something changes, then saves the full matrix with If-Match", async () => {
    const user = userEvent.setup();
    const { onSave } = renderMatrix();
    const saveButton = screen.getByRole("button", { name: "Lưu quyền" });
    expect(saveButton).toBeDisabled();
    const table = screen.getByRole("table");
    await user.click(
      within(table).getByRole("checkbox", {
        name: "Vai trò & Quyền — Tạo",
      }),
    );
    expect(saveButton).toBeEnabled();
    await user.click(saveButton);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [permissions, etag] = onSave.mock.calls[0] as [
      PermissionEntry[],
      string,
    ];
    expect(etag).toBe(ETAG);
    expect(permissions).toHaveLength(9);
    expect(
      permissions.find(
        (entry) => entry.module === "roles" && entry.action === "create",
      ),
    ).toEqual({ module: "roles", action: "create", granted: true });
    expect(
      permissions.find(
        (entry) => entry.module === "roles" && entry.action === "view",
      ),
    ).toEqual({ module: "roles", action: "view", granted: true });
  });

  it("shows the stale-data banner on 412 and reloads on demand", async () => {
    const user = userEvent.setup();
    const onReload = vi.fn();
    renderMatrix({
      onSave: vi
        .fn()
        .mockRejectedValue(
          new ApiError(412, "PRECONDITION_FAILED", "ETag không khớp."),
        ),
      onReload,
    });
    const table = screen.getByRole("table");
    await user.click(
      within(table).getByRole("checkbox", {
        name: "Vai trò & Quyền — Tạo",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Lưu quyền" }));
    await waitFor(() =>
      expect(
        screen.getByText("Dữ liệu đã thay đổi, tải lại", { exact: false }),
      ).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Tải lại" }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("asks for confirmation before saving the account's own role", async () => {
    const user = userEvent.setup();
    const { onSave } = renderMatrix({ isOwnRole: true });
    const table = screen.getByRole("table");
    await user.click(
      within(table).getByRole("checkbox", {
        name: "Vai trò & Quyền — Tạo",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Lưu quyền" }));
    const dialog = screen.getByRole("dialog", {
      name: "Thay đổi quyền của chính mình?",
    });
    expect(dialog).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Lưu quyền" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  });

  it("hides the Save button when the account lacks roles.update", () => {
    renderMatrix({ canUpdate: false });
    expect(
      screen.queryByRole("button", { name: "Lưu quyền" }),
    ).not.toBeInTheDocument();
  });
});
