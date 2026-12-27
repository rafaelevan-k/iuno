import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { formatMoneyInput } from "@/lib/money-input";
import { MoneyInput } from "./money-input";

function open(initial = "") {
  const seen: string[] = [];
  function Form() {
    const [value, setValue] = useState(initial);
    return (
      <>
        <MoneyInput aria-label="Nominal" value={value} onChange={(next) => { seen.push(next); setValue(next); }} />
        <button type="button" onClick={() => setValue("7500000")}>Isi dari luar</button>
      </>
    );
  }
  render(<Form />);
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Nominal" });
  const placeCaret = (position: number) => { input.focus(); input.setSelectionRange(position, position); };
  return { user: userEvent.setup(), input, placeCaret, seen, value: () => seen.at(-1) ?? initial };
}

describe("typing", () => {
  it("separates the thousands and keeps a decimal string", async () => {
    const { user, input, value } = open();
    expect(input).toHaveAttribute("inputmode", "decimal");
    await user.type(input, "2200000");
    expect(input).toHaveValue("2.200.000");
    expect(value()).toBe("2200000");
    await user.type(input, ",50");
    expect(input).toHaveValue("2.200.000,50");
    expect(value()).toBe("2200000.50");
    await user.type(input, "9");
    expect(value()).toBe("2200000.50");
  });

  it("keeps zero apart from empty", async () => {
    const { user, input, seen } = open();
    await user.type(input, "0");
    expect(input).toHaveValue("0");
    await user.type(input, "5");
    expect(input).toHaveValue("5");
    await user.clear(input);
    expect(input).toHaveValue("");
    expect(seen).toEqual(["0", "5", ""]);
  });

  it("holds every digit of a very large amount, and no more than the API takes", async () => {
    const { user, input, value } = open();
    await user.type(input, "1234567890123456789");
    expect(input).toHaveValue("123.456.789.012.345.678");
    expect(value()).toBe("123456789012345678");
  });

  it("inserts and deletes in the middle without moving the caret", async () => {
    const { user, input, placeCaret, value } = open("2200000");
    placeCaret(3); // 2.2|00.000
    await user.keyboard("{Backspace}");
    expect(input).toHaveValue("200.000");
    expect(value()).toBe("200000");
    expect(input.selectionStart).toBe(1);
    await user.keyboard("75");
    expect(input).toHaveValue("27.500.000");
    expect(value()).toBe("27500000");
    expect(input.selectionStart).toBe(4); // 27.5|00.000
  });

  it("deletes the digit next to a separator", async () => {
    const { user, input, placeCaret } = open("1234567");
    placeCaret(2); // 1.|234.567
    await user.keyboard("{Backspace}");
    expect(input).toHaveValue("234.567");
    placeCaret(3); // 234|.567
    await user.keyboard("{Delete}");
    expect(input).toHaveValue("23.467");
    expect(input.selectionStart).toBe(4); // 23.4|67
  });

  // As autofill, dictation, and keyboards with suggestions do.
  it.each(["325000", "350000"])("takes %s whole when it replaces an amount at once", (text) => {
    const { input, value } = open("350000");
    fireEvent.input(input, { target: { value: text }, inputType: "insertText" });
    expect(input).toHaveValue(formatMoneyInput(text));
    expect(value()).toBe(text);
  });

  it("drops a comma without digits when leaving", async () => {
    const { user, input, value } = open();
    await user.type(input, "1500,");
    expect(input).toHaveValue("1.500,");
    await user.tab();
    expect(input).toHaveValue("1.500");
    expect(value()).toBe("1500");
  });
});

describe("pasting", () => {
  it("reads an amount with its currency", async () => {
    const { user, input, value } = open();
    await user.click(input);
    await user.paste("Rp2.200.000");
    expect(input).toHaveValue("2.200.000");
    expect(value()).toBe("2200000");
  });

  it("replaces what is selected", async () => {
    const { user, input, value } = open("999999");
    input.focus();
    input.select();
    await user.paste("1,500.50");
    expect(input).toHaveValue("1.500,50");
    expect(value()).toBe("1500.50");
  });

  it("changes nothing and says so when the text is no amount", async () => {
    const { user, input, seen } = open("1000");
    input.focus();
    input.select();
    await user.paste("2,2 juta");
    expect(input).toHaveValue("1.000");
    expect(seen).toEqual([]);
    expect(screen.getByRole("alert")).toHaveTextContent("isiannya tidak diubah");
    await user.type(input, "0");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

it("follows a value that changes elsewhere", async () => {
  const { user, input } = open("1000");
  await user.click(screen.getByRole("button", { name: "Isi dari luar" }));
  expect(input).toHaveValue("7.500.000");
});
