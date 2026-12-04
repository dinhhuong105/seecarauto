/**
 * Spec for VehicleNotice (M03-09 Step 3, plan §6.1).
 * RQ-68 text, dismiss via sessionStorage, storage-throws safe.
 *
 * Real API: props are { notice: string } (required). When the notice
 * is the exact RQ-68 value, the banner shows the fixed RQ-68 text;
 * any other value is rendered as-is.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import VehicleNotice from "./VehicleNotice";

const KEY = "seecar.vehicleNotice.dismissed";
const RQ68_VALUE = "VEHICLE_FILTER_DISABLED_PENDING_FR039";
const RQ68_TEXT =
  "Bộ lọc theo xe chưa được bật — kết quả hiện chưa lọc theo xe đã chọn.";

beforeEach(() => {
  window.sessionStorage.clear();
});

describe("VehicleNotice", () => {
  it("renders the exact RQ-68 text for the exact RQ-68 value", () => {
    render(<VehicleNotice notice={RQ68_VALUE} />);
    expect(screen.getByText(RQ68_TEXT)).toBeInTheDocument();
  });

  it("renders any other notice value as-is", () => {
    render(<VehicleNotice notice="Thông báo khác." />);
    expect(screen.getByText("Thông báo khác.")).toBeInTheDocument();
  });

  it("close hides the banner and writes the sessionStorage flag", () => {
    render(<VehicleNotice notice={RQ68_VALUE} />);
    fireEvent.click(screen.getByLabelText("Đóng thông báo"));
    expect(screen.queryByText(RQ68_TEXT)).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem(KEY)).toBe("1");
  });

  it("a dismissed flag (from a previous render) hides the banner", () => {
    window.sessionStorage.setItem(KEY, "1");
    render(<VehicleNotice notice={RQ68_VALUE} />);
    expect(screen.queryByText(RQ68_TEXT)).not.toBeInTheDocument();
  });

  it("sessionStorage throwing does not crash the banner", () => {
    const getItemSpy = vi
      .spyOn(window.sessionStorage, "getItem")
      .mockImplementation(() => {
        throw new Error("storage blocked");
      });
    const setItemSpy = vi
      .spyOn(window.sessionStorage, "setItem")
      .mockImplementation(() => {
        throw new Error("storage blocked");
      });
    render(<VehicleNotice notice={RQ68_VALUE} />);
    expect(screen.getByText(RQ68_TEXT)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Đóng thông báo"));
    expect(screen.queryByText(RQ68_TEXT)).not.toBeInTheDocument();
    getItemSpy.mockRestore();
    setItemSpy.mockRestore();
  });

  it("server render (no window) does not throw and shows the banner", () => {
    const html = renderToString(<VehicleNotice notice={RQ68_VALUE} />);
    expect(html).toContain("Bộ lọc theo xe chưa được bật");
  });
});
