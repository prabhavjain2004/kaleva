const CONNECTION_LOST = /connection terminated|connection error|econnreset|socket hang up|websocket/i;

/**
 * Runs a transaction, and once more if the connection was already dead before the transaction began.
 * That is always safe (nothing ran). A failure after the transaction started is never retried here.
 */
export async function retryIfNeverStarted<T>(run: (markStarted: () => void) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let started = false;
    try {
      return await run(() => {
        started = true;
      });
    } catch (error) {
      const text = `${(error as { message?: string }).message ?? ""} ${((error as { cause?: { message?: string } }).cause?.message) ?? ""}`;
      if (started || attempt >= 2 || !CONNECTION_LOST.test(text)) throw error;
    }
  }
}

