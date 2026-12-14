import assert from "node:assert/strict";
import { test } from "node:test";
import { hasOwnerAccess, isStaffRole, moveActorRole, roleLabel, USER_ROLES } from "./roles";

test("equipe: barbeiro, dono e administrador; cliente e sem papel ficam de fora", () => {
  assert.deepEqual(
    USER_ROLES.filter((r) => isStaffRole(r)),
    ["BARBER", "OWNER", "ADMIN"],
  );
  assert.equal(isStaffRole(null), false);
  assert.equal(isStaffRole(undefined), false);
});

test("acesso de dono: OWNER e ADMIN; barbeiro não", () => {
  assert.deepEqual(
    USER_ROLES.filter((r) => hasOwnerAccess(r)),
    ["OWNER", "ADMIN"],
  );
  assert.equal(hasOwnerAccess(null), false);
});

test("arrastar na Agenda: ADMIN move como o dono", () => {
  assert.equal(moveActorRole("ADMIN"), "OWNER");
  assert.equal(moveActorRole("OWNER"), "OWNER");
  assert.equal(moveActorRole("BARBER"), "BARBER");
});

test("nome do papel na tela", () => {
  assert.deepEqual(USER_ROLES.map(roleLabel), ["cliente", "barbeiro", "dono", "administrador"]);
});
