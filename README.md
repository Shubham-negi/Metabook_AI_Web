# Metabook Unity WebGL Site

The home page lists the Unity projects as cards. Opening one starts its WebGL build, and the Home button goes back to the list.

## Add a project, or update one

1. In Unity, tick **Project Settings > Player > Publishing Settings > Decompression Fallback** and build for the Web (WebGL) platform.
2. Drag the folder that Unity exported (the one with `Build` in it) onto `add-project.cmd`.
   - For a new project, type its name, a short text and a picture for its card. The text and the picture are optional.
   - To replace the build of a project that is already on the site, type its number. Its card stays the same.
3. Commit and push.

The picture shows best at 16:9, for example 960 x 540.

## Change the cards

The cards are listed in `dist/projects.json`, in the order the home page shows them:

- To change a title or text, edit it there. For another picture, replace the one in the project's folder.
- To credit the makers of a voice, model or font, add `"credits": "..."` to the project's block. Its page shows it in small print.
- To change the order, move the project's `{ ... }` block up or down.
- To hide a project, delete its block. To remove it completely, also delete its folder in `dist/projects`.

## Folders

```text
add-project.cmd            Adds a build to the site (runs scripts/add-project.ps1)
dist/index.html, home.js   The home page
dist/player.js             The page around every project: Home button, loading screen, fullscreen
dist/projects.json         The list of projects
dist/projects/<id>/        One project: its Build folder, unity-config.json, picture and page
```

Each project is at `/projects/<id>/`, so it can also be linked to directly. The separate folders keep the projects' saved data (PlayerPrefs) apart too.

On a computer without Windows, add a project by hand: copy an existing folder in `dist/projects`, replace its `Build` folder and picture, put the new filenames in its `unity-config.json`, and add a block to `dist/projects.json`.

## Large files

The builds are stored as normal git files, not with Git LFS. When the account's LFS budget runs out, GitHub blocks pushes and the host can't download the builds, so the site stops updating.

GitHub refuses normal files of 100 MB or more, so `add-project.cmd` splits a bigger data file into parts of up to 45 MB (`scripts/split-unity-data.ps1`), and `dist/player.js` joins them again in the browser and keeps them for the next visit.

Every build you push stays in the repo's history for good, even after you replace it. GitHub recommends at most 10 GB for a repo, so push finished builds rather than every test build.

The pre-commit hook in `scripts/hooks/pre-commit` stops any commit that has a file of 100 MB or more, before GitHub rejects the push. Install it once per clone, from the repo folder:

```sh
cp scripts/hooks/pre-commit .git/hooks/pre-commit
```

## Deployment

The site is the `dist` folder, served as it is.

`node scripts/verify-unity-build.mjs` checks every project in `dist/projects.json` for missing files and wrong filenames. Use it as the build command, so a broken project stops the deploy instead of reaching the site.

On Vercel, `vercel.json` sets that build command and the headers for builds that end in `.gz`. On hosts without those headers, `dist/player.js` unpacks `.gz` builds in the browser.
