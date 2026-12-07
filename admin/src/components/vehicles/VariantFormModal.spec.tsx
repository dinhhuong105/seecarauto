import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { VariantFormModal } from "./VariantFormModal";
import type { AdminVariantSummary } from "../../lib/vehicles-api";

const V1: AdminVariantSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  generationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "1.5L CVT",
  slug: "15l-cvt",
  note: "Bản tiêu chuẩn",
  isVisible: true,
};

function renderModal(
  overrides: Partial<Parameters<typeof VariantFormModal>[0]> = {},
) {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const onAuthError = vi.fn();
  const props = {
    open: true,
    mode: "create" as const,
    initial: null,
    submitting: false,
    onClose,
    onSubmit,
    onAuthError,
    ...overrides,
  };
  return {
    ...render(<VariantFormModal {...props} />),
    props,
    onSubmit: props.onSubmit,
    onClose: props.onClose,
    onAuthError: props.onAuthError,
  };
}

describe("VariantFormModal", () => {
  it("shows inline validation when the name is empty", async () => {
    const { onSubmit } = renderModal();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expect(
      await screen.findByText("Tên phiên bản là bắt buộc."),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows inline validation for a name longer than 255 characters", async () => {
    renderModal();
    const user = userEvent.setup();
    // fireEvent.change, not userEvent.type: typing 256 keys one by one
    // is slow enough to hit the 5000 ms test timeout under load.
    fireEvent.change(screen.getByLabelText("Tên phiên bản"), {
      target: { value: "x".repeat(256) },
    });
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expect(
      await screen.findByText("Tên phiên bản tối đa 255 ký tự."),
    ).toBeInTheDocument();
  });

  it("shows inline validation for a bad slug", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên phiên bản"), "1.5L CVT");
    await user.type(screen.getByLabelText("Slug"), "Phiên Bản!");
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expect(
      await screen.findByText("Slug chỉ gồm chữ thường, số và dấu gạch ngang."),
    ).toBeInTheDocument();
  });

  it("creates with trimmed values, empty slug omitted and empty note sent as null", async () => {
    const { onSubmit, onClose } = renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên phiên bản"), "  1.5L CVT  ");
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    // An empty slug is sent as undefined — the server generates it; the
    // client never invents or suffixes a slug. An empty note is null.
    expect(onSubmit).toHaveBeenCalledWith({
      name: "1.5L CVT",
      slug: undefined,
      note: null,
      isVisible: true,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("creates with the note when one is typed", async () => {
    const { onSubmit } = renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên phiên bản"), "1.5L CVT");
    await user.type(screen.getByLabelText("Ghi chú"), "Bản tiêu chuẩn");
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      name: "1.5L CVT",
      slug: undefined,
      note: "Bản tiêu chuẩn",
      isVisible: true,
    });
  });

  it("states the no-redirect rule in the slug helper and the empty-note rule", () => {
    renderModal();
    expect(
      screen.getByText(
        /Đổi slug của phiên bản đã hiển thị sẽ KHÔNG tạo redirect/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Để trống để xóa ghi chú.")).toBeInTheDocument();
  });

  it("restores a draft verbatim when draftValues is passed", () => {
    renderModal({
      draftValues: {
        name: "2.0L Turbo",
        slug: "20l-turbo",
        note: "Bản cao cấp",
        isVisible: false,
      },
    });
    expect(
      (screen.getByLabelText("Tên phiên bản") as HTMLInputElement).value,
    ).toBe("2.0L Turbo");
    expect((screen.getByLabelText("Slug") as HTMLInputElement).value).toBe(
      "20l-turbo",
    );
    expect(
      (screen.getByLabelText("Ghi chú") as HTMLTextAreaElement).value,
    ).toBe("Bản cao cấp");
    expect((screen.getByLabelText("Hiển thị") as HTMLSelectElement).value).toBe(
      "false",
    );
  });

  it("edit mode sends only the changed fields — renaming does not send slug or note", async () => {
    const { onSubmit } = renderModal({ mode: "edit", initial: V1 });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Tên phiên bản"));
    await user.type(screen.getByLabelText("Tên phiên bản"), "1.5L CVT mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ name: "1.5L CVT mới" });
  });

  it("edit mode clearing the note sends null", async () => {
    const { onSubmit } = renderModal({ mode: "edit", initial: V1 });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Ghi chú"));
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ note: null });
  });

  it("edit mode with no change closes without calling the API", async () => {
    const { onSubmit, onClose } = renderModal({
      mode: "edit",
      initial: V1,
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSubmit).not.toHaveBeenCalled();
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
            "15l-cvt-2",
          ),
        ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên phiên bản"), "1.5L CVT");
    await user.type(screen.getByLabelText("Slug"), "15l-cvt");
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expect(
      await screen.findByText(
        "Đường dẫn này đã tồn tại, hệ thống gợi ý đường dẫn khác. Gợi ý: 15l-cvt-2.",
      ),
    ).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("maps 400 details to their fields", async () => {
    const { onSubmit } = renderModal({
      onSubmit: vi.fn().mockRejectedValue(
        new ApiError(400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", [
          {
            field: "name",
            code: "IS_NOT_EMPTY",
            message: "Tên là bắt buộc.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên phiên bản"), "1.5L CVT");
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expect(await screen.findByText("Tên là bắt buộc.")).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("shows 409 SLUG_AMBIGUOUS at the form level without retrying", async () => {
    const { onSubmit } = renderModal({
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            409,
            "SLUG_AMBIGUOUS",
            "Đường dẫn này trùng với nhiều phiên bản.",
          ),
        ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên phiên bản"), "1.5L CVT");
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Đường dẫn này trùng với nhiều phiên bản.",
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Gợi ý:/)).not.toBeInTheDocument();
  });

  it("shows other errors at the form level", async () => {
    renderModal({
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(503, "SERVICE_UNAVAILABLE", "Dịch vụ tạm thời lỗi."),
        ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên phiên bản"), "1.5L CVT");
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Dịch vụ tạm thời lỗi.",
    );
  });

  it("POST 401 reports auth error with the exact draft and does not retry", async () => {
    const { onSubmit, onAuthError } = renderModal({
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(401, "UNAUTHENTICATED", "Phiên đăng nhập đã hết hạn."),
        ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên phiên bản"), "2.0L Turbo");
    await user.type(screen.getByLabelText("Slug"), "20l-turbo");
    await user.type(screen.getByLabelText("Ghi chú"), "Bản cao cấp");
    await user.selectOptions(screen.getByLabelText("Hiển thị"), "false");
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    await waitFor(() =>
      expect(onAuthError).toHaveBeenCalledWith(401, {
        name: "2.0L Turbo",
        slug: "20l-turbo",
        note: "Bản cao cấp",
        isVisible: false,
      }),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("PATCH 403 reports auth error with the exact draft and does not retry", async () => {
    const { onSubmit, onAuthError } = renderModal({
      mode: "edit",
      initial: V1,
      onSubmit: vi
        .fn()
        .mockRejectedValue(new ApiError(403, "FORBIDDEN", "Không có quyền.")),
    });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Tên phiên bản"));
    await user.type(screen.getByLabelText("Tên phiên bản"), "1.5L CVT mới");
    await user.clear(screen.getByLabelText("Ghi chú"));
    await user.type(screen.getByLabelText("Ghi chú"), "Ghi chú mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() =>
      expect(onAuthError).toHaveBeenCalledWith(403, {
        name: "1.5L CVT mới",
        slug: "15l-cvt",
        note: "Ghi chú mới",
        isVisible: true,
      }),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
