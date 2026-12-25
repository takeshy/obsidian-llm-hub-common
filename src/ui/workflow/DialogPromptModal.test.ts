import { afterEach, expect, it, vi } from "vitest";
import { App, Setting, type ToggleComponent } from "obsidian";
import { DialogPromptModal } from "./DialogPromptModal.js";

class Switch {
  private checked = false;
  private change = (_value: boolean) => {};
  setValue(value: boolean) { this.checked = value; return this; }
  getValue() { return this.checked; }
  onChange(fn: (value: boolean) => void) { this.change = fn; return this; }
  click() { this.setValue(!this.checked); this.change(this.checked); }
}

afterEach(() => vi.restoreAllMocks());

function openDialog(multiSelect: boolean, selected = ["2"]) {
  const toggles: Switch[] = [];
  vi.spyOn(Setting.prototype, "addToggle").mockImplementation(function (this: Setting, build) {
    const toggle = new Switch();
    toggles.push(toggle);
    build(toggle as unknown as ToggleComponent);
    return this;
  });
  const modal = new DialogPromptModal(new App(), "Seats", "", ["2", "0", "unknown"], multiSelect,
    "OK", undefined, false, undefined, { selected });
  let submit = () => {};
  const button = { addEventListener: (_event: string, fn: () => void) => { submit = fn; } };
  Object.assign(modal.contentEl, { createDiv: () => ({ createEl: () => button }) });
  vi.spyOn(modal, "open").mockImplementation(() => modal.onOpen());
  const result = modal.waitForResult();
  return { toggles, values: () => toggles.map(t => t.getValue()), submit: () => { submit(); return result; } };
}

it("keeps the single visible switch in sync when changing a default and switching back", async () => {
  const dialog = openDialog(false);
  expect(dialog.values()).toEqual([true, false, false]);
  dialog.toggles[1].click();
  expect(dialog.values()).toEqual([false, true, false]);
  dialog.toggles[0].click();
  expect(dialog.values()).toEqual([true, false, false]);
  dialog.toggles[2].click();
  expect(dialog.values()).toEqual([false, false, true]);
  await expect(dialog.submit()).resolves.toMatchObject({ selected: ["unknown"] });
});

it("starts single selection with only the first available default", async () => {
  const dialog = openDialog(false, ["missing", "0", "2"]);
  expect(dialog.values()).toEqual([false, true, false]);
  await expect(dialog.submit()).resolves.toMatchObject({ selected: ["0"] });
});

it("keeps independent switches in multi-select dialogs", async () => {
  const dialog = openDialog(true);
  dialog.toggles[1].click();
  expect(dialog.values()).toEqual([true, true, false]);
  await expect(dialog.submit()).resolves.toMatchObject({ selected: ["2", "0"] });
});
