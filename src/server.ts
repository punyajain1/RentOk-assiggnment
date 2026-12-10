import { createApp } from "./app.ts";
import { connect } from "./db.ts";
import { createGroqClient } from "./groq.ts";

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("Invalid PORT");
const generate = createGroqClient(process.env.GROQ_API_KEY);
const db = connect();
const app = createApp({ db, generate });

const server = app.listen(port, "0.0.0.0", () => console.info(`Gateway listening on port ${port}`));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(async () => {
      await db.$disconnect();
    });
  });
}
