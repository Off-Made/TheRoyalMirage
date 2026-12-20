/** Al posto di npm:nodemailer nei test: la funzione report-username non manda email vere. */
export default {
  createTransport() {
    return { sendMail: async () => ({}) };
  },
};
