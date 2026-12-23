import mongoose from "mongoose";
import fs from "node:fs";
import path from "node:path";

for (const envFile of [".env.local", ".env"]) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath)) {
    for (const line of fs.readFileSync(fullPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

const NEW_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "imay6sac";
const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error("Missing MONGODB_URI in environment or .env.local");
  process.exit(1);
}

const isOldCloudinaryUrl = (url) => {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed.includes("res.cloudinary.com") && !trimmed.includes("cloudinary.com")) {
    return false;
  }
  return (
    !trimmed.includes(`/${NEW_CLOUD_NAME}/`) &&
    !trimmed.includes(`${NEW_CLOUD_NAME}-res.cloudinary.com`)
  );
};

async function runScan() {
  await mongoose.connect(MONGODB_URI);
  console.log("Connected DB:", mongoose.connection.name, "| Host:", mongoose.connection.host);
  const collection = mongoose.connection.db.collection("products");

  const products = await collection
    .find(
      { isArchived: { $ne: true } },
      { projection: { name: 1, sku: 1, imageUrl: 1, gallery: 1, variants: 1 } }
    )
    .toArray();

  const matches = [];
  let totalFlaggedUrls = 0;

  for (const prod of products) {
    const issues = [];

    if (isOldCloudinaryUrl(prod.imageUrl)) {
      issues.push({ field: "product.imageUrl", url: prod.imageUrl });
    }

    if (Array.isArray(prod.gallery)) {
      prod.gallery.forEach((gUrl, idx) => {
        if (isOldCloudinaryUrl(gUrl)) {
          issues.push({ field: `product.gallery[${idx}]`, url: gUrl });
        }
      });
    }

    if (Array.isArray(prod.variants)) {
      prod.variants.forEach((v, idx) => {
        const label =
          [v.color, v.size, v.sku].filter(Boolean).join(" / ") || `index ${idx}`;
        if (isOldCloudinaryUrl(v.imageUrl)) {
          issues.push({
            field: `variant[${idx}] (${label}) -> _id: ${v._id}`,
            url: v.imageUrl,
          });
        }
      });
    }

    if (issues.length > 0) {
      totalFlaggedUrls += issues.length;
      matches.push({
        _id: prod._id.toString(),
        name: prod.name,
        sku: prod.sku || "N/A",
        issues,
      });
    }
  }

  console.log(`\nScanned ${products.length} products.`);
  console.log(`Products with old Cloudinary URLs: ${matches.length}`);
  console.log(`Total old Cloudinary URLs found: ${totalFlaggedUrls}\n`);

  for (const item of matches) {
    console.log(`- ${item.name} (ID: ${item._id}, SKU: ${item.sku})`);
    for (const issue of item.issues) {
      console.log(`    • ${issue.field}: ${issue.url}`);
    }
  }

  const reportPath = path.resolve(process.cwd(), "old-cloudinary-report.json");
  fs.writeFileSync(reportPath, JSON.stringify(matches, null, 2));
  console.log(`\nSaved full report to ${reportPath}`);

  await mongoose.disconnect();
}

runScan().catch(async (err) => {
  console.error("Scan error:", err);
  await mongoose.disconnect();
  process.exit(1);
});