import express from "express";
import { Ledger } from "./ledger";
import { RpcHandler } from "./rpc";

const app = express();
app.use((req, res, next) => {
  express.json()(req, res, (err) => {
    if (err) {
      res.json({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid request: malformed JSON" },
      });
      return;
    }
    next();
  });
});

const store = new Ledger();
const rpc = new RpcHandler(store);

app.post("/", (req, res) => {
  const { jsonrpc, id, method, params } = req.body;

  if (jsonrpc !== "2.0" || !method) {
    res.json({
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code: -32600, message: "Invalid request" },
    });
    return;
  }

  const rpcResponse = rpc.handle(method, params || [], id);
  res.json(rpcResponse);
});

const SERVER_PORT = 3000;
app.listen(SERVER_PORT, () => {
  console.log(`Mini Solana node listening on port ${SERVER_PORT}`);
});
