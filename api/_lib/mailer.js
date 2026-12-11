// Gmail sending through OAuth2 (same credentials as before).
const nodemailer = require("nodemailer");
const { google } = require("googleapis");

async function gmailMailer() {
  const oAuth2Client = new google.auth.OAuth2(process.env.GMAIL_CLIENT_ID, process.env.GMAIL_CLIENT_SECRET);
  oAuth2Client.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });
  const { token } = await oAuth2Client.getAccessToken();
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      type: "OAuth2", user: process.env.GMAIL_FROM,
      clientId: process.env.GMAIL_CLIENT_ID, clientSecret: process.env.GMAIL_CLIENT_SECRET,
      refreshToken: process.env.GMAIL_REFRESH_TOKEN, accessToken: token,
    },
  });
  return {
    send: ({ fromName, to, subject, text, attachments }) =>
      transporter.sendMail({ from: `${fromName || ""} <${process.env.GMAIL_FROM}>`, to, subject, text, attachments }),
  };
}

module.exports = { gmailMailer };
