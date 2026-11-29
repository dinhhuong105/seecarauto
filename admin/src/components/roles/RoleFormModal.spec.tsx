import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { RoleFormModal } from "./RoleFormModal";
import type { RoleView } from "../../lib/roles-api";

const EXISTING: RoleView = {
  id: "r1",
  name: "Quản lý kho",
  description: "Kho hàng",
};

function renderModal(
  overrides: Partial<Parameters<typeof RoleFormModal>[0]> = {},
) {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  const props = {
    open: true,
    mode: "create" as const,
    initial: null,
    submitting: false,
    onClose: vi.fn(),
    onSubmit,
    ...overrides,
  };
  return {
    props,
    onSubmit: props.onSubmit,
    ...render(<RoleFormModal {...props} />),
  };
}

describe("RoleFormModal", () => {
  it("shows inline validation when the name is empty", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderModal();
    await user.click(screen.getByRole("button", { name: "Tạo vai trò" }));
    expect(screen.getByText("Tên vai trò là bắt buộc.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("creates a role with the trimmed values and closes on success", async () => {
    const user = userEvent.setup();
    const { onSubmit, props } = renderModal();
    await user.type(screen.getByLabelText("Tên vai trò"), "  Kho mới  ");
    await user.type(screen.getByLabelText("Mô tả"), "Quản lý kho và nhập hàng");
    await user.click(screen.getByRole("button", { name: "Tạo vai trò" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        name: "Kho mới",
        description: "Quản lý kho và nhập hàng",
      }),
    );
    expect(props.onClose).toHaveBeenCalled();
  });

  it("sends null description when left empty", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderModal();
    await user.type(screen.getByLabelText("Tên vai trò"), "Kho");
    await user.click(screen.getByRole("button", { name: "Tạo vai trò" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        name: "Kho",
        description: null,
      }),
    );
  });

  it("maps a 409 ROLE_NAME_DUPLICATE to the name field and stays open", async () => {
    const user = userEvent.setup();
    const { onSubmit, props } = renderModal({
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(409, "ROLE_NAME_DUPLICATE", "Tên vai trò đã tồn tại."),
        ),
    });
    await user.type(screen.getByLabelText("Tên vai trò"), "Kho");
    await user.click(screen.getByRole("button", { name: "Tạo vai trò" }));
    await waitFor(() =>
      expect(screen.getByText("Tên vai trò đã tồn tại.")).toBeInTheDocument(),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("edit mode sends only the changed fields (PATCH diff-only)", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderModal({
      mode: "edit",
      initial: EXISTING,
    });
    // Change only the description; the name stays the same.
    const description = screen.getByLabelText("Mô tả");
    await user.clear(description);
    await user.type(description, "Kho hàng mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ description: "Kho hàng mới" }),
    );
  });

  it("edit mode with no changes closes without calling the API", async () => {
    const user = userEvent.setup();
    const { onSubmit, props } = renderModal({
      mode: "edit",
      initial: EXISTING,
    });
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });
});
