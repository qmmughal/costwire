import { buildServer } from "./server.js";

const port = Number(process.env.PORT ?? 4040);
const { app, agentwire } = buildServer();

app.listen({ port, host: "0.0.0.0" }).then(() => {
  console.log(`CostWire proxy + dashboard  ->  http://localhost:${port}`);
  console.log(
    agentwire
      ? "AgentWire export: ON (every call is also security-scanned by AgentWire)"
      : "AgentWire export: off (set AGENTWIRE_URL + AGENTWIRE_API_KEY to enable)",
  );
});
