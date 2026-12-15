# Publishing Engreen Energy Studio

The [public application](https://astolbovoi0.github.io/engreen-energy-studio/) uses the root of `gh-pages`. The client runs the calculation engine in the browser. The separate Sites deployment supplies PVGIS and ECB exchange rates. Deploy any required API changes there first.

## Release process

Merge approved changes to `main`. After **Validate Engreen** succeeds on the push to `main`, **Publish Engreen Pages** builds that exact revision. Pull request checks and manual validation dispatches cannot release the site. The release runs automatically on any successful push to `main`, so use branch protection for mandatory reviews.

The build runs with read access. Only the release job receives the standard GitHub Actions token with Contents and Pages write access. It preserves the live `api-origin.json` and any `CNAME`, replaces the generated files, then pushes a normal commit to `gh-pages`. Concurrent branch edits are protected by a fast-forward push. The service address must pass the allowlist in `scripts/pages/api.mjs`.

GitHub [does not start branch builds on pushes made by the workflow token](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#publishing-from-a-branch). The release therefore [requests a Pages build](https://docs.github.com/en/rest/pages/pages#request-a-github-pages-build) and checks that [release.txt](https://astolbovoi0.github.io/engreen-energy-studio/release.txt) serves the validated source commit. The workflow needs no personal access token or extra repository secrets.

## Verification and recovery

1. Open **Actions → Publish Engreen Pages** and check the release job summary. The published SHA should match the latest validated `main` revision.
2. Open **New project**, then test a currency lookup and a PVGIS import with a sample load profile.
3. If an address migration overlapped the build, or the Pages service temporarily failed, check the current `gh-pages/api-origin.json` and rerun **all jobs** in the release workflow for the current validated commit. A failed verification can occur after a push, so check the live SHA before taking action.
4. To roll back a code change, revert it through a reviewed change to `main` and let validation and publication run again. Avoid forced updates to either branch.

The workflow builds only the browser client. A change to the Pages address also requires updating the allowed origin in `app/api/pages-origin.ts` on Sites and the verification URL in the workflow.
