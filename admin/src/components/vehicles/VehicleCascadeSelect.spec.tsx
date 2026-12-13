import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../../lib/api-client";
import {
  EMPTY_CASCADE,
  VehicleCascadeSelect,
  type CascadeValue,
} from "./VehicleCascadeSelect";

// M04-04 Step 4 §3.3 — cascade reset descendants, anti-stale race
// (Make A -> Make B, B finishes first, A finishes late: final options
// only B's), optional != loading/failed, edit prefill with a hidden
// parent absent from loaded options, generation year-range label.

const MAKE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MAKE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MODEL_A = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const MODEL_B = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const GEN_1 = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const VAR_1 = "ffffffff-ffff-4fff-8fff-ffffffffffff";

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

const MAKES = [
  {
    id: MAKE_A,
    name: "Toyota",
    slug: "toyota",
    logoUrl: null,
    isVisible: true,
  },
  { id: MAKE_B, name: "Honda", slug: "honda", logoUrl: null, isVisible: true },
];
const MODELS_A = [
  { id: MODEL_A, makeId: MAKE_A, name: "Vios", slug: "vios", isVisible: true },
];
const MODELS_B = [
  { id: MODEL_B, makeId: MAKE_B, name: "City", slug: "city", isVisible: true },
];
const GENERATIONS = [
  {
    id: GEN_1,
    modelId: MODEL_A,
    name: "Thế hệ 2023",
    slug: "the-he-2023",
    yearFrom: 2023,
    yearTo: null,
    isVisible: true,
  },
];
const VARIANTS = [
  {
    id: VAR_1,
    generationId: GEN_1,
    name: "1.5L CVT",
    slug: "15l-cvt",
    note: null,
    isVisible: true,
  },
];

function mockClient(get: (url: string) => Promise<unknown>): ApiClient {
  return {
    request: vi.fn(),
    requestDetailed: vi.fn(),
    get: vi.fn(get),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  } as unknown as ApiClient;
}

function defaultGet(url: string): Promise<unknown> {
  if (url.includes("/admin/vehicles/makes"))
    return Promise.resolve(listBody(MAKES));
  if (url.includes(`/admin/vehicles/models?makeId=${MAKE_A}`))
    return Promise.resolve(listBody(MODELS_A));
  if (url.includes(`/admin/vehicles/models?makeId=${MAKE_B}`))
    return Promise.resolve(listBody(MODELS_B));
  if (url.includes("/admin/vehicles/generations"))
    return Promise.resolve(listBody(GENERATIONS));
  if (url.includes("/admin/vehicles/variants"))
    return Promise.resolve(listBody(VARIANTS));
  return Promise.resolve(listBody([]));
}

function Harness({
  client,
  initial = EMPTY_CASCADE,
  levels = 4,
  initialLabels,
  onBusyChange,
}: {
  client: ApiClient;
  initial?: CascadeValue;
  levels?: 2 | 4;
  initialLabels?: { makeName?: string; modelName?: string };
  onBusyChange?: (busy: boolean) => void;
}) {
  const [value, setValue] = useState<CascadeValue>(initial);
  return (
    <VehicleCascadeSelect
      client={client}
      value={value}
      onChange={setValue}
      levels={levels}
      idPrefix="test-cascade"
      initialLabels={initialLabels}
      onBusyChange={onBusyChange}
    />
  );
}

