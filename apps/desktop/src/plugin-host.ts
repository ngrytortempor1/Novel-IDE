import fs from "node:fs";
import {
  Worker,
  isMainThread,
  workerData,
  parentPort,
} from "node:worker_threads";
if (isMainThread) {
  const bytes = fs.readFileSync(process.argv[2]);
  if (bytes.length > 2_000_000) throw new Error("Module too large");
  const start = (input: unknown) => {
    const worker = new Worker(__filename, {
      workerData: { bytes, input },
      resourceLimits: {
        maxOldGenerationSizeMb: 64,
        maxYoungGenerationSizeMb: 8,
        stackSizeMb: 2,
      },
    });
    const timer = setTimeout(() => {
      void worker.terminate().then(() => process.exit(2));
    }, 1800);
    worker.once("message", (result) => {
      clearTimeout(timer);
      process.stdout.write(JSON.stringify(result), () => process.exit(0));
    });
    worker.once("error", () => {
      clearTimeout(timer);
      process.exit(1);
    });
  };
  if (process.argv.includes("--input")) {
    let raw = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) process.exit(1);
    });
    process.stdin.on("end", () => {
      try {
        start(JSON.parse(raw));
      } catch {
        process.exit(1);
      }
    });
  } else start({});
} else {
  // A bounded WASM module, without WASI or host imports. Reject unbounded memories.
  const bytes = Buffer.from(workerData.bytes);
  if (bytes.length > 2_000_000) throw new Error("Module too large");
  let offset = 8;
  function leb() {
    let n = 0,
      shift = 0,
      b = 0;
    do {
      b = bytes[offset++];
      n |= (b & 127) << shift;
      shift += 7;
      if (shift > 35 || offset > bytes.length) throw new Error("Invalid WASM");
    } while (b & 128);
    return n;
  }
  while (offset < bytes.length) {
    const section = bytes[offset++];
    const size = leb();
    const end = offset + size;
    if (end > bytes.length) throw new Error("Invalid section");
    if (section === 4) {
      const count = leb();
      if (count > 4) throw new Error("Table count");
      for (let i = 0; i < count; i++) {
        const type = bytes[offset++];
        if (type !== 0x70 && type !== 0x6f) throw new Error("Table type");
        const flags = leb(),
          minimum = leb();
        if (flags !== 1) throw new Error("Bounded table required");
        const maximum = leb();
        if (maximum > 65536 || minimum > maximum)
          throw new Error("Table memory limit");
      }
    }
    if (section === 5) {
      const count = leb();
      if (count > 1) throw new Error("Memory count");
      for (let i = 0; i < count; i++) {
        const flags = leb();
        const minimum = leb();
        if (flags !== 1) throw new Error("Bounded memory required");
        const maximum = leb();
        if (maximum > 1024 || minimum > maximum) throw new Error("64MiB limit");
      }
    }
    offset = end;
  }
  const mod = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(mod).length)
    throw new Error("Host imports forbidden");
  const instance = new WebAssembly.Instance(mod, {});
  let result: unknown;
  const jsonRun = instance.exports.run_json,
    memory = instance.exports.memory,
    alloc = instance.exports.alloc;
  if (typeof jsonRun === "function") {
    if (!(memory instanceof WebAssembly.Memory) || typeof alloc !== "function")
      throw new Error("JSON ABI exports");
    const input = Buffer.from(JSON.stringify(workerData.input));
    const pointer = Number(alloc(input.length));
    if (
      !Number.isSafeInteger(pointer) ||
      pointer < 0 ||
      pointer + input.length > memory.buffer.byteLength
    )
      throw new Error("Input bounds");
    new Uint8Array(memory.buffer, pointer, input.length).set(input);
    const packed = jsonRun(pointer, input.length);
    if (typeof packed !== "bigint") throw new Error("JSON ABI result");
    const outputPointer = Number(packed & 0xffffffffn),
      length = Number((packed >> 32n) & 0xffffffffn);
    if (length > 80000 || outputPointer + length > memory.buffer.byteLength)
      throw new Error("Output bounds");
    result = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        new Uint8Array(memory.buffer, outputPointer, length),
      ),
    );
  } else {
    const run = instance.exports.run;
    if (typeof run !== "function") throw new Error("Missing run");
    result = run();
    if (typeof result === "bigint") result = result.toString();
  }
  parentPort!.postMessage({ value: result, isolated: true });
  parentPort!.close();
}
