// Recreate committed assets using the pinned Electron renderer. Linux needs
// a display (e.g. xvfb-run); no external fonts, services or image assets.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
app
  .whenReady()
  .then(async () => {
    const root = path.resolve(__dirname, "..");
    const win = new BrowserWindow({
      show: false,
      width: 512,
      height: 512,
      useContentSize: true,
      backgroundColor: "#00000000",
      webPreferences: {
        offscreen: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    await win.loadURL(
      "data:text/html;charset=utf-8," +
        encodeURIComponent(
          '<html><body style="margin:0;background:transparent">' +
            fs.readFileSync(path.join(root, "build/icon.svg"), "utf8") +
            "</body></html>",
        ),
    );
    const image = await win.webContents.capturePage({
      x: 0,
      y: 0,
      width: 512,
      height: 512,
    });
    fs.writeFileSync(path.join(root, "build/icon.png"), image.toPNG());
    const sizes = [16, 24, 32, 48, 64, 128, 256];
    const pngs = sizes.map((size) =>
      image.resize({ width: size, height: size, quality: "best" }).toPNG(),
    );
    const header = Buffer.alloc(6 + 16 * sizes.length);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(sizes.length, 4);
    let offset = header.length;
    sizes.forEach((size, i) => {
      const pos = 6 + 16 * i;
      header[pos] = header[pos + 1] = size === 256 ? 0 : size;
      header.writeUInt16LE(1, pos + 4);
      header.writeUInt16LE(32, pos + 6);
      header.writeUInt32LE(pngs[i].length, pos + 8);
      header.writeUInt32LE(offset, pos + 12);
      offset += pngs[i].length;
    });
    fs.writeFileSync(
      path.join(root, "build/icon.ico"),
      Buffer.concat([header, ...pngs]),
    );
    win.destroy();
    app.quit();
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
