# Host this portfolio on GitHub Pages

This guide puts the site online at **`https://<your-github-username>.github.io`**, the same way
`https://sujaykamuni.github.io` is hosted. It is free, needs no server, and updates every time you
push a change.

The site is plain HTML, CSS and JavaScript with no build step, so GitHub Pages can serve the folder
exactly as it is.

---

## 0. Before you publish

Fix these first, because the site is public as soon as it goes live:

- [ ] **LinkedIn and GitHub links.** In `index.html`, search for `data-todo="link"` and replace each `href="#"`
      with your real profile URL. Then delete the `data-todo="link"` attribute.
- [ ] **Layer-shift bench note.** Read the OptiLAM "Root cause" and "Fix" text and adjust the wording so it
      matches what you did yourself.
- [ ] **Nameplate photos.** `assets/img/cnc-plate-2.jpg` shows a client's phone numbers and address. Make sure the
      clients are fine with the photos being public, or blur those details.
- [ ] **Résumé.** `assets/docs/Harsh_Patil_Resume.pdf` is what the Download button serves. Replace it whenever
      the résumé changes, and keep the same file name.
- [ ] Delete the `TODO before publishing` comment at the top of `index.html`.

## 1. Create a GitHub account

If you don't have one, sign up at <https://github.com/signup>. Your **username** becomes your web address,
so pick it with that in mind. Example: username `harshpatil` → `https://harshpatil.github.io`.

## 2. Create the repository

1. Open <https://github.com/new>.
2. **Repository name:** type exactly `<your-username>.github.io`
   (for example `harshpatil.github.io`). It must match your username, or the site will be served under
   a sub-path instead of the root address.
3. Set it to **Public**. GitHub Pages is free for public repositories.
4. Leave "Add a README", ".gitignore" and "license" **unticked**. The folder already has them.
5. Click **Create repository**.

## 3. Upload the site

Pick one way.

### Option A: In the browser (no Git needed)

1. On the new repository page, click **uploading an existing file**.
2. Open the `Harsh-Portfolio` folder on your computer and select **everything inside it**: `index.html`,
   `.nojekyll`, `README.md`, `.gitignore`, and the `assets` and `hosting` folders. Drag them into the
   browser window.
   - Windows hides files whose names start with a dot. In File Explorer, turn on
     **View → Show → Hidden items** so `.nojekyll` gets uploaded too.
   - Upload the *contents* of the folder, not the `Harsh-Portfolio` folder itself. `index.html` must sit at
     the top level of the repository.
3. Write a message such as `First version of portfolio` and click **Commit changes**.

### Option B: With Git (recommended if you'll update often)

Install Git from <https://git-scm.com/download/win> if you don't have it. Then, in PowerShell:

```powershell
cd "D:\path\to\Harsh-Portfolio"
```

```powershell
git init -b main
```

```powershell
git add .
```

```powershell
git commit -m "First version of portfolio"
```

```powershell
git remote add origin https://github.com/<your-username>/<your-username>.github.io.git
```

```powershell
git push -u origin main
```

The first push opens a browser window so you can sign in to GitHub.

## 4. Turn on GitHub Pages

1. In the repository, go to **Settings → Pages** (left sidebar, under "Code and automation").
2. Under **Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main`, folder `/ (root)` → **Save**
3. Wait 1–2 minutes. Refresh the page and it shows **"Your site is live at https://&lt;your-username&gt;.github.io/"**.
   The **Actions** tab shows the deployment's progress.

Open the link and check:
- the hero animation runs, and the nesting bench, line follower and engraver work;
- both videos play (OptiLAM machine, crop app);
- **Download résumé** downloads the PDF.

## 5. Updating the site later

- **Browser:** open the file on GitHub, click the pencil icon, edit, and **Commit changes**. To replace an
  image or the résumé, use **Add file → Upload files** with the same file name.
- **Git:** edit locally, then:

```powershell
git add .
```

```powershell
git commit -m "Describe the change"
```

```powershell
git push
```

Every commit to `main` redeploys automatically within a minute or two. If the old version still shows,
hard-refresh with `Ctrl + F5`.

## 6. Preview locally before pushing

From the `Harsh-Portfolio` folder:

```powershell
python -m http.server 5600
```

Then open <http://localhost:5600>. A local server behaves like GitHub Pages; opening `index.html` by
double-clicking mostly works too, but videos and some scripts behave more reliably over a server.

## 7. Optional: a custom domain

If you buy a domain (for example `harshpatil.dev`):
1. **Settings → Pages → Custom domain**: enter the domain and save. GitHub adds a `CNAME` file to the repo.
2. At your domain provider, add the DNS records GitHub lists in
   [its custom domain guide](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site).
3. Once the certificate is ready, tick **Enforce HTTPS**.

## Troubleshooting

| Problem | Fix |
|---|---|
| 404 at `https://<username>.github.io` | The repository name must be exactly `<username>.github.io`, and `index.html` must be at the top level, not inside a folder. Pages also needs a minute after the first deploy. |
| Site works locally but an image/video is missing online | GitHub Pages is **case-sensitive**, Windows isn't. `Photo.JPG` and `photo.jpg` are different files online. Make the file name match the path in `index.html` exactly. |
| Changes don't appear | Wait a minute, check the **Actions** tab for a green tick, then hard-refresh (`Ctrl + F5`). |
| Browser upload refuses a file | The browser uploader takes up to 100 files at a time and 25 MB per file. All files here are under 5 MB; if you add bigger videos, compress them or use Git (100 MB limit per file). |
| Fonts look different | The site loads IBM Plex and Archivo from Google Fonts. If that's blocked on a network, it falls back to system fonts. |

## What's in the folder

```
index.html                 The whole site (one page, eight "layers")
.nojekyll                  Tells GitHub Pages to serve files as-is (no Jekyll processing)
assets/css/style.css       Kraft-paper theme and layout
assets/js/site.js          Layers, build rail, laser cursor, hero stack, timeline, layer-shift figure
assets/js/nesting.js       BLF / GA + BLF / SA + BLF nesting bench
assets/js/nest-parts.js    Real OptiLAM Bracket layer outlines used by the bench
assets/js/hero-layers.js   The same layers, aligned to one orientation, for the hero animation
assets/js/line-follower.js ROS 2 line-follower loop re-created in the browser
assets/js/engraver.js      CNC gantry + G-code stream
assets/img/, assets/media/ Photos, posters and videos
assets/docs/               Résumé PDF
hosting/README.md          This guide
```
