/**
 * De-risk test: Can `html-docx-js-typescript` handle table HTML for DOCX export?
 *
 * KEY FINDING: html-docx-js-typescript does NOT convert HTML to native OOXML
 * elements (like <w:tbl>). Instead, it embeds the raw HTML as an "altChunk"
 * inside the .docx ZIP. Word then renders the HTML at open time.
 *
 * This means:
 * - The library is essentially a "wrap HTML in a .docx container" tool.
 * - It does NOT produce native table XML (<w:tbl>, <w:gridSpan>, etc.).
 * - Table fidelity depends entirely on Word's HTML rendering engine.
 * - LibreOffice / Google Docs may handle altChunk poorly or not at all.
 *
 * These tests verify what the library actually does and document its limitations.
 */
import { describe, it, expect } from "vitest";
import { asBlob } from "html-docx-js-typescript";
import JSZip from "jszip";

// ---------------------------------------------------------------------------
// Helper: wraps body HTML in a minimal document, returns the generated .docx
// as a parsed JSZip instance along with the document.xml and the embedded
// HTML chunk (if present).
// ---------------------------------------------------------------------------
interface DocxContents {
  zip: JSZip;
  documentXml: string;
  /** The embedded HTML chunk content, if the library uses altChunk */
  htmlChunk: string | null;
  /** All file paths inside the .docx ZIP */
  filePaths: string[];
}

