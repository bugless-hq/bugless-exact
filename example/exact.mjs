import { resolve } from "node:path";

const { EXACT2 } = process.env;
if (!EXACT2) throw new Error("Set EXACT2 to the pinned Exact checkout (see ../README.md).");

const sdk = resolve(EXACT2);
const { run } = await import(resolve(sdk, "scripts/app-cli.mjs"));
process.exit(await run({
  dir: import.meta.dir,
  name: "zerobugs-feedback",
  exact2: sdk,
  args: process.argv.slice(2),
}));
