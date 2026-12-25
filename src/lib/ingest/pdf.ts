/**
 * The claim PDFs are scans: each page is one embedded JPEG (DCTDecode). Pulling that JPEG out
 * gives us a page image for the vision model and for the workbench viewer / highlights with no
 * native PDF renderer (works on a plain serverless runtime). If a PDF has no DCT image we return
 * [] and the caller sends the PDF itself to the model.
 */
export function sniff(buf: Buffer): "pdf" | "jpeg" | "png" | "webp" | "unknown" {
  if (buf.subarray(0, 4).toString("latin1") === "%PDF") return "pdf";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpeg";
  if (buf[0] === 0x89 && buf.subarray(1, 4).toString("latin1") === "PNG") return "png";
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return "unknown";
}

export function extractPdfJpegs(pdf: Buffer): Buffer[] {
  const out: Buffer[] = [];
  const text = pdf.toString("latin1");
  let from = 0;
  for (;;) {
    const dct = text.indexOf("/DCTDecode", from);
    if (dct === -1) break;
    const s = text.indexOf("stream", dct);
    if (s === -1) break;
    let start = s + "stream".length;
    if (text[start] === "\r") start++;
    if (text[start] === "\n") start++;
    const end = text.indexOf("endstream", start);
    if (end === -1) break;
    let chunk = pdf.subarray(start, end);
    // trim trailing EOL before endstream
    while (chunk.length && (chunk[chunk.length - 1] === 0x0a || chunk[chunk.length - 1] === 0x0d)) chunk = chunk.subarray(0, chunk.length - 1);
    if (chunk[0] === 0xff && chunk[1] === 0xd8) out.push(Buffer.from(chunk));
    from = end + 9;
  }
  return out;
}
