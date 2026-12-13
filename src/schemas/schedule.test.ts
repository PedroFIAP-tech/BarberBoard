import assert from "node:assert/strict";
import { test } from "node:test";
import { shopSettingsSchema, timeOffSchema, weekSchema } from "./schedule";

test("weekSchema: JSON do editor → minutos", () => {
  const parsed = weekSchema.parse(JSON.stringify([{ weekday: 2, ranges: [{ start: "09:00", end: "12:00" }, { start: "13:00", end: "24:00" }] }, { weekday: 1, ranges: [] }]));
  assert.deepEqual(parsed, [{ weekday: 2, ranges: [{ start: 540, end: 720 }, { start: 780, end: 1440 }] }, { weekday: 1, ranges: [] }]);
  assert.equal(weekSchema.safeParse("não é json").success, false);
  assert.equal(weekSchema.safeParse(JSON.stringify([{ weekday: 2, ranges: [{ start: "9h", end: "12:00" }] }])).success, false);
  assert.equal(weekSchema.safeParse(JSON.stringify([{ weekday: 7, ranges: [] }])).success, false);
});

test("shopSettingsSchema e timeOffSchema", () => {
  assert.deepEqual(shopSettingsSchema.parse({ name: " Barbearia PH ", address: "", whatsapp: "", instagram: " @barbearia ", slotIntervalMin: "15", bookingHorizonDays: "30" }), {
    name: "Barbearia PH",
    address: null,
    whatsapp: null,
    instagram: "@barbearia",
    slotIntervalMin: 15,
    bookingHorizonDays: 30,
  });
  assert.equal(shopSettingsSchema.safeParse({ name: "X", address: "", slotIntervalMin: "15", bookingHorizonDays: "0" }).success, false);
  assert.equal(timeOffSchema.safeParse({ who: "shop", start: "2026-12-25", end: "2026-12-24", reason: "" }).success, false);
  assert.equal(timeOffSchema.parse({ who: "shop", start: "2026-12-25", end: "2026-12-25", reason: " Natal " }).reason, "Natal");
});
