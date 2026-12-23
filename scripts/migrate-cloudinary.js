import mongoose from "mongoose";
import { v2 as cloudinary } from "cloudinary";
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
const API_KEY = process.env.CLOUDINARY_API_KEY || "528744128645717";
const API_SECRET = process.env.CLOUDINARY_API_SECRET;
const UPLOAD_PRESET = process.env.CLOUDINARY_UPLOAD_PRESET;
const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error("Missing MONGODB_URI in environment or .env.local");
  process.exit(1);
}
if (!API_SECRET && !UPLOAD_PRESET) {
  console.error(
    "Missing CLOUDINARY_API_SECRET (or CLOUDINARY_UPLOAD_PRESET) in environment or .env.local"
  );
  process.exit(1);
}

cloudinary.config({
  cloud_name: NEW_CLOUD_NAME,
  api_key: API_KEY,
  api_secret: API_SECRET,
  secure: true,
});

const DRY_RUN = process.argv.includes("--dry-run");
const REPORT_PATH = path.resolve(process.cwd(), "old-cloudinary-report.json");
const FAILED_PATH = path.resolve(process.cwd(), "cloudinary-migration-failed.json");

async function uploadToNewCloud(oldUrl) {
  if (DRY_RUN) {
    return `https://res.cloudinary.com/${NEW_CLOUD_NAME}/image/upload/v1/dry-run-placeholder.jpg`;
  }

  const options = {
    folder: "charmandbeads/migrated",
    resource_type: "image",
  };
  if (UPLOAD_PRESET) {
    options.upload_preset = UPLOAD_PRESET;
  }

  const result = await cloudinary.uploader.upload(oldUrl, options);
  return result.secure_url;
}

async function runMigration() {
  if (!fs.existsSync(REPORT_PATH)) {
    console.error(`Report not found at ${REPORT_PATH}. Run scan-old-cloudinary.js first.`);
    process.exit(1);
  }

  const report = JSON.parse(fs.readFileSync(REPORT_PATH, "utf8"));
  if (!Array.isArray(report) || report.length === 0) {
    console.log("No items found in old-cloudinary-report.json. Nothing to migrate.");
    return;
  }

  await mongoose.connect(MONGODB_URI);
console.log("Connected DB:", mongoose.connection.name, "| Host:", mongoose.connection.host);
const collection = mongoose.connection.db.collection("products");

  const urlCache = new Map();
  const failures = [];
  let updatedProductsCount = 0;

  for (const item of report) {
    const productObjectId = new mongoose.Types.ObjectId(item._id);
    const product = await collection.findOne({ _id: productObjectId });
    if (!product) {
      failures.push({
        productId: item._id,
        productName: item.name,
        reason: "Product not found in MongoDB",
      });
      continue;
    }

    let nextImageUrl = product.imageUrl;
    let nextGallery = Array.isArray(product.gallery) ? [...product.gallery] : [];
    let nextVariants = Array.isArray(product.variants)
      ? product.variants.map((v) => ({ ...v }))
      : [];
    let productChanged = false;

    for (const issue of item.issues || []) {
      const oldUrl = issue.url;
      let newUrl = urlCache.get(oldUrl);

      if (!newUrl) {
        try {
          newUrl = await uploadToNewCloud(oldUrl);
          urlCache.set(oldUrl, newUrl);
        } catch (err) {
          failures.push({
            productId: item._id,
            productName: item.name,
            field: issue.field,
            oldUrl,
            reason: err?.message || "Upload failed",
          });
          continue;
        }
      }

      if (issue.field === "product.imageUrl" && product.imageUrl === oldUrl) {
        nextImageUrl = newUrl;
        productChanged = true;
      }

      const galleryMatch = issue.field.match(/^product\.gallery\[(\d+)\]$/);
      if (galleryMatch) {
        const gIdx = Number(galleryMatch[1]);
        if (nextGallery[gIdx] === oldUrl) {
          nextGallery[gIdx] = newUrl;
          productChanged = true;
        }
      }

      const variantIdMatch = issue.field.match(/-> _id:\s*([a-fA-F0-9]{24})$/);
      if (variantIdMatch) {
        const targetVariantId = variantIdMatch[1];
        const vIdx = nextVariants.findIndex(
          (v) => v._id && v._id.toString() === targetVariantId && v.imageUrl === oldUrl
        );
        if (vIdx !== -1) {
          nextVariants[vIdx].imageUrl = newUrl;
          productChanged = true;
        }
      }
    }

    if (productChanged) {
      if (!DRY_RUN) {
        await collection.updateOne(
          { _id: productObjectId },
          {
            $set: {
              imageUrl: nextImageUrl,
              gallery: nextGallery,
              variants: nextVariants,
            },
          }
        );
      }
      updatedProductsCount += 1;
      console.log(`${DRY_RUN ? "[DRY RUN] Would update" : "Updated"}: ${item.name} (${item._id})`);
    }
  }

  console.log(`\nMigration complete.`);
  console.log(`Products ${DRY_RUN ? "matched" : "updated"}: ${updatedProductsCount}`);
  console.log(`Unique URLs migrated: ${urlCache.size}`);
  console.log(`Failed items: ${failures.length}`);

  if (failures.length > 0) {
    fs.writeFileSync(FAILED_PATH, JSON.stringify(failures, null, 2));
    console.log(`Saved failed items to ${FAILED_PATH}`);
  }

  await mongoose.disconnect();
}

runMigration().catch(async (err) => {
  console.error("Migration error:", err);
  await mongoose.disconnect();
  process.exit(1);
});