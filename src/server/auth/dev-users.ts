// Usuários fictícios do seed para o DevAuth (desenvolvimento, prints e testes de ponta a ponta).
// Os ids são uuid fixos: o seed cria os perfis com eles e o /entrar (só com DevAuth ligado)
// mostra um botão para cada um. Nunca existem no Supabase de produção.

export const DEV_USERS = {
  paulo: { id: "00000000-0000-4000-8000-000000000001", label: "Paulo (dono e barbeiro)", role: "OWNER" },
  luiz: { id: "00000000-0000-4000-8000-000000000002", label: "Luiz (barbeiro)", role: "BARBER" },
  cliente: { id: "00000000-0000-4000-8000-000000000003", label: "Cliente assinante (fictício)", role: "CLIENT" },
  admin: { id: "00000000-0000-4000-8000-000000000004", label: "Administrador (sem barbeiro)", role: "ADMIN" },
} as const;

export type DevUserKey = keyof typeof DEV_USERS;
