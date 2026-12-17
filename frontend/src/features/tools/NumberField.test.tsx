import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { NumberField } from "./NumberField";

describe("NumberField", () => {
  it("lets a value be typed digit by digit and commits it when done, kept within the range", async () => {
    const onChange = vi.fn();
    render(<NumberField label="Ширина" value={480} min={16} max={1200} onChange={onChange} />);
    const field = screen.getByLabelText("Ширина");
    await userEvent.clear(field);
    await userEvent.type(field, "320{Enter}");
    expect(field).toHaveValue(320);
    expect(onChange).toHaveBeenLastCalledWith(320);

    await userEvent.clear(field);
    await userEvent.type(field, "5000");
    await userEvent.tab();
    expect(onChange).toHaveBeenLastCalledWith(1200);
    expect(field).toHaveValue(1200);
  });
});
