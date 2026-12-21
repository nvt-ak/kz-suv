const marker = "kz-suv.omp/v1:";

type Context = {
  sessionManager: { getSessionId(): string };
  ui: { notify(message: string, level: "info"): void };
};
type Extension = {
  on(event: "session_switch", handler: (event: unknown, ctx: Context) => void): void;
  registerCommand(name: string, command: {
    description: string;
    handler(args: string, ctx: Context): void;
  }): void;
};

export default function activate(pi: Extension): void {
  pi.on("session_switch", (_, ctx) => ctx.ui.notify(`${marker}switch`, "info"));
  pi.registerCommand("kz-suv-bind-v1", {
    description: "Acknowledge a kz-suv activation contract on this RPC session",
    handler(args, ctx) {
      const contract = JSON.parse(args);
      const sessionId = ctx.sessionManager.getSessionId();
      if (contract.sessionId !== sessionId) return;
      ctx.ui.notify(marker + JSON.stringify({ ...contract, sessionId }), "info");
    },
  });
}
