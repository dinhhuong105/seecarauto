import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { GenerationFormModal } from "./GenerationFormModal";
import type { AdminGenerationSummary } from "../../lib/vehicles-api";

const GEN_CURRENT: AdminGenerationSummary = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  modelId: "11111111-1111-4111-8111-111111111111",
  name: "Thế hệ thứ 11",
  slug: "the-he-thu-11",
  yearFrom: 2020,
  yearTo: null,
  isVisible: true,
};

function renderModal(
  overrides: Partial<Parameters<typeof GenerationFormModal>[0]> = {},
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
    ...render(<GenerationFormModal {...props} />),
    props,
    onSubmit: props.onSubmit,
    onClose: props.onClose,
    onAuthError: props.onAuthError,
  };
}

async function fillValidCreate(
  user: ReturnType<typeof userEvent.setup>,
  yearTo = "",
) {
  await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ thứ 11");
  await user.type(screen.getByLabelText("Năm bắt đầu"), "2020");
  if (yearTo) {
    await user.type(screen.getByLabelText("Năm kết thúc"), yearTo);
  }
}

describe("GenerationFormModal", () => {
  it("shows inline validation when the name is empty", async () => {
    const { onSubmit } = renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Năm bắt đầu"), "2020");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText("Tên thế hệ là bắt buộc."),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows inline validation for a name longer than 255 characters", async () => {
    renderModal();
    const user = userEvent.setup();
    // fireEvent.change, not userEvent.type: typing 256 keys one by one
    // is slow enough to hit the 5000 ms test timeout under load.
    fireEvent.change(screen.getByLabelText("Tên thế hệ"), {
      target: { value: "x".repeat(256) },
    });
    await user.type(screen.getByLabelText("Năm bắt đầu"), "2020");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText("Tên thế hệ tối đa 255 ký tự."),
    ).toBeInTheDocument();
  });

  it("shows inline validation for a bad slug", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ thứ 11");
    await user.type(screen.getByLabelText("Slug"), "The-He!");
    await user.type(screen.getByLabelText("Năm bắt đầu"), "2020");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText("Slug chỉ gồm chữ thường, số và dấu gạch ngang."),
    ).toBeInTheDocument();
  });

  it("shows inline validation when yearFrom is empty", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ thứ 11");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText("Năm bắt đầu là bắt buộc."),
    ).toBeInTheDocument();
  });

  it("shows inline validation when yearFrom is not an integer", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ thứ 11");
    fireEvent.change(screen.getByLabelText("Năm bắt đầu"), {
      target: { value: "2020.5" },
    });
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText("yearFrom phải là số nguyên."),
    ).toBeInTheDocument();
  });

  it("shows inline validation when yearFrom is below 1900", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ thứ 11");
    await user.type(screen.getByLabelText("Năm bắt đầu"), "1899");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText("yearFrom tối thiểu là 1900."),
    ).toBeInTheDocument();
  });

  it("shows inline validation when yearFrom is above 2100", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ thứ 11");
    await user.type(screen.getByLabelText("Năm bắt đầu"), "2101");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText("yearFrom tối đa là 2100."),
    ).toBeInTheDocument();
  });

  it("shows inline validation when yearTo is not an integer", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ thứ 11");
    await user.type(screen.getByLabelText("Năm bắt đầu"), "2020");
    fireEvent.change(screen.getByLabelText("Năm kết thúc"), {
      target: { value: "2021.5" },
    });
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText("yearTo phải là số nguyên."),
    ).toBeInTheDocument();
  });

  it("shows inline validation when yearTo is above 2100", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ thứ 11");
    await user.type(screen.getByLabelText("Năm bắt đầu"), "2020");
    await user.type(screen.getByLabelText("Năm kết thúc"), "2101");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText("yearTo tối đa là 2100."),
    ).toBeInTheDocument();
  });

  it("shows inline validation when yearTo is before yearFrom", async () => {
    renderModal();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ thứ 11");
    await user.type(screen.getByLabelText("Năm bắt đầu"), "2020");
    await user.type(screen.getByLabelText("Năm kết thúc"), "2019");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText(
        "Năm kết thúc phải lớn hơn hoặc bằng năm bắt đầu.",
      ),
    ).toBeInTheDocument();
  });

  it("creates with an empty yearTo sent as null and no client-generated slug", async () => {
    const { onSubmit, onClose } = renderModal();
    const user = userEvent.setup();
    await fillValidCreate(user);
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    // An empty slug is sent as undefined — the server generates it; the
    // client never invents or suffixes a slug. An empty yearTo is sent
    // as null — the generation is still in production.
    expect(onSubmit).toHaveBeenCalledWith({
      name: "Thế hệ thứ 11",
      slug: undefined,
      yearFrom: 2020,
      yearTo: null,
      isVisible: true,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("creates with yearTo sent as a number when filled", async () => {
    const { onSubmit } = renderModal();
    const user = userEvent.setup();
    await fillValidCreate(user, "2024");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      name: "Thế hệ thứ 11",
      slug: undefined,
      yearFrom: 2020,
      yearTo: 2024,
      isVisible: true,
    });
  });

  it("states the no-redirect rule in the slug helper text", () => {
    renderModal();
    expect(
      screen.getByText(/Đổi slug của thế hệ đã hiển thị sẽ KHÔNG tạo redirect/),
    ).toBeInTheDocument();
  });

  it("states that an empty yearTo means still in production", () => {
    renderModal();
    expect(
      screen.getByText("Để trống nếu thế hệ vẫn đang sản xuất."),
    ).toBeInTheDocument();
  });

  it("restores a draft verbatim, year values as typed strings", () => {
    renderModal({
      draftValues: {
        name: "Thế hệ nháp",
        slug: "the-he-nhap",
        yearFrom: "2019",
        yearTo: "",
        isVisible: false,
      },
    });
    expect(
      (screen.getByLabelText("Tên thế hệ") as HTMLInputElement).value,
    ).toBe("Thế hệ nháp");
    expect((screen.getByLabelText("Slug") as HTMLInputElement).value).toBe(
      "the-he-nhap",
    );
    expect(
      (screen.getByLabelText("Năm bắt đầu") as HTMLInputElement).value,
    ).toBe("2019");
    expect(
      (screen.getByLabelText("Năm kết thúc") as HTMLInputElement).value,
    ).toBe("");
    expect((screen.getByLabelText("Hiển thị") as HTMLSelectElement).value).toBe(
      "false",
    );
  });

  it("edit mode sends only the changed fields — renaming does not send slug or years", async () => {
    const { onSubmit } = renderModal({ mode: "edit", initial: GEN_CURRENT });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Tên thế hệ"));
    await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ mới");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ name: "Thế hệ mới" });
  });

  it("edit mode clearing yearTo sends null", async () => {
    const { onSubmit } = renderModal({
      mode: "edit",
      initial: { ...GEN_CURRENT, yearTo: 2024 },
    });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Năm kết thúc"));
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ yearTo: null });
  });

  it("edit mode changing yearFrom sends the new number", async () => {
    const { onSubmit } = renderModal({ mode: "edit", initial: GEN_CURRENT });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Năm bắt đầu"));
    await user.type(screen.getByLabelText("Năm bắt đầu"), "2021");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ yearFrom: 2021 });
  });

  it("edit mode with no change closes without calling the API", async () => {
    const { onSubmit, onClose } = renderModal({
      mode: "edit",
      initial: GEN_CURRENT,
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
            "the-he-thu-11-2",
          ),
        ),
    });
    const user = userEvent.setup();
    await fillValidCreate(user);
    await user.type(screen.getByLabelText("Slug"), "the-he-thu-11");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText(
        "Đường dẫn này đã tồn tại, hệ thống gợi ý đường dẫn khác. Gợi ý: the-he-thu-11-2.",
      ),
    ).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("maps 400 details to their fields", async () => {
    const { onSubmit } = renderModal({
      onSubmit: vi.fn().mockRejectedValue(
        new ApiError(400, "VALIDATION_ERROR", "Dữ liệu không hợp lệ.", [
          {
            field: "yearTo",
            code: "YEAR_TO_BEFORE_YEAR_FROM",
            message: "Năm kết thúc phải lớn hơn hoặc bằng năm bắt đầu.",
          },
        ]),
      ),
    });
    const user = userEvent.setup();
    await fillValidCreate(user, "2024");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(
      await screen.findByText(
        "Năm kết thúc phải lớn hơn hoặc bằng năm bắt đầu.",
      ),
    ).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("shows 409 SLUG_AMBIGUOUS at the form level with no retry", async () => {
    const { onSubmit } = renderModal({
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            409,
            "SLUG_AMBIGUOUS",
            "Đường dẫn này trùng với nhiều dòng xe, vui lòng dùng mã định danh.",
          ),
        ),
    });
    const user = userEvent.setup();
    await fillValidCreate(user);
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Đường dẫn này trùng với nhiều dòng xe, vui lòng dùng mã định danh.",
    );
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
    await fillValidCreate(user);
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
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
    await fillValidCreate(user);
    await user.type(screen.getByLabelText("Slug"), "the-he-thu-11");
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    await waitFor(() =>
      expect(onAuthError).toHaveBeenCalledWith(401, {
        name: "Thế hệ thứ 11",
        slug: "the-he-thu-11",
        yearFrom: "2020",
        yearTo: "",
        isVisible: true,
      }),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("PATCH 403 reports auth error with the exact draft and does not retry", async () => {
    const { onSubmit, onAuthError } = renderModal({
      mode: "edit",
      initial: GEN_CURRENT,
      onSubmit: vi
        .fn()
        .mockRejectedValue(new ApiError(403, "FORBIDDEN", "Không có quyền.")),
    });
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText("Tên thế hệ"));
    await user.type(screen.getByLabelText("Tên thế hệ"), "Thế hệ mới");
    await user.type(screen.getByLabelText("Năm kết thúc"), "2024");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() =>
      expect(onAuthError).toHaveBeenCalledWith(403, {
        name: "Thế hệ mới",
        slug: "the-he-thu-11",
        yearFrom: "2020",
        yearTo: "2024",
        isVisible: true,
      }),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
