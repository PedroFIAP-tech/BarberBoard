// WhatsApp do Brasil (puro): normaliza o que o cliente digitou para E.164 ("+5511987654321"),
// formata para exibir e monta o link wa.me.

/** Só dígitos, espaços, parênteses, pontos e hífens, com "+" opcional no começo. */
const PHONE_CHARS = /^\+?[\d\s().-]+$/;
const E164_BR = /^\+55([1-9]{2})(9\d{8}|[2-5]\d{7})$/;

/** DDD válido: dois dígitos de 1 a 9 (não existe DDD com zero, como 10, 20 ou 01). */
function isValidDdd(ddd: string): boolean {
  return /^[1-9]{2}$/.test(ddd);
}

/** Número nacional (DDD + número): 11 dígitos de celular (3º dígito 9) ou 10 de fixo (3º dígito de 2 a 5). */
function isValidNational(national: string): boolean {
  if (!isValidDdd(national.slice(0, 2))) return false;
  if (national.length === 11) return national[2] === "9";
  if (national.length === 10) return /^[2-5]$/.test(national[2]);
  return false;
}

/**
 * Normaliza um telefone do Brasil para E.164. Aceita "(11) 98765-4321", "11987654321",
 * "+55 11 98765-4321", "5511987654321", "011 98765-4321"... Qualquer outra coisa → null.
 */
export function normalizeWhatsApp(input: string): string | null {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (!PHONE_CHARS.test(text)) return null;

  let digits = text.replace(/\D/g, "");
  if (text.startsWith("+")) {
    // Com "+", o código do país é obrigatório e só aceitamos o do Brasil.
    if (!digits.startsWith("55")) return null;
    digits = digits.slice(2);
  } else if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    // Código do país sem "+". Número nacional tem 10 ou 11 dígitos, então não confunde com o DDD 55.
    digits = digits.slice(2);
  } else if ((digits.length === 11 || digits.length === 12) && digits.startsWith("0")) {
    // Zero de longa distância na frente do DDD ("011 98765-4321").
    digits = digits.slice(1);
  }

  return isValidNational(digits) ? `+55${digits}` : null;
}

function parseE164(e164: string): { ddd: string; number: string } {
  const m = typeof e164 === "string" ? E164_BR.exec(e164) : null;
  if (!m) throw new Error(`Telefone inválido: esperado "+55" + DDD + número (recebido: ${e164})`);
  return { ddd: m[1], number: m[2] };
}

/** "+5511987654321" → "(11) 98765-4321"; "+551134567890" → "(11) 3456-7890". */
export function formatWhatsAppBR(e164: string): string {
  const { ddd, number } = parseE164(e164);
  const split = number.length - 4;
  return `(${ddd}) ${number.slice(0, split)}-${number.slice(split)}`;
}

/** Link do WhatsApp: "https://wa.me/5511987654321", com "?text=..." quando houver texto. */
export function waMeLink(e164: string, text?: string): string {
  parseE164(e164);
  const base = `https://wa.me/${e164.slice(1)}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
