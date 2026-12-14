/**
 * Spec for VehicleSelectionProvider (M04-07 Step 4, plan S4-C03):
 * session restore after mount, set/clear persistence, corrupt
 * values dropped, storage-throws safety.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  VehicleSelectionProvider,
  useVehicleSelection,
  VEHICLE_SELECTION_STORAGE_KEY,
  type VehicleSelection,
} from "./VehicleSelectionProvider";

const SELECTION: VehicleSelection = {
  makeSlug: "toyota",
  modelSlug: "vios",
  applicationId: "app-1",
  year: 2020,
  label: "Toyota Vios 2020",
};

function Probe() {
  const { selection, setSelection, clearSelection } = useVehicleSelection();
  return (
    <div>
      <p>{selection === null ? "chưa chọn" : selection.label}</p>
      <button type="button" onClick={() => setSelection(SELECTION)}>
        set
      </button>
      <button type="button" onClick={clearSelection}>
        clear
      </button>
    </div>
  );
}

function renderProbe() {
  return render(
    <VehicleSelectionProvider>
      <Probe />
    </VehicleSelectionProvider>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe("VehicleSelectionProvider", () => {
  it("starts unselected and restores the session selection after mount", async () => {
    window.sessionStorage.setItem(
      VEHICLE_SELECTION_STORAGE_KEY,
      JSON.stringify(SELECTION),
    );
    renderProbe();
    expect(await screen.findByText("Toyota Vios 2020")).toBeInTheDocument();
  });

  it("setSelection persists to sessionStorage; clearSelection removes it", async () => {
    const user = userEvent.setup();
    renderProbe();
    expect(screen.getByText("chưa chọn")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "set" }));
    expect(screen.getByText("Toyota Vios 2020")).toBeInTheDocument();
    expect(
      JSON.parse(
        window.sessionStorage.getItem(VEHICLE_SELECTION_STORAGE_KEY) ?? "null",
      ),
    ).toEqual(SELECTION);

    await user.click(screen.getByRole("button", { name: "clear" }));
    expect(screen.getByText("chưa chọn")).toBeInTheDocument();
    expect(
      window.sessionStorage.getItem(VEHICLE_SELECTION_STORAGE_KEY),
    ).toBeNull();
  });

  it("drops a corrupt stored value instead of crashing", async () => {
    window.sessionStorage.setItem(VEHICLE_SELECTION_STORAGE_KEY, "{not json");
    renderProbe();
    expect(await screen.findByText("chưa chọn")).toBeInTheDocument();
    expect(
      window.sessionStorage.getItem(VEHICLE_SELECTION_STORAGE_KEY),
    ).toBeNull();
  });

  it("drops a stored value with the wrong shape", async () => {
    window.sessionStorage.setItem(
      VEHICLE_SELECTION_STORAGE_KEY,
      JSON.stringify({ makeSlug: "toyota" }),
    );
    renderProbe();
    expect(await screen.findByText("chưa chọn")).toBeInTheDocument();
    expect(
      window.sessionStorage.getItem(VEHICLE_SELECTION_STORAGE_KEY),
    ).toBeNull();
  });

  it("is storage-throws safe on restore, set and clear", async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("denied");
    });

    renderProbe();
    expect(screen.getByText("chưa chọn")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "set" }));
    expect(screen.getByText("Toyota Vios 2020")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "clear" }));
    expect(screen.getByText("chưa chọn")).toBeInTheDocument();
  });
});
