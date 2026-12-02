import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { BrandFormModal } from "./BrandFormModal";
import type { AdminBrandSummary } from "../../lib/brands-api";

const TOYOTA: AdminBrandSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Toyota",
  slug: "toyota",
  logoUrl: "https://cdn.example.com/toyota.png",
  description: "Thương hiệu Nhật Bản",
  isVisible: true,
};

function renderModal(
  overrides: Partial<Parameters<typeof BrandFormModal>[0]> = {},
) {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const props = {
    open: true,
    mode: "create" as const,
    initial: null,
    submitting: false,
    onClose,
    onSubmit,
    ...overrides,
  };
  return {
    ...render(<BrandFormModal {...props} />),
    props,
    onSubmit: props.onSubmit,
    onClose: props.onClose,
  };
}

describe("BrandFormModal", () => {
  it("shows inline validation when the name is empty", async () => {
    const { onSubmit } = renderModal();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo thương hiệu" }));
    expect(
      await screen.findByText("Tên thương hiệu là bắt buộc."),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows inline validation for a bad slug and a non-URL logoUrl", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thương hiệu"), "Toyota");
    await user.type(screen.getByLabelText("Slug"), "Toyota!");
    await user.type(screen.getByLabelText("Logo URL"), "khong-phai-url");
    await user.click(screen.getByRole("button", { name: "Tạo thương hiệu" }));
    expect(
      await screen.findByText("Slug chỉ gồm chữ thường, số và dấu gạch ngang."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "logoUrl phải là URL tuyệt đối (http:// hoặc https://).",
      ),
    ).toBeInTheDocument();
  });

  it("creates with trimmed values, empty optional fields omitted", async () => {
    const { onSubmit, onClose } = renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thương hiệu"), "  Toyota  ");
    await user.type(
      screen.getByLabelText("Logo URL"),
      "https://cdn.example.com/toyota.png",
    );
    await user.click(screen.getByRole("button", { name: "Tạo thương hiệu" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      name: "Toyota",
      slug: undefined,
      logoUrl: "https://cdn.example.com/toyota.png",
      description: undefined,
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
            "toyota-2",
          ),
        ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thương hiệu"), "Toyota");
    await user.type(screen.getByLabelText("Slug"), "toyota");
    await user.click(screen.getByRole("button", { name: "Tạo thương hiệu" }));
    expect(
      await screen.findByText(
        "Đường dẫn này đã tồn tại, hệ thống gợi ý đường dẫn khác. Gợi ý: toyota-2.",
      ),
    ).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("edit mode sends only the changed fields (PATCH diff-only)", async () => {
    const { onSubmit } = renderModal({ mode: "edit", initial: TOYOTA });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Mô tả"));
    await user.type(screen.getByLabelText("Mô tả"), "Mô tả mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ description: "Mô tả mới" });
  });

  it("edit mode clearing logoUrl sends null", async () => {
    const { onSubmit } = renderModal({ mode: "edit", initial: TOYOTA });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Logo URL"));
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ logoUrl: null });
  });

  it("edit mode with no change closes without calling the API", async () => {
    const { onSubmit, onClose } = renderModal({
      mode: "edit",
      initial: TOYOTA,
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
