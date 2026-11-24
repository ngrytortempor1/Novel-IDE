import { contextBridge, ipcRenderer, webFrame } from "electron";
contextBridge.exposeInMainWorld("novel", {
  clearUnusedCache: () => webFrame.clearCache(),
  resourceCacheBytes: () =>
    Object.values(webFrame.getResourceUsage()).reduce(
      (n, value) => n + value.size,
      0,
    ),
  call: (method: string, params: object = {}) =>
    ipcRenderer.invoke("novel:call", method, params),
  system: (action: string, params: object = {}) =>
    ipcRenderer.invoke("novel:system", action, params),
  detachedAction: (action: string, params: object = {}) =>
    ipcRenderer.invoke("novel:detached", action, params),
  setZoomFactor: (factor: number) =>
    webFrame.setZoomFactor(Math.max(0.8, Math.min(1.5, Number(factor) || 1))),
  getZoomFactor: () => webFrame.getZoomFactor(),
  onEvent: (callback: (message: any) => void) => {
    const listener = (_event: any, data: any) => callback(data);
    ipcRenderer.on("novel:event", listener);
    return () => ipcRenderer.removeListener("novel:event", listener);
  },
});
