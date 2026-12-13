import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "../../lib/api-client";
import type { AdminApplicationSummary } from "../../lib/vehicles-api";
import {
  ApplicationFormModal,
  type ApplicationFormMode,
} from "./ApplicationFormModal";

// M04-04 Step 4 §3.5/§3.6 + §6.1 create (7) / edit (8) tests.
// Payload assertions are on the exact object handed to onSubmit
// (the API boundary payload is asserted in vehicles-api.spec.ts).

const MAKE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MODEL_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GEN_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const VAR_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function listBody<T>(data: T[]) {
  return {
    data,
    meta: {
      page: 1,
      limit: 100,
      total: data.length,
      totalPages: data.length ? 1 : 0,
    },
  };
}

function optionsGet(url: string): Promise<unknown> {
  if (url.includes("/admin/vehicles/makes"))
    return Promise.resolve(
      listBody([
        {
          id: MAKE_ID,
          name: "Toyota",
          slug: "toyota",
          logoUrl: null,
          isVisible: true,
        },
      ]),
    );
  if (url.includes("/admin/vehicles/models"))
    return Promise.resolve(
      listBody([
        {
          id: MODEL_ID,
          makeId: MAKE_ID,
          name: "Vios",
          slug: "vios",
          isVisible: true,
        },
      ]),
    );
  if (url.includes("/admin/vehicles/generations"))
    return Promise.resolve(
      listBody([
        {
          id: GEN_ID,
          modelId: MODEL_ID,
          name: "Thế hệ 2023",
          slug: "the-he-2023",
          yearFrom: 2023,
          yearTo: null,
          isVisible: true,
        },
      ]),
    );
  if (url.includes("/admin/vehicles/variants"))
    return Promise.resolve(
      listBody([
        {
          id: VAR_ID,
          generationId: GEN_ID,
          name: "1.5L CVT",
          slug: "15l-cvt",
          note: null,
          isVisible: true,
        },
      ]),
    );
  return Promise.resolve(listBody([]));
}

function mockClient(): ApiClient {
  return {
    request: vi.fn(),
    requestDetailed: vi.fn(),
    get: vi.fn(optionsGet),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  } as unknown as ApiClient;
}

const FITMENT: AdminApplicationSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  makeId: MAKE_ID,
  makeName: "Toyota",
  makeSlug: "toyota",
  modelId: MODEL_ID,
  modelName: "Vios",
  modelSlug: "vios",
  generationId: GEN_ID,
  generationName: "Thế hệ 2023",
  variantId: VAR_ID,
  variantName: "1.5L CVT",
  year: 2023,
  createdAt: "2026-12-12T01:00:00.000Z",
  updatedAt: "2026-12-12T02:00:00.000Z",
};

const GENERAL: AdminApplicationSummary = {
  ...FITMENT,
  generationId: null,
  generationName: null,
  variantId: null,
  variantName: null,
  year: null,
};

