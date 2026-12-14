/**
 * Spec for VehicleHeaderChip (M04-07 Step 4, plan S4-C03):
 * unselected → "Chọn xe" link; selected → label link to the
 * vehicle page + Đổi / Xóa (clear returns to unselected).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    // eslint-disable-next-line jsx-a11y/anchor-has-content
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import VehicleHeaderChip from "./VehicleHeaderChip";
import {
  VehicleSelectionProvider,
  VEHICLE_SELECTION_STORAGE_KEY,
  type VehicleSelection,
} from "./VehicleSelectionProvider";

const SELECTION: VehicleSelection = {
  makeSlug: "toyota",
  modelSlug: "vios",
  applicationId: "app-vios-2020",
  year: 2020,
  label: "Toyota Vios 2020",
};

function renderChip() {
  return render(
    <VehicleSelectionProvider>
      <VehicleHeaderChip />
    </VehicleSelectionProvider>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
});

describe("VehicleHeaderChip", () => {
  it("shows a Chọn xe link to /vehicles when nothing is selected", () => {
    renderChip();
    expect(screen.getByRole("link", { name: "Chọn xe" })).toHaveAttribute(
      "href",
      "/vehicles",
    );
  });

  it("shows the selected vehicle with Đổi/Xóa; Xóa clears immediately", async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(
      VEHICLE_SELECTION_STORAGE_KEY,
      JSON.stringify(SELECTION),
    );
    renderChip();

    const vehicleLink = await screen.findByRole("link", {
      name: "Xe đã chọn: Toyota Vios 2020",
    });
    expect(vehicleLink).toHaveAttribute(
      "href",
      "/vehicles/toyota/vios?year=2020&applicationId=app-vios-2020",
    );
    expect(screen.getByRole("link", { name: "Đổi" })).toHaveAttribute(
      "href",
      "/vehicles",
    );

    await user.click(screen.getByRole("button", { name: "Xóa xe đã chọn" }));
    expect(screen.getByRole("link", { name: "Chọn xe" })).toBeInTheDocument();
    expect(
      window.sessionStorage.getItem(VEHICLE_SELECTION_STORAGE_KEY),
    ).toBeNull();
  });

  it("General selection links without a year param", async () => {
    window.sessionStorage.setItem(
      VEHICLE_SELECTION_STORAGE_KEY,
      JSON.stringify({
        ...SELECTION,
        applicationId: "app-vios-general",
        year: null,
        label: "Toyota Vios mọi năm",
      }),
    );
    renderChip();
    expect(
      await screen.findByRole("link", {
        name: "Xe đã chọn: Toyota Vios mọi năm",
      }),
    ).toHaveAttribute(
      "href",
      "/vehicles/toyota/vios?applicationId=app-vios-general",
    );
  });
});
