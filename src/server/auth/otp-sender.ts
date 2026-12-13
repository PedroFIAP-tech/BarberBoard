// Envio do código de login por telefone. O Supabase chama o "Send SMS Hook" (/api/auth/otp-hook)
// e a rota entrega o código a um OtpSender. O canal real (WhatsApp ou SMS) ainda não foi escolhido:
// até lá, em produção o envio responde "não configurado"; em desenvolvimento, o código vai para o
// console do servidor.

export interface OtpSender {
  readonly name: string;
  /** Entrega o código ao telefone (E.164). Lança OtpNotConfiguredError se não houver canal. */
  send(phone: string, code: string): Promise<void>;
}

export class OtpNotConfiguredError extends Error {
  constructor() {
    super("envio de código não configurado");
    this.name = "OtpNotConfiguredError";
  }
}

/** Só os 2 últimos dígitos do telefone (nunca o número inteiro no log). */
export const maskPhone = (phone: string) => `…${phone.replace(/\D/g, "").slice(-2)}`;

/** Desenvolvimento: escreve o código no console do servidor (telefone mascarado). */
export class ConsoleOtpSender implements OtpSender {
  readonly name = "console";
  constructor(private readonly log: (line: string) => void = console.info) {}
  async send(phone: string, code: string) {
    this.log(`[login] código para o telefone terminado em ${maskPhone(phone)}: ${code}`);
  }
}

/** Produção sem canal escolhido: recusa (o Supabase mostra o erro e o login por código não segue). */
export class NotConfiguredOtpSender implements OtpSender {
  readonly name = "not-configured";
  async send(): Promise<void> {
    throw new OtpNotConfiguredError();
  }
}

/** ConsoleOtpSender só fora de produção e fora da Vercel; senão NotConfiguredOtpSender. */
export function chooseOtpSender(env: Record<string, string | undefined> = process.env): OtpSender {
  const dev = env.NODE_ENV !== "production" && !env.VERCEL && !env.VERCEL_ENV;
  return dev ? new ConsoleOtpSender() : new NotConfiguredOtpSender();
}
