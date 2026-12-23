// The page of one Unity project. Every dist/projects/<id>/index.html only loads this file, so the "./" paths below
// (unity-config.json, Build, StreamingAssets) point into that project's own folder. Separate folders also keep the
// projects' saved data apart: Unity stores PlayerPrefs per page folder, and our projects share some of the names.

// Some hosts also serve /projects/<id> without the last slash, where "./" would mean the folder above.
if (!/(\/|\.html)$/.test(location.pathname)) {
  history.replaceState(null, "", `${location.pathname}/${location.search}${location.hash}`);
}

const siteUrl = new URL("./", import.meta.url);
const projectId = decodeURIComponent(location.pathname.split("/projects/").pop().split("/")[0]);

document.body.insertAdjacentHTML(
  "afterbegin",
  `
  <main class="shell">
    <section class="player-panel" aria-label="Unity WebGL player">
      <div class="stage-header">
        <a class="home-link" href="${siteUrl.href}" title="Back to all projects" aria-label="Home">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-5.5h4V20" /></svg>
          <span>Home</span>
        </a>
        <div class="stage-title">
          <p class="eyebrow">Metabook AI</p>
          <h1 id="project-title">Unity project</h1>
        </div>
        <div class="actions">
          <button id="reload-button" type="button" title="Reload build" aria-label="Reload build">
            <span aria-hidden="true">↻</span>
          </button>
          <button id="fullscreen-button" type="button" title="Fullscreen" aria-label="Fullscreen">
            <span aria-hidden="true">⛶</span>
          </button>
        </div>
      </div>

      <div class="unity-frame" id="unity-frame">
        <canvas id="unity-canvas" tabindex="-1"></canvas>
        <div class="overlay" id="overlay">
          <div class="loader-mark" aria-hidden="true"></div>
          <h2 id="overlay-title">Looking for the Unity build</h2>
          <p id="overlay-message">Checking the configured WebGL files.</p>
          <div class="progress" aria-hidden="true">
            <span id="progress-bar"></span>
          </div>
        </div>
      </div>
    </section>

    <aside class="about-panel" aria-label="About this project">
      <p class="turn-hint">Turn your phone sideways to see the whole picture.</p>
      <p class="eyebrow">About this project</p>
      <p id="project-description"></p>
      <div class="config-card">
        <span>Status</span>
        <strong id="status-text">Checking files...</strong>
      </div>
      <p id="project-credits"></p>
    </aside>
  </main>
  `
);

const canvas = document.querySelector("#unity-canvas");
const overlay = document.querySelector("#overlay");
const overlayTitle = document.querySelector("#overlay-title");
const overlayMessage = document.querySelector("#overlay-message");
const progressBar = document.querySelector("#progress-bar");
const statusText = document.querySelector("#status-text");
const reloadButton = document.querySelector("#reload-button");
const fullscreenButton = document.querySelector("#fullscreen-button");
const homeLink = document.querySelector(".home-link");

const mimeTypes = {
  dataUrl: "application/octet-stream",
  frameworkUrl: "text/javascript",
  codeUrl: "application/wasm",
};

let unityInstance = null;

const setStatus = (title, message, status, progress = 0) => {
  overlayTitle.textContent = title;
  overlayMessage.textContent = message;
  statusText.textContent = status;
  progressBar.style.width = `${Math.round(progress * 100)}%`;
  overlay.classList.remove("is-hidden");
};

const hideOverlay = () => {
  overlay.classList.add("is-hidden");
  statusText.textContent = "Running";
};

// The texts come from the list that the home page uses, so each is written in one place.
const showProjectInfo = async () => {
  const response = await fetch(new URL("projects.json", siteUrl), { cache: "no-store" });
  const project = (await response.json()).find(({ id }) => id === projectId);
  if (!project) return;
  document.title = `${project.title} | Metabook AI`;
  document.querySelector("#project-title").textContent = project.title;
  document.querySelector("#project-description").textContent = project.description || "";
  document.querySelector("#project-credits").textContent = project.credits || "";
};

const loadConfig = async () => {
  const response = await fetch("./unity-config.json", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("unity-config.json is missing.");
  }
  return response.json();
};

const checkFile = async (url) => {
  const response = await fetch(url, { method: "HEAD", cache: "no-store" });
  if (!response.ok) {
    throw new Error(`${url} was not found.`);
  }
};

