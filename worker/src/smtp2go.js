// Odosielanie cez SMTP2GO, REST API "email/send".

export async function sendEmail(env, { to, subject, textBody, htmlBody, replyTo, senderName }) {
  const response = await fetch('https://api.smtp2go.com/v3/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: env.SMTP2GO_API_KEY,
      to: [to],
      sender: senderName ? `${senderName} <${replyTo}>` : replyTo,
      subject,
      text_body: textBody,
      html_body: htmlBody,
      custom_headers: [{ header: 'Reply-To', value: replyTo }],
    }),
  });

  if (!response.ok) {
    throw new Error(`SMTP2GO error ${response.status}: ${await response.text()}`);
  }
  // SMTP2GO vie vrátiť 200 aj vtedy, keď adresáta odmietlo.
  const result = await response.json();
  if (result?.data?.failed) {
    throw new Error(`SMTP2GO refused the message: ${JSON.stringify(result.data.failures)}`);
  }
}
