/** The browser can refuse its storage, for example in a private window or when it is full. */
export function withDeviceStorage<Result>(work: (storage: Storage) => Result, otherwise: Result): Result {
  try {
    return work(window.localStorage);
  } catch {
    return otherwise;
  }
}
