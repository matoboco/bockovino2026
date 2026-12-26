// Spracovanie odpovede z mailu: odstráni citovanú konverzáciu a podpis
// a rozlíši schválenie ("ok", "odošli") od opravy návrhu.

const QUOTE_MARKERS = [
  /^>/,
  /^On .+wrote:\s*$/i,
  /^Dňa .+napísal/i,
  // Gmail po slovensky: "pi 26. 12. 2026 o 11:00 Meno <adresa> napísal(a):", často zalomené
  /^(po|ut|st|št|pi|so|ne) \d{1,2}\. ?\d{1,2}\. ?\d{4}\b/i,
  /napísal(\(a\)|a)?:\s*$/i,
  /^-----(Original Message|Pôvodná správa)-----/i,
  /^Od:\s/i,
  /^From:\s/i,
  /^--\s*$/, // oddeľovač podpisu podľa RFC 3676
  /^Sent from my (iPhone|iPad|Android|phone)$/i,
  /^Odoslan[ée] z (môjho |mojho )?(iPhone|iPad|Android|telefónu|telefonu)/i,
  /^Get Outlook for (Android|iOS)$/i,
];

export function stripQuotedReply(text) {
  if (!text) return '';
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const cutIndex = lines.findIndex((line) => QUOTE_MARKERS.some((re) => re.test(line.trim())));
  return (cutIndex === -1 ? lines : lines.slice(0, cutIndex)).join('\n').trim();
}

export function htmlToText(html) {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

// Keď AI nie je dostupná, návrh vznikne aj tak a čaká na schválenie.
export function basicFormatFallback(clientName, rawText, previousDraft) {
  if (previousDraft) {
    return [previousDraft, '', '[Doplnenie, AI ho nezapracovala]', (rawText || '').trim()].join('\n');
  }
  const body = rawText?.trim() || 'ďakujeme za Vašu správu. Čoskoro sa Vám ozveme s podrobnosťami.';
  return [`Dobrý deň ${clientName},`, '', body, '', 'Vinárstvo BOČKO'].join('\n');
}

// Schválenie je krátke "áno, pošli". Všetko ostatné je pokyn na úpravu návrhu.
const APPROVAL_PATTERNS = [
  /^ok(ej)?$/,
  /^v poriadku$/,
  /^moze byt$/,
  /^odosli( to)?( (klientovi|zakaznikovi))?$/,
  /^posli( to)?( (klientovi|zakaznikovi))?$/,
  /^poslat( to)?$/,
  /^suhlasim$/,
  /^hotovo$/,
  /^potvrdzujem$/,
  /^ano$/,
  /^yes$/,
  /^super$/,
  /^perfektne$/,
];

function normalizeForMatch(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, '');
}

// Zvyšok po "ok" je podpis, ak je krátky alebo spomína firmu.
function looksLikeSignature(remainder) {
  const trimmed = remainder.trim();
  if (!trimmed) return true;
  const wordCount = trimmed.split(/\s+/).length;
  return wordCount <= 6 || (/grapestack|bo[cč]ko/i.test(trimmed) && wordCount <= 15);
}

export function isApprovalMessage(text) {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!lines.length || !APPROVAL_PATTERNS.some((re) => re.test(normalizeForMatch(lines[0])))) return false;
  return looksLikeSignature(lines.slice(1).join(' '));
}
