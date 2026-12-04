// Download Online Retail II (UCI, CC BY 4.0) and verify its SHA-256. Usage: node scripts/fetch_data.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const OUT = "data/raw/online_retail_II.csv";
const SHA256 = "32569a66f3842a82b0d8c4d63b263c5d98a76bde5d1f65c6c01bf457e541d3a9";
// Canonical host serves an .xlsx archive (different bytes), so it cannot be SHA-pinned to the CSV.
// The CSV is a faithful GitHub copy; three independent mirrors carry byte-identical files.
const SOURCES = [
  "https://raw.githubusercontent.com/coletangsy/Customer-Analysis-Online-Retails/f7e1e310b1982dad8e1b6fe836a9a08649aaaa40/data/online_retail_II.csv",
  "https://raw.githubusercontent.com/Elysa-21/Online-Retail-Dataset-/af6e3667921b555c52a29759df01f8e29033b468/data/dataset.csv",
  "https://raw.githubusercontent.com/TechGenie-awake/Team_G_RetailCustomerSegmentation/31293189e261e97bd0b156b926b94f363972cf8a/data/raw/online_retail_II.csv"
];
const sha = (b) => createHash("sha256").update(b).digest("hex");

if (existsSync(OUT) && sha(readFileSync(OUT)) === SHA256) {
  console.log(`ok (cached) ${OUT} sha256=${SHA256}`);
  process.exit(0);
}
mkdirSync("data/raw", { recursive: true });
for (const url of SOURCES) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (sha(buf) !== SHA256) throw new Error(`checksum mismatch ${sha(buf)}`);
    writeFileSync(OUT, buf);
    console.log(`ok ${OUT} sha256=${SHA256} from ${url}`);
    process.exit(0);
  } catch (e) {
    console.error(`failed ${url}: ${e.message}`);
  }
}
console.error("could not fetch a checksum-verified copy");
process.exit(1);
