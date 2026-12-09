/**
 * Dropdown options read from React when Radix renders no hidden <select> (a Select outside a <form>,
 * as on the Projects pages). Run: npx tsx src/lib/__tests__/veda-listbox-options.test.ts
 */
import assert from "node:assert/strict";
import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { listboxOptionsFromReact } from "../../hooks/useVedaFormFill.ts";

const h = React.createElement;
const Item = SelectPrimitive.Item; // shadcn's SelectItem keeps this displayName ("SelectItem")
const CURRENCIES = ["SGD", "USD"];

// The trigger's fiber chain: trigger → SelectTrigger → Select root (holds onValueChange + children).
function fakeTrigger(children: unknown): HTMLElement {
  const root = { memoizedProps: { onValueChange() {}, value: "active", children }, return: null };
  const mid = { memoizedProps: { className: "mt-1" }, return: root };
  return { "__reactFiber$abc": { memoizedProps: {}, return: mid } } as unknown as HTMLElement;
}

const status = fakeTrigger([
  h("button", { key: "t" }),
  h("div", { key: "c" },
    h(Item, { value: "active" }, "Active"),
    h(Item, { value: "on-hold" }, "On Hold"),
    h(Item, { value: "completed" }, "Completed")),
]);
assert.deepEqual(listboxOptionsFromReact(status), ["Active", "On Hold", "Completed"]);

// Items from .map() and nested markup.
const currency = fakeTrigger(h("div", null,
  h(Item, { value: "none" }, h("span", null, "No project / Unassigned")),
  CURRENCIES.map((c) => h(Item, { key: c, value: c }, c))));
assert.deepEqual(listboxOptionsFromReact(currency), ["No project / Unassigned", "SGD", "USD"]);

// Not a Select (no onValueChange above it): nothing, never a throw.
assert.deepEqual(listboxOptionsFromReact({} as HTMLElement), []);
console.log("veda listbox options: ok");
