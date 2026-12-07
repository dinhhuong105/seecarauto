import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { ModelFormModal } from "./ModelFormModal";
import type { AdminModelSummary } from "../../lib/vehicles-api";

const MAKE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const COROLLA: AdminModelSummary = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  makeId: MAKE_ID,
  name: "Corolla",
  slug: "corolla",
  isVisible: true,
};

function renderModal(
  overrides: Partial<Parameters<typeof ModelFormModal>[0]> = {},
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
    ...render(<ModelFormModal {...props} />),
    props,
    onSubmit: props.onSubmit,
    onClose: props.onClose,
    onAuthError: props.onAuthError,
  };
}

describe("ModelFormModal", () => {
  it("shows inline validation when the name is empty", async () => {
    const { onSubmit } = renderModal();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expect(
      await screen.findByText("Tên dòng xe là bắt buộc."),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows inline validation for a name longer than 255 characters", async () => {
    renderModal();
    const user = userEvent.setup();
    // fireEvent.change, not userEvent.type: typing 256 keys one by one
    // is slow enough to hit the 5000 ms test timeout under load.
    fireEvent.change(screen.getByLabelText("Tên dòng xe"), {
      target: { value: "x".repeat(256) },
    });
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expect(
      await screen.findByText("Tên dòng xe tối đa 255 ký tự."),
    ).toBeInTheDocument();
  });

  it("shows inline validation for a bad slug", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên dòng xe"), "Corolla");
    await user.type(screen.getByLabelText("Slug"), "Corolla!");
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expect(
      await screen.findByText("Slug chỉ gồm chữ thường, số và dấu gạch ngang."),
    ).toBeInTheDocument();
  });

  it("creates with trimmed values, empty slug omitted (no client-generated slug)", async () => {
    const { onSubmit, onClose } = renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên dòng xe"), "  Corolla  ");
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    // An empty slug is sent as undefined — the server generates it; the
    // client never invents or suffixes a slug.
    expect(onSubmit).toHaveBeenCalledWith({
      name: "Corolla",
      slug: undefined,
      isVisible: true,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("states the no-redirect rule in the slug helper text", () => {
    renderModal();
    expect(
      screen.getByText(
        /Đổi slug của dòng xe đã hiển thị sẽ KHÔNG tạo redirect/,
      ),
    ).toBeInTheDocument();
  });

  it("restores draftValues on open", () => {
    renderModal({
      draftValues: { name: "Camry", slug: "camry", isVisible: false },
    });
    expect(
      (screen.getByLabelText("Tên dòng xe") as HTMLInputElement).value,
    ).toBe("Camry");
    expect((screen.getByLabelText("Slug") as HTMLInputElement).value).toBe(
      "camry",
    );
    expect((screen.getByLabelText("Hiển thị") as HTMLSelectElement).value).toBe(
      "false",
    );
  });

  it("edit mode sends only the changed fields — renaming does not send slug", async () => {
    const { onSubmit } = renderModal({ mode: "edit", initial: COROLLA });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Tên dòng xe"));
    await user.type(screen.getByLabelText("Tên dòng xe"), "Corolla mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ name: "Corolla mới" });
  });

  it("edit mode changing the slug sends the new slug", async () => {
    const { onSubmit } = renderModal({ mode: "edit", initial: COROLLA });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Slug"));
    await user.type(screen.getByLabelText("Slug"), "corolla-moi");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ slug: "corolla-moi" });
  });

  it("edit mode with no change closes without calling the API", async () => {
    const { onSubmit, onClose } = renderModal({
      mode: "edit",
      initial: COROLLA,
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
            "corolla-2",
          ),
        ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên dòng xe"), "Corolla");
    await user.type(screen.getByLabelText("Slug"), "corolla");
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expect(
      await screen.findByText(
        "Đường dẫn này đã tồn tại, hệ thống gợi ý đường dẫn khác. Gợi ý: corolla-2.",
      ),
    ).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("409 SLUG_AMBIGUOUS shows the server message at the form level", async () => {
    renderModal({
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            409,
            "SLUG_AMBIGUOUS",
            "Có nhiều dòng xe trùng đường dẫn, vui lòng dùng mã định danh.",
          ),
        ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên dòng xe"), "Corolla");
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Có nhiều dòng xe trùng đường dẫn, vui lòng dùng mã định danh.",
    );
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
    await user.type(screen.getByLabelText("Tên dòng xe"), "Corolla");
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expect(await screen.findByText("Tên là bắt buộc.")).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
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
    await user.type(screen.getByLabelText("Tên dòng xe"), "Corolla");
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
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
    await user.type(screen.getByLabelText("Tên dòng xe"), "Corolla");
    await user.type(screen.getByLabelText("Slug"), "corolla");
    await user.selectOptions(screen.getByLabelText("Hiển thị"), "false");
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    await waitFor(() =>
      expect(onAuthError).toHaveBeenCalledWith(401, {
        name: "Corolla",
        slug: "corolla",
        isVisible: false,
      }),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("PATCH 403 reports auth error with the exact draft and does not retry", async () => {
    const { onSubmit, onAuthError } = renderModal({
      mode: "edit",
      initial: COROLLA,
      onSubmit: vi
        .fn()
        .mockRejectedValue(new ApiError(403, "FORBIDDEN", "Không có quyền.")),
    });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Tên dòng xe"));
    await user.type(screen.getByLabelText("Tên dòng xe"), "Corolla mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() =>
      expect(onAuthError).toHaveBeenCalledWith(403, {
        name: "Corolla mới",
        slug: "corolla",
        isVisible: true,
      }),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
