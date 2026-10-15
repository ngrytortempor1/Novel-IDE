type Request = {
  resolve(value: any): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
  bytes: number;
};

/** Own each request's timer and byte reservation until exactly one terminal event. */
export class PendingRPC {
  private readonly entries = new Map<string, Request>();
  private reservedBytes = 0;

  constructor(
    private readonly limits = {
      requests: 128,
      requestBytes: 64 * 1024 * 1024,
      pendingBytes: 64 * 1024 * 1024,
    },
  ) {}

  get size() {
    return this.entries.size;
  }
  get bytes() {
    return this.reservedBytes;
  }

  request(
    id: string,
    line: string,
    timeoutMs: number,
    write: (line: string) => void,
  ): Promise<any> {
    if (this.size >= this.limits.requests)
      return Promise.reject(new Error("BUSY: Coreの処理待ちが多すぎます"));
    const bytes = Buffer.byteLength(line);
    if (bytes > this.limits.requestBytes)
      return Promise.reject(new Error("LIMIT: Coreへ送るデータが大きすぎます"));
    if (this.bytes + bytes > this.limits.pendingBytes)
      return Promise.reject(
        new Error("BUSY: Coreの処理待ちのデータ量が多すぎます"),
      );
    if (this.entries.has(id))
      return Promise.reject(new Error("STATE: Core要求IDが重複しています"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.reject(id, new Error("TIMEOUT: Core応答期限")),
        timeoutMs,
      );
      this.entries.set(id, { resolve, reject, timer, bytes });
      this.reservedBytes += bytes;
      try {
        write(line);
      } catch (error) {
        this.reject(
          id,
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    });
  }

  private take(id: string) {
    const request = this.entries.get(id);
    if (request) {
      this.entries.delete(id);
      this.reservedBytes -= request.bytes;
      clearTimeout(request.timer);
    }
    return request;
  }

  resolve(id: string, result: unknown) {
    this.take(id)?.resolve(result);
  }
  reject(id: string, error: Error) {
    this.take(id)?.reject(error);
  }

  rejectAll(error: Error) {
    const requests = [...this.entries.values()];
    this.entries.clear();
    this.reservedBytes = 0;
    for (const request of requests) {
      clearTimeout(request.timer);
      request.reject(error);
    }
  }
}
