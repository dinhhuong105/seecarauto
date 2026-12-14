/**
 * Tests for SiteHeader (M03-09 Step 2, plan §4).
 *
 * `next/link` is mocked (admin pattern) and `next/navigation` is mocked
 * for the embedded SearchBox. No real API call. Responsive behaviour is
 * asserted at class level in jsdom; the real check is the CDP spot-check
 * (desktop 1280px + mobile 390px).
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import SiteHeader from "./SiteHeader";
import VehicleSelectionProvider from "../vehicles/VehicleSelectionProvider";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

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

describe("SiteHeader", () => {
  it("render logo (link → /), SearchBox, SĐT/Zalo 0886706338", () => {
    render(<VehicleSelectionProvider><SiteHeader /></VehicleSelectionProvider>);
    const logo = screen.getByRole("link", { name: /SeeCar Auto/ });
    expect(logo).toHaveAttribute("href", "/");
    expect(
      screen.getByRole("combobox", { name: "Tìm kiếm phụ tùng" }),
    ).toBeInTheDocument();
    const phone = screen.getByRole("link", { name: /0886706338/ });
    expect(phone).toHaveAttribute("href", "tel:0886706338");
    expect(phone).toHaveTextContent("SĐT/Zalo 0886706338");
  });

  it("không có link nào chứa /cart (desktop + mobile — FIX-P03-06)", () => {
    const { container } = render(<VehicleSelectionProvider><SiteHeader /></VehicleSelectionProvider>);
    expect(container.querySelectorAll('a[href*="/cart"]')).toHaveLength(0);
    const links = screen.getAllByRole("link");
    for (const link of links) {
      expect(link.getAttribute("href")).not.toContain("/cart");
    }
  });

  it("sticky header + class responsive hiện diện (kiểm thật bằng CDP)", () => {
    const { container } = render(<VehicleSelectionProvider><SiteHeader /></VehicleSelectionProvider>);
    const header = container.querySelector("header");
    expect(header).not.toBeNull();
    expect(header?.className).toContain("sticky");
    expect(header?.className).toContain("top-0");
    // SearchBox wrapper: full width on mobile, flexible on desktop.
    const searchWrapper = container.querySelector(".order-3");
    expect(searchWrapper).not.toBeNull();
    expect(searchWrapper?.className).toContain("w-full");
    expect(searchWrapper?.className).toContain("lg:flex-1");
  });
});
