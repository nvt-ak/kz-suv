import { createServer, type AddressInfo } from "node:net";

/** For CLI daemons, whose config rejects port 0. In-process daemons take `web: { port: 0 }` instead. */
export async function freePort(): Promise<number> {
  const probe = createServer();
  const listening = Promise.withResolvers<void>();
  probe.once("error", listening.reject);
  probe.listen(0, "127.0.0.1", listening.resolve);
  await listening.promise;
  const { port } = probe.address() as AddressInfo;
  const closed = Promise.withResolvers<void>();
  probe.close((error) => (error ? closed.reject(error) : closed.resolve()));
  await closed.promise;
  return port;
}
