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

GitHub refuses normal files of 100 MB or more, so the Unity build files are stored with Git LFS (see `.gitattributes`). Git LFS must be installed (`git lfs install`). Each push uploads the new build to LFS storage, where old builds keep counting too, and each deploy downloads the current build of every project. Both count against the account's LFS budget.

The pre-commit hook in `scripts/hooks/pre-commit` stops any commit that has a file of 100 MB or more not stored with LFS, before GitHub rejects the push. Install it once per clone, from the repo folder:

```sh
cp scripts/hooks/pre-commit .git/hooks/pre-commit
```

If the LFS budget runs out, `scripts/split-unity-data.ps1 -Project <id>` can split a project's data file into normal-git parts under 100 MB instead (`dist/player.js` joins them in the browser). To leave LFS that way, also remove the LFS rules from `.gitattributes`.

## Deployment

The site is the `dist` folder, served as it is. The host must download the Git LFS files, or it serves tiny pointer files instead of the real Unity assets.

`node scripts/verify-unity-build.mjs` checks every project in `dist/projects.json` for missing files, wrong filenames and LFS pointers. Use it as the build command, so a broken project stops the deploy instead of reaching the site.

On Vercel, `vercel.json` sets that build command and the headers for builds that end in `.gz`. In the project settings, open **Git** and enable **Git Large File Storage (LFS)**, then redeploy. On hosts without those headers, `dist/player.js` unpacks `.gz` builds in the browser.
