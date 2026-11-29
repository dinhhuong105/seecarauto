import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { DeleteRoleDialog } from "./DeleteRoleDialog";
import type { RoleListItem } from "../../lib/roles-api";

const UNASSIGNED: RoleListItem = {
  id: "r1",
  name: "Kho tạm",
  description: null,
  userCount: 0,
};

const ASSIGNED: RoleListItem = {
  id: "r2",
  name: "Quản trị viên",
  description: null,
  userCount: 3,
};

function renderDialog(
  overrides: Partial<Parameters<typeof DeleteRoleDialog>[0]> = {},
) {
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const props = {
    open: true,
    role: UNASSIGNED,
    confirming: false,
    onClose: vi.fn(),
    onConfirm,
    ...overrides,
  };
  return { props, onConfirm, ...render(<DeleteRoleDialog {...props} />) };
}

describe("DeleteRoleDialog", () => {
  it("names the role and the action on the confirm button", () => {
    renderDialog();
    expect(screen.getByText("Kho tạm", { exact: false })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xóa vai trò" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Theo dữ liệu danh sách vừa tải: 0 tài khoản đang dùng vai trò này. Máy chủ sẽ kiểm tra lại khi thực hiện xóa.",
      ),
    ).toBeInTheDocument();
  });

  it("warns up front when the role is assigned to accounts", () => {
    renderDialog({ role: ASSIGNED });
    expect(
      screen.getByText(
        "Theo dữ liệu danh sách vừa tải: 3 tài khoản đang dùng vai trò này. Vui lòng chuyển các tài khoản sang vai trò khác trước khi xóa. Máy chủ sẽ kiểm tra lại khi thực hiện xóa.",
      ),
    ).toBeInTheDocument();
  });

  it("never presents the loaded-list count as certain at delete time (P-08)", () => {
    const { rerender, props } = (() => {
      const rendered = renderDialog();
      return { ...rendered, props: rendered.props };
    })();
    expect(
      screen.getByText("Theo dữ liệu danh sách vừa tải", { exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Máy chủ sẽ kiểm tra lại khi thực hiện xóa.", {
        exact: false,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Vai trò này chưa được gán cho tài khoản nào."),
    ).not.toBeInTheDocument();
    rerender(
      <DeleteRoleDialog {...props} role={ASSIGNED} onConfirm={vi.fn()} />,
    );
    expect(
      screen.getByText("Theo dữ liệu danh sách vừa tải", { exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Vai trò này đang được gán cho 3 tài khoản. Vui lòng chuyển các tài khoản sang vai trò khác trước khi xóa.",
      ),
    ).not.toBeInTheDocument();
  });

  it("confirms the delete and closes on success", async () => {
    const user = userEvent.setup();
    const { onConfirm, props } = renderDialog();
    await user.click(screen.getByRole("button", { name: "Xóa vai trò" }));
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ id: "r1" }),
      ),
    );
    expect(props.onClose).not.toHaveBeenCalled(); // the page closes it
  });

  it("shows the 409 message with the exact count and stays open", async () => {
    const user = userEvent.setup();
    const { props } = renderDialog({
      role: ASSIGNED,
      onConfirm: vi.fn().mockRejectedValue(
        new ApiError(409, "ROLE_HAS_USERS", "Vai trò đang được gán.", [
          {
            field: "count",
            code: "ROLE_HAS_USERS",
            message: "Vai trò đang được gán cho 3 tài khoản.",
          },
        ]),
      ),
    });
    await user.click(screen.getByRole("button", { name: "Xóa vai trò" }));
    await waitFor(() =>
      expect(
        screen.getByText(
          "Vai trò đang được gán cho 3 tài khoản. Vui lòng chuyển các tài khoản sang vai trò khác trước khi xóa.",
        ),
      ).toBeInTheDocument(),
    );
    expect(props.onClose).not.toHaveBeenCalled();
  });
});
