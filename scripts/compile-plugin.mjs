import wabtFactory from "wabt";
import fs from "node:fs";
const wabt = await wabtFactory();
const input = process.argv[2];
const parsed = wabt.parseWat(input, fs.readFileSync(input, "utf8"));
const { buffer } = parsed.toBinary({});
fs.writeFileSync(process.argv[3] || input.replace(/\.wat$/, ".wasm"), buffer);
parsed.destroy();
