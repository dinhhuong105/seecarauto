import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { MakeFormModal } from "./MakeFormModal";
import type { AdminMakeSummary } from "../../lib/vehicles-api";

const TOYOTA: AdminMakeSummary = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  name: "Toyota",
  slug: "toyota",
  logoUrl: "https://cdn.example.com/toyota.png",
  isVisible: true,
};

function renderModal(
  overrides: Partial<Parameters<typeof MakeFormModal>[0]> = {},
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
    ...render(<MakeFormModal {...props} />),
    props,
    onSubmit: props.onSubmit,
    onClose: props.onClose,
    onAuthError: props.onAuthError,
  };
}

describe("MakeFormModal", () => {
  it("shows inline validation when the name is empty", async () => {
    const { onSubmit } = renderModal();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    expect(
      await screen.findByText("Tên hãng xe là bắt buộc."),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows inline validation for a name longer than 255 characters", async () => {
    renderModal();
    const user = userEvent.setup();
    // fireEvent.change, not userEvent.type: typing 256 keys one by one
    // is slow enough to hit the 5000 ms test timeout under load.
    fireEvent.change(screen.getByLabelText("Tên hãng xe"), {
      target: { value: "x".repeat(256) },
    });
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    expect(
      await screen.findByText("Tên hãng xe tối đa 255 ký tự."),
    ).toBeInTheDocument();
  });

  it("shows inline validation for a bad slug and a non-URL logoUrl", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên hãng xe"), "Toyota");
    await user.type(screen.getByLabelText("Slug"), "Toyota!");
    await user.type(screen.getByLabelText("Logo URL"), "khong-phai-url");
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    expect(
      await screen.findByText("Slug chỉ gồm chữ thường, số và dấu gạch ngang."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "logoUrl phải là URL tuyệt đối (http:// hoặc https://).",
      ),
    ).toBeInTheDocument();
  });

  it("shows inline validation for a logoUrl longer than 1024 characters", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên hãng xe"), "Toyota");
    // fireEvent.change, not userEvent.type: typing 1000+ keys one by one
    // is slow enough to hit the 5000 ms test timeout under load.
    fireEvent.change(screen.getByLabelText("Logo URL"), {
      target: { value: `https://cdn.example.com/${"x".repeat(1024)}.png` },
    });
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    expect(
      await screen.findByText("logoUrl tối đa 1024 ký tự."),
    ).toBeInTheDocument();
  });

  it("creates with trimmed values, empty optional fields omitted (no client-generated slug)", async () => {
    const { onSubmit, onClose } = renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên hãng xe"), "  Toyota  ");
    await user.type(
      screen.getByLabelText("Logo URL"),
      "https://cdn.example.com/toyota.png",
    );
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    // An empty slug is sent as undefined — the server generates it; the
    // client never invents or suffixes a slug.
    expect(onSubmit).toHaveBeenCalledWith({
      name: "Toyota",
      slug: undefined,
      logoUrl: "https://cdn.example.com/toyota.png",
      isVisible: true,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("states the no-redirect rule in the slug helper text", () => {
    renderModal();
    expect(
      screen.getByText(/Đổi slug của hãng đã hiển thị sẽ KHÔNG tạo redirect/),
    ).toBeInTheDocument();
  });

  it("edit mode sends only the changed fields — renaming does not send slug", async () => {
    const { onSubmit } = renderModal({ mode: "edit", initial: TOYOTA });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Tên hãng xe"));
    await user.type(screen.getByLabelText("Tên hãng xe"), "Toyota mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ name: "Toyota mới" });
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
    await user.type(screen.getByLabelText("Tên hãng xe"), "Toyota");
    await user.type(screen.getByLabelText("Slug"), "toyota");
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    expect(
      await screen.findByText(
        "Đường dẫn này đã tồn tại, hệ thống gợi ý đường dẫn khác. Gợi ý: toyota-2.",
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
    await user.type(screen.getByLabelText("Tên hãng xe"), "Toyota");
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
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
    await user.type(screen.getByLabelText("Tên hãng xe"), "Toyota");
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Dịch vụ tạm thời lỗi.",
    );
  });

  it("POST 401 reports auth error (page closes the modal) and does not retry", async () => {
    const { onSubmit, onAuthError } = renderModal({
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(401, "UNAUTHENTICATED", "Phiên đăng nhập đã hết hạn."),
        ),
    });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên hãng xe"), "Toyota");
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    await waitFor(() =>
      expect(onAuthError).toHaveBeenCalledWith(401, {
        name: "Toyota",
        slug: "",
        logoUrl: "",
        isVisible: true,
      }),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("PATCH 403 reports auth error (page closes the modal) and does not retry", async () => {
    const { onSubmit, onAuthError } = renderModal({
      mode: "edit",
      initial: TOYOTA,
      onSubmit: vi
        .fn()
        .mockRejectedValue(new ApiError(403, "FORBIDDEN", "Không có quyền.")),
    });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Tên hãng xe"));
    await user.type(screen.getByLabelText("Tên hãng xe"), "Toyota mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() =>
      expect(onAuthError).toHaveBeenCalledWith(403, {
        name: "Toyota mới",
        slug: "toyota",
        logoUrl: "https://cdn.example.com/toyota.png",
        isVisible: true,
      }),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
