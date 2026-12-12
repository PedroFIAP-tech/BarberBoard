import assert from "node:assert/strict";
import { test } from "node:test";
import { devAuthEnabled, isUuid } from "./dev-auth";

const local = "postgresql://postgres:x@localhost:5432/postgres";
const supabase = "postgresql://postgres.ref:x@aws-0-sa-east-1.pooler.supabase.com:6543/postgres";

test("DevAuth só liga com a variável e banco local", () => {
  assert.equal(devAuthEnabled({ BARBERBOARD_DEV_AUTH: "1", DATABASE_URL: local }), true);
  assert.equal(devAuthEnabled({ DATABASE_URL: local }), false);
  assert.equal(devAuthEnabled({ BARBERBOARD_DEV_AUTH: "true", DATABASE_URL: local }), false);
});

test("DevAuth recusa banco remoto e a Vercel (preview e produção)", () => {
  assert.equal(devAuthEnabled({ BARBERBOARD_DEV_AUTH: "1", DATABASE_URL: supabase }), false);
  assert.equal(devAuthEnabled({ BARBERBOARD_DEV_AUTH: "1", DATABASE_URL: local, VERCEL: "1" }), false);
  assert.equal(devAuthEnabled({ BARBERBOARD_DEV_AUTH: "1", DATABASE_URL: local, VERCEL_ENV: "preview" }), false);
  assert.equal(devAuthEnabled({ BARBERBOARD_DEV_AUTH: "1" }), false);
  assert.equal(devAuthEnabled({ BARBERBOARD_DEV_AUTH: "1", DATABASE_URL: "não é url" }), false);
});

test("isUuid", () => {
  assert.equal(isUuid("00000000-0000-4000-8000-000000000001"), true);
  assert.equal(isUuid("abc"), false);
  assert.equal(isUuid(undefined), false);
});
