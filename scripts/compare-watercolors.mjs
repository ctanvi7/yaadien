// Opt-in diagnostic. Exports images and latency only; it does not touch saved stories.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";

const [promptPath, referencePath, outputPath = "probes/watercolor-comparison"] =
  process.argv.slice(2);
const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!promptPath || !referencePath || !/^[a-f0-9]{32}$/i.test(account ?? "") || !token) {
  process.exitCode = 1;
  console.error(
    "Provide a prompt file, a resized PNG reference, and existing Workers AI credentials in the environment.",
  );
} else {
  try {
    await compare();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

async function compare() {
  const prompt = (await readFile(promptPath, "utf8")).trim();
  const reference = await readFile(referencePath);
  if (!prompt || prompt.length > 2048)
    throw new Error("Use a nonempty scene prompt of at most 2,048 characters.");
  if (
    reference.length < 24 ||
    !reference.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) ||
    reference.readUInt32BE(16) >= 512 ||
    reference.readUInt32BE(20) >= 512
  ) {
    throw new Error("Use a PNG style reference under 512 pixels on both sides.");
  }
  const output = resolve(outputPath);
  await mkdir(output, { recursive: true });
  const form = new FormData();
  form.set(
    "prompt",
    prompt +
      "\nUse image 0 only as a painting reference for watercolor technique, paper grain, pigment richness, lighting treatment and composition quality. Depict only the characters, actions, objects and setting in the scene above. Do not transfer subjects, clothing, props or location from image 0.",
  );
  form.set("input_image_0", new Blob([reference], { type: "image/png" }), "style-reference.png");
  form.set("width", "1024");
  form.set("height", "1024");

  const results = [];
  for (const [label, model, body, isJson] of [
    ["schnell-4", "flux-1-schnell", JSON.stringify({ prompt, steps: 4 }), true],
    ["schnell-8", "flux-1-schnell", JSON.stringify({ prompt, steps: 8 }), true],
    ["klein-9b-reference", "flux-2-klein-9b", form, false],
  ]) {
    const start = performance.now();
    const result = { label, model };
    try {
      const response = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/black-forest-labs/${model}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            ...(isJson ? { "Content-Type": "application/json" } : {}),
          },
          body,
          redirect: "error",
          signal: AbortSignal.timeout(120_000),
        },
      );
      result.httpStatus = response.status;
      const payload = await response.json().catch(() => null);
      const image = payload?.result?.image;
      if (
        response.ok &&
        payload?.success === true &&
        typeof image === "string" &&
        image.length <= 16 * 1024 * 1024
      ) {
        const bytes = Buffer.from(image, "base64");
        const extension =
          bytes.subarray(0, 3).toString("hex") === "ffd8ff"
            ? "jpg"
            : bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
              ? "png"
              : bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
                  bytes.subarray(8, 12).toString("ascii") === "WEBP"
                ? "webp"
                : null;
        if (extension) {
          result.file = `${label}.${extension}`;
          await writeFile(resolve(output, result.file), bytes);
        }
      }
      result.providerCodes = Array.isArray(payload?.errors)
        ? payload.errors.map((item) => item?.code).filter(Number.isSafeInteger)
        : [];
    } catch {
      result.error = "request or output failed";
    }
    result.durationMs = Math.round(performance.now() - start);
    results.push(result);
    if (!result.file) process.exitCode = 1;
  }
  await writeFile(resolve(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
  console.table(results);
}