function renderForm(
  mode: ApplicationFormMode,
  overrides: Partial<Parameters<typeof ApplicationFormModal>[0]> = {},
) {
  const props = {
    open: true,
    mode,
    initial: mode === "edit" ? FITMENT : null,
    client: mockClient(),
    submitting: false,
    onClose: vi.fn(),
    onSubmit: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  render(<ApplicationFormModal {...props} />);
  return props;
}

async function chooseMakeModel(user: ReturnType<typeof userEvent.setup>) {
  const makeSelect = screen.getByLabelText("Hãng xe");
  await waitFor(() => expect(makeSelect).not.toBeDisabled());
  await user.selectOptions(makeSelect, MAKE_ID);
  await waitFor(() =>
    expect(screen.getByRole("option", { name: "Vios" })).toBeInTheDocument(),
  );
  await user.selectOptions(screen.getByLabelText("Dòng xe"), MODEL_ID);
}

describe("ApplicationFormModal create", () => {
  it("General: only Make+Model fields, payload has no Fitment fields (D-05)", async () => {
    const user = userEvent.setup();
    const props = renderForm("create-general");
    expect(screen.queryByLabelText("Thế hệ")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Năm")).not.toBeInTheDocument();
    await chooseMakeModel(user);
    await user.click(screen.getByRole("button", { name: "Thêm cấu hình" }));
    await waitFor(() => expect(props.onSubmit).toHaveBeenCalledTimes(1));
    const payload = (props.onSubmit as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as Record<string, unknown>;
    expect(payload).toEqual({ makeId: MAKE_ID, modelId: MODEL_ID });
    expect("generationId" in payload).toBe(false);
    expect("variantId" in payload).toBe(false);
    expect("year" in payload).toBe(false);
  });

  it("Fitment without generation/variant omits both fields", async () => {
    const user = userEvent.setup();
    const props = renderForm("create-fitment");
    await chooseMakeModel(user);
    await user.type(screen.getByLabelText("Năm"), "2023");
    await user.click(screen.getByRole("button", { name: "Thêm cấu hình" }));
    await waitFor(() => expect(props.onSubmit).toHaveBeenCalledTimes(1));
    const payload = (props.onSubmit as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as Record<string, unknown>;
    expect(payload).toEqual({
      makeId: MAKE_ID,
      modelId: MODEL_ID,
      year: 2023,
    });
  });

  it("Fitment with generation+variant and yearTo=null accepts a later year", async () => {
    const user = userEvent.setup();
    const props = renderForm("create-fitment");
    await chooseMakeModel(user);
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Thế hệ 2023 (2023–nay)" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText("Thế hệ"), GEN_ID);
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "1.5L CVT" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText("Phiên bản"), VAR_ID);
    await user.type(screen.getByLabelText("Năm"), "2030");
    // yearTo=null = no upper bound: no out-of-range warning.
    expect(screen.queryByText(/nằm ngoài khoảng/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Thêm cấu hình" }));
    await waitFor(() => expect(props.onSubmit).toHaveBeenCalledTimes(1));
    expect(props.onSubmit).toHaveBeenCalledWith({
      makeId: MAKE_ID,
      modelId: MODEL_ID,
      generationId: GEN_ID,
      variantId: VAR_ID,
      year: 2030,
    });
  });

  it("year outside generation range warns without changing year/generation; server 400 shows verbatim", async () => {
    const user = userEvent.setup();
    const props = renderForm("create-fitment", {
      onSubmit: vi.fn().mockRejectedValue(
        new ApiError(
          400,
          "VALIDATION_ERROR",
          "Năm không thuộc thế hệ đã chọn.",
          [
            {
              field: "year",
              code: "YEAR_OUT_OF_GENERATION_RANGE",
              message: "Năm 2020 nằm ngoài khoảng thế hệ 2023–nay.",
            },
          ],
        ),
      ),
    });
    await chooseMakeModel(user);
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Thế hệ 2023 (2023–nay)" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText("Thế hệ"), GEN_ID);
    await user.type(screen.getByLabelText("Năm"), "2020");
    expect(await screen.findByText(/nằm ngoài khoảng/)).toBeInTheDocument();
    // Warning never rewrites the user's year or generation.
    expect(screen.getByLabelText("Năm")).toHaveValue(2020);
    expect(screen.getByLabelText("Thế hệ")).toHaveValue(GEN_ID);
    await user.click(screen.getByRole("button", { name: "Thêm cấu hình" }));
    expect(
      await screen.findByText("Năm 2020 nằm ngoài khoảng thế hệ 2023–nay."),
    ).toBeInTheDocument();
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    // Data kept after the server rejection.
    expect(screen.getByLabelText("Năm")).toHaveValue(2020);
  });

  it("duplicate 409 is form-level verbatim and keeps entered data", async () => {
    const user = userEvent.setup();
    const props = renderForm("create-fitment", {
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            409,
            "APPLICATION_DUPLICATE",
            "Cấu hình xe này đã tồn tại.",
          ),
        ),
    });
    await chooseMakeModel(user);
    await user.type(screen.getByLabelText("Năm"), "2023");
    await user.click(screen.getByRole("button", { name: "Thêm cấu hình" }));
    expect(
      await screen.findByText("Cấu hình xe này đã tồn tại."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Năm")).toHaveValue(2023);
    expect(screen.getByLabelText("Hãng xe")).toHaveValue(MAKE_ID);
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("missing required fields block submit inline, no request", async () => {
    const user = userEvent.setup();
    const props = renderForm("create-fitment");
    await waitFor(() =>
      expect(screen.getByLabelText("Hãng xe")).not.toBeDisabled(),
    );
    await user.click(screen.getByRole("button", { name: "Thêm cấu hình" }));
    expect(await screen.findByText("Hãng xe là bắt buộc.")).toBeInTheDocument();
    expect(screen.getByText("Dòng xe là bắt buộc.")).toBeInTheDocument();
    expect(screen.getByText("Năm là bắt buộc.")).toBeInTheDocument();
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("400 details without a known field fall back to form-level server message", async () => {
    const user = userEvent.setup();
    renderForm("create-fitment", {
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            400,
            "VALIDATION_ERROR",
            "Quan hệ dữ liệu không hợp lệ.",
            [{ field: "unknownField", code: "X", message: "Chi tiết lạ." }],
          ),
        ),
    });
    await chooseMakeModel(user);
    await user.type(screen.getByLabelText("Năm"), "2023");
    await user.click(screen.getByRole("button", { name: "Thêm cấu hình" }));
    expect(
      await screen.findByText("Quan hệ dữ liệu không hợp lệ."),
    ).toBeInTheDocument();
  });

  it("429 retryAfter locks resubmit with countdown (seconds), no auto-retry", async () => {
    const user = userEvent.setup();
    const props = renderForm("create-fitment", {
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            429,
            "RATE_LIMITED",
            "Quá nhiều yêu cầu.",
            undefined,
            30,
          ),
        ),
    });
    await chooseMakeModel(user);
    await user.type(screen.getByLabelText("Năm"), "2023");
    await user.click(screen.getByRole("button", { name: "Thêm cấu hình" }));
    expect(await screen.findByText("Quá nhiều yêu cầu.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Thêm cấu hình sau 30 giây/ }),
    ).toBeDisabled();
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it("503 DATABASE_DEADLOCK shows server message, never as duplicate", async () => {
    const user = userEvent.setup();
    renderForm("create-fitment", {
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            503,
            "DATABASE_DEADLOCK",
            "Hệ thống đang bận, vui lòng thử lại.",
          ),
        ),
    });
    await chooseMakeModel(user);
    await user.type(screen.getByLabelText("Năm"), "2023");
    await user.click(screen.getByRole("button", { name: "Thêm cấu hình" }));
    expect(
      await screen.findByText("Hệ thống đang bận, vui lòng thử lại."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/đã tồn tại/)).not.toBeInTheDocument();
  });
});

describe("ApplicationFormModal edit (D-07)", () => {
  it("General edit shows no Fitment fields and sends make/model diff only", async () => {
    const user = userEvent.setup();
    const props = renderForm("edit", { initial: GENERAL });
    expect(screen.getByText("Sửa cấu hình chung")).toBeInTheDocument();
    expect(screen.queryByLabelText("Năm")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Thế hệ")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Phiên bản")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText("Hãng xe")).not.toBeDisabled(),
    );
    // No change -> no request, never {}.
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(
      await screen.findByText("Không có thay đổi nào."),
    ).toBeInTheDocument();
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("Fitment edit cannot clear the year", async () => {
    const user = userEvent.setup();
    const props = renderForm("edit");
    const yearInput = screen.getByLabelText("Năm");
    expect(yearInput).toHaveValue(2023);
    await user.clear(yearInput);
    await waitFor(() =>
      expect(screen.getByLabelText("Hãng xe")).not.toBeDisabled(),
    );
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(await screen.findByText("Năm là bắt buộc.")).toBeInTheDocument();
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("clearing Generation clears Variant and sends both nulls", async () => {
    const user = userEvent.setup();
    const props = renderForm("edit");
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Thế hệ 2023 (2023–nay)" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText("Thế hệ"), "");
    expect(screen.getByLabelText("Phiên bản")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(props.onSubmit).toHaveBeenCalledTimes(1));
    expect(props.onSubmit).toHaveBeenCalledWith({
      generationId: null,
      variantId: null,
    });
  });

  it("clearing Variant only sends variantId: null", async () => {
    const user = userEvent.setup();
    const props = renderForm("edit");
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "1.5L CVT" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(screen.getByLabelText("Phiên bản"), "");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(props.onSubmit).toHaveBeenCalledTimes(1));
    expect(props.onSubmit).toHaveBeenCalledWith({ variantId: null });
  });

  it("changing Make without a new Model is blocked inline", async () => {
    const user = userEvent.setup();
    const props = renderForm("edit");
    await waitFor(() =>
      expect(screen.getByLabelText("Hãng xe")).not.toBeDisabled(),
    );
    // Re-selecting the same make resets descendants (cascade rule),
    // leaving no model — submit must be blocked, old model not kept.
    await user.selectOptions(screen.getByLabelText("Hãng xe"), MAKE_ID);
    expect(screen.getByLabelText("Dòng xe")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(await screen.findByText("Dòng xe là bắt buộc.")).toBeInTheDocument();
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("PATCH contains only changed fields (year change)", async () => {
    const user = userEvent.setup();
    const props = renderForm("edit");
    const yearInput = screen.getByLabelText("Năm");
    await user.clear(yearInput);
    await user.type(yearInput, "2024");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Lưu thay đổi" }),
      ).not.toBeDisabled(),
    );
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(props.onSubmit).toHaveBeenCalledTimes(1));
    expect(props.onSubmit).toHaveBeenCalledWith({ year: 2024 });
  });

  it("no change sends no request (never {})", async () => {
    const user = userEvent.setup();
    const props = renderForm("edit");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Lưu thay đổi" }),
      ).not.toBeDisabled(),
    );
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(
      await screen.findByText("Không có thay đổi nào."),
    ).toBeInTheDocument();
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it("APPLICATION_PARENT_CHANGED: server message + reload action, no auto-retry, draft kept", async () => {
    const user = userEvent.setup();
    const onReloadLatest = vi.fn();
    const props = renderForm("edit", {
      onReloadLatest,
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            409,
            "APPLICATION_PARENT_CHANGED",
            "Dữ liệu cấu hình xe vừa thay đổi.",
          ),
        ),
    });
    const yearInput = screen.getByLabelText("Năm");
    await user.clear(yearInput);
    await user.type(yearInput, "2024");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Lưu thay đổi" }),
      ).not.toBeDisabled(),
    );
    await user.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(
      await screen.findByText("Dữ liệu cấu hình xe vừa thay đổi."),
    ).toBeInTheDocument();
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    // Draft not silently overwritten before the user chooses reload.
    expect(screen.getByLabelText("Năm")).toHaveValue(2024);
    await user.click(
      screen.getByRole("button", { name: "Tải lại dữ liệu mới nhất" }),
    );
    expect(onReloadLatest).toHaveBeenCalledTimes(1);
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
  });

  it("401 hands the exact draft to the page (no credentials in draft)", async () => {
    const user = userEvent.setup();
    const onAuthError = vi.fn();
    renderForm("create-fitment", {
      onAuthError,
      onSubmit: vi
        .fn()
        .mockRejectedValue(
          new ApiError(401, "UNAUTHENTICATED", "Phiên đăng nhập đã hết hạn."),
        ),
    });
    await chooseMakeModel(user);
    await user.type(screen.getByLabelText("Năm"), "2023");
    await user.click(screen.getByRole("button", { name: "Thêm cấu hình" }));
    await waitFor(() => expect(onAuthError).toHaveBeenCalledTimes(1));
    const [status, draft] = onAuthError.mock.calls[0];
    expect(status).toBe(401);
    expect(draft).toEqual({
      cascade: {
        makeId: MAKE_ID,
        modelId: MODEL_ID,
        generationId: "",
        variantId: "",
      },
      year: "2023",
    });
    expect(JSON.stringify(draft)).not.toMatch(/token|password|authorization/i);
  });

  it("restored draft prefills exactly once and never auto-submits", async () => {
    const props = renderForm("create-fitment", {
      draftValues: {
        cascade: {
          makeId: MAKE_ID,
          modelId: MODEL_ID,
          generationId: "",
          variantId: "",
        },
        year: "2025",
      },
    });
    expect(screen.getByLabelText("Năm")).toHaveValue(2025);
    expect(screen.getByLabelText("Hãng xe")).toHaveValue(MAKE_ID);
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Vios" })).toBeInTheDocument(),
    );
    expect(props.onSubmit).not.toHaveBeenCalled();
  });
});
