import { open, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

const projectsFolder = path.join("dist", "projects");
const lfsPointerPrefix = "version https://git-lfs.github.com/spec";
let hasError = false;
let hasLfsPointers = false;

const fail = (message) => {
  console.error(message);
  hasError = true;
};

const exists = (file) => stat(file).then(() => true, () => false);

const readJson = async (file) => {
  try {
    return JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, ""));
  } catch (error) {
    fail(error.code === "ENOENT" ? `${file} is missing.` : `${file} is not valid JSON: ${error.message}`);
    return null;
  }
};

const checkUnityFile = async (file, configFile) => {
  try {
    const metadata = await stat(file);
    const handle = await open(file, "r");
    const sample = Buffer.alloc(256);
    const { bytesRead } = await handle.read(sample, 0, sample.length, 0);
    await handle.close();
    const bytes = sample.subarray(0, bytesRead);

    if (bytes.toString("utf8", 0, lfsPointerPrefix.length) === lfsPointerPrefix) {
      fail(`${file} is a Git LFS pointer, not the Unity asset.`);
      hasLfsPointers = true;
    } else if (file.endsWith(".gz") && (bytes[0] !== 0x1f || bytes[1] !== 0x8b)) {
      fail(`${file} is not a gzip-compressed Unity asset.`);
    } else if (metadata.size < 1024) {
      fail(`${file} is unexpectedly small (${metadata.size} bytes).`);
    }
  } catch (error) {
    fail(
      error.code === "ENOENT"
        ? `${file} is missing. Check the filename in ${configFile} and commit the matching Unity build asset.`
        : `${file} could not be checked: ${error.message}`
    );
  }
};

const list = await readJson(path.join("dist", "projects.json"));
const projects = list ?? [];

for (const { id, title, cover } of projects) {
  if (!id || !title) {
    fail(`${path.join("dist", "projects.json")} has a project without an id or a title.`);
    continue;
  }

  const folder = path.join(projectsFolder, id);
  for (const file of ["index.html", cover].filter(Boolean)) {
    if (!(await exists(path.join(folder, file)))) fail(`${path.join(folder, file)} is missing.`);
  }

  const configFile = path.join(folder, "unity-config.json");
  const config = await readJson(configFile);
  if (!config) continue;

  // Check the same filenames the player loads, including compression extensions. A data file split into
  // parts (scripts/split-unity-data.ps1) is listed in dataParts instead of dataUrl.
  const dataFiles = Array.isArray(config.dataParts) && config.dataParts.length ? config.dataParts : [config.dataUrl];
  for (const file of [config.loaderUrl, ...dataFiles, config.frameworkUrl, config.codeUrl]) {
    if (file) await checkUnityFile(path.join(folder, file), configFile);
    else fail(`${configFile} doesn't name all of the build's files.`);
  }
}

// A project can be hidden on purpose by taking it out of the list, so this only gets a warning.
const listed = new Set(projects.map(({ id }) => id));
const folders = list && (await exists(projectsFolder)) ? await readdir(projectsFolder) : [];
for (const folder of folders.filter((name) => !listed.has(name))) {
  console.warn(`Warning: ${path.join(projectsFolder, folder)} is not in dist/projects.json, so the home page doesn't show it.`);
}

// The site used to hold one build in dist/Build. Nothing reads that folder now, so a build copied there wouldn't show.
if (await exists(path.join("dist", "Build"))) {
  fail("dist/Build is no longer used. Add that build with add-project.cmd (see README.md), then delete dist/Build.");
}

if (hasError) {
  console.error("Unity WebGL asset verification failed. Fix the errors above before redeploying.");
  if (hasLfsPointers) {
    console.error("The host didn't get these files from Git LFS: the GitHub account's LFS budget ran out, or LFS is off for this project.");
  }
  process.exit(1);
}

console.log(`Unity WebGL assets are present for: ${projects.map(({ title }) => title).join(", ")}.`);