async function htmlToDocx(bodyHtml: string): Promise<DocxContents> {
  const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${bodyHtml}</body></html>`;

  const blob = await asBlob(fullHtml);

  // asBlob may return a Blob or a Buffer depending on the environment.
  let buffer: Buffer;
  if (Buffer.isBuffer(blob)) {
    buffer = blob;
  } else if (blob instanceof Blob) {
    const ab = await blob.arrayBuffer();
    buffer = Buffer.from(ab);
  } else {
    buffer = Buffer.from(blob as ArrayBuffer);
  }

  expect(buffer.length).toBeGreaterThan(0);

  const zip = await JSZip.loadAsync(buffer);

  const filePaths: string[] = [];
  zip.forEach((relativePath) => {
    filePaths.push(relativePath);
  });

  const docFile = zip.file("word/document.xml");
  expect(docFile).not.toBeNull();
  const documentXml = await docFile!.async("string");

  // The library embeds HTML as an altChunk — look for the HTML file
  let htmlChunk: string | null = null;
  const htmlFile = zip.file("word/afchunk.mht");
  if (htmlFile) {
    htmlChunk = await htmlFile.async("string");
  }

  return { zip, documentXml, htmlChunk, filePaths };
}

// ---------------------------------------------------------------------------
// Test cases
// ---------------------------------------------------------------------------
describe("html-docx-js-typescript table export de-risk", () => {
  describe("architecture: altChunk-based (NOT native OOXML conversion)", () => {
    it("document.xml uses altChunk, not native table elements", async () => {
      const html = `
        <table>
          <tr><td>A1</td><td>B1</td></tr>
        </table>`;

      const { documentXml } = await htmlToDocx(html);

      // The library embeds HTML via altChunk — it does NOT convert to <w:tbl>
      expect(documentXml).toContain("w:altChunk");
      expect(documentXml).not.toContain("<w:tbl>");
    });

    it("embeds the HTML content in an afchunk.mht file", async () => {
      const html = `<table><tr><td>Test</td></tr></table>`;
      const { htmlChunk, filePaths } = await htmlToDocx(html);

      // The HTML is embedded as an MHT (MIME HTML) file
      expect(filePaths).toContain("word/afchunk.mht");
      expect(htmlChunk).not.toBeNull();
      expect(htmlChunk!.length).toBeGreaterThan(0);
    });

    it("produces a valid .docx ZIP structure", async () => {
      const html = `<table><tr><td>A</td></tr></table>`;
      const { filePaths } = await htmlToDocx(html);

      // Verify core .docx structure files exist
      expect(filePaths).toContain("[Content_Types].xml");
      expect(filePaths).toContain("word/document.xml");
      expect(filePaths).toContain("_rels/.rels");
    });
  });

  describe("HTML passthrough: verifying table HTML is preserved in the embedded chunk", () => {
    it("simple 3x3 table with text", async () => {
      const html = `
        <table>
          <tr><td>A1</td><td>B1</td><td>C1</td></tr>
          <tr><td>A2</td><td>B2</td><td>C2</td></tr>
          <tr><td>A3</td><td>B3</td><td>C3</td></tr>
        </table>`;

      const { htmlChunk } = await htmlToDocx(html);
      expect(htmlChunk).not.toBeNull();
      expect(htmlChunk!).toContain("<table>");
      expect(htmlChunk!).toContain("A1");
      expect(htmlChunk!).toContain("C3");
    });

    it("table with colspan=2 on a cell", async () => {
      const html = `
        <table>
          <tr><td colspan="2">Merged A1-B1</td><td>C1</td></tr>
          <tr><td>A2</td><td>B2</td><td>C2</td></tr>
        </table>`;

      const { htmlChunk } = await htmlToDocx(html);
      expect(htmlChunk).not.toBeNull();
      expect(htmlChunk!).toContain("colspan");
      expect(htmlChunk!).toContain("Merged A1-B1");
    });

    it("table with rowspan=2 on a cell", async () => {
      const html = `
        <table>
          <tr><td rowspan="2">Tall cell</td><td>B1</td></tr>
          <tr><td>B2</td></tr>
          <tr><td>A3</td><td>B3</td></tr>
        </table>`;

      const { htmlChunk } = await htmlToDocx(html);
      expect(htmlChunk).not.toBeNull();
      expect(htmlChunk!).toContain("rowspan");
      expect(htmlChunk!).toContain("Tall cell");
    });

    it("table with inline style background-color on cells", async () => {
      const html = `
        <table>
          <tr>
            <td style="background-color: #ff0000;">Red</td>
            <td style="background-color: #00ff00;">Green</td>
            <td style="background-color: rgb(0,0,255);">Blue</td>
          </tr>
        </table>`;

      const { htmlChunk } = await htmlToDocx(html);
      expect(htmlChunk).not.toBeNull();
      expect(htmlChunk!).toContain("background-color");
      expect(htmlChunk!).toContain("Red");
    });

    it("table with inline style borders (different per-side)", async () => {
      const html = `
        <table>
          <tr>
            <td style="border-top: 2px solid #000; border-bottom: 1px dashed #999; border-left: 3px double #333; border-right: 1px solid #666;">
              Bordered cell
            </td>
            <td style="border: 1px solid black;">Simple border</td>
          </tr>
        </table>`;

      const { htmlChunk } = await htmlToDocx(html);
      expect(htmlChunk).not.toBeNull();
      expect(htmlChunk!).toContain("border");
      expect(htmlChunk!).toContain("Bordered cell");
    });

    it("table with <th> header cells", async () => {
      const html = `
        <table>
          <tr><th>Header 1</th><th>Header 2</th></tr>
          <tr><td>Data 1</td><td>Data 2</td></tr>
        </table>`;

      const { htmlChunk } = await htmlToDocx(html);
      expect(htmlChunk).not.toBeNull();
      expect(htmlChunk!).toContain("Header 1");
      expect(htmlChunk!).toContain("Header 2");
      expect(htmlChunk!).toContain("<th>");
    });

    it("table with <colgroup><col> column widths", async () => {
      const html = `
        <table>
          <colgroup>
            <col style="width: 200px;">
            <col style="width: 300px;">
          </colgroup>
          <tr><td>Narrow</td><td>Wide</td></tr>
        </table>`;

      const { htmlChunk } = await htmlToDocx(html);
      expect(htmlChunk).not.toBeNull();
      expect(htmlChunk!).toContain("<colgroup>");
      expect(htmlChunk!).toContain("width");
    });

    it("mixed: merged cells + shading + borders + header row", async () => {
      const html = `
        <table>
          <tr>
            <th style="background-color: #e0e0e0; border: 2px solid #000;" colspan="2">Merged Header</th>
            <th style="background-color: #e0e0e0; border: 2px solid #000;">Col 3</th>
          </tr>
          <tr>
            <td rowspan="2" style="background-color: #f5f5f5; border-left: 1px solid #ccc;">Tall</td>
            <td style="border: 1px solid #999;">B2</td>
            <td style="border: 1px solid #999;">C2</td>
          </tr>
          <tr>
            <td style="border: 1px solid #999;">B3</td>
            <td style="border: 1px solid #999;">C3</td>
          </tr>
        </table>`;

      const { htmlChunk } = await htmlToDocx(html);
      expect(htmlChunk).not.toBeNull();

      // All table features are preserved as HTML passthrough
      expect(htmlChunk!).toContain("colspan");
      expect(htmlChunk!).toContain("rowspan");
      expect(htmlChunk!).toContain("background-color");
      expect(htmlChunk!).toContain("border");
      expect(htmlChunk!).toContain("Merged Header");
      expect(htmlChunk!).toContain("Tall");
    });
  });

  describe("limitations: what native OOXML elements are NOT produced", () => {
    it("does NOT produce native <w:tbl> table elements", async () => {
      const html = `<table><tr><td>Cell</td></tr></table>`;
      const { documentXml } = await htmlToDocx(html);
      expect(documentXml).not.toContain("<w:tbl>");
    });

    it("does NOT produce <w:gridSpan> for colspan", async () => {
      const html = `<table><tr><td colspan="3">Wide</td></tr></table>`;
      const { documentXml } = await htmlToDocx(html);
      expect(documentXml).not.toContain("w:gridSpan");
    });

    it("does NOT produce <w:vMerge> for rowspan", async () => {
      const html = `<table><tr><td rowspan="2">Tall</td><td>B</td></tr><tr><td>B2</td></tr></table>`;
      const { documentXml } = await htmlToDocx(html);
      expect(documentXml).not.toContain("w:vMerge");
    });

    it("does NOT produce <w:shd> for background colors", async () => {
      const html = `<table><tr><td style="background-color:#ff0000;">Red</td></tr></table>`;
      const { documentXml } = await htmlToDocx(html);
      expect(documentXml).not.toContain("w:shd");
    });

    it("does NOT produce <w:tcBorders> for cell borders", async () => {
      const html = `<table><tr><td style="border:1px solid black;">Bordered</td></tr></table>`;
      const { documentXml } = await htmlToDocx(html);
      expect(documentXml).not.toContain("w:tcBorders");
    });

    it("does NOT produce <w:tblGrid>/<w:gridCol> for column widths", async () => {
      const html = `<table><colgroup><col style="width:200px;"></colgroup><tr><td>A</td></tr></table>`;
      const { documentXml } = await htmlToDocx(html);
      expect(documentXml).not.toContain("w:tblGrid");
      expect(documentXml).not.toContain("w:gridCol");
    });
  });
});