describe("VehicleCascadeSelect", () => {
  it("changing a parent resets every descendant", async () => {
    const user = userEvent.setup();
    render(<Harness client={mockClient(defaultGet)} />);
    const makeSelect = await screen.findByLabelText("Hãng xe");
    await waitFor(() => expect(makeSelect).not.toBeDisabled());
    await user.selectOptions(makeSelect, MAKE_A);
    const modelSelect = screen.getByLabelText("Dòng xe");
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Vios" })).toBeInTheDocument(),
    );
    await user.selectOptions(modelSelect, MODEL_A);
    const generationSelect = screen.getByLabelText("Thế hệ");
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Thế hệ 2023 (2023–nay)" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(generationSelect, GEN_1);
    const variantSelect = screen.getByLabelText("Phiên bản");
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "1.5L CVT" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(variantSelect, VAR_1);
    expect(variantSelect).toHaveValue(VAR_1);

    // Change Make: Model/Generation/Variant all reset.
    await user.selectOptions(makeSelect, MAKE_B);
    expect(modelSelect).toHaveValue("");
    expect(generationSelect).toHaveValue("");
    expect(variantSelect).toHaveValue("");
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "City" })).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("option", { name: "Vios" }),
    ).not.toBeInTheDocument();
  });

  it("variant stays disabled until a generation is chosen", async () => {
    render(<Harness client={mockClient(defaultGet)} />);
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Toyota" }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Phiên bản")).toBeDisabled();
    expect(
      screen.getByText("Chọn thế hệ trước để chọn phiên bản."),
    ).toBeInTheDocument();
  });

  it("race: Make A starts, Make B wins, A finishes late — options stay B's", async () => {
    const user = userEvent.setup();
    let resolveModelsA: ((value: unknown) => void) | undefined;
    const get = (url: string): Promise<unknown> => {
      if (url.includes(`/admin/vehicles/models?makeId=${MAKE_A}`)) {
        return new Promise((resolve) => {
          resolveModelsA = resolve;
        });
      }
      return defaultGet(url);
    };
    render(<Harness client={mockClient(get)} />);
    const makeSelect = await screen.findByLabelText("Hãng xe");
    await waitFor(() => expect(makeSelect).not.toBeDisabled());

    // Choose Make A: its models request starts and stays pending.
    await user.selectOptions(makeSelect, MAKE_A);
    // Switch to Make B before A answers; B answers immediately.
    await user.selectOptions(makeSelect, MAKE_B);
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "City" })).toBeInTheDocument(),
    );
    // A answers late — must not overwrite B's options.
    if (!resolveModelsA) throw new Error("models A request never started");
    resolveModelsA(listBody(MODELS_A));
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "City" })).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("option", { name: "Vios" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Dòng xe")).toHaveValue("");
  });

  it("options load failure shows message + retry and reports busy (not 'empty')", async () => {
    const onBusyChange = vi.fn();
    let failMakes = true;
    const get = (url: string): Promise<unknown> => {
      if (failMakes && url.includes("/admin/vehicles/makes")) {
        return Promise.reject(new Error("Không tải được hãng xe."));
      }
      return defaultGet(url);
    };
    const user = userEvent.setup();
    render(<Harness client={mockClient(get)} onBusyChange={onBusyChange} />);
    expect(
      await screen.findByText("Không tải được hãng xe."),
    ).toBeInTheDocument();
    expect(onBusyChange).toHaveBeenCalledWith(true);
    failMakes = false;
    await user.click(
      screen.getByRole("button", { name: "Thử lại tải danh sách make" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Toyota" }),
      ).toBeInTheDocument(),
    );
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it("edit prefill: hidden parent absent from options keeps id + name", async () => {
    const HIDDEN_MAKE = "12345678-1234-4123-8123-123456789abc";
    const HIDDEN_MODEL = "12345678-1234-4123-8123-123456789abd";
    render(
      <Harness
        client={mockClient(defaultGet)}
        initial={{
          makeId: HIDDEN_MAKE,
          modelId: HIDDEN_MODEL,
          generationId: "",
          variantId: "",
        }}
        initialLabels={{ makeName: "Hãng ẩn", modelName: "Dòng ẩn" }}
      />,
    );
    // Current values render immediately, before options arrive.
    expect(screen.getByLabelText("Hãng xe")).toHaveValue(HIDDEN_MAKE);
    expect(screen.getByRole("option", { name: "Hãng ẩn" })).toBeInTheDocument();
    expect(screen.getByLabelText("Dòng xe")).toHaveValue(HIDDEN_MODEL);
    // Loaded options do not reset the current selection.
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Toyota" }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Hãng xe")).toHaveValue(HIDDEN_MAKE);
    expect(screen.getByLabelText("Dòng xe")).toHaveValue(HIDDEN_MODEL);
    expect(screen.getByRole("option", { name: "Dòng ẩn" })).toBeInTheDocument();
  });

  it("levels=2 renders only Make + Model (General form)", async () => {
    render(<Harness client={mockClient(defaultGet)} levels={2} />);
    await waitFor(() =>
      expect(
        screen.getByRole("option", { name: "Toyota" }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Hãng xe")).toBeInTheDocument();
    expect(screen.getByLabelText("Dòng xe")).toBeInTheDocument();
    expect(screen.queryByLabelText("Thế hệ")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Phiên bản")).not.toBeInTheDocument();
  });
});
