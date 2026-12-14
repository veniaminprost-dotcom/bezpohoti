import { it, expect } from "vitest";
import { validatePayment, VerifiedPayment } from "../lib/payments";
const order = {
  id: "test-order",
  amount: 49000,
  currency: "RUB",
  mode: "mock",
};
const payment: VerifiedPayment = {
  id: "p1",
  status: "succeeded",
  paid: true,
  test: true,
  amount: { value: "490.00", currency: "RUB" },
  metadata: { order_id: "test-order" },
};
it("принимает только совпадающий платёж", () => {
  expect(() => validatePayment(payment, order, "p1")).not.toThrow();
  for (const p of [
    { ...payment, test: false },
    { ...payment, id: "other" },
    { ...payment, amount: { value: "1.00", currency: "RUB" } },
    { ...payment, metadata: { order_id: "other" } },
  ])
    expect(() => validatePayment(p, order, "p1")).toThrow();
});
