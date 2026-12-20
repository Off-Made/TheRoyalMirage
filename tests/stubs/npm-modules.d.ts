/** Il modulo che la Edge Function report-username importa su Supabase (Deno). */
declare module 'npm:nodemailer@6.9.16' {
  const nodemailer: { createTransport(o: unknown): { sendMail(m: unknown): Promise<unknown> } };
  export default nodemailer;
}
