/** Small PDF files made in code, so a test says what is on each page, and pdf.js as the web page opens it. */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PdfRefused, type OpenPdf } from '../src/index';

/** Words at a place (from the page's lower left corner, in points), a picture of one color, or a photo. */
export type Drawn = { x: number; y: number; size?: number; bold?: boolean; text: string; turned?: boolean; unseen?: boolean } | { x: number; y: number; w: number; h: number; color: string } | { x: number; y: number; w: number; h: number; photo: true };
export interface Page { rotate?: number; draw: Drawn[] }

/** A JPEG of 16 by 12 points: a browser may open one another way than its other pictures. */
const PHOTO = 'ffd8ffe000104a46494600010100000100010000ffdb0043000d090a0b0a080d0b0a0b0e0e0d0f13201513121213271c1e17202e2931302e292d2c333a4a3e333646372c2d405741464c4e525352323e5a615a50604a51524fffdb0043010e0e0e131113261515264f352d354f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4f4fffc0001108000c001003012200021101031101ffc4001f0000010501010101010100000000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffc4001f0100030101010101010101010000000000000102030405060708090a0bffc400b51100020102040403040705040400010277000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9faffda000c03010002110311003f008ee2d91cf9b244cb24cc5bef095828dc3860412b8c93df0c4738abd7412de1db118cc01d94b024452100fcdc670c305b8e9923b8079f7d565bad255e5820dc2492124020b29f9b9e7b10318c0e2ba28a136b15b3c3349c49170d860773104723f1fae3d06003ffd9';

/** Not tagged: read by its layout. */
export function pdf(pages: Page[]): Uint8Array<ArrayBuffer> {
  const objects: string[] = ['', '', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>'];
  const add = (o: string) => objects.push(o);
  const kids: number[] = [];
  for (const { rotate, draw } of pages) {
    const images: string[] = [];
    const steps = draw.map((d) => {
      if ('text' in d) {
        const at = d.turned ? `0 1 -1 0 ${d.x} ${d.y}` : `1 0 0 1 ${d.x} ${d.y}`;
        return `BT ${d.unseen ? 3 : 0} Tr /${d.bold ? 'B' : 'R'} ${d.size ?? 11} Tf ${at} Tm (${d.text.replace(/[()\\]/g, '\\$&').replace(/•/g, '\\225')}) Tj ET`;
      }
      const [size, filter, hex] = 'photo' in d ? ['/Width 16/Height 12', '[/ASCIIHexDecode/DCTDecode]', PHOTO] : ['/Width 2/Height 2', '/ASCIIHexDecode', d.color.repeat(4)];
      const image = add(`<</Type/XObject/Subtype/Image${size}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter${filter}/Length ${hex.length + 1}>>stream\n${hex}>\nendstream`);
      images.push(`/I${image} ${image} 0 R`);
      return `q ${d.w} 0 0 ${d.h} ${d.x} ${d.y} cm /I${image} Do Q`;
    }).join('\n');
    const content = add(`<</Length ${steps.length}>>stream\n${steps}\nendstream`);
    kids.push(add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]${rotate ? `/Rotate ${rotate}` : ''}/Contents ${content} 0 R/Resources<</Font<</R 3 0 R/B 4 0 R>>/XObject<<${images.join('')}>>>>>>`));
  }
  objects[0] = '<</Type/Catalog/Pages 2 0 R>>';
  objects[1] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.map((k) => `${k} 0 R`).join(' ')}]>>`;
  let out = '%PDF-1.7\n';
  const starts = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((s) => `${String(s).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return new Uint8Array([...out].map((c) => c.charCodeAt(0)));
}

/** pdf.js in this thread. `slow`: the page from which it takes too long. */
export const openPdf = (slow = Infinity): OpenPdf => async (bytes) => {
  const task = pdfjs.getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false, fontExtraProperties: true, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, verbosity: pdfjs.VerbosityLevel.ERRORS });
  const doc = await task.promise.catch((e: Error) => { throw new PdfRefused(e.name === 'PasswordException' ? 'pdf_locked' : 'broken'); });
  let started = 0;
  return {
    doc: doc as never, ops: pdfjs.OPS, startPage: () => { started++; },
    within: async (work) => { const v = await work; if (started >= slow) throw new PdfRefused('pdf_slow'); return v; },
    toFile: async (image) => ({ bytes: new Uint8Array(image.data.slice(0, 3)), ext: 'png' }), close: () => task.destroy()
  };
};
