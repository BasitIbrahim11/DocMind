import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LengthControl } from "@/components/shared/length-control";

describe("length control", () => {
  it("offers Short, Balanced and Detailed as one radio group and reports the choice", () => {
    const onChange = vi.fn();
    render(<LengthControl label="Answer length" value="balanced" onChange={onChange} />);
    const group = screen.getByRole("radiogroup", { name: "Answer length" });
    expect(Array.from(group.querySelectorAll("[role=radio]")).map((r) => r.textContent)).toEqual(["Short", "Balanced", "Detailed"]);
    expect(screen.getByRole("radio", { name: "Balanced" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "Detailed" }));
    expect(onChange).toHaveBeenCalledWith("detailed");
  });

  it("can be disabled", () => {
    const onChange = vi.fn();
    render(<LengthControl label="Summary length" value="short" onChange={onChange} disabled />);
    fireEvent.click(screen.getByRole("radio", { name: "Detailed" }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
