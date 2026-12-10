/** Rendu HTML imprimable (→ PDF via le navigateur) du CV et de la lettre, selon le design choisi par l'agent. */
import type { ApplicationDoc } from "../applications";

type Section = ApplicationDoc["cv"]["sections"][number];

const esc = (s: string | null | undefined) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const linkify = (s: string) => {
  const e = esc(s);
  if (/^https?:\/\//.test(s)) return `<a href="${e}">${esc(s.replace(/^https?:\/\/(www\.)?/, ""))}</a>`;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return `<a href="mailto:${e}">${e}</a>`;
  return e;
};

export function safeColor(c: string | undefined, fallback = "#1f4e79"): string {
  return /^#[0-9a-f]{6}$/i.test(c ?? "") ? c! : fallback;
}

const FONTS: Record<ApplicationDoc["design"], string> = {
  classique: `Georgia, "Times New Roman", serif`,
  moderne: `"Helvetica Neue", Arial, "Segoe UI", sans-serif`,
  compact: `Arial, "Helvetica Neue", sans-serif`,
  tabulaire: `"Segoe UI", Calibri, Arial, sans-serif`,
};

const SIDEBAR_KINDS = new Set(["skills", "languages", "certifications", "interests", "personal"]);

function entryHtml(e: Section["entries"][number], kind: Section["kind"], tabular: boolean): string {
  const head = [e.heading && `<strong>${esc(e.heading)}</strong>`, e.subheading && `<span class="sub">${esc(e.subheading)}</span>`]
    .filter(Boolean)
    .join(kind === "skills" || kind === "languages" ? " " : ` <span class="sep">·</span> `);
  const meta = [!tabular && e.dates, e.location].filter(Boolean).map((x) => esc(x as string)).join(" · ");
  const inline = (kind === "skills" || kind === "languages" || kind === "interests") && !e.bullets.length;
  const body = [
    inline && e.text ? `<span class="txt">${e.heading ? " : " : ""}${esc(e.text)}</span>` : "",
    !inline && e.text ? `<p>${esc(e.text)}</p>` : "",
    e.bullets.length ? `<ul>${e.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : "",
  ].join("");
  const main = `<div class="entry-head"><div>${head}${inline ? body : ""}</div>${meta ? `<div class="meta">${meta}</div>` : ""}</div>${inline ? "" : body}`;
  if (tabular) return `<div class="entry tab"><div class="dates">${esc(e.dates)}</div><div>${main}</div></div>`;
  return `<div class="entry">${main}</div>`;
}

function sectionHtml(s: Section, tabular: boolean): string {
  return `<section class="sec sec-${s.kind}"><h2>${esc(s.title)}</h2>${s.entries.map((e) => entryHtml(e, s.kind, tabular)).join("")}</section>`;
}

function baseCss(doc: ApplicationDoc): string {
  const accent = safeColor(doc.accent_color);
  const mono = doc.design === "compact";
  return `
  @page { size: ${doc.paper === "Letter" ? "letter" : "A4"}; margin: 13mm 14mm; }
  * { box-sizing: border-box; }
  html { background: #e9e9e6; }
  body { margin: 0; font-family: ${FONTS[doc.design]}; color: #1d1d1d; font-size: ${mono ? "10pt" : "10.5pt"}; line-height: 1.38; }
  .page { background: #fff; width: ${doc.paper === "Letter" ? "8.5in" : "210mm"}; min-height: ${doc.paper === "Letter" ? "11in" : "297mm"};
    margin: 24px auto; padding: 13mm 14mm; box-shadow: 0 2px 18px rgb(0 0 0 / .15); }
  a { color: inherit; text-decoration: none; }
  h1 { margin: 0; font-size: ${mono ? "18pt" : "22pt"}; letter-spacing: .01em; color: ${mono ? "#000" : accent}; }
  .headline { font-size: 12pt; margin-top: 2px; font-weight: 600; color: #333; }
  .contact { margin-top: 6px; font-size: 9pt; color: #444; }
  .contact span + span::before { content: " · "; color: #999; }
  h2 { font-size: 10.5pt; text-transform: uppercase; letter-spacing: .08em; margin: 14px 0 6px; color: ${mono ? "#000" : accent};
    border-bottom: ${mono ? "1px solid #000" : `1.5px solid ${accent}`}; padding-bottom: 2px; page-break-after: avoid; }
  .summary { margin: 8px 0 0; }
  .entry { margin: 0 0 8px; page-break-inside: avoid; }
  .entry-head { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
  .entry-head .meta { font-size: 9pt; color: #555; white-space: nowrap; }
  .entry .sub { color: #333; }
  .entry .sep { color: #999; }
  .entry p { margin: 2px 0; }
  .entry ul { margin: 3px 0 0; padding-left: 16px; }
  .entry li { margin: 1px 0; }
  .entry.tab { display: grid; grid-template-columns: 30mm 1fr; gap: 10px; }
  .entry.tab .dates { font-size: 9pt; color: #555; padding-top: 1px; }
  .footer { margin-top: 18px; font-size: 8.5pt; color: #555; white-space: pre-line; }
  .photo { width: 30mm; height: 38mm; object-fit: cover; border-radius: 3px; }
  .toolbar { position: sticky; top: 0; z-index: 5; display: flex; gap: 8px; justify-content: center; padding: 10px; background: #222; }
  .toolbar a, .toolbar button { font: 13px system-ui, sans-serif; padding: 6px 12px; border-radius: 6px; border: 0; background: #fff; color: #111; cursor: pointer; }
  .toolbar .primary { background: ${accent}; color: #fff; }
  @media print { html { background: #fff; } .page { margin: 0; box-shadow: none; padding: 0; width: auto; min-height: 0; } .toolbar { display: none; } }
  `;
}

function designCss(doc: ApplicationDoc): string {
  const accent = safeColor(doc.accent_color);
  switch (doc.design) {
    case "classique":
      return `.cv-head { text-align: center; border-bottom: 2px solid ${accent}; padding-bottom: 8px; }
        .cv-head.with-photo { display: flex; text-align: left; gap: 16px; align-items: center; }
        h2 { border-bottom-width: 1px; font-variant: small-caps; text-transform: none; font-size: 12pt; letter-spacing: .04em; }`;
    case "moderne":
      return `.page.cv { padding: 0; display: grid; grid-template-columns: 68mm 1fr; }
        .side { background: ${accent}12; border-right: 3px solid ${accent}; padding: 13mm 7mm; font-size: 9.5pt; }
        .side h2 { font-size: 9.5pt; }
        .side .entry-head { display: block; }
        .main { padding: 13mm 10mm; }
        .side .contact span { display: block; margin-bottom: 3px; }
        .side .contact span + span::before { content: ""; }
        .side .photo { width: 34mm; height: 34mm; border-radius: 50%; display: block; margin: 0 auto 10px; }
        h1 { font-size: 24pt; }
        @media print { .page.cv { padding: 0; } .side { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`;
    case "compact":
      return `.cv-head { border-bottom: 1px solid #000; padding-bottom: 6px; }
        h2 { margin-top: 10px; font-size: 10pt; } .entry { margin-bottom: 5px; } .entry ul { margin-top: 1px; }`;
    case "tabulaire":
      return `.cv-head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid ${accent}; padding-bottom: 8px; }
        h2 { border-bottom: 0; background: ${accent}14; padding: 3px 6px; text-transform: none; letter-spacing: .02em; font-size: 11pt; }
        @media print { h2 { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`;
  }
}

function toolbar(downloadDocx: string, label: string) {
  return `<div class="toolbar"><button class="primary" onclick="window.print()">Imprimer / Enregistrer en PDF</button><a href="${esc(downloadDocx)}">Télécharger ${esc(label)} (.docx)</a></div>`;
}

export function renderCvHtml(doc: ApplicationDoc, opts: { photoUrl?: string; docxUrl: string; title: string }): string {
  const cv = doc.cv;
  const tabular = doc.design === "tabulaire";
  const photo = cv.show_photo && opts.photoUrl ? `<img class="photo" src="${esc(opts.photoUrl)}" alt="">` : "";
  const contact = `<div class="contact">${cv.contact_lines.map((l) => `<span>${linkify(l)}</span>`).join("")}</div>`;
  const summary = cv.summary ? `<section class="sec"><h2>${esc(cv.summary_title)}</h2><p class="summary">${esc(cv.summary)}</p></section>` : "";
  const footer = cv.footer ? `<div class="footer">${esc(cv.footer)}</div>` : "";
  let body: string;
  if (doc.design === "moderne") {
    const side = cv.sections.filter((s) => SIDEBAR_KINDS.has(s.kind));
    const main = cv.sections.filter((s) => !SIDEBAR_KINDS.has(s.kind));
    body = `<div class="page cv"><aside class="side">${photo}<h2>Contact</h2>${contact}${side.map((s) => sectionHtml(s, false)).join("")}</aside>
      <div class="main"><h1>${esc(cv.name)}</h1><div class="headline">${esc(cv.headline)}</div>${summary}${main.map((s) => sectionHtml(s, false)).join("")}${footer}</div></div>`;
  } else {
    const head = `<header class="cv-head${photo ? " with-photo" : ""}">${doc.design === "classique" ? photo : ""}<div><h1>${esc(cv.name)}</h1><div class="headline">${esc(cv.headline)}</div>${contact}</div>${doc.design !== "classique" ? photo : ""}</header>`;
    body = `<div class="page cv">${head}${summary}${cv.sections.map((s) => sectionHtml(s, tabular)).join("")}${footer}</div>`;
  }
  return `<!DOCTYPE html><html lang="${esc(doc.language)}"><head><meta charset="utf-8"><title>${esc(opts.title)}</title>
    <style>${baseCss(doc)}${designCss(doc)}</style></head><body>${toolbar(opts.docxUrl, "le CV")}${body}</body></html>`;
}

export function renderLetterHtml(doc: ApplicationDoc, opts: { docxUrl: string; title: string }): string {
  const l = doc.letter;
  const accent = safeColor(doc.accent_color);
  const french = doc.language === "fr";
  const lines = (arr: string[]) => arr.map((x) => `<div>${linkify(x)}</div>`).join("");
  const css = `
    .letter { font-size: 11pt; line-height: 1.5; }
    .sender { margin-bottom: 18px; }
    .sender div:first-child { font-weight: 700; font-size: 13pt; color: ${doc.design === "compact" ? "#000" : accent}; }
    .recipient { margin: 0 0 18px ${french ? "auto" : "0"}; width: ${french ? "45%" : "auto"}; }
    .place-date { text-align: ${doc.language === "en" ? "left" : "right"}; margin-bottom: 18px; }
    .subject { font-weight: 700; margin-bottom: 18px; }
    .letter p { margin: 0 0 11px; text-align: justify; }
    .closing { margin-top: 16px; }
    .signature { margin-top: 28px; font-weight: 600; }`;
  const body = `<div class="page letter">
    <div class="sender">${lines(l.sender_lines)}</div>
    ${l.recipient_lines.length ? `<div class="recipient">${lines(l.recipient_lines)}</div>` : ""}
    <div class="place-date">${esc(l.place_date)}</div>
    ${l.subject ? `<div class="subject">${esc(l.subject)}</div>` : ""}
    <p>${esc(l.salutation)}</p>
    ${l.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}
    <p class="closing">${esc(l.closing)}</p>
    <div class="signature">${esc(l.signature)}</div>
  </div>`;
  return `<!DOCTYPE html><html lang="${esc(doc.language)}"><head><meta charset="utf-8"><title>${esc(opts.title)}</title>
    <style>${baseCss(doc)}${css}</style></head><body>${toolbar(opts.docxUrl, "la lettre")}${body}</body></html>`;
}
