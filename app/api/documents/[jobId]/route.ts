import { NextResponse, type NextRequest } from "next/server";
import { getApplication } from "@/lib/applications";
import { currentUser } from "@/lib/users";
import { getProfile } from "@/lib/profile";
import { renderCvHtml, renderLetterHtml } from "@/lib/render/html";
import { renderCvDocx, renderLetterDocx } from "@/lib/render/docx";

export const dynamic = "force-dynamic";

function fileName(...parts: (string | null | undefined)[]) {
  return parts
    .filter(Boolean)
    .join(" - ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\w .-]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/** GET /api/documents/:jobId?doc=cv|letter&format=html|docx */
export async function GET(req: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { jobId } = await params;
  const id = decodeURIComponent(jobId);
  const kind = req.nextUrl.searchParams.get("doc") === "letter" ? "letter" : "cv";
  const format = req.nextUrl.searchParams.get("format") === "docx" ? "docx" : "html";

  const app = await getApplication(user.id, id);
  if (!app?.doc) return NextResponse.json({ error: "Aucun document généré pour cette offre" }, { status: 404 });
  const doc = app.doc;
  const { profile } = await getProfile(user.id);
  const employer = doc.letter.recipient_lines[0] ?? "";
  const base =
    kind === "cv"
      ? fileName(doc.cv.document_title, doc.cv.name, employer)
      : fileName(doc.language === "de" ? "Anschreiben" : doc.language === "en" ? "Cover letter" : "Lettre de motivation", doc.cv.name, employer);

  if (format === "docx") {
    const buf = kind === "cv" ? await renderCvDocx(doc, { photoUrl: profile.identity.photo_url }) : await renderLetterDocx(doc);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-disposition": `attachment; filename="${base || "document"}.docx"; filename*=UTF-8''${encodeURIComponent(base)}.docx`,
        "cache-control": "no-store",
      },
    });
  }
  const docxUrl = `/api/documents/${encodeURIComponent(id)}?doc=${kind}&format=docx`;
  const html =
    kind === "cv"
      ? renderCvHtml(doc, { photoUrl: profile.identity.photo_url, docxUrl, title: base })
      : renderLetterHtml(doc, { docxUrl, title: base });
  return new NextResponse(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
