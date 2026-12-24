import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const OMP_FRAME_BYTES = 1048576;
export const ompContract = z.strictObject({
  nonce: z.uuid(),
  sessionId: z.uuid(),
  taskId: z.string(),
  revision: z.string(),
  scope: z.string(),
});
export const nativeIdentity = z.strictObject({
  sessionId: z.uuid(),
  terminal: z.string().min(1),
  pid: z.number().int().positive(),
  cwd: z.string().min(1),
});
export type NativeIdentity = z.infer<typeof nativeIdentity>;

/** An instruction file pinned for one dispatch; subject names its provenance source record. */
export const dispatchInstruction = z.strictObject({
  subject: z.string().min(1),
  path: z.string().min(1),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
});
export type DispatchInstruction = z.infer<typeof dispatchInstruction>;

export function nativeProof(
  key: string,
  role: "receiver" | "sender" | "bound" | "dispatch" | "accepted" | "usage" | "tool" | "turn_end" | "assignment_ack",
  challenge: string,
  nonce: string,
  identity: NativeIdentity,
  payload?: object,
): string {
  if (!/^[0-9a-f]{64}$/.test(key))
    throw new Error("Invalid OMP native channel key");
  const { sessionId, terminal, pid, cwd } = identity;
  return createHmac("sha256", Buffer.from(key, "hex"))
    .update(
      JSON.stringify([
        "kz-suv.omp-native/v1",
        role,
        challenge,
        nonce,
        sessionId,
        terminal,
        pid,
        cwd,
        payload,
      ]),
    )
    .digest("hex");
}

export function verifyNativeProof(expected: string, proof: unknown): boolean {
  return (
    typeof proof === "string" &&
    /^[0-9a-f]{64}$/.test(proof) &&
    timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(proof, "hex"))
  );
}
