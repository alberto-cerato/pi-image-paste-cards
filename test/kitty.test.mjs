import assert from "node:assert/strict";
import { test } from "node:test";
import { jiti, tuiModule } from "./pi-host.mjs";

const { KittyThumbnails, tmuxPassthrough } = await jiti.import("../lib/kitty.ts");
const { visibleWidth } = await tuiModule("dist/utils.js");

test("Kitty graphics are negotiated, uploaded, positioned and cleaned up through tmux", () => {
  const writes = [];
  let redraws = 0;
  const transport = new KittyThumbnails((data) => writes.push(data), () => redraws++);
  const pixels = Buffer.alloc(80 * 48 * 3, 0xab);
  transport.probe();
  const id = writes[0].match(/i=(\d+)/)[1];
  assert.equal(transport.handleInput(`\x1b_Gi=${id},e=T;OK\x1b\\`), true);
  assert.equal(transport.upload(pixels), undefined);
  assert.equal(transport.handleInput(`\x1b_Gi=${id},e=T,U=1;OK\x1b\\`), true);
  assert.equal(redraws, 1);

  const rows = transport.upload(pixels);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.split("\u{10EEEE}").length === 11 && visibleWidth(row) === 10));
  assert.match(writes[1], /a=T,U=1,q=2,f=24,i=\d+,s=80,v=48,c=10,r=3,m=1/);
  const chunks = writes.slice(1).map((packet) => /;([A-Za-z0-9+/=]+)\x1b\x1b\\\x1b\\$/.exec(packet)?.[1]);
  assert.equal(chunks.length, 4);
  assert.ok(chunks.every((chunk) => chunk && chunk.length <= 4096));
  assert.deepEqual(Buffer.from(chunks.join(""), "base64"), pixels);
  const uploadId = writes[1].match(/i=(\d+)/)[1];
  transport.close();
  assert.equal(writes.at(-1), tmuxPassthrough(`\x1b_Ga=d,d=I,i=${uploadId},q=2\x1b\\`));
  assert.equal(transport.upload(pixels), undefined);
});
