import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const LIMIT = 15 * 1024;
const size = gzipSync(readFileSync("dist/in-page-agent.global.js")).length;
console.log(`dist/in-page-agent.global.js: ${size} bytes gzip (limit ${LIMIT})`);
if (size > LIMIT) {
  console.error("bundle is over the 15 KB gzip budget");
  process.exit(1);
}
