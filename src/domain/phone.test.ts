import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { formatWhatsAppBR, normalizeWhatsApp, waMeLink } from "./phone";

describe("normalizeWhatsApp", () => {
  test("formatos aceitos de celular", () => {
    for (const input of [
      "(11) 98765-4321",
      "11987654321",
      "+55 11 98765-4321",
      "+55 (11) 98765-4321",
      "5511987654321",
      "011 98765-4321",
      "011987654321",
      "  11 98765.4321  ",
    ]) {
      assert.equal(normalizeWhatsApp(input), "+5511987654321", input);
    }
  });

  test("fixo com 10 dígitos", () => {
    assert.equal(normalizeWhatsApp("(11) 3456-7890"), "+551134567890");
    assert.equal(normalizeWhatsApp("+55 21 2345-6789"), "+552123456789");
    assert.equal(normalizeWhatsApp("551134567890"), "+551134567890");
  });

  test("DDD 55 sem código do país não é confundido com o +55", () => {
    assert.equal(normalizeWhatsApp("55 99876-5432"), "+5555998765432");
    assert.equal(normalizeWhatsApp("5555998765432"), "+5555998765432");
  });

  test("recusa o que não é telefone do Brasil", () => {
    for (const input of [
      "",
      "abc",
      "11 98765-432", // curto
      "11 987654-32100", // longo
      "(10) 98765-4321", // DDD com zero
      "(01) 98765-4321",
      "(20) 98765-4321",
      "(11) 88765-4321", // 11 dígitos sem o 9
      "(11) 9876-5432", // 10 dígitos começando com 9
      "(11) 1234-5678", // fixo começando com 1
      "+1 415 555 0100", // outro país
      "+55 11 98765-43210",
      "11 98765-4321 ramal",
    ]) {
      assert.equal(normalizeWhatsApp(input), null, input);
    }
  });
});

describe("formatWhatsAppBR", () => {
  test("celular e fixo", () => {
    assert.equal(formatWhatsAppBR("+5511987654321"), "(11) 98765-4321");
    assert.equal(formatWhatsAppBR("+551134567890"), "(11) 3456-7890");
  });

  test("E.164 inválido → erro", () => {
    assert.throws(() => formatWhatsAppBR("11987654321"), /Telefone inválido/);
    assert.throws(() => formatWhatsAppBR("+1415555010"), /Telefone inválido/);
  });
});

describe("waMeLink", () => {
  test("sem texto", () => {
    assert.equal(waMeLink("+5511987654321"), "https://wa.me/5511987654321");
    assert.equal(waMeLink("+5511987654321", ""), "https://wa.me/5511987654321");
  });

  test("com texto codificado", () => {
    assert.equal(
      waMeLink("+5511987654321", "Olá! Seu horário é às 09:15 & tal"),
      "https://wa.me/5511987654321?text=Ol%C3%A1!%20Seu%20hor%C3%A1rio%20%C3%A9%20%C3%A0s%2009%3A15%20%26%20tal",
    );
  });

  test("E.164 inválido → erro", () => {
    assert.throws(() => waMeLink("(11) 98765-4321"), /Telefone inválido/);
  });
});
