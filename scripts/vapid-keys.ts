// pnpm vapid:keys → gera um par de chaves VAPID (avisos no celular, Web Push) e mostra onde colocar.
// Não grava nada e não manda para lugar nenhum: copie da tela para a Vercel. Gere UMA vez: trocar as
// chaves invalida todas as inscrições (cada pessoa teria de ligar os avisos de novo).
import webpush from "web-push";

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log(`
Vercel → Project → Settings → Environment Variables (marque SÓ Production):

  VAPID_PUBLIC_KEY=${publicKey}
  VAPID_PRIVATE_KEY=${privateKey}
  VAPID_SUBJECT=mailto:<e-mail de contato da barbearia>

A privada é segredo: não cole no chat, no código nem em commit. Depois de salvar, faça Redeploy.
`);
