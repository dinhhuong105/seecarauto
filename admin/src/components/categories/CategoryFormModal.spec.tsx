import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { CategoryFormModal } from "./CategoryFormModal";
import type { AdminCategorySummary } from "../../lib/categories-api";

const PARENT: AdminCategorySummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Động cơ",
  slug: "dong-co",
  parentId: null,
  displayOrder: 0,
  isVisible: true,
};

const CHILD: AdminCategorySummary = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Lọc dầu",
  slug: "loc-dau",
  parentId: "11111111-1111-4111-8111-111111111111",
  displayOrder: 1,
  isVisible: true,
};

function renderModal(
  overrides: Partial<Parameters<typeof CategoryFormModal>[0]> = {},
) {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const props = {
    open: true,
    mode: "create" as const,
    initial: null,
    parentOptions: [PARENT, CHILD],
    submitting: false,
    onClose,
    onSubmit,
    ...overrides,
  };
  return {
    ...render(<CategoryFormModal {...props} />),
    props,
    onSubmit: props.onSubmit,
    onClose: props.onClose,
  };
}

describe("CategoryFormModal", () => {
  it("shows inline validation when the name is empty", async () => {
    const { onSubmit } = renderModal();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo danh mục" }));
    expect(
      await screen.findByText("Tên danh mục là bắt buộc."),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows inline validation for a bad slug and a negative order", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên danh mục"), "Động cơ");
    await user.type(screen.getByLabelText("Slug"), "Dong Co!");
    await user.type(screen.getByLabelText("Thứ tự hiển thị"), "-1");
    await user.click(screen.getByRole("button", { name: "Tạo danh mục" }));
    expect(
      await screen.findByText("Slug chỉ gồm chữ thường, số và dấu gạch ngang."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Thứ tự hiển thị phải là số nguyên, không âm."),
    ).toBeInTheDocument();
  });

  it("creates with trimmed values, empty slug omitted, root parent as null", async () => {
    const { onSubmit, onClose } = renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên danh mục"), "  Động cơ  ");
    await user.click(screen.getByRole("button", { name: "Tạo danh mục" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      name: "Động cơ",
      slug: undefined,
      parentId: null,
      displayOrder: undefined,
      isVisible: true,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("maps 409 SLUG_DUPLICATE to the slug field with the suggested slug", async () => {
    const { onSubmit } = renderModal({
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            409,
            "SLUG_DUPLICATE",
            "Đường dẫn này đã tồn tại, hệ thống gợi ý đường dẫn khác.",
            [{ field: "slug", code: "DUPLICATE", message: "Slug đã tồn tại." }],
            undefined,
            "dong-co-2",
          ),
        ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên danh mục"), "Động cơ");
    await user.type(screen.getByLabelText("Slug"), "dong-co");
    await user.click(screen.getByRole("button", { name: "Tạo danh mục" }));
    expect(
      await screen.findByText(
        "Đường dẫn này đã tồn tại, hệ thống gợi ý đường dẫn khác. Gợi ý: dong-co-2.",
      ),
    ).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("maps 400 details to their fields", async () => {
    renderModal({
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", [
            {
              field: "name",
              code: "TOO_LONG",
              message: "Tên tối đa 255 ký tự.",
            },
          ]),
        ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên danh mục"), "Động cơ");
    await user.click(screen.getByRole("button", { name: "Tạo danh mục" }));
    expect(
      await screen.findByText("Tên tối đa 255 ký tự."),
    ).toBeInTheDocument();
  });

  it("edit mode sends only the changed fields (PATCH diff-only)", async () => {
    const { onSubmit } = renderModal({ mode: "edit", initial: CHILD });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Tên danh mục"));
    await user.type(screen.getByLabelText("Tên danh mục"), "Lọc dầu mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ name: "Lọc dầu mới" });
  });

  it("edit mode with no change closes without calling the API", async () => {
    const { onSubmit, onClose } = renderModal({ mode: "edit", initial: CHILD });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("edit mode excludes the category itself and its descendants from parents", async () => {
    renderModal({ mode: "edit", initial: PARENT });
    const select = screen.getByLabelText("Danh mục cha") as HTMLSelectElement;
    const options = [...select.options].map((o) => o.textContent);
    expect(options).not.toContain("Động cơ");
    expect(options).not.toContain("Lọc dầu");
    expect(options).toContain("Không có (danh mục gốc)");
  });
});
