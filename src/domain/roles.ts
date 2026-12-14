// Papéis de quem entra no app e o que cada um pode. Sem banco: a sessão (server/auth/session.ts), o
// login (afterLoginPath) e as telas usam estas funções em vez de comparar com "OWNER".
//
// CLIENT: cliente. BARBER: barbeiro. OWNER: dono e barbeiro (Paulo). ADMIN: administrador do
// sistema SEM barbeiro (o dev): os mesmos acessos do dono, mas nunca aparece como barbeiro (não tem
// registro em Barber, então fica fora das colunas da Agenda, do "Tanto faz" e dos filtros).

export const USER_ROLES = ["CLIENT", "BARBER", "OWNER", "ADMIN"] as const;
export type UserRoleValue = (typeof USER_ROLES)[number];

/** Entra na área da barbearia (/b). */
export const isStaffRole = (role: UserRoleValue | null | undefined): boolean => role === "BARBER" || role === "OWNER" || role === "ADMIN";

/** Vê e configura tudo (catálogo, taxas, horários, metas, clube, despesas, exportação). */
export const hasOwnerAccess = (role: UserRoleValue | null | undefined): boolean => role === "OWNER" || role === "ADMIN";

/** Papel no arrastar da Agenda: quem tem acesso de dono move agendamento de qualquer barbeiro. */
export const moveActorRole = (role: UserRoleValue): "OWNER" | "BARBER" => (hasOwnerAccess(role) ? "OWNER" : "BARBER");

const LABELS: Record<UserRoleValue, string> = { CLIENT: "cliente", BARBER: "barbeiro", OWNER: "dono", ADMIN: "administrador" };

/** "dono", "barbeiro", "administrador", "cliente". */
export const roleLabel = (role: UserRoleValue): string => LABELS[role];
