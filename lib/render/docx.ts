/** Rendu Word (.docx, modifiable) du CV et de la lettre, fidèle au design choisi. */
import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type ISectionOptions,
} from "docx";
import type { ApplicationDoc } from "../applications";
import { safeColor } from "./html";
import { lookup } from "node:dns/promises";
import { BlockList } from "node:net";

const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3]] as const)
  PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]] as const) PRIVATE.addSubnet(net, bits, "ipv6");


type Section = ApplicationDoc["cv"]["sections"][number];
type Entry = Section["entries"][number];

const FONT: Record<ApplicationDoc["design"], string> = {
  classique: "Georgia",
  moderne: "Arial",
  compact: "Arial",
  tabulaire: "Calibri",
};

const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

function page(doc: ApplicationDoc): ISectionOptions["properties"] {
  const letter = doc.paper === "Letter";
  return {
    page: {
      size: { width: letter ? 12240 : 11906, height: letter ? 15840 : 16838 },
      margin: { top: 737, bottom: 737, left: 794, right: 794 },
    },
  };
}

function ctx(doc: ApplicationDoc) {
  const accent = doc.design === "compact" ? "000000" : safeColor(doc.accent_color).slice(1);
  const font = FONT[doc.design];
  const size = doc.design === "compact" ? 19 : 20; // demi-points
  const run = (text: string, o: Partial<{ bold: boolean; italics: boolean; color: string; size: number }> = {}) =>
    new TextRun({ text, font, size: o.size ?? size, bold: o.bold, italics: o.italics, color: o.color });
  const heading = (title: string) =>
    new Paragraph({
      spacing: { before: 220, after: 80 },
      keepNext: true,
      border: doc.design === "tabulaire" ? undefined : { bottom: { style: BorderStyle.SINGLE, size: 8, color: accent, space: 2 } },
      shading: doc.design === "tabulaire" ? { type: ShadingType.CLEAR, color: "auto", fill: "EEF2F7" } : undefined,
      children: [
        run(doc.design === "tabulaire" || doc.design === "classique" ? title : title.toUpperCase(), {
          bold: true,
          color: accent,
          size: size + 2,
        }),
      ],
    });
  return { accent, font, size, run, heading };
}

function entryParagraphs(e: Entry, kind: Section["kind"], c: ReturnType<typeof ctx>, withDates: boolean): Paragraph[] {
  const out: Paragraph[] = [];
  const inline = (kind === "skills" || kind === "languages" || kind === "interests") && !e.bullets.length;
  const head: TextRun[] = [];
  if (e.heading) head.push(c.run(e.heading, { bold: true }));
  if (e.subheading) head.push(c.run(`${e.heading ? "  ·  " : ""}${e.subheading}`));
  if (inline && e.text) head.push(c.run(`${e.heading ? " : " : ""}${e.text}`));
  const meta = [withDates ? e.dates : "", e.location].filter(Boolean).join(" · ");
  if (meta) head.push(c.run(`   ${meta}`, { color: "555555", size: c.size - 2 }));
  if (head.length) out.push(new Paragraph({ spacing: { before: 60, after: 20 }, keepNext: !!e.bullets.length, children: head }));
  if (!inline && e.text) out.push(new Paragraph({ spacing: { after: 20 }, children: [c.run(e.text)] }));
  for (const b of e.bullets) out.push(new Paragraph({ bullet: { level: 0 }, spacing: { after: 10 }, children: [c.run(b)] }));
  return out;
}

function sectionBlocks(s: Section, doc: ApplicationDoc, c: ReturnType<typeof ctx>): (Paragraph | Table)[] {
  const blocks: (Paragraph | Table)[] = [c.heading(s.title)];
  if (doc.design === "tabulaire") {
    blocks.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: NO_BORDERS,
        rows: s.entries.map(
          (e) =>
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: 22, type: WidthType.PERCENTAGE },
                  children: [new Paragraph({ spacing: { before: 60 }, children: [c.run(e.dates, { color: "555555", size: c.size - 2 })] })],
                }),
                new TableCell({ width: { size: 78, type: WidthType.PERCENTAGE }, children: entryParagraphs(e, s.kind, c, false) }),
              ],
            }),
        ),
      }),
    );
  } else {
    for (const e of s.entries) blocks.push(...entryParagraphs(e, s.kind, c, true));
  }
  return blocks;
}

/** L'adresse vient du client : on refuse tout ce qui mène au réseau interne. */
async function isPublicHttps(url: string): Promise<boolean> {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.port) return false;
  const addrs = await lookup(u.hostname.replace(/^\[|\]$/g, ""), { all: true });
  return addrs.every((a) => !PRIVATE.check(a.address, a.family === 6 ? "ipv6" : "ipv4"));
}

async function photoRun(url: string | undefined, size: number): Promise<ImageRun | null> {
  if (!url) return null;
  try {
    if (!(await isPublicHttps(url))) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "error" });
    const type = res.headers.get("content-type") ?? "";
    if (Number(res.headers.get("content-length") ?? 0) > 5_000_000) return null;
    if (!res.ok || !/image\/(png|jpe?g|gif)/.test(type)) return null;
    const data = Buffer.from(await res.arrayBuffer());
    return new ImageRun({
      type: type.includes("png") ? "png" : type.includes("gif") ? "gif" : "jpg",
      data,
      transformation: { width: size, height: Math.round(size * 1.25) },
    });
  } catch {
    return null;
  }
}

const SIDEBAR_KINDS = new Set(["skills", "languages", "certifications", "interests", "personal"]);

