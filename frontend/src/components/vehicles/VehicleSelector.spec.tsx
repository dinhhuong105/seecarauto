/**
 * Spec for VehicleSelector (M04-07 Step 4, plan S4-C02/C04/C05/C08):
 * cascade + parent-reset, race guard (late stale response),
 * multiple configurations per year (never auto-picked), General
 * option only when a year=null application exists, per-level
 * loading/error+retry/empty, completion = setSelection + push.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  VehicleApplication,
  VehicleMake,
  VehicleModel,
} from "../../lib/vehicles-api";

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock("../../lib/vehicles-api", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../lib/vehicles-api")>();
  return {
    ...actual,
    listVehicleMakes: vi.fn(),
    listVehicleModels: vi.fn(),
    listVehicleApplications: vi.fn(),
  };
});

import {
  listVehicleApplications,
  listVehicleMakes,
  listVehicleModels,
} from "../../lib/vehicles-api";
import VehicleSelector from "./VehicleSelector";
import {
  VehicleSelectionProvider,
  VEHICLE_SELECTION_STORAGE_KEY,
} from "./VehicleSelectionProvider";

const makesMock = vi.mocked(listVehicleMakes);
const modelsMock = vi.mocked(listVehicleModels);
const applicationsMock = vi.mocked(listVehicleApplications);

const MAKES: VehicleMake[] = [
  { id: "make-toyota", name: "Toyota", slug: "toyota", logoUrl: null },
  { id: "make-hyundai", name: "Hyundai", slug: "hyundai", logoUrl: null },
];

const MODELS: Record<string, VehicleModel[]> = {
  toyota: [
    { id: "model-vios", makeId: "make-toyota", name: "Vios", slug: "vios" },
    { id: "model-camry", makeId: "make-toyota", name: "Camry", slug: "camry" },
  ],
  hyundai: [
    { id: "model-accent", makeId: "make-hyundai", name: "Accent", slug: "accent" },
  ],
};

function app(overrides: Partial<VehicleApplication>): VehicleApplication {
  return {
    id: "app-1",
    makeId: "make-toyota",
    makeName: "Toyota",
    makeSlug: "toyota",
    modelId: "model-vios",
    modelName: "Vios",
    modelSlug: "vios",
    generationId: null,
    generationName: null,
    variantId: null,
    variantName: null,
    year: 2020,
    ...overrides,
  };
}

const VIOS_APPS: VehicleApplication[] = [
  app({ id: "app-vios-2020", year: 2020 }),
  app({
    id: "app-vios-2021-a",
    year: 2021,
    generationId: "gen-3",
    generationName: "Gen 3",
    variantId: "var-g",
    variantName: "1.5G",
  }),
  app({
    id: "app-vios-2021-b",
    year: 2021,
    generationId: "gen-4",
    generationName: "Gen 4",
    variantId: "var-e",
    variantName: "1.5E",
  }),
  app({ id: "app-vios-general", year: null }),
];

function renderSelector(props?: React.ComponentProps<typeof VehicleSelector>) {
  return render(
    <VehicleSelectionProvider>
      <VehicleSelector {...props} />
    </VehicleSelectionProvider>,
  );
}

async function chooseMakeAndModel(
  user: ReturnType<typeof userEvent.setup>,
) {
  await screen.findByRole("option", { name: "Toyota" });
  await user.selectOptions(screen.getByLabelText("Hãng xe"), "toyota");
  await screen.findByRole("option", { name: "Vios" });
  await user.selectOptions(screen.getByLabelText("Dòng xe"), "model-vios");
  await screen.findByRole("option", { name: "2020" });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  makesMock.mockResolvedValue(MAKES);
  modelsMock.mockImplementation(async (slug: string) => MODELS[slug] ?? []);
  applicationsMock.mockResolvedValue(VIOS_APPS);
});

describe("VehicleSelector cascade", () => {
  it("completes a single-application year: setSelection + router.push", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderSelector({ onSelect });

    expect(screen.getByLabelText("Năm xe")).toBeInTheDocument();
    expect(
      screen.getByText(/năm đời xe hoặc năm lưu hành tại Việt Nam/),
    ).toBeInTheDocument();

    await chooseMakeAndModel(user);
    await user.selectOptions(screen.getByLabelText("Năm xe"), "2020");

    expect(pushMock).toHaveBeenCalledWith(
      "/vehicles/toyota/vios?year=2020&applicationId=app-vios-2020",
    );
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        applicationId: "app-vios-2020",
        year: 2020,
        label: "Toyota Vios 2020",
      }),
    );
    expect(
      JSON.parse(
        window.sessionStorage.getItem(VEHICLE_SELECTION_STORAGE_KEY) ?? "null",
      ),
    ).toMatchObject({ applicationId: "app-vios-2020", year: 2020 });
  });

  it("changing the make resets model and year", async () => {
    const user = userEvent.setup();
    renderSelector();
    await chooseMakeAndModel(user);

    await user.selectOptions(screen.getByLabelText("Hãng xe"), "hyundai");
    await screen.findByRole("option", { name: "Accent" });

    expect(screen.getByLabelText("Dòng xe")).toHaveValue("");
    expect(screen.getByLabelText("Năm xe")).toHaveValue("");
    expect(screen.getByLabelText("Năm xe")).toBeDisabled();
    expect(screen.queryByRole("option", { name: "2020" })).toBeNull();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("applies initial make/model slugs once loaded", async () => {
    renderSelector({ initialMakeSlug: "toyota", initialModelSlug: "vios" });
    await screen.findByRole("option", { name: "2020" });
    expect(screen.getByLabelText("Hãng xe")).toHaveValue("toyota");
    expect(screen.getByLabelText("Dòng xe")).toHaveValue("model-vios");
  });

  it("race guard: a late response for the old make never overwrites the new one", async () => {
    const user = userEvent.setup();
    let resolveToyota: ((models: VehicleModel[]) => void) | undefined;
    modelsMock.mockImplementation((slug: string) => {
      if (slug === "toyota") {
        return new Promise<VehicleModel[]>((resolve) => {
          resolveToyota = resolve;
        });
      }
      return Promise.resolve(MODELS[slug] ?? []);
    });
    renderSelector();
    await screen.findByRole("option", { name: "Toyota" });

    await user.selectOptions(screen.getByLabelText("Hãng xe"), "toyota");
    await user.selectOptions(screen.getByLabelText("Hãng xe"), "hyundai");
    await screen.findByRole("option", { name: "Accent" });

    // The superseded Toyota response arrives late.
    await act(async () => {
      resolveToyota?.(MODELS.toyota);
    });

    expect(screen.getByRole("option", { name: "Accent" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Vios" })).toBeNull();
    expect(screen.getByLabelText("Hãng xe")).toHaveValue("hyundai");
  });
});

describe("VehicleSelector configurations", () => {
  it("multiple configurations in one year: shows the picker, never auto-picks", async () => {
    const user = userEvent.setup();
    renderSelector();
    await chooseMakeAndModel(user);

    await user.selectOptions(screen.getByLabelText("Năm xe"), "2021");

    const configuration = await screen.findByLabelText("Cấu hình xe");
    expect(
      screen.getByRole("option", { name: "Gen 3 · 1.5G" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "Gen 4 · 1.5E" }),
    ).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
    expect(
      window.sessionStorage.getItem(VEHICLE_SELECTION_STORAGE_KEY),
    ).toBeNull();

    await user.selectOptions(configuration, "app-vios-2021-b");
    expect(pushMock).toHaveBeenCalledWith(
      "/vehicles/toyota/vios?year=2021&applicationId=app-vios-2021-b",
    );
  });

  it("General option exists only with a year=null application; choosing it pushes without year", async () => {
    const user = userEvent.setup();
    renderSelector();
    await chooseMakeAndModel(user);

    expect(
      screen.getByRole("option", { name: "Mọi năm (cấu hình chung)" }),
    ).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Năm xe"), "general");

    expect(pushMock).toHaveBeenCalledWith(
      "/vehicles/toyota/vios?applicationId=app-vios-general",
    );
    expect(
      JSON.parse(
        window.sessionStorage.getItem(VEHICLE_SELECTION_STORAGE_KEY) ?? "null",
      ),
    ).toMatchObject({ applicationId: "app-vios-general", year: null });
  });

  it("no General option when there is no year=null application", async () => {
    const user = userEvent.setup();
    applicationsMock.mockResolvedValue(
      VIOS_APPS.filter((item) => item.year !== null),
    );
    renderSelector();
    await chooseMakeAndModel(user);
    expect(
      screen.queryByRole("option", { name: "Mọi năm (cấu hình chung)" }),
    ).toBeNull();
  });
});

describe("VehicleSelector loading / error / empty per level", () => {
  it("makes error → manual retry recovers", async () => {
    const user = userEvent.setup();
    makesMock.mockRejectedValueOnce(new Error("boom"));
    renderSelector();

    await screen.findByText(/Không tải được danh sách hãng xe/);
    await user.click(
      screen.getByRole("button", { name: "Thử lại tải hãng xe" }),
    );
    expect(
      await screen.findByRole("option", { name: "Toyota" }),
    ).toBeInTheDocument();
  });

  it("models error → manual retry recovers", async () => {
    const user = userEvent.setup();
    modelsMock.mockRejectedValueOnce(new Error("boom"));
    renderSelector();
    await screen.findByRole("option", { name: "Toyota" });
    await user.selectOptions(screen.getByLabelText("Hãng xe"), "toyota");

    await screen.findByText(/Không tải được danh sách dòng xe/);
    await user.click(
      screen.getByRole("button", { name: "Thử lại tải dòng xe" }),
    );
    expect(
      await screen.findByRole("option", { name: "Vios" }),
    ).toBeInTheDocument();
  });

  it("applications error → manual retry recovers", async () => {
    const user = userEvent.setup();
    applicationsMock.mockRejectedValueOnce(new Error("boom"));
    renderSelector();
    await screen.findByRole("option", { name: "Toyota" });
    await user.selectOptions(screen.getByLabelText("Hãng xe"), "toyota");
    await screen.findByRole("option", { name: "Vios" });
    await user.selectOptions(screen.getByLabelText("Dòng xe"), "model-vios");

    await screen.findByText(/Không tải được dữ liệu năm xe/);
    await user.click(screen.getByRole("button", { name: "Thử lại tải năm xe" }));
    expect(
      await screen.findByRole("option", { name: "2020" }),
    ).toBeInTheDocument();
  });

  it("empty makes and empty applications show contact guidance, no push", async () => {
    const user = userEvent.setup();
    makesMock.mockResolvedValue([]);
    const { unmount } = renderSelector();
    expect(await screen.findByText(/Chưa có hãng xe nào/)).toBeInTheDocument();
    unmount();

    makesMock.mockResolvedValue(MAKES);
    applicationsMock.mockResolvedValue([]);
    renderSelector();
    await screen.findByRole("option", { name: "Toyota" });
    await user.selectOptions(screen.getByLabelText("Hãng xe"), "toyota");
    await screen.findByRole("option", { name: "Vios" });
    await user.selectOptions(screen.getByLabelText("Dòng xe"), "model-vios");

    expect(
      await screen.findByText(/chưa có dữ liệu năm xe/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Zalo 0886706338/ })).toHaveAttribute(
      "href",
      "https://zalo.me/0886706338",
    );
    await waitFor(() => expect(pushMock).not.toHaveBeenCalled());
  });
});
