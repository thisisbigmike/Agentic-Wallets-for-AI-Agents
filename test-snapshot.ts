import { appConfig } from "./src/core/config.js";
import { createConnection } from "./src/core/solana.js";
import { readAgentWalletsFromKeystore, fetchAgentSnapshots } from "./src/dashboardData.js";

async function run() {
  const wallets = await readAgentWalletsFromKeystore();
  const connection = createConnection();
  const snapshots = await fetchAgentSnapshots(connection, wallets);
  console.log("Snapshots fetched successfully", snapshots.length);
}

run().catch(console.error);