export async function renderCvDocx(doc: ApplicationDoc, opts: { photoUrl?: string }): Promise<Buffer> {
  const c = ctx(doc);
  const cv = doc.cv;
  const photo = cv.show_photo ? await photoRun(opts.photoUrl, 100) : null;
  const name = new Paragraph({ children: [c.run(cv.name, { bold: true, size: 44, color: c.accent })] });
  const headline = new Paragraph({ spacing: { after: 60 }, children: [c.run(cv.headline, { bold: true, size: c.size + 4 })] });
  const summary = cv.summary
    ? [c.heading(cv.summary_title), new Paragraph({ alignment: AlignmentType.JUSTIFIED, children: [c.run(cv.summary)] })]
    : [];
  const footer = cv.footer ? [new Paragraph({ spacing: { before: 300 }, children: [c.run(cv.footer, { size: c.size - 3, color: "555555" })] })] : [];

  let children: (Paragraph | Table)[];
  if (doc.design === "moderne") {
    const contact = cv.contact_lines.map((l) => new Paragraph({ spacing: { after: 30 }, children: [c.run(l, { size: c.size - 1 })] }));
    const side = cv.sections.filter((s) => SIDEBAR_KINDS.has(s.kind)).flatMap((s) => sectionBlocks(s, doc, c));
    const main = cv.sections.filter((s) => !SIDEBAR_KINDS.has(s.kind)).flatMap((s) => sectionBlocks(s, doc, c));
    children = [
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: NO_BORDERS,
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 33, type: WidthType.PERCENTAGE },
                shading: { type: ShadingType.CLEAR, color: "auto", fill: "F1F4F8" },
                margins: { top: 200, bottom: 200, left: 160, right: 160 },
                verticalAlign: VerticalAlign.TOP,
                children: [
                  ...(photo ? [new Paragraph({ alignment: AlignmentType.CENTER, children: [photo] })] : []),
                  c.heading("Contact"),
                  ...contact,
                  ...(side as Paragraph[]),
                ],
              }),
              new TableCell({
                width: { size: 67, type: WidthType.PERCENTAGE },
                margins: { top: 200, bottom: 200, left: 280, right: 120 },
                children: [name, headline, ...summary, ...(main as Paragraph[]), ...footer],
              }),
            ],
          }),
        ],
      }),
    ];
  } else {
    const contact = new Paragraph({
      alignment: doc.design === "classique" ? AlignmentType.CENTER : AlignmentType.LEFT,
      spacing: { after: 120 },
      children: [c.run(cv.contact_lines.join("  ·  "), { size: c.size - 2, color: "444444" })],
    });
    const centered = doc.design === "classique";
    const head = [
      new Paragraph({ alignment: centered ? AlignmentType.CENTER : AlignmentType.LEFT, children: [c.run(cv.name, { bold: true, size: 44, color: c.accent })] }),
      new Paragraph({ alignment: centered ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { after: 60 }, children: [c.run(cv.headline, { bold: true, size: c.size + 4 })] }),
      contact,
    ];
    const header: (Paragraph | Table)[] = photo
      ? [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: NO_BORDERS,
            rows: [
              new TableRow({
                children: [
                  new TableCell({ width: { size: 80, type: WidthType.PERCENTAGE }, verticalAlign: VerticalAlign.CENTER, children: head }),
                  new TableCell({ width: { size: 20, type: WidthType.PERCENTAGE }, children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [photo] })] }),
                ],
              }),
            ],
          }),
        ]
      : head;
    children = [...header, ...summary, ...cv.sections.flatMap((s) => sectionBlocks(s, doc, c)), ...footer];
  }

  const d = new Document({
    creator: cv.name,
    title: `${cv.document_title} — ${cv.name}`,
    styles: { default: { document: { run: { font: c.font, size: c.size } } } },
    sections: [{ properties: page(doc), children }],
  });
  return Packer.toBuffer(d);
}

export async function renderLetterDocx(doc: ApplicationDoc): Promise<Buffer> {
  const c = ctx(doc);
  const l = doc.letter;
  const french = doc.language === "fr";
  const p = (text: string, o: { bold?: boolean; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; after?: number; color?: string; size?: number } = {}) =>
    new Paragraph({
      alignment: o.align,
      spacing: { after: o.after ?? 0, line: 300 },
      children: [c.run(text, { bold: o.bold, color: o.color, size: o.size ?? c.size + 2 })],
    });
  const children: Paragraph[] = [
    ...l.sender_lines.map((x, i) => (i === 0 ? p(x, { bold: true, color: c.accent, size: c.size + 6 }) : p(x))),
    p("", { after: 200 }),
    ...l.recipient_lines.map((x) => new Paragraph({ indent: french ? { left: 5200 } : undefined, children: [c.run(x, { size: c.size + 2 })] })),
    p("", { after: 200 }),
    p(l.place_date, { align: doc.language === "en" ? AlignmentType.LEFT : AlignmentType.RIGHT, after: 240 }),
    ...(l.subject ? [p(l.subject, { bold: true, after: 240 })] : []),
    p(l.salutation, { after: 200 }),
    ...l.paragraphs.map((x) => p(x, { align: AlignmentType.JUSTIFIED, after: 180 })),
    p(l.closing, { after: 480, align: AlignmentType.JUSTIFIED }),
    p(l.signature, { bold: true }),
  ];
  const d = new Document({
    creator: l.signature,
    styles: { default: { document: { run: { font: c.font, size: c.size + 2 } } } },
    sections: [{ properties: page(doc), children }],
  });
  return Packer.toBuffer(d);
}
