/** Where the worker lives in its tests. */
export const ORIGIN = "https://iuno.test";
export const addressOf = (request: RequestInfo | URL) => new URL(request instanceof Request ? request.url : request, ORIGIN);

/** As much of Cache Storage as the worker uses. Stays when a new version of the worker starts. */
export class Caches {
  readonly stored = new Map<string, Map<string, Response>>();

  async open(name: string) {
    const entries = this.stored.get(name) ?? new Map<string, Response>();
    this.stored.set(name, entries);
    const put = async (request: RequestInfo, response: Response) => {
      if (response.redirected) throw new TypeError("Redirected responses are not stored in these tests");
      entries.delete(addressOf(request).href);
      entries.set(addressOf(request).href, response);
    };
    return {
      put,
      match: async (request: RequestInfo, { ignoreSearch = false }: CacheQueryOptions = {}) => {
        const wanted = addressOf(request);
        const found = [...entries].find(([address]) => address === wanted.href || (ignoreSearch && new URL(address).pathname === wanted.pathname));
        return found?.[1].clone();
      },
      keys: async () => [...entries.keys()].map((address) => new Request(address)),
      delete: async (request: RequestInfo) => entries.delete(addressOf(request).href),
      add: async (request: RequestInfo) => {
        const response = await fetch(addressOf(request));
        if (!response.ok) throw new TypeError(`${String(request)} answered ${response.status}`);
        await put(request, response);
      },
    };
  }

  keys = async () => [...this.stored.keys()];
  delete = async (name: string) => this.stored.delete(name);
  match = async (request: RequestInfo, { cacheName, ...options }: MultiCacheQueryOptions = {}) => {
    for (const name of cacheName === undefined ? this.stored.keys() : [cacheName].filter((each) => this.stored.has(each))) {
      const found = await (await this.open(name)).match(request, options);
      if (found) return found;
    }
    return undefined;
  };

  /** Every address that is stored, whichever cache it is in. */
  get addresses() { return [...this.stored.values()].flatMap((entries) => [...entries.keys()].map((address) => address.slice(ORIGIN.length))); }
}
