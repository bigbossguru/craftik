import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FileDropzone } from "./FileDropzone";

const pdf = () => new File(["%PDF-1.4"], "a.pdf", { type: "application/pdf" });

describe("FileDropzone", () => {
  it("passes files chosen in the picker", async () => {
    const onFiles = vi.fn();
    render(<FileDropzone onFiles={onFiles} accept="application/pdf,image/*" multiple />);
    const file = pdf();
    await userEvent.upload(screen.getByLabelText("Выбрать файлы"), file);
    expect(onFiles).toHaveBeenCalledWith([file]);
  });

  it("lets phones choose camera or gallery: no capture attribute", () => {
    render(<FileDropzone onFiles={vi.fn()} accept="application/pdf,image/*" />);
    const input = screen.getByLabelText("Выбрать файлы");
    expect(input).toHaveAttribute("accept", "application/pdf,image/*");
    expect(input).not.toHaveAttribute("capture");
  });

  it("accepts files pasted from the clipboard", () => {
    const onFiles = vi.fn();
    render(<FileDropzone onFiles={onFiles} accept="application/pdf,image/*" />);
    const file = pdf();
    const event = new Event("paste", { bubbles: true }) as Event & {
      clipboardData: { files: File[] };
    };
    Object.defineProperty(event, "clipboardData", { value: { files: [file] } });
    window.dispatchEvent(event);
    expect(onFiles).toHaveBeenCalledWith([file]);
  });

  it("accepts dropped files", () => {
    const onFiles = vi.fn();
    render(<FileDropzone onFiles={onFiles} accept="application/pdf,image/*" />);
    const file = pdf();
    fireEvent.drop(screen.getByTestId("dropzone"), { dataTransfer: { files: [file] } });
    expect(onFiles).toHaveBeenCalledWith([file]);
  });
});