const checkCompressedAsset = async (url) => {
  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: { Range: "bytes=0-255" },
    });

    if (!response.ok) {
      throw new Error(`${url} was not found.`);
    }

    const sample = await response.text();
    if (sample.startsWith("version https://git-lfs.github.com/spec")) {
      throw new Error(
        "Vercel is serving Git LFS pointer files instead of the Unity build. Enable Git LFS in the Vercel project settings, then redeploy."
      );
    }
  } catch (error) {
    if (error.message?.includes("Git LFS pointer")) {
      throw error;
    }

    throw new Error(
      `Unable to read ${url}. If this is deployed on Vercel, enable Git LFS in the project settings and redeploy.`
    );
  }
};

const injectScript = (src) =>
  new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-unity-loader="${src}"]`);
    if (existing) {
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.dataset.unityLoader = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`${src} could not be loaded.`));
    document.body.appendChild(script);
  });

// Builds exported without Unity's "Decompression Fallback" end in .gz and only start if the browser unpacks them,
// which takes a "Content-Encoding: gzip" header. vercel.json sends it, but a plain static host doesn't.
const isLeftPacked = async (url) => {
  if (!url?.endsWith(".gz")) return false;
  const response = await fetch(url, { method: "HEAD", cache: "no-store" });
  return response.headers.get("content-encoding") !== "gzip";
};

const unpackGzip = async (blob, type) => {
  const [first, second] = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const packed = first === 0x1f && second === 0x8b;
  const stream = packed ? blob.stream().pipeThrough(new DecompressionStream("gzip")) : blob.stream();
  return new Response(stream, { headers: { "Content-Type": type } }).blob();
};

// Downloads files side by side and reports their combined progress, from 0 to 1. It keeps them for the next visit, because
// Chrome's own cache doesn't take files over about 40 MB. The ETag shows whether a file has changed since then.
const downloadFiles = async (urls, onProgress) => {
  const addresses = urls.map((url) => new URL(url, location.href).href);
  let store;
  try {
    store = await caches.open("unity-builds");
  } catch (error) {
    console.warn("This browser window doesn't let the site keep its downloads.", error);
  }

  const loaded = urls.map(() => 0);
  const totals = urls.map(() => 0);
  const report = () => {
    const total = totals.reduce((a, b) => a + b, 0);
    if (total > 0) onProgress(Math.min(1, loaded.reduce((a, b) => a + b, 0) / total));
  };
  const files = await Promise.all(
    addresses.map(async (address, i) => {
      const saved = await store?.match(address).catch(() => null);
      const savedFile = await saved?.blob().catch(() => null);
      const response = await fetch(
        address,
        savedFile ? { headers: { "If-None-Match": saved.headers.get("ETag") } } : { cache: store ? "no-store" : "default" }
      );
      if (response.status === 304) {
        return savedFile;
      }
      if (!response.ok) {
        throw new Error(`${urls[i]} was not found.`);
      }
      totals[i] = Number(response.headers.get("content-length")) || 0;
      if (!response.body) {
        return response.blob();
      }
      const reader = response.body.getReader();
      const chunks = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded[i] += value.length;
        report();
      }
      const file = new Blob(chunks);
      const etag = response.headers.get("ETag");
      // Saved while Unity starts. If the browser has no room for it, the next visit downloads it again.
      if (etag) store?.put(address, new Response(file, { headers: { ETag: etag } })).catch(console.warn);
      return file;
    })
  );

  // Remove what this project's older builds left behind.
  const folder = new URL("./", location.href).href;
  const isOld = ({ url }) => url.startsWith(folder) && !addresses.includes(url);
  store
    ?.keys()
    .then((requests) => Promise.all(requests.filter(isOld).map((request) => store.delete(request))))
    .catch(console.warn);
  return files;
};

const startUnity = async () => {
  setStatus("Looking for the Unity build", "Checking the configured WebGL files.", "Checking", 0.05);

  try {
    const config = await loadConfig();
    const dataParts = Array.isArray(config.dataParts) && config.dataParts.length ? config.dataParts : null;
    await Promise.all([
      checkFile(config.loaderUrl),
      ...(dataParts ?? [config.dataUrl]).map(checkFile),
      checkFile(config.frameworkUrl),
      checkFile(config.codeUrl),
    ]);
    //await checkCompressedAsset(config.frameworkUrl);
    await injectScript(config.loaderUrl);

    if (typeof window.createUnityInstance !== "function") {
      throw new Error("Unity loader is present, but createUnityInstance was not found.");
    }

    // Phones report a devicePixelRatio of 2-3.5, so Unity would render 4-12x a laptop's pixels and lag
    // whenever the camera moves. Cap it at 2.5 (sharp on a phone); laptops and desktops keep theirs.
    const isPhone = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
      || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
    if (isPhone) config.devicePixelRatio = Math.min(window.devicePixelRatio || 1, 2.5);

    // What this page downloads itself (most of the wait) before Unity loads the rest:
    // - a data file stored as parts, because GitHub refuses files over 100 MB without Git LFS
    //   (scripts/split-unity-data.ps1). The parts are joined, in order, into one blob.
    // - .gz files that the host sends without unpacking.
    const downloads = [];
    if (dataParts) downloads.push({ key: "dataUrl", urls: dataParts });
    for (const key of ["dataUrl", "frameworkUrl", "codeUrl"]) {
      if (await isLeftPacked(config[key])) downloads.push({ key, urls: [config[key]] });
    }

    let start = 0;
    if (downloads.length) {
      setStatus("Starting Unity", "Downloading the game assets.", "Loading", 0.12);
      const blobs = await downloadFiles(downloads.flatMap(({ urls }) => urls), (p) =>
        setStatus("Starting Unity", "Downloading the game assets.", "Loading", 0.12 + 0.7 * p)
      );
      for (const { key, urls } of downloads) {
        const file = new Blob(blobs.splice(0, urls.length));
        const unpacked = /\.gz(\.part\d+)?$/.test(urls[0]) ? await unpackGzip(file, mimeTypes[key]) : file;
        config[key] = URL.createObjectURL(unpacked);
      }
      // Unity would otherwise store the blobs in IndexedDB under their one-off blob: addresses on every visit.
      // downloadFiles already keeps the files themselves.
      config.cacheControl = () => "no-store";
      start = 0.82;
    }

    // A game's own Exit button stops Unity and would leave its last picture on the screen.
    config.onQuit = () => location.assign(homeLink.href);

    setStatus("Starting Unity", "Loading the WebGL runtime and game assets.", "Loading", Math.max(start, 0.12));
    unityInstance = await window.createUnityInstance(canvas, config, (progress) => {
      setStatus("Starting Unity", "Loading the WebGL runtime and game assets.", "Loading", start + (1 - start) * progress);
    });
    downloads.forEach(({ key }) => URL.revokeObjectURL(config[key]));
    hideOverlay();
  } catch (error) {
    setStatus(
      "Unity build not ready yet",
      `${error.message} Add your exported files and update unity-config.json if the file names differ.`,
      "Waiting for build",
      0
    );
  }
};

// Shuts Unity down before the page goes. Browsers can keep a page in memory after you leave it, and a phone may not have
// room for that project and the next one. A build that is slow to stop, or has crashed, doesn't hold the visitor up.
const stopUnity = async () => {
  const instance = unityInstance;
  unityInstance = null;
  await Promise.race([instance?.Quit(), new Promise((resolve) => setTimeout(resolve, 1500))]).catch(console.warn);
};

// Loads the page again, because Unity can't restart on a canvas that has lost its graphics.
reloadButton.addEventListener("click", async () => {
  await stopUnity();
  location.reload();
});

// Happens when a device runs out of graphics memory, for example. Unity doesn't notice and would leave a dead picture.
canvas.addEventListener("webglcontextlost", () =>
  setStatus("The picture stopped", "The browser lost its graphics. Reload the page to start again.", "Stopped")
);

// The whole page goes fullscreen, with the game covering it (styles.css). Some games put a text field on the page, and with
// only the canvas in fullscreen, as Unity does it, the browser wouldn't show that field.
fullscreenButton.addEventListener("click", () => {
  const page = document.documentElement;
  if (page.requestFullscreen) page.requestFullscreen().then(() => canvas.focus()).catch(console.warn);
  else unityInstance?.SetFullscreen?.(1);
});

homeLink.addEventListener("click", async (event) => {
  if (!unityInstance || event.ctrlKey || event.metaKey || event.shiftKey) return; // Not running, or opening a new tab.
  event.preventDefault();
  await stopUnity();
  location.assign(homeLink.href);
});

// The browser's Back button may bring this page back from memory the way it was left, with Unity shut down.
window.addEventListener("pageshow", (event) => {
  if (event.persisted && !unityInstance) location.reload();
});

showProjectInfo().catch(console.warn); // The build still runs without its title.
startUnity();
