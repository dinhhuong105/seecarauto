import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import MakesList from "./MakesList";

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

describe("MakesList", () => {
  it("liệt kê hãng + lọc theo tên phía client", () => {
    render(
      <MakesList
        makes={[
          { id: "1", name: "Toyota", slug: "toyota", logoUrl: null },
          { id: "2", name: "Hyundai", slug: "hyundai", logoUrl: null },
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: "Toyota" })).toHaveAttribute(
      "href",
      "/vehicles/toyota",
    );
    fireEvent.change(screen.getByLabelText("Tìm hãng xe"), {
      target: { value: "hyun" },
    });
    expect(screen.queryByRole("link", { name: "Toyota" })).toBeNull();
    expect(screen.getByRole("link", { name: "Hyundai" })).toBeInTheDocument();
  });
});
