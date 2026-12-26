import { randomInt } from "node:crypto";
import { KITTY_HEIGHT, KITTY_WIDTH, THUMBNAIL_COLUMNS, THUMBNAIL_ROWS } from "./thumbnail.ts";

const APC = "\x1b_G";
const ST = "\x1b\\";
const PLACEHOLDER = "\u{10EEEE}";
// Kitty's row/column combining marks, in protocol order (indices 0–9).
const MARKS = "\u0305\u030d\u030e\u0310\u0312\u033d\u033e\u033f\u0346\u034a";
const MAX_IMAGES = 128;

export function tmuxPassthrough(data: string): string {
  return `\x1bPtmux;${data.replaceAll("\x1b", "\x1b\x1b")}${ST}`;
}

/** Upload graphics through tmux, but let its ordinary text cells position them. */
export class KittyThumbnails {
  private readonly queryId = randomInt(1, 0x1000000);
  private readonly images = new Set<number>();
  private closed = false;
  supported = false;

  constructor(private write: (data: string) => void, private redraw: () => void) {}

  probe(): void {
    this.send(`a=q,i=${this.queryId},e=T,U=1`);
  }

  handleInput(data: string): boolean {
    if (!data.startsWith(APC) || !data.endsWith(ST)) return false;
    const [header, result] = data.slice(APC.length, -ST.length).split(";", 2);
    const fields = header!.split(",");
    if (!fields.includes(`i=${this.queryId}`)) return false;
    if (!this.closed && !this.supported && result === "OK" && fields.includes("e=T") && fields.includes("U=1")) {
      this.supported = true;
      this.redraw();
    }
    return true;
  }

  upload(pixels: Buffer): string[] | undefined {
    if (!this.supported || this.closed || this.images.size >= MAX_IMAGES || pixels.length !== KITTY_WIDTH * KITTY_HEIGHT * 3) return undefined;
    let id: number;
    do { id = randomInt(1, 0x1000000); } while (id === this.queryId || this.images.has(id));
    this.images.add(id);
    const data = pixels.toString("base64");
    for (let offset = 0; offset < data.length; offset += 4096) {
      const params = offset === 0
        ? `a=T,U=1,q=2,f=24,i=${id},s=${KITTY_WIDTH},v=${KITTY_HEIGHT},c=${THUMBNAIL_COLUMNS},r=${THUMBNAIL_ROWS},`
        : "";
      this.send(`${params}m=${offset + 4096 < data.length ? 1 : 0};${data.slice(offset, offset + 4096)}`);
    }
    const color = `\x1b[38;2;${id >> 16};${(id >> 8) & 255};${id & 255}m`;
    return Array.from({ length: THUMBNAIL_ROWS }, (_, row) =>
      color + Array.from({ length: THUMBNAIL_COLUMNS }, (_, col) => PLACEHOLDER + MARKS[row] + MARKS[col]).join("") + "\x1b[39m");
  }

  close(): void {
    this.closed = true;
    this.supported = false;
    for (const id of this.images) this.send(`a=d,d=I,i=${id},q=2`);
    this.images.clear();
  }

  private send(body: string): void {
    this.write(tmuxPassthrough(APC + body + ST));
  }
}
